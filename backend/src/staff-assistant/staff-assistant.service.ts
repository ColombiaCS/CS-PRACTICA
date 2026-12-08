import {
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, Repository } from 'typeorm';
import {
  AiProviderService,
  MODELO_SIN_RAZONAMIENTO,
} from '../ai/ai-provider.service';
import {
  detectarExtraccion,
  procesarSalida,
  RESPUESTA_DE_EXTRACCION,
  sanearPregunta,
} from '../ai/guardrails-asistente-personal';
import {
  getAsistentePersonalPrompt,
  VERSION_PROMPT_ASISTENTE_PERSONAL,
} from '../ai/prompts/asistente-personal';
import { APP_TIME_ZONE } from '../common/locale';
import { buscarEnLaGuia } from './conocimiento/buscar-en-la-guia';
import {
  seccionesDelRol,
  textoDelConocimiento,
  VERSION_DEL_CONOCIMIENTO,
} from './conocimiento/conocimiento-por-rol';
import { pantallaPorId, pantallasDelRol } from './conocimiento/pantallas';
import { SUGERENCIAS_POR_ROL } from './conocimiento/preguntas-frecuentes';
import {
  ROLES_CON_ASISTENTE,
  type RolConAsistente,
  type RolConGuia,
  type Seccion,
} from './conocimiento/tipos';
import type { PreguntarDto } from './dto/preguntar.dto';
import {
  ConsultaAsistentePersonal,
  type ResultadoDeConsulta,
} from './entities/consulta-asistente-personal.entity';
import type {
  GuiaDelRol,
  MotivoDeGuia,
  PantallaEnlace,
  RespuestaDelAsistente,
  SeccionDeGuia,
} from './staff-assistant.types';

const LIMITE_DIARIO_POR_DEFECTO = 40;
const CONCURRENCIA_POR_DEFECTO = 3;
const TEMPERATURA = 0.2;
const MAX_TOKENS = 700;
const TIMEOUT_MS = 20_000;
const MAX_REINTENTOS = 1;
const MAX_TURNOS = 6;
const MAX_TEXTO_DE_TURNO = 1200;

/** Dias que se conserva el texto de las consultas antes de borrarlo. */
export const DIAS_DE_RETENCION = 30;

/** Mensaje que ve el usuario por cada motivo de caida a la guia. */
const MENSAJE_POR_MOTIVO: Record<MotivoDeGuia, string> = {
  sin_ia:
    'El asistente no esta disponible ahora. Esto puede ayudarte mientras tanto.',
  limite:
    'Alcanzaste el limite de consultas de hoy. Esto puede ayudarte mientras tanto.',
  saturado:
    'El asistente esta ocupado en este momento. Esto puede ayudarte mientras tanto.',
  error:
    'El asistente no pudo responder ahora. Esto puede ayudarte mientras tanto.',
  desviada: RESPUESTA_DE_EXTRACCION,
};

type Actor = { id: string; rol: string };

@Injectable()
export class StaffAssistantService {
  private readonly logger = new Logger(StaffAssistantService.name);
  /**
   * Llamadas del asistente en vuelo en esta replica. Es un tope propio, aparte
   * de la cola del proveedor, para que el personal no le quite huecos al chat
   * de los clientes. Con N replicas el tope real es N veces este valor.
   */
  private enVuelo = 0;

  constructor(
    private readonly config: ConfigService,
    private readonly dataSource: DataSource,
    private readonly ai: AiProviderService,
    @InjectRepository(ConsultaAsistentePersonal)
    private readonly consultas: Repository<ConsultaAsistentePersonal>,
  ) {}

  private numero(clave: string, porDefecto: number): number {
    const n = Number(this.config.get<string | number>(clave));
    return Number.isFinite(n) && n > 0 ? n : porDefecto;
  }

  private get habilitado(): boolean {
    const v = this.config.get<string | boolean>('STAFF_ASSISTANT_ENABLED');
    return !(v === false || String(v).toLowerCase() === 'false');
  }

  private get modelo(): string {
    return (
      this.config.get<string>('STAFF_ASSISTANT_MODEL') ||
      MODELO_SIN_RAZONAMIENTO
    );
  }

  private enlace(id: string): PantallaEnlace | null {
    const p = pantallaPorId(id);
    return p ? { id: p.id, ruta: p.ruta, titulo: p.titulo } : null;
  }

  private enlaces(ids: readonly string[]): PantallaEnlace[] {
    return ids
      .map((id) => this.enlace(id))
      .filter((p): p is PantallaEnlace => p !== null);
  }

  private aSeccion(s: Seccion): SeccionDeGuia {
    return {
      id: s.id,
      titulo: s.titulo,
      texto: s.texto,
      pantallas: this.enlaces(s.pantallas),
    };
  }

  /** Guia estatica del rol: no usa IA ni base de datos. */
  guia(rol: RolConGuia): GuiaDelRol {
    const asistente = (ROLES_CON_ASISTENTE as readonly string[]).includes(rol);
    return {
      rol,
      version: VERSION_DEL_CONOCIMIENTO,
      asistenteDisponible: asistente && this.habilitado,
      secciones: seccionesDelRol(rol).map((s) => this.aSeccion(s)),
      pantallas: pantallasDelRol(rol).map((p) => ({
        id: p.id,
        ruta: p.ruta,
        titulo: p.titulo,
      })),
      sugerencias: asistente
        ? [...SUGERENCIAS_POR_ROL[rol as RolConAsistente]]
        : [],
    };
  }

  /**
   * Cupo diario por usuario con un solo upsert: comprueba y suma en la misma
   * sentencia, asi que dos consultas simultaneas no pasan del limite. El dia se
   * corta en la zona del negocio.
   */
  async reservarCupo(usuarioId: string, limite: number): Promise<boolean> {
    const filas: unknown[] = await this.dataSource.query(
      `INSERT INTO public.uso_asistente_personal AS u (usuario_id, dia, consultas)
       VALUES ($1, (now() AT TIME ZONE $3)::date, 1)
       ON CONFLICT (usuario_id, dia)
       DO UPDATE SET consultas = u.consultas + 1
          WHERE u.consultas < $2::int
       RETURNING u.consultas`,
      [usuarioId, limite, APP_TIME_ZONE],
    );
    return filas.length > 0;
  }

  /** Devuelve el cupo cuando el proveedor fallo: no cuenta lo que no respondio. */
  private async devolverCupo(usuarioId: string): Promise<void> {
    await this.dataSource.query(
      `UPDATE public.uso_asistente_personal
          SET consultas = GREATEST(consultas - 1, 0)
        WHERE usuario_id = $1 AND dia = (now() AT TIME ZONE $2)::date`,
      [usuarioId, APP_TIME_ZONE],
    );
  }

  private historial(
    turnos: PreguntarDto['historial'],
  ): { role: 'user' | 'assistant'; content: string }[] {
    return (turnos ?? [])
      .slice(-MAX_TURNOS)
      .map((t) => ({
        role: t.rol === 'usuario' ? ('user' as const) : ('assistant' as const),
        content: sanearPregunta(t.texto, MAX_TEXTO_DE_TURNO),
      }))
      .filter((t) => t.content.length > 0);
  }

  private async registrar(
    actor: Actor,
    datos: {
      pantalla?: string | null;
      pregunta: string;
      respuesta: string | null;
      pantallas: string[];
      resultado: ResultadoDeConsulta;
      latenciaMs: number | null;
      tokensEntrada?: number | null;
      tokensSalida?: number | null;
    },
  ): Promise<string | null> {
    try {
      const fila = await this.consultas.save(
        this.consultas.create({
          usuarioId: actor.id,
          rol: actor.rol,
          pantalla: datos.pantalla ?? null,
          pregunta: datos.pregunta,
          respuesta: datos.respuesta?.slice(0, 2000) ?? null,
          pantallasSugeridas: datos.pantallas,
          resultado: datos.resultado,
          latenciaMs: datos.latenciaMs,
          tokensEntrada: datos.tokensEntrada ?? null,
          tokensSalida: datos.tokensSalida ?? null,
          versionConocimiento: VERSION_DEL_CONOCIMIENTO,
          versionPrompt: VERSION_PROMPT_ASISTENTE_PERSONAL,
        }),
      );
      return fila.id;
    } catch (err) {
      // El registro nunca debe tumbar la respuesta que ya se tiene.
      this.logger.warn(`No se pudo registrar la consulta: ${String(err)}`);
      return null;
    }
  }

  private async comoGuia(
    actor: Actor,
    pregunta: string,
    pantalla: string | undefined,
    motivo: MotivoDeGuia,
    inicio: number,
  ): Promise<RespuestaDelAsistente> {
    const rol = actor.rol as RolConAsistente;
    const secciones =
      motivo === 'desviada' ? [] : buscarEnLaGuia(rol, pregunta, 3);
    const resultado: ResultadoDeConsulta =
      motivo === 'desviada' ? 'desviada' : motivo;
    const respuesta = MENSAJE_POR_MOTIVO[motivo];
    const consultaId = await this.registrar(actor, {
      pantalla: pantalla ?? null,
      pregunta,
      respuesta,
      pantallas: [],
      resultado,
      latenciaMs: Date.now() - inicio,
    });
    return {
      modo: 'guia',
      consultaId,
      respuesta,
      pantallas: [],
      secciones: secciones.map((s) => this.aSeccion(s)),
      motivo,
    };
  }

  async preguntar(
    actor: Actor,
    dto: PreguntarDto,
  ): Promise<RespuestaDelAsistente> {
    if (!(ROLES_CON_ASISTENTE as readonly string[]).includes(actor.rol)) {
      // El controller ya lo corta; esto protege a quien llame al servicio directo.
      throw new ForbiddenException('Este rol no tiene asistente.');
    }
    const rol = actor.rol as RolConAsistente;
    const inicio = Date.now();
    const pregunta = sanearPregunta(dto.pregunta);

    if (detectarExtraccion(pregunta)) {
      return this.comoGuia(actor, pregunta, dto.pantalla, 'desviada', inicio);
    }
    if (!this.habilitado || !this.ai.estaConfigurada()) {
      return this.comoGuia(actor, pregunta, dto.pantalla, 'sin_ia', inicio);
    }

    // Primero el hueco y luego el cupo: si no hay hueco no se gasta cupo.
    if (
      this.enVuelo >=
      this.numero('STAFF_ASSISTANT_MAX_CONCURRENT', CONCURRENCIA_POR_DEFECTO)
    ) {
      return this.comoGuia(actor, pregunta, dto.pantalla, 'saturado', inicio);
    }
    this.enVuelo += 1;
    let cupoReservado = false;
    try {
      const limite = this.numero(
        'STAFF_ASSISTANT_DAILY_LIMIT',
        LIMITE_DIARIO_POR_DEFECTO,
      );
      if (!(await this.reservarCupo(actor.id, limite))) {
        return await this.comoGuia(
          actor,
          pregunta,
          dto.pantalla,
          'limite',
          inicio,
        );
      }
      cupoReservado = true;

      const prompt = getAsistentePersonalPrompt(
        rol,
        textoDelConocimiento(rol),
        dto.pantalla,
      );
      const mensajes = [
        ...this.historial(dto.historial),
        { role: 'user' as const, content: pregunta },
      ];

      const completado = await this.ai.generateChatCompletion(
        prompt,
        mensajes,
        {
          modelo: this.modelo,
          temperatura: TEMPERATURA,
          maxTokens: MAX_TOKENS,
          timeoutMs: TIMEOUT_MS,
          maxReintentos: MAX_REINTENTOS,
          formatoJson: true,
        },
      );
      const salida = procesarSalida(completado.contenido, rol);
      if (!salida) throw new Error('La respuesta del asistente quedo vacia.');

      const respuesta = salida.respuesta;
      const consultaId = await this.registrar(actor, {
        pantalla: dto.pantalla ?? null,
        pregunta,
        respuesta,
        pantallas: salida.pantallas,
        resultado: 'respondida',
        latenciaMs: Date.now() - inicio,
        tokensEntrada: completado.uso.tokensEntrada,
        tokensSalida: completado.uso.tokensSalida,
      });
      return {
        modo: 'ia',
        consultaId,
        respuesta,
        pantallas: this.enlaces(salida.pantallas),
        secciones: [],
      };
    } catch (err) {
      this.logger.warn(`El asistente cayo a la guia: ${String(err)}`);
      if (cupoReservado) {
        await this.devolverCupo(actor.id).catch(() => undefined);
      }
      return this.comoGuia(actor, pregunta, dto.pantalla, 'error', inicio);
    } finally {
      this.enVuelo -= 1;
    }
  }

  /** El usuario marca si la respuesta le sirvio; solo puede valorar las suyas. */
  async valorar(actor: Actor, id: string, util: boolean): Promise<void> {
    const r = await this.consultas.update(
      { id, usuarioId: actor.id },
      { util },
    );
    if (!r.affected) throw new NotFoundException('Consulta no encontrada.');
  }

  /** Consultas recientes, con el texto enmascarado. Solo para el admin. */
  async listar(limite = 50): Promise<ConsultaAsistentePersonal[]> {
    return this.consultas.find({
      order: { createdAt: 'DESC' },
      take: Math.min(Math.max(limite, 1), 200),
    });
  }

  /** Borra el texto y deja los metadatos: las metricas sobreviven a la purga. */
  async purgarTextoVencido(): Promise<number> {
    const r: unknown = await this.dataSource.query(
      `UPDATE public.consultas_asistente_personal
          SET pregunta = NULL, respuesta = NULL
        WHERE created_at < now() - ($1 || ' days')::interval
          AND (pregunta IS NOT NULL OR respuesta IS NOT NULL)
        RETURNING id`,
      [String(DIAS_DE_RETENCION)],
    );
    // Un UPDATE ... RETURNING lanzado con `dataSource.query` devuelve
    // [filas, cantidad], no la lista de filas.
    const filas =
      Array.isArray(r) &&
      r.length === 2 &&
      Array.isArray(r[0]) &&
      typeof r[1] === 'number'
        ? (r[0] as unknown[])
        : (r as unknown[]);
    return filas.length;
  }
}
