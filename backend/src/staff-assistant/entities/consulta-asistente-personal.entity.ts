import { Column, Entity } from 'typeorm';

export const RESULTADOS_DE_CONSULTA = [
  'respondida',
  'desviada',
  'sin_ia',
  'limite',
  'saturado',
  'error',
] as const;
export type ResultadoDeConsulta = (typeof RESULTADOS_DE_CONSULTA)[number];

/**
 * Registro de cada consulta al asistente. Pregunta y respuesta se guardan ya
 * enmascaradas y se purgan a los 30 dias; solo las lee el admin.
 */
@Entity('consultas_asistente_personal')
export class ConsultaAsistentePersonal {
  @Column('uuid', { primary: true, default: () => 'gen_random_uuid()' })
  id: string;

  @Column('uuid', { name: 'usuario_id' })
  usuarioId: string;

  @Column('varchar', { name: 'rol', length: 20 })
  rol: string;

  @Column('varchar', { name: 'pantalla', length: 60, nullable: true })
  pantalla: string | null;

  @Column('varchar', { name: 'pregunta', length: 500, nullable: true })
  pregunta: string | null;

  @Column('varchar', { name: 'respuesta', length: 2000, nullable: true })
  respuesta: string | null;

  @Column('text', {
    name: 'pantallas_sugeridas',
    array: true,
    default: () => "'{}'",
  })
  pantallasSugeridas: string[];

  @Column('varchar', { name: 'resultado', length: 20 })
  resultado: ResultadoDeConsulta;

  @Column('integer', { name: 'latencia_ms', nullable: true })
  latenciaMs: number | null;

  @Column('integer', { name: 'tokens_entrada', nullable: true })
  tokensEntrada: number | null;

  @Column('integer', { name: 'tokens_salida', nullable: true })
  tokensSalida: number | null;

  @Column('integer', { name: 'version_conocimiento' })
  versionConocimiento: number;

  @Column('integer', { name: 'version_prompt' })
  versionPrompt: number;

  /** Valoracion del usuario; nula si no la dio. */
  @Column('boolean', { name: 'util', nullable: true })
  util: boolean | null;

  @Column('timestamptz', { name: 'created_at', default: () => 'now()' })
  createdAt: Date;
}
