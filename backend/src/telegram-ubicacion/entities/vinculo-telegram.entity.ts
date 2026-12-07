import { Column, Entity, Index } from 'typeorm';

/**
 * El chat de Telegram de una modelo, para recibir su ubicacion en vivo.
 *
 * Las columnas `bigint` llegan como texto desde el driver: el `chat_id` y el id
 * del mensaje se comparan y reenvian como cadena, nunca como numero, para no
 * perder precision ni depender de que quepan en un `number`.
 *
 * No hay nombre, usuario ni telefono de Telegram a proposito: no hacen falta.
 */
@Index('uq_vinculos_telegram_chat_id', ['chatId'], {
  unique: true,
  where: '"chat_id" IS NOT NULL',
})
@Index('uq_vinculos_telegram_codigo_hash', ['codigoHash'], {
  unique: true,
  where: '"codigo_hash" IS NOT NULL',
})
@Entity('vinculos_telegram', { schema: 'public' })
export class VinculoTelegram {
  @Column('uuid', { primary: true, name: 'empleada_id' })
  empleadaId: string;

  @Column('bigint', { name: 'chat_id', nullable: true })
  chatId: string | null;

  /** sha256 del codigo de un solo uso; el codigo en claro nunca se guarda. */
  @Column('character varying', {
    name: 'codigo_hash',
    nullable: true,
    length: 64,
  })
  codigoHash: string | null;

  @Column('timestamp with time zone', {
    name: 'codigo_expira_at',
    nullable: true,
  })
  codigoExpiraAt: Date | null;

  @Column('timestamp with time zone', { name: 'vinculado_at', nullable: true })
  vinculadoAt: Date | null;

  /** Cuando el bot dejo de poder escribirle (lo bloqueo). */
  @Column('timestamp with time zone', { name: 'bloqueado_at', nullable: true })
  bloqueadoAt: Date | null;

  @Column('bigint', { name: 'live_mensaje_id', nullable: true })
  liveMensajeId: string | null;

  @Column('timestamp with time zone', {
    name: 'live_inicio_at',
    nullable: true,
  })
  liveInicioAt: Date | null;

  @Column('integer', { name: 'live_periodo_s', nullable: true })
  livePeriodoS: number | null;

  @Column('timestamp with time zone', { name: 'detenida_at', nullable: true })
  detenidaAt: Date | null;

  /** Reloj del backend en la ultima posicion recibida por este canal. */
  @Column('timestamp with time zone', {
    name: 'ultimo_update_at',
    nullable: true,
  })
  ultimoUpdateAt: Date | null;

  /** Fecha que Telegram puso al ultimo mensaje o edicion aceptado: guarda de orden. */
  @Column('timestamp with time zone', {
    name: 'ultima_marca_telegram',
    nullable: true,
  })
  ultimaMarcaTelegram: Date | null;

  @Column('timestamp with time zone', {
    name: 'ultimo_aviso_at',
    nullable: true,
  })
  ultimoAvisoAt: Date | null;

  @Column('integer', { name: 'avisos_en_episodio', default: () => '0' })
  avisosEnEpisodio: number;

  @Column('timestamp with time zone', {
    name: 'created_at',
    default: () => 'now()',
  })
  createdAt: Date;

  @Column('timestamp with time zone', {
    name: 'updated_at',
    default: () => 'now()',
  })
  updatedAt: Date;
}
