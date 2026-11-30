import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { createHash, randomInt, timingSafeEqual } from 'crypto';
import { IsNull, MoreThan, Repository } from 'typeorm';
import { describeError } from '../common/errors/error-message';
import { SmsSender } from '../common/sms/sms-sender';
import { Clientes } from '../clients/entities/client.entity';
import { VerificacionTelefono } from './entities/phone-verification.entity';
import { enmascararTelefono, normalizarTelefono } from './telefono';

/** Vigencia del código: lo bastante para que llegue el SMS y se teclee. */
export const CODIGO_TTL_MS = 10 * 60 * 1000;
/** Mínimo entre un SMS y el siguiente al mismo cliente. */
export const COOLDOWN_MS = 60 * 1000;
/** Tope de SMS por cliente al día: cada uno cuesta dinero. */
export const MAXIMO_POR_DIA = 5;
/** Intentos fallidos que aguanta un código antes de quedar inservible. */
export const MAXIMO_DE_INTENTOS = 5;

const CODIGO_INVALIDO = 'El código no es válido o ya venció';
const TELEFONO_EN_USO = 'Ese número ya está verificado en otra cuenta';

export type EstadoDelTelefono = {
  /** Número con solo los últimos cuatro dígitos, o `null` si no hay. */
  telefono: string | null;
  verificado: boolean;
};

/**
 * Verificación del teléfono del cliente por SMS.
 *
 * Es un requisito más del descuento por instalar la app: sin ella cualquiera
 * podría abrir cuentas desechables. Por eso el código es de un solo uso, caduca,
 * aguanta pocos intentos y cada cuenta tiene un tope diario de envíos, además
 * del índice único que impide verificar el mismo número en dos cuentas.
 */
@Injectable()
export class TelefonoDelClienteService {
  private readonly logger = new Logger(TelefonoDelClienteService.name);

  constructor(
    @InjectRepository(Clientes)
    private readonly clientesRepository: Repository<Clientes>,
    @InjectRepository(VerificacionTelefono)
    private readonly verificacionesRepository: Repository<VerificacionTelefono>,
    private readonly sms: SmsSender,
  ) {}

  async estado(usuarioId: string): Promise<EstadoDelTelefono> {
    const cliente = await this.cliente(usuarioId);
    return this.describir(cliente);
  }

  /**
   * Cambia el número. Al cambiarlo deja de estar verificado: lo verificado era
   * el número anterior. Un número que otra cuenta ya verificó se rechaza aquí
   * con un mensaje claro en vez de esperar al índice único.
   */
  async cambiar(
    usuarioId: string,
    telefonoCrudo: string,
  ): Promise<EstadoDelTelefono> {
    const telefono = normalizarTelefono(telefonoCrudo);
    if (!telefono) {
      throw new BadRequestException('Escribe un número de teléfono válido');
    }
    const cliente = await this.cliente(usuarioId);
    if (cliente.telefono === telefono) return this.describir(cliente);

    const ocupado = await this.clientesRepository
      .createQueryBuilder('c')
      .where('c.telefono = :telefono', { telefono })
      .andWhere('c.telefono_verificado_at IS NOT NULL')
      .andWhere('c.id <> :id', { id: cliente.id })
      .getExists();
    if (ocupado) throw new ConflictException(TELEFONO_EN_USO);

    await this.clientesRepository.update(cliente.id, {
      telefono,
      telefonoVerificadoAt: null,
    });
    return { telefono: enmascararTelefono(telefono), verificado: false };
  }

  /** Manda un código de seis dígitos al número guardado. */
  async enviarCodigo(usuarioId: string): Promise<void> {
    const cliente = await this.cliente(usuarioId);
    if (!cliente.telefono) {
      throw new BadRequestException('Primero guarda tu número de teléfono');
    }
    if (cliente.telefonoVerificadoAt) return;

    const ahora = Date.now();
    const ultimo = await this.verificacionesRepository.findOne({
      where: { clienteId: cliente.id },
      order: { createdAt: 'DESC' },
    });
    if (ultimo && ahora - ultimo.createdAt.getTime() < COOLDOWN_MS) {
      throw new BadRequestException(
        'Espera un minuto antes de pedir otro código',
      );
    }
    const hoy = await this.verificacionesRepository.count({
      where: {
        clienteId: cliente.id,
        createdAt: MoreThan(new Date(ahora - 24 * 60 * 60 * 1000)),
      },
    });
    if (hoy >= MAXIMO_POR_DIA) {
      throw new BadRequestException(
        'Pediste demasiados códigos hoy. Inténtalo mañana',
      );
    }

    const codigo = String(randomInt(0, 1_000_000)).padStart(6, '0');
    // Los anteriores dejan de valer: solo sirve el último código enviado.
    await this.verificacionesRepository.update(
      { clienteId: cliente.id, usadoAt: IsNull() },
      { usadoAt: new Date() },
    );
    await this.verificacionesRepository.save(
      this.verificacionesRepository.create({
        clienteId: cliente.id,
        telefono: cliente.telefono,
        codigoHash: this.huella(cliente.id, codigo),
        expiraAt: new Date(ahora + CODIGO_TTL_MS),
        intentos: 0,
        usadoAt: null,
      }),
    );
    try {
      await this.sms.enviar({
        para: cliente.telefono,
        texto: `Tu código de verificación es ${codigo}. Vence en 10 minutos.`,
      });
    } catch (error) {
      this.logger.error(
        `No se pudo enviar el SMS de verificación al cliente ${cliente.id}: ${describeError(error)}`,
      );
      throw new BadRequestException(
        'No pudimos enviar el SMS. Revisa tu número e inténtalo de nuevo',
      );
    }
  }

  /** Canjea el código. Un código equivocado cuenta como intento fallido. */
  async verificar(usuarioId: string, codigo: string): Promise<void> {
    const cliente = await this.cliente(usuarioId);
    if (cliente.telefonoVerificadoAt) return;
    if (!cliente.telefono) {
      throw new BadRequestException('Primero guarda tu número de teléfono');
    }

    const vigente = await this.verificacionesRepository.findOne({
      where: { clienteId: cliente.id, usadoAt: IsNull() },
      order: { createdAt: 'DESC' },
    });
    if (
      !vigente ||
      vigente.expiraAt.getTime() <= Date.now() ||
      vigente.telefono !== cliente.telefono
    ) {
      throw new BadRequestException(CODIGO_INVALIDO);
    }
    if (vigente.intentos >= MAXIMO_DE_INTENTOS) {
      throw new BadRequestException(
        'Demasiados intentos. Pide un código nuevo',
      );
    }

    const esperado = Buffer.from(vigente.codigoHash);
    const recibido = Buffer.from(this.huella(cliente.id, codigo.trim()));
    if (
      esperado.length !== recibido.length ||
      !timingSafeEqual(esperado, recibido)
    ) {
      await this.verificacionesRepository.increment(
        { id: vigente.id },
        'intentos',
        1,
      );
      throw new BadRequestException(CODIGO_INVALIDO);
    }

    try {
      await this.verificacionesRepository.manager.transaction(
        async (manager) => {
          await manager.update(
            VerificacionTelefono,
            { id: vigente.id },
            { usadoAt: new Date() },
          );
          await manager.update(
            Clientes,
            { id: cliente.id },
            { telefonoVerificadoAt: new Date() },
          );
        },
      );
    } catch (error) {
      // Otra cuenta verificó el mismo número entre el envío y el canje.
      if ((error as { code?: string }).code === '23505') {
        throw new ConflictException(TELEFONO_EN_USO);
      }
      throw error;
    }
  }

  private describir(cliente: Clientes): EstadoDelTelefono {
    return {
      telefono: cliente.telefono ? enmascararTelefono(cliente.telefono) : null,
      verificado: cliente.telefonoVerificadoAt !== null,
    };
  }

  private async cliente(usuarioId: string): Promise<Clientes> {
    const cliente = await this.clientesRepository.findOne({
      where: { usuarioId },
    });
    if (!cliente) throw new NotFoundException('Cuenta no encontrada');
    return cliente;
  }

  /** Huella con el cliente dentro: el mismo código da otra huella en otra cuenta. */
  private huella(clienteId: string, codigo: string): string {
    return createHash('sha256').update(`${clienteId}:${codigo}`).digest('hex');
  }
}
