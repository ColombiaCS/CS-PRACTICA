import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { UploadService } from '../upload/upload.service';

export type TipoDePersona = 'usuario' | 'empleada' | 'chofer';

export interface ResultadoDeSalida {
  /** `eliminado`: se borró de verdad. `baja`: queda desactivada con su historial. */
  resultado: 'eliminado' | 'baja';
  /** Texto listo para mostrar: dice qué pasó y por qué, sin jerga técnica. */
  mensaje: string;
  /** Lo que se conserva y obligó a la baja; vacío si se borró. */
  historial: string[];
  /** Compatibilidad con quien leía `{ deleted }`. */
  deleted: boolean;
  persona: { tipo: TipoDePersona; id: string; nombre: string };
}

export interface ResultadoDeReactivacion {
  resultado: 'reactivada';
  mensaje: string;
  persona: { tipo: TipoDePersona; id: string; nombre: string };
}

interface Persona {
  usuarioId: string;
  rol: string;
  activo: boolean;
  dadoDeBajaAt: Date | null;
  empleadaId: string | null;
  choferId: string | null;
  nombre: string;
}

interface RelacionConPersona {
  tabla: string;
  columna: string;
  /** Tabla a la que apunta: `usuarios`, `empleadas` o `choferes`. */
  referida: string;
  /** `c` cascade, `n` set null, `a`/`r` sin acción o restrict. */
  accion: string;
}

const ESTADOS_DE_SERVICIO_VIVO = ['pendiente', 'agendado', 'en_curso'];
const ESTADOS_DE_VIAJE_VIVO = [
  'notificado',
  'aceptado',
  'en_camino',
  'llegado',
  'en_curso',
];
const ESTADOS_DE_GRUPAL_VIVO = [
  'esperando_jefe',
  'seleccionando',
  'reservada',
  'esperando_pago',
];

/**
 * Referencias que NO son historial aunque la base no las borre sola: apuntan a
 * quien administra algo hoy, no a algo que ocurrió. Al borrar a la persona se
 * quedan en NULL y otro jefe las retoma.
 */
const NO_ES_HISTORIAL = new Set([
  'empleadas.jefe_id',
  'empleadas.jefe_secundario_id',
  'employee_onboardings.employee_id',
  'transport_settings.updated_by_user_id',
  'liquidation_settings.updated_by_user_id',
]);

/**
 * Referencias que la base borra en cascada pero que SÍ son historial: perder
 * las solicitudes manuales de una modelo es perder servicios.
 */
const CASCADA_CON_HISTORIAL = new Set([
  'solicitudes_servicio_manual.empleada_id',
]);

const ETIQUETAS: Record<string, string> = {
  servicios: 'servicios',
  service_participants: 'servicios',
  viajes: 'viajes',
  trip_passengers: 'viajes',
  extras_servicio: 'extras de servicios',
  liquidation_records: 'liquidaciones',
  liquidation_debts: 'deudas',
  liquidation_payments: 'pagos de liquidación',
  liquidation_audit_log: 'auditoría de liquidaciones',
  employee_cash_payments: 'pagos en efectivo',
  employee_cash_obligations: 'efectivo por entregar',
  employee_weekly_settlements: 'cortes semanales',
  driver_settlements: 'cortes de choferes',
  interaction_ratings: 'calificaciones',
  disciplinary_sanctions: 'sanciones',
  conduct_reports: 'reportes de conducta',
  employee_reports: 'reportes',
  group_service_requests: 'servicios grupales',
  group_service_request_selections: 'servicios grupales',
  solicitudes_servicio_manual: 'servicios manuales',
  conversations: 'conversaciones',
  candidate_screenings: 'filtros de candidatas',
  challenges: 'retos',
  driver_shifts: 'turnos de choferes',
};

function etiquetaDe(tabla: string): string {
  return ETIQUETAS[tabla] ?? 'otros registros';
}

const comillas = (identificador: string) =>
  `"${identificador.replace(/"/g, '""')}"`;

function plural(n: number, uno: string, varios: string): string {
  return `${n} ${n === 1 ? uno : varios}`;
}

/**
 * Quitar a una persona del sistema: borrarla si no dejó rastro, darla de baja
 * si lo dejó.
 *
 * Detección del historial: se consulta el catálogo de Postgres
 * (`pg_constraint`) por TODAS las claves foráneas que apuntan a `usuarios`,
 * `empleadas` y `choferes`, y se cuenta si la persona tiene filas en cada una.
 * Una lista escrita a mano se queda corta cada vez que nace una tabla; el
 * catálogo no. Dos huecos que el catálogo no ve se cubren aparte: las
 * referencias polimórficas sin clave foránea (sanciones y reportes por
 * `subject_id`) y, como red final, el propio `DELETE` dentro de un savepoint:
 * si la base aun así lo rechaza con 23503 se cae a la baja en vez de dar error.
 *
 * La baja es `usuarios.activo = false` más la fecha y el motivo: el login, el
 * catálogo público, el reparto de choferes y la asignación de jefes ya filtran
 * por `activo`. Nada de su historial ni de su dinero se toca.
 */
@Injectable()
export class StaffDepartureService {
  private readonly logger = new Logger(StaffDepartureService.name);
  private relaciones: Promise<RelacionConPersona[]> | null = null;

  constructor(
    private readonly dataSource: DataSource,
    private readonly uploadService: UploadService,
  ) {}

  async eliminarOBaja(
    tipo: TipoDePersona,
    id: string,
    motivo: string,
    actorId: string,
  ): Promise<ResultadoDeSalida> {
    let urlsDeFotos: string[] = [];

    const resultado = await this.dataSource.transaction(async (manager) => {
      const persona = await this.cargar(manager, tipo, id);
      if (persona.usuarioId === actorId) {
        throw new BadRequestException('No puedes quitar tu propia cuenta');
      }
      if (persona.dadoDeBajaAt) {
        throw new ConflictException(
          `${persona.nombre} ya está dada de baja. Puedes reactivarla desde su ficha.`,
        );
      }
      await this.exigirQueNoDejeSinAdmins(manager, persona);
      await this.exigirSinTrabajoVivo(manager, persona);

      const historial = await this.buscarHistorial(manager, persona);
      if (historial.length === 0) {
        const fotos = await this.fotosDe(manager, persona);
        if (await this.intentarBorrar(manager, persona)) {
          urlsDeFotos = fotos;
          await this.anotar(
            manager,
            persona,
            tipo,
            'eliminado',
            motivo,
            actorId,
            null,
          );
          return this.respuestaEliminada(persona, tipo);
        }
        // La base lo rechazó pese a que el catálogo no vio historial: el
        // savepoint ya revirtió el borrado y se cae a la baja.
        return await this.darDeBaja(manager, persona, tipo, motivo, actorId, [
          'otros registros',
        ]);
      }
      return await this.darDeBaja(
        manager,
        persona,
        tipo,
        motivo,
        actorId,
        historial,
      );
    });

    // Fuera de la transacción: un fallo de R2 no debe deshacer el borrado, y
    // si la transacción se revierte las fotos tienen que seguir ahí.
    for (const url of urlsDeFotos) {
      try {
        await this.uploadService.deleteFile(url);
      } catch (error) {
        this.logger.error(`No se pudo borrar la foto ${url} de R2`, error);
      }
    }
    return resultado;
  }

  async reactivar(
    tipo: TipoDePersona,
    id: string,
    motivo: string,
    actorId: string,
  ): Promise<ResultadoDeReactivacion> {
    return this.dataSource.transaction(async (manager) => {
      const persona = await this.cargar(manager, tipo, id);
      if (!persona.dadoDeBajaAt) {
        throw new ConflictException(`${persona.nombre} no está dada de baja.`);
      }
      await manager.query(
        `UPDATE usuarios
            SET activo = true, dado_de_baja_at = NULL, dado_de_baja_motivo = NULL
          WHERE id = $1`,
        [persona.usuarioId],
      );
      // `disponible` y la jornada se quedan cerradas: vuelve cuando abra su día.
      await this.anotar(
        manager,
        persona,
        tipo,
        'reactivacion',
        motivo,
        actorId,
        null,
      );
      return {
        resultado: 'reactivada' as const,
        mensaje: `${persona.nombre} fue reactivada. Su historial y su dinero siguen intactos; puede iniciar sesión de nuevo y debe abrir su jornada para recibir asignaciones.`,
        persona: { tipo, id, nombre: persona.nombre },
      };
    });
  }

  /* ---------------------------------------------------------------- */
  /* Carga                                                            */
  /* ---------------------------------------------------------------- */

  private async cargar(
    manager: EntityManager,
    tipo: TipoDePersona,
    id: string,
  ): Promise<Persona> {
    const columna = { usuario: 'u.id', empleada: 'e.id', chofer: 'c.id' }[tipo];
    const filas: Array<{
      usuario_id: string;
      rol: string;
      activo: boolean;
      dado_de_baja_at: Date | null;
      empleada_id: string | null;
      chofer_id: string | null;
      nombre: string;
    }> = await manager.query(
      `SELECT u.id AS usuario_id, u.rol, u.activo, u.dado_de_baja_at,
              e.id AS empleada_id, c.id AS chofer_id,
              COALESCE(
                NULLIF(e.nombre_artistico, ''),
                NULLIF(c.nombre, ''),
                NULLIF(btrim(concat_ws(' ', u.nombre, u.apellido)), ''),
                u.email
              ) AS nombre
         FROM usuarios u
         LEFT JOIN empleadas e ON e.usuario_id = u.id
         LEFT JOIN choferes c ON c.usuario_id = u.id
        WHERE ${columna} = $1
          FOR UPDATE OF u`,
      [id],
    );
    const fila = filas[0];
    if (!fila) {
      throw new NotFoundException(
        {
          usuario: 'Usuario no encontrado',
          empleada: 'Modelo no encontrada',
          chofer: 'Chofer no encontrado',
        }[tipo],
      );
    }
    return {
      usuarioId: fila.usuario_id,
      rol: fila.rol,
      activo: fila.activo,
      dadoDeBajaAt: fila.dado_de_baja_at,
      empleadaId: fila.empleada_id,
      choferId: fila.chofer_id,
      nombre: fila.nombre,
    };
  }

  private async exigirQueNoDejeSinAdmins(
    manager: EntityManager,
    persona: Persona,
  ): Promise<void> {
    if (persona.rol !== 'admin' || !persona.activo) return;
    const [{ otros }] = (await manager.query(
      `SELECT count(*)::int AS otros FROM usuarios
        WHERE rol = 'admin' AND activo = true AND id <> $1`,
      [persona.usuarioId],
    )) as Array<{ otros: number }>;
    if (otros === 0) {
      throw new ConflictException(
        'Es el único administrador activo: crea o reactiva otro antes de quitarlo.',
      );
    }
  }

  /* ---------------------------------------------------------------- */
  /* Trabajo vivo                                                     */
  /* ---------------------------------------------------------------- */

  /**
   * Una baja no puede dejar servicios o viajes huérfanos: nadie los atendería
   * y el cliente seguiría esperando. Se exige resolverlos primero.
   */
  private async exigirSinTrabajoVivo(
    manager: EntityManager,
    persona: Persona,
  ): Promise<void> {
    const pendientes: string[] = [];
    const corto = (id: string) => id.slice(0, 8);
    const lista = (items: string[]) =>
      `${items.slice(0, 5).join('; ')}${items.length > 5 ? '; ...' : ''}`;

    const servicios: Array<{ id: string; estado: string }> =
      await manager.query(
        `SELECT s.id, s.estado
           FROM servicios s
          WHERE s.estado::text = ANY($3::text[])
            AND (s.jefe_id = $1
                 OR ($2::uuid IS NOT NULL AND s.empleada_id = $2)
                 OR ($2::uuid IS NOT NULL AND EXISTS (
                      SELECT 1 FROM service_participants p
                       WHERE p.service_id = s.id AND p.employee_id = $2
                         AND p.removed_at IS NULL)))
          ORDER BY s.id`,
        [persona.usuarioId, persona.empleadaId, ESTADOS_DE_SERVICIO_VIVO],
      );
    if (servicios.length > 0) {
      pendientes.push(
        `${plural(servicios.length, 'servicio abierto', 'servicios abiertos')} (${lista(
          servicios.map((s) => `${corto(s.id)}, ${s.estado.replace('_', ' ')}`),
        )})`,
      );
    }

    const grupales: Array<{ id: string }> = await manager.query(
      `SELECT id FROM group_service_requests
        WHERE boss_id = $1 AND status = ANY($2::text[]) ORDER BY id`,
      [persona.usuarioId, ESTADOS_DE_GRUPAL_VIVO],
    );
    if (grupales.length > 0) {
      pendientes.push(
        `${plural(grupales.length, 'solicitud grupal abierta', 'solicitudes grupales abiertas')} (${lista(
          grupales.map((g) => corto(g.id)),
        )})`,
      );
    }

    const manuales: Array<{ id: string }> = await manager.query(
      `SELECT id FROM solicitudes_servicio_manual
        WHERE estado = 'pendiente'
          AND (jefe_id = $1 OR ($2::uuid IS NOT NULL AND empleada_id = $2))
        ORDER BY id`,
      [persona.usuarioId, persona.empleadaId],
    );
    if (manuales.length > 0) {
      pendientes.push(
        `${plural(manuales.length, 'solicitud de servicio manual pendiente', 'solicitudes de servicio manual pendientes')} (${lista(
          manuales.map((m) => corto(m.id)),
        )})`,
      );
    }

    if (persona.choferId) {
      const viajes: Array<{ id: string; estado: string; oferta: boolean }> =
        await manager.query(
          `SELECT v.id, v.estado, (v.chofer_id IS NULL) AS oferta
             FROM viajes v
            WHERE (v.chofer_id = $1::uuid AND v.estado::text = ANY($2::text[]))
               OR (v.chofer_id IS NULL AND v.estado::text = 'notificado'
                   AND v.oferta_expira_en > now()
                   AND v.choferes_notificados @> jsonb_build_array($1::uuid::text))
            ORDER BY v.id`,
          [persona.choferId, ESTADOS_DE_VIAJE_VIVO],
        );
      const propios = viajes.filter((v) => !v.oferta);
      const ofertas = viajes.filter((v) => v.oferta);
      if (propios.length > 0) {
        pendientes.push(
          `${plural(propios.length, 'viaje activo', 'viajes activos')} (${lista(
            propios.map((v) => `${corto(v.id)}, ${v.estado.replace('_', ' ')}`),
          )})`,
        );
      }
      if (ofertas.length > 0) {
        pendientes.push(
          `${plural(ofertas.length, 'oferta de viaje abierta', 'ofertas de viaje abiertas')} (${lista(
            ofertas.map((v) => corto(v.id)),
          )})`,
        );
      }
    }

    if (pendientes.length > 0) {
      throw new ConflictException(
        `No se puede dar de baja a ${persona.nombre} todavía: tiene ${pendientes.join(
          ' y ',
        )}. Resuélvelos o cancélalos y vuelve a intentarlo.`,
      );
    }
  }

  /* ---------------------------------------------------------------- */
  /* Historial                                                        */
  /* ---------------------------------------------------------------- */

  private cargarRelaciones(): Promise<RelacionConPersona[]> {
    if (!this.relaciones) {
      this.relaciones = (
        this.dataSource.query(
          `SELECT cl.relname AS tabla, a.attname AS columna,
                  rf.relname AS referida, con.confdeltype AS accion
             FROM pg_constraint con
             JOIN pg_class cl ON cl.oid = con.conrelid
             JOIN pg_namespace ns ON ns.oid = cl.relnamespace
             JOIN pg_class rf ON rf.oid = con.confrelid
             JOIN pg_attribute a
               ON a.attrelid = con.conrelid AND a.attnum = con.conkey[1]
            WHERE con.contype = 'f'
              AND array_length(con.conkey, 1) = 1
              AND ns.nspname = 'public'
              AND rf.relname IN ('usuarios', 'empleadas', 'choferes')
            ORDER BY cl.relname, a.attname`,
        ) as Promise<RelacionConPersona[]>
      ).catch((error: unknown) => {
        // No se cachea un fallo: el siguiente intento vuelve a consultar.
        this.relaciones = null;
        throw error;
      });
    }
    return this.relaciones;
  }

  /** Etiquetas de lo que la persona dejó atrás; vacío si se puede borrar. */
  private async buscarHistorial(
    manager: EntityManager,
    persona: Persona,
  ): Promise<string[]> {
    const relaciones = await this.cargarRelaciones();
    const idPorTabla: Record<string, string | null> = {
      usuarios: persona.usuarioId,
      empleadas: persona.empleadaId,
      choferes: persona.choferId,
    };
    const consultas: string[] = [];
    const parametros: string[] = [];
    for (const relacion of relaciones) {
      const clave = `${relacion.tabla}.${relacion.columna}`;
      const referenciaId = idPorTabla[relacion.referida];
      if (!referenciaId || NO_ES_HISTORIAL.has(clave)) continue;
      if (relacion.accion === 'c' && !CASCADA_CON_HISTORIAL.has(clave)) {
        continue;
      }
      parametros.push(referenciaId);
      // Tabla y columna salen del catálogo de Postgres, nunca de la entrada.
      consultas.push(
        `SELECT '${relacion.tabla.replace(/'/g, "''")}' AS tabla, count(*)::int AS n
           FROM ${comillas(relacion.tabla)}
          WHERE ${comillas(relacion.columna)} = $${parametros.length}`,
      );
    }
    // Referencias polimórficas: no hay clave foránea que las delate. Solo se
    // pasan los parámetros que la consulta usa: Postgres no deduce el tipo de
    // uno que no aparece.
    const condiciones: string[] = [];
    const sujetos: Array<[string, string | null]> = [
      ['boss', persona.usuarioId],
      ['employee', persona.empleadaId],
      ['driver', persona.choferId],
    ];
    for (const [sujetoTipo, sujetoId] of sujetos) {
      if (!sujetoId) continue;
      parametros.push(sujetoId);
      condiciones.push(
        `(subject_type = '${sujetoTipo}' AND subject_id = $${parametros.length})`,
      );
    }
    for (const tabla of ['disciplinary_sanctions', 'conduct_reports']) {
      consultas.push(
        `SELECT '${tabla}' AS tabla, count(*)::int AS n FROM ${tabla} WHERE ${condiciones.join(' OR ')}`,
      );
    }
    // Postgres exige que cada $n tenga tipo deducible: se fuerza a uuid.
    const sql = consultas
      .join('\nUNION ALL\n')
      .replace(/\$(\d+)/g, (_todo, n: string) => `$${n}::uuid`);

    const filas: Array<{ tabla: string; n: number }> = await manager.query(
      sql,
      parametros,
    );
    const etiquetas = new Set<string>();
    for (const fila of filas) {
      if (fila.n > 0) etiquetas.add(etiquetaDe(fila.tabla));
    }
    return [...etiquetas];
  }

  /* ---------------------------------------------------------------- */
  /* Borrado y baja                                                   */
  /* ---------------------------------------------------------------- */

  private async fotosDe(
    manager: EntityManager,
    persona: Persona,
  ): Promise<string[]> {
    if (!persona.empleadaId) return [];
    const filas: Array<{ url: string | null }> = await manager.query(
      `SELECT foto_perfil_url AS url FROM empleadas WHERE id = $1
       UNION ALL SELECT url FROM empleada_fotos WHERE empleada_id = $1
       UNION ALL SELECT url FROM empleada_fotos_exclusivas WHERE empleada_id = $1`,
      [persona.empleadaId],
    );
    return filas.map((f) => f.url).filter((url): url is string => !!url);
  }

  /**
   * Limpia lo que no es historial y borra la cuenta. Devuelve `false` si la
   * base aun así lo rechaza por una clave foránea (23503); el savepoint deja la
   * transacción utilizable para caer a la baja.
   */
  private async intentarBorrar(
    manager: EntityManager,
    persona: Persona,
  ): Promise<boolean> {
    await manager.query('SAVEPOINT borrado_de_persona');
    try {
      // Sesiones, preferencias, suscripciones push, fotos, turnos y
      // onboarding caen solos por ON DELETE CASCADE al borrar la cuenta. Lo
      // que no tiene clave foránea se limpia a mano.
      await manager.query(
        `DELETE FROM push_notification_events WHERE usuario_id = $1`,
        [persona.usuarioId],
      );
      const sujetos: Array<[string, string]> = [];
      if (persona.empleadaId) sujetos.push(['empleada', persona.empleadaId]);
      if (persona.choferId) sujetos.push(['chofer', persona.choferId]);
      for (const [sujetoTipo, sujetoId] of sujetos) {
        await manager.query(
          `DELETE FROM historial_de_ubicacion WHERE sujeto_tipo = $1 AND sujeto_id = $2`,
          [sujetoTipo, sujetoId],
        );
      }
      await manager.query(`DELETE FROM usuarios WHERE id = $1`, [
        persona.usuarioId,
      ]);
      await manager.query('RELEASE SAVEPOINT borrado_de_persona');
      return true;
    } catch (error) {
      const codigo = (error as { driverError?: { code?: string } }).driverError
        ?.code;
      if (codigo !== '23503') throw error;
      await manager.query('ROLLBACK TO SAVEPOINT borrado_de_persona');
      this.logger.warn(
        `La base rechazó borrar a ${persona.usuarioId} por una referencia que el catálogo no vio; se da de baja`,
      );
      return false;
    }
  }

  private async darDeBaja(
    manager: EntityManager,
    persona: Persona,
    tipo: TipoDePersona,
    motivo: string,
    actorId: string,
    historial: string[],
  ): Promise<ResultadoDeSalida> {
    // `en_jornada` y `disponible` en falso para que ningún reparto que no mire
    // `activo` la tome; el trigger de jornada deja su rastro.
    await manager.query(
      `UPDATE usuarios
          SET activo = false, disponible = false, en_jornada = false,
              dado_de_baja_at = now(), dado_de_baja_motivo = $2
        WHERE id = $1`,
      [persona.usuarioId, motivo],
    );
    if (persona.empleadaId) {
      await manager.query(
        `UPDATE empleadas SET disponible = false WHERE id = $1`,
        [persona.empleadaId],
      );
    }
    if (persona.choferId) {
      await manager.query(
        `UPDATE choferes SET disponible = false WHERE id = $1`,
        [persona.choferId],
      );
    }
    // Sesiones cerradas ya: el access token vigente cae en el siguiente
    // request porque la estrategia JWT exige `activo`.
    await manager.query(
      `UPDATE auth_sessions SET revoked_at = now()
        WHERE user_id = $1 AND revoked_at IS NULL`,
      [persona.usuarioId],
    );
    await manager.query(
      `DELETE FROM push_subscriptions WHERE usuario_id = $1`,
      [persona.usuarioId],
    );
    await this.anotar(
      manager,
      persona,
      tipo,
      'baja',
      motivo,
      actorId,
      historial.join(', '),
    );
    return {
      resultado: 'baja',
      mensaje: `${persona.nombre} se dio de baja y no se eliminó: tiene historial (${historial.join(
        ', ',
      )}) que se conserva junto con su dinero. Ya no puede iniciar sesión ni recibir asignaciones, y puedes reactivarla cuando quieras.`,
      historial,
      deleted: false,
      persona: { tipo, id: this.idDe(persona, tipo), nombre: persona.nombre },
    };
  }

  private respuestaEliminada(
    persona: Persona,
    tipo: TipoDePersona,
  ): ResultadoDeSalida {
    return {
      resultado: 'eliminado',
      mensaje: `${persona.nombre} se eliminó: no tenía historial que conservar.`,
      historial: [],
      deleted: true,
      persona: { tipo, id: this.idDe(persona, tipo), nombre: persona.nombre },
    };
  }

  private idDe(persona: Persona, tipo: TipoDePersona): string {
    if (tipo === 'empleada') return persona.empleadaId ?? persona.usuarioId;
    if (tipo === 'chofer') return persona.choferId ?? persona.usuarioId;
    return persona.usuarioId;
  }

  private async anotar(
    manager: EntityManager,
    persona: Persona,
    tipo: TipoDePersona,
    accion: 'eliminado' | 'baja' | 'reactivacion',
    motivo: string,
    actorId: string,
    detalle: string | null,
  ): Promise<void> {
    await manager.query(
      `INSERT INTO bajas_de_personas
         (usuario_id, persona_tipo, persona_id, nombre, accion, motivo, detalle, actor_user_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [
        persona.usuarioId,
        tipo,
        this.idDe(persona, tipo),
        persona.nombre,
        accion,
        motivo,
        detalle,
        actorId,
      ],
    );
  }
}
