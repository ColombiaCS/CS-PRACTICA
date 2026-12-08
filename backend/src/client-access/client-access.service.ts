import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { describeError } from '../common/errors/error-message';
import { Mailer } from '../common/mail/mailer';
import { Clientes } from '../clients/entities/client.entity';
import { Usuarios } from '../users/entities/user.entity';
import {
  DIAS_DE_RETENCION_DE_SOLICITUDES,
  EstadoDeAcceso,
  ModoDeAcceso,
} from './acceso-del-cliente.constants';
import { ActualizarAjustesDeAccesoDto } from './dto/actualizar-ajustes-de-acceso.dto';
import { CambiarAccesoDto } from './dto/cambiar-acceso.dto';
import { ListarSolicitudesDto } from './dto/listar-solicitudes.dto';
import { AccesoDeCliente } from './entities/client-access-log.entity';
import { AjustesDeAccesoCliente } from './entities/client-access-settings.entity';
import {
  AccionDeAcceso,
  TRANSICIONES_DE_ACCESO,
} from './transiciones-de-acceso';

/** Lo unico que el registro publico necesita saber; nada sobre cuentas. */
export type ModoPublico = { modo: ModoDeAcceso; listaDeEspera: boolean };

export type AjustesDeAcceso = ModoPublico & {
  actualizadoAt: string;
  actualizadoPorNombre: string | null;
  enEspera: number;
};

export type SolicitudDeAcceso = {
  clienteId: string;
  nombre: string | null;
  email: string;
  telefonoVerificado: boolean;
  estado: EstadoDeAcceso;
  origen: string;
  creadoAt: string;
  actualizadoAt: string | null;
  actualizadoPorNombre: string | null;
};

export type EventoDeAcceso = {
  id: string;
  estadoAnterior: EstadoDeAcceso | null;
  estadoNuevo: EstadoDeAcceso;
  origen: string;
  motivo: string;
  actorNombre: string | null;
  creadoAt: string;
};

/** Estados de servicio que cuentan como "en curso" al revocar. */
const ESTADOS_DE_SERVICIO_EN_CURSO = ['pendiente', 'agendado', 'en_curso'];

/** Tope por pasada del purgado: acota el tiempo bajo el advisory lock. */
const LOTE_DE_PURGADO = 200;

const MOTIVO_DE_APERTURA =
  'Concedido al apagar el acceso exclusivo (modo abierto)';

/**
 * Marca en la bitacora de una cuenta que la purga la omitio por tener filas que
 * la referencian. Es la propia bitacora quien evita reintentarla cada dia.
 */
const ORIGEN_PURGA_OMITIDA = 'purga_omitida';

/** Codigo de PostgreSQL para violacion de clave foranea. */
const VIOLACION_DE_CLAVE_FORANEA = '23503';

function esViolacionDeClaveForanea(error: unknown): boolean {
  const e = error as { code?: string; driverError?: { code?: string } };
  return (
    e?.code === VIOLACION_DE_CLAVE_FORANEA ||
    e?.driverError?.code === VIOLACION_DE_CLAVE_FORANEA
  );
}

@Injectable()
export class ClientAccessService {
  private readonly logger = new Logger(ClientAccessService.name);

  constructor(
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly mailer: Mailer,
    private readonly configService: ConfigService,
  ) {}

  /** Publico: solo modo y si la lista de espera recibe solicitudes. */
  async modoPublico(): Promise<ModoPublico> {
    const ajustes = await this.leerAjustes();
    return {
      modo: ajustes?.modo ?? 'abierto',
      listaDeEspera: ajustes?.listaDeEsperaAbierta ?? true,
    };
  }

  async ajustes(): Promise<AjustesDeAcceso> {
    const ajustes = await this.leerAjustes();
    const [{ total }] = await this.dataSource.query<Array<{ total: number }>>(
      `SELECT COUNT(*)::int AS total FROM clientes
        WHERE usuario_id IS NOT NULL AND acceso_estado = 'en_espera'`,
    );
    return {
      modo: ajustes?.modo ?? 'abierto',
      listaDeEspera: ajustes?.listaDeEsperaAbierta ?? true,
      actualizadoAt: (ajustes?.updatedAt ?? new Date()).toISOString(),
      actualizadoPorNombre: ajustes?.updatedBy?.nombre ?? null,
      enEspera: total,
    };
  }

  async actualizarAjustes(
    dto: ActualizarAjustesDeAccesoDto,
    actor: Usuarios,
  ): Promise<AjustesDeAcceso> {
    if (dto.modo === undefined && dto.listaDeEsperaAbierta === undefined) {
      throw new BadRequestException('No hay nada que actualizar');
    }
    const liberadas = await this.dataSource.transaction(async (manager) => {
      // Upsert del singleton: si la fila faltara se recrea con los valores dados
      // y los de fabrica en lo demas.
      await manager.query(
        `INSERT INTO ajustes_de_acceso_cliente
           (id, modo, lista_de_espera_abierta, updated_by_user_id, updated_at)
         VALUES (1, COALESCE($1, 'abierto'), COALESCE($2, true), $3, now())
         ON CONFLICT (id) DO UPDATE SET
           modo = COALESCE($1, ajustes_de_acceso_cliente.modo),
           lista_de_espera_abierta =
             COALESCE($2, ajustes_de_acceso_cliente.lista_de_espera_abierta),
           updated_by_user_id = $3,
           updated_at = now()`,
        [dto.modo ?? null, dto.listaDeEsperaAbierta ?? null, actor.id],
      );
      // Con el modo abierto la espera ya no tiene sentido: quien quedo en cola
      // pasa a concedido, con su asiento en la bitacora, en la misma
      // transaccion que el cambio de modo. Rechazados y revocados no se tocan:
      // fueron una decision de un admin, no un efecto de la cola.
      if (dto.modo !== 'abierto') return 0;
      const [{ total }] = await manager.query<Array<{ total: number }>>(
        `WITH liberadas AS (
           UPDATE clientes
              SET acceso_estado = 'concedido',
                  acceso_origen = 'registro_abierto',
                  acceso_actualizado_at = now(),
                  acceso_actualizado_por = $1
            WHERE usuario_id IS NOT NULL AND acceso_estado = 'en_espera'
            RETURNING id
         ), asientos AS (
           INSERT INTO accesos_de_cliente
             (cliente_id, estado_anterior, estado_nuevo, origen, motivo,
              actor_user_id)
           SELECT id, 'en_espera', 'concedido', 'registro_abierto', $2, $1
             FROM liberadas
           RETURNING 1
         )
         SELECT COUNT(*)::int AS total FROM asientos`,
        [actor.id, MOTIVO_DE_APERTURA],
      );
      return total;
    });
    this.logger.log(
      `Ajustes de acceso de clientes cambiados por ${actor.id}: ${JSON.stringify(dto)}` +
        (liberadas > 0 ? `; ${liberadas} solicitudes concedidas` : ''),
    );
    return this.ajustes();
  }

  /**
   * Bandeja de solicitudes. Las que llegan con un codigo de referido van
   * primero, y dentro de cada grupo las mas antiguas: la revision del mismo dia
   * se hace de arriba hacia abajo.
   */
  async solicitudes(
    query: ListarSolicitudesDto,
  ): Promise<{ items: SolicitudDeAcceso[]; total: number }> {
    const estado = query.estado ?? 'en_espera';
    const limit = query.limit ?? 50;
    const offset = query.offset ?? 0;
    const filas = await this.dataSource.query<
      Array<{
        cliente_id: string;
        nombre: string | null;
        email: string;
        telefono_verificado: boolean;
        estado: EstadoDeAcceso;
        origen: string;
        created_at: Date;
        actualizado_at: Date | null;
        actualizado_por_nombre: string | null;
        total: number;
      }>
    >(
      `SELECT c.id AS cliente_id,
              COALESCE(u.nombre, c.nombre) AS nombre,
              u.email,
              (c.telefono_verificado_at IS NOT NULL) AS telefono_verificado,
              c.acceso_estado AS estado,
              c.acceso_origen AS origen,
              c.created_at,
              c.acceso_actualizado_at AS actualizado_at,
              a.nombre AS actualizado_por_nombre,
              COUNT(*) OVER ()::int AS total
         FROM clientes c
         JOIN usuarios u ON u.id = c.usuario_id
         LEFT JOIN usuarios a ON a.id = c.acceso_actualizado_por
        WHERE c.acceso_estado = $1
        ORDER BY (c.acceso_origen = 'referido') DESC, c.created_at ASC
        LIMIT $2 OFFSET $3`,
      [estado, limit, offset],
    );
    return {
      items: filas.map((fila) => ({
        clienteId: fila.cliente_id,
        nombre: fila.nombre,
        email: fila.email,
        telefonoVerificado: fila.telefono_verificado,
        estado: fila.estado,
        origen: fila.origen,
        creadoAt: new Date(fila.created_at).toISOString(),
        actualizadoAt: fila.actualizado_at
          ? new Date(fila.actualizado_at).toISOString()
          : null,
        actualizadoPorNombre: fila.actualizado_por_nombre,
      })),
      total: filas[0]?.total ?? 0,
    };
  }

  async historial(clienteId: string): Promise<EventoDeAcceso[]> {
    const filas = await this.dataSource.query<
      Array<{
        id: string;
        estado_anterior: EstadoDeAcceso | null;
        estado_nuevo: EstadoDeAcceso;
        origen: string;
        motivo: string;
        actor_nombre: string | null;
        created_at: Date;
      }>
    >(
      `SELECT l.id, l.estado_anterior, l.estado_nuevo, l.origen, l.motivo,
              l.created_at, a.nombre AS actor_nombre
         FROM accesos_de_cliente l
         LEFT JOIN usuarios a ON a.id = l.actor_user_id
        WHERE l.cliente_id = $1
        ORDER BY l.created_at DESC
        LIMIT 100`,
      [clienteId],
    );
    return filas.map((fila) => ({
      id: fila.id,
      estadoAnterior: fila.estado_anterior,
      estadoNuevo: fila.estado_nuevo,
      origen: fila.origen,
      motivo: fila.motivo,
      actorNombre: fila.actor_nombre,
      creadoAt: new Date(fila.created_at).toISOString(),
    }));
  }

  /**
   * Conceder, rechazar o revocar. Ficha, bitacora y estado van en una sola
   * transaccion con la ficha bloqueada: dos admins que actuan a la vez sobre el
   * mismo cliente se serializan y el segundo ve el estado ya cambiado.
   */
  async cambiarEstado(
    clienteId: string,
    accion: AccionDeAcceso,
    dto: CambiarAccesoDto,
    actor: Usuarios,
  ): Promise<{ estado: EstadoDeAcceso }> {
    const transicion = TRANSICIONES_DE_ACCESO[accion];
    const resultado = await this.dataSource.transaction(async (manager) => {
      const cliente = await manager.findOne(Clientes, {
        where: { id: clienteId },
        lock: { mode: 'pessimistic_write' },
      });
      if (!cliente) throw new NotFoundException('Cliente no encontrado');
      if (!cliente.usuarioId) {
        throw new BadRequestException('Este cliente no tiene cuenta web');
      }
      if (!transicion.desde.includes(cliente.accesoEstado)) {
        throw new ConflictException(
          `No se puede ${accion} el acceso de un cliente en estado ${cliente.accesoEstado}`,
        );
      }

      if (accion === 'revocar' && !dto.confirmarServicioEnCurso) {
        const [{ total }] = await manager.query<Array<{ total: number }>>(
          `SELECT COUNT(*)::int AS total FROM servicios
            WHERE cliente_id = $1 AND deleted_at IS NULL
              AND estado::text = ANY($2::text[])`,
          [clienteId, ESTADOS_DE_SERVICIO_EN_CURSO],
        );
        if (total > 0) {
          // Revocar cierra el chat por donde llega el comprobante: se exige
          // una confirmacion explicita en vez de cortarlo en silencio.
          throw new ConflictException({
            statusCode: 409,
            codigo: 'SERVICIO_EN_CURSO',
            message:
              'El cliente tiene un servicio en curso. Confirma para revocar de todos modos.',
          });
        }
      }

      const anterior = cliente.accesoEstado;
      await manager.update(
        Clientes,
        { id: clienteId },
        {
          accesoEstado: transicion.hacia,
          accesoOrigen: 'manual',
          accesoActualizadoAt: new Date(),
          accesoActualizadoPor: actor.id,
        },
      );
      await manager.save(
        manager.create(AccesoDeCliente, {
          clienteId,
          estadoAnterior: anterior,
          estadoNuevo: transicion.hacia,
          origen: 'manual',
          motivo: dto.motivo,
          actorUserId: actor.id,
        }),
      );
      return { usuarioId: cliente.usuarioId };
    });

    if (accion === 'conceder') {
      await this.avisarAcceso(resultado.usuarioId);
    }
    return { estado: transicion.hacia };
  }

  /**
   * Purga las solicitudes que nadie atendio en `DIAS_DE_RETENCION_DE_SOLICITUDES`
   * dias: por privacidad no se guardan datos de quien pidio acceso y no obtuvo
   * respuesta. Solo toca cuentas en espera, y cada una en su propia
   * transaccion: si una tiene filas que la referencian (un servicio ligado) se
   * omite, queda marcada en la bitacora para no reintentarla ni volver a
   * registrarla cada dia, y el resto sigue.
   */
  async purgarSolicitudesVencidas(ahora: Date = new Date()): Promise<number> {
    const limite = new Date(
      ahora.getTime() - DIAS_DE_RETENCION_DE_SOLICITUDES * 24 * 60 * 60 * 1000,
    );
    const vencidas = await this.dataSource.query<
      Array<{ id: string; usuario_id: string }>
    >(
      `SELECT id, usuario_id FROM clientes
        WHERE usuario_id IS NOT NULL
          AND acceso_estado = 'en_espera'
          AND created_at < $1
          AND NOT EXISTS (
            SELECT 1 FROM accesos_de_cliente l
             WHERE l.cliente_id = clientes.id AND l.origen = '${ORIGEN_PURGA_OMITIDA}'
          )
        ORDER BY created_at ASC
        LIMIT $2`,
      [limite, LOTE_DE_PURGADO],
    );
    let purgadas = 0;
    for (const fila of vencidas) {
      try {
        await this.dataSource.transaction(async (manager) => {
          // Se vuelve a comprobar el estado dentro de la transaccion: un admin
          // pudo concederla entre la lectura y este borrado.
          const borradas = await manager.query<Array<{ id: string }>>(
            `DELETE FROM clientes
              WHERE id = $1 AND acceso_estado = 'en_espera' RETURNING id`,
            [fila.id],
          );
          if (borradas.length === 0) return;
          await manager.query(`DELETE FROM usuarios WHERE id = $1`, [
            fila.usuario_id,
          ]);
          purgadas += 1;
        });
      } catch (error) {
        this.logger.warn(
          `No se purgo la solicitud ${fila.id}: ${describeError(error)}`,
        );
        // Solo una clave foranea es permanente; un fallo transitorio se
        // reintenta al dia siguiente sin marcar. La transaccion ya se deshizo,
        // asi que el asiento va aparte.
        if (esViolacionDeClaveForanea(error)) {
          await this.marcarPurgaOmitida(fila.id);
        }
      }
    }
    return purgadas;
  }

  private async marcarPurgaOmitida(clienteId: string): Promise<void> {
    try {
      await this.dataSource.query(
        `INSERT INTO accesos_de_cliente
           (cliente_id, estado_anterior, estado_nuevo, origen, motivo)
         VALUES ($1, 'en_espera', 'en_espera', $2, $3)`,
        [
          clienteId,
          ORIGEN_PURGA_OMITIDA,
          'La purga por retencion la omitio: la cuenta tiene un servicio ligado',
        ],
      );
    } catch (error) {
      this.logger.error(
        `No se pudo marcar la purga omitida de ${clienteId}: ${describeError(error)}`,
      );
    }
  }

  private leerAjustes(): Promise<AjustesDeAccesoCliente | null> {
    return this.dataSource.manager.findOne(AjustesDeAccesoCliente, {
      where: { id: 1 },
      relations: { updatedBy: true },
    });
  }

  /** Correo de bienvenida al conceder. Un fallo se registra y no deshace nada. */
  private async avisarAcceso(usuarioId: string): Promise<void> {
    try {
      const usuario = await this.dataSource.manager.findOne(Usuarios, {
        where: { id: usuarioId },
        select: { id: true, email: true, nombre: true },
      });
      if (!usuario) return;
      const base = this.configService
        .getOrThrow<string>('WEB_URL')
        .split(',')[0]
        .trim()
        .replace(/\/+$/, '');
      await this.mailer.enviar({
        para: usuario.email,
        asunto: 'Tu acceso está activo',
        texto: `Tu acceso a Colombia Sexys ya está activo. Puedes ingresar aquí:\n${base}/ingresar`,
      });
    } catch (error) {
      this.logger.error(
        `No se pudo avisar el acceso concedido a ${usuarioId}: ${describeError(error)}`,
      );
    }
  }
}
