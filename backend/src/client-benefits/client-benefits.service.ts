import { Injectable, NotFoundException } from '@nestjs/common';
import { Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { EntityManager, Repository } from 'typeorm';
import { Clientes } from '../clients/entities/client.entity';
import { Servicios } from '../services/entities/service.entity';
import {
  porcentajeConTope,
  prefijoDeBeneficio,
} from '../referrals/reglas-de-referidos';
import { BeneficioDeCliente } from './entities/client-benefit.entity';

export const BENEFICIO_INSTALACION_APP = 'instalacion_app';
/** Porcentaje de la base del servicio que se descuenta. */
export const PORCENTAJE_INSTALACION_APP = 10;
/** Dias que el cliente tiene para usarlo desde que se otorga. */
export const DIAS_DE_VIGENCIA = 60;

export type EstadoDelBeneficio =
  'sin_reclamar' | 'disponible' | 'usado' | 'caducado';

/** Lo que el cliente tiene que verificar antes de que se le otorgue el descuento. */
export type RequisitoPendiente = 'correo' | 'telefono';

export type BeneficioDeInstalacion = {
  estado: EstadoDelBeneficio;
  porcentaje: number;
  /** Cuando caduca, si ya se otorgo. */
  caducaAt: string | null;
  /**
   * Verificaciones que faltan para poder otorgarlo. Solo importa mientras esta
   * sin reclamar: un descuento ya otorgado no se retira.
   */
  faltan: RequisitoPendiente[];
};

type FichaDeVerificacion = {
  id: string;
  correoVerificadoAt: Date | null;
  telefonoVerificadoAt: Date | null;
};

/**
 * Descuento por instalar la app.
 *
 * El navegador solo puede decir "esta sesion corre como app instalada"; el
 * servidor no puede comprobarlo. Por eso el riesgo se acota por otro lado: una
 * sola vez por cliente, solo con sesion de cliente, con correo y telefono
 * verificados (lo que impide abrir cuentas desechables para repetirlo), y un
 * porcentaje de la base sin tocar lo que cobran la modelo y el chofer.
 */
@Injectable()
export class ClientBenefitsService {
  constructor(
    @InjectRepository(BeneficioDeCliente)
    private readonly beneficios: Repository<BeneficioDeCliente>,
    @InjectRepository(Clientes)
    private readonly clientes: Repository<Clientes>,
    // El tope del servicio gratis por referidos. Opcional: sin el, 1000.
    @Optional()
    private readonly config?: ConfigService,
  ) {}

  async estadoDeInstalacion(
    usuarioId: string,
  ): Promise<BeneficioDeInstalacion> {
    const ficha = await this.clienteDe(usuarioId);
    const estado = await this.estadoDe(
      await this.beneficios.findOne({
        where: { clienteId: ficha.id, tipo: BENEFICIO_INSTALACION_APP },
      }),
    );
    return { ...estado, faltan: this.requisitosPendientes(ficha) };
  }

  /**
   * Porcentaje que se le descontaria hoy a este cliente en un servicio nuevo, o 0.
   * Lo usa la reserva por chat para decirle cuanto transferir.
   */
  async porcentajeDisponible(
    clienteId: string,
    ahora = new Date(),
    /** Base del servicio, para aplicar el tope del beneficio de referidos. */
    base?: number,
  ): Promise<number> {
    const filas = await this.beneficios.find({ where: { clienteId } });
    let mejor = 0;
    for (const fila of filas) {
      const estado = await this.estadoDe(fila, ahora);
      if (estado.estado !== 'disponible') continue;
      mejor = Math.max(mejor, this.porcentajeEfectivo(fila, base));
    }
    return mejor;
  }

  /** Los premios por referidos llevan tope en pesos; el de instalacion, no. */
  private porcentajeEfectivo(
    beneficio: Pick<BeneficioDeCliente, 'tipo' | 'porcentaje'>,
    base: number | undefined,
  ): number {
    const porcentaje = Number(beneficio.porcentaje);
    if (!beneficio.tipo.startsWith(prefijoDeBeneficio)) return porcentaje;
    // Sin base conocida no se puede acotar: se deja el porcentaje y el tope
    // se aplica al aplicarlo al servicio, que ya la tiene.
    if (base === undefined) return porcentaje;
    const tope = Number(
      this.config?.get<number>('REFERIDOS_TOPE_DESCUENTO') ?? 1000,
    );
    return porcentajeConTope(porcentaje, base, tope);
  }

  /**
   * Lo otorga la primera vez y devuelve el estado; repetirlo no cambia nada.
   * Sin correo y telefono verificados no se otorga: se devuelve el estado con
   * lo que falta, para que la app se lo diga al cliente.
   */
  async reclamarPorInstalacion(
    usuarioId: string,
    ahora = new Date(),
  ): Promise<BeneficioDeInstalacion> {
    const ficha = await this.clienteDe(usuarioId);
    const clienteId = ficha.id;
    if (this.requisitosPendientes(ficha).length > 0) {
      return this.estadoDeInstalacion(usuarioId);
    }
    await this.beneficios
      .createQueryBuilder()
      .insert()
      .values({
        clienteId,
        tipo: BENEFICIO_INSTALACION_APP,
        porcentaje: PORCENTAJE_INSTALACION_APP,
        otorgadoAt: ahora,
        caducaAt: new Date(ahora.getTime() + DIAS_DE_VIGENCIA * 86_400_000),
      })
      .orIgnore()
      .execute();
    return this.estadoDeInstalacion(usuarioId);
  }

  /**
   * Aplica el beneficio disponible al servicio recien guardado, dentro de la
   * misma transaccion que lo creo. Disponible es: sin caducar y sin servicio, o
   * con un servicio que se cancelo (el descuento se devuelve). Devuelve el
   * servicio recargado, porque el trigger recalcula el total al actualizarlo.
   */
  async aplicarAlServicio(
    manager: EntityManager,
    servicio: Servicios,
    ahora = new Date(),
  ): Promise<Servicios> {
    if (!servicio.clienteId) return servicio;
    const filas = await manager
      .getRepository(BeneficioDeCliente)
      .createQueryBuilder('b')
      .setLock('pessimistic_write')
      .where('b.cliente_id = :clienteId', { clienteId: servicio.clienteId })
      .andWhere('b.caduca_at > :ahora', { ahora })
      .getMany();
    if (filas.length === 0) return servicio;

    // La base la fija el trigger al guardar (horas por tarifa pactada), asi que
    // puede no venir en la entidad recien guardada.
    const base =
      Number(servicio.totalBase) > 0
        ? Number(servicio.totalBase)
        : Number(servicio.duracionPactadaHoras ?? 0) *
          Number(servicio.precioBaseHoraPactado ?? 0);

    // Se aplica el mejor de los disponibles. Uno esta disponible si no tiene
    // servicio o si el que lo uso se cancelo (el descuento se devuelve).
    let mejor: {
      beneficio: BeneficioDeCliente;
      porcentaje: number;
      anteriorId: string | null;
    } | null = null;
    for (const beneficio of filas) {
      let anteriorId: string | null = null;
      if (beneficio.servicioId) {
        const anterior = await manager.findOne(Servicios, {
          where: { id: beneficio.servicioId },
          select: { id: true, estado: true },
        });
        // Sigue en uso: otro servicio vivo ya lo consumio.
        if (anterior && anterior.estado !== 'cancelado') continue;
        anteriorId = anterior?.id ?? null;
      }
      const porcentaje = this.porcentajeEfectivo(beneficio, base);
      if (!mejor || porcentaje > mejor.porcentaje) {
        mejor = { beneficio, porcentaje, anteriorId };
      }
    }
    if (!mejor || mejor.porcentaje <= 0) return servicio;

    if (mejor.anteriorId) {
      await manager.update(Servicios, mejor.anteriorId, {
        descuentoClientePorcentaje: 0,
      });
    }
    await manager.update(Servicios, servicio.id, {
      descuentoClientePorcentaje: mejor.porcentaje,
    });
    await manager.update(BeneficioDeCliente, mejor.beneficio.id, {
      servicioId: servicio.id,
    });
    return manager.findOneOrFail(Servicios, { where: { id: servicio.id } });
  }

  private requisitosPendientes(
    ficha: FichaDeVerificacion,
  ): RequisitoPendiente[] {
    const faltan: RequisitoPendiente[] = [];
    if (!ficha.correoVerificadoAt) faltan.push('correo');
    if (!ficha.telefonoVerificadoAt) faltan.push('telefono');
    return faltan;
  }

  private async estadoDe(
    beneficio: BeneficioDeCliente | null,
    ahora = new Date(),
  ): Promise<Omit<BeneficioDeInstalacion, 'faltan'>> {
    if (!beneficio) {
      return {
        estado: 'sin_reclamar',
        porcentaje: PORCENTAJE_INSTALACION_APP,
        caducaAt: null,
      };
    }
    let usado = false;
    if (beneficio.servicioId) {
      const servicio = await this.beneficios.manager.findOne(Servicios, {
        where: { id: beneficio.servicioId },
        select: { id: true, estado: true },
      });
      usado = Boolean(servicio && servicio.estado !== 'cancelado');
    }
    const caducado = beneficio.caducaAt.getTime() <= ahora.getTime();
    return {
      estado: usado ? 'usado' : caducado ? 'caducado' : 'disponible',
      porcentaje: Number(beneficio.porcentaje),
      caducaAt: beneficio.caducaAt.toISOString(),
    };
  }

  private async clienteDe(usuarioId: string): Promise<FichaDeVerificacion> {
    const cliente = await this.clientes.findOne({
      where: { usuarioId },
      select: {
        id: true,
        correoVerificadoAt: true,
        telefonoVerificadoAt: true,
      },
    });
    if (!cliente) {
      throw new NotFoundException('Esta cuenta no tiene ficha de cliente');
    }
    return cliente;
  }
}
