import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  AfterLoad,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  OneToMany,
} from 'typeorm';
import { Choferes } from '../../drivers/entities/driver.entity';
import { Servicios } from '../../services/entities/service.entity';
import { ColumnNumericTransformer } from '../../common/transformers/column-numeric.transformer';
import { TripPassenger } from '../../group-services/entities/trip-passenger.entity';
import { repartoAgotado } from '../reparto.constants';

@Index('idx_viajes_chofer', ['choferId'], {})
@Index('idx_viajes_estado', ['estado'], {})
@Index('viajes_pkey', ['id'], { unique: true })
@Index(
  'idx_viajes_servicio_tipo_unidad_key',
  ['servicioId', 'tipo', 'unitNumber'],
  { unique: true },
)
@Index('idx_viajes_servicio', ['servicioId'], {})
@Entity('viajes', { schema: 'public' })
export class Viajes {
  @Column('uuid', {
    primary: true,
    name: 'id',
    default: () => 'gen_random_uuid()',
  })
  @ApiProperty({
    description: 'Id',
    example: '00000000-0000-4000-8000-000000000000',
  })
  id: string;

  @Column('uuid', { name: 'servicio_id' })
  @ApiProperty({
    description: 'Servicio Id',
    example: '00000000-0000-4000-8000-000000000000',
  })
  servicioId: string;

  @Column('uuid', { name: 'chofer_id', nullable: true })
  @ApiPropertyOptional({
    description: 'Chofer Id',
    example: '00000000-0000-4000-8000-000000000000',
  })
  choferId: string | null;

  /**
   * Cuando vence la oferta enviada al chofer. Se persiste para que el barrido
   * de mantenimiento pueda expirarla aunque el proceso que la creo se haya
   * reiniciado; el setTimeout en memoria solo es la via rapida.
   */
  @Column('timestamp with time zone', {
    name: 'oferta_expira_en',
    nullable: true,
  })
  @ApiPropertyOptional({
    description: 'Vencimiento de la oferta enviada al chofer',
    type: String,
    format: 'date-time',
    example: '2026-07-09T12:00:00.000Z',
  })
  ofertaExpiraEn: Date | null;

  /**
   * Veces que el reparto busco chofer y no encontro a nadie. El barrido
   * reintenta con un tope (`REPARTO_MAX_INTENTOS`); al llegar a el avisa al
   * jefe. Vuelve a cero cuando por fin se le ofrece a un chofer.
   */
  @Column('smallint', { name: 'reparto_reintentos', default: 0 })
  repartoReintentos: number;

  /** Ultimo intento sin chofer; el barrido espera un intervalo desde aqui. */
  @Column('timestamp with time zone', {
    name: 'reparto_ultimo_intento_at',
    nullable: true,
  })
  repartoUltimoIntentoAt: Date | null;

  /**
   * El jefe o el admin detuvieron la busqueda de chofer. Mientras no sea nulo,
   * ni el reparto ni los barridos tocan el viaje: sigue `notificado` y sin
   * chofer a la espera de que alguien lo reanude, lo pase a Uber o lo asigne.
   */
  @Column('timestamp with time zone', {
    name: 'reparto_detenido_at',
    nullable: true,
  })
  @ApiPropertyOptional({
    description: 'Cuando se detuvo la busqueda de chofer',
    type: String,
    format: 'date-time',
  })
  repartoDetenidoAt: Date | null;

  @Column('uuid', { name: 'reparto_detenido_por', nullable: true })
  repartoDetenidoPor: string | null;

  /** Copia del nombre de quien detuvo la busqueda, para mostrarlo sin joins. */
  @Column('varchar', {
    name: 'reparto_detenido_por_nombre',
    length: 120,
    nullable: true,
  })
  @ApiPropertyOptional({ description: 'Quien detuvo la busqueda de chofer' })
  repartoDetenidoPorNombre: string | null;

  @Column('varchar', {
    name: 'reparto_detenido_motivo',
    length: 200,
    nullable: true,
  })
  @ApiPropertyOptional({ description: 'Motivo opcional de la detencion' })
  repartoDetenidoMotivo: string | null;

  @Column('enum', { name: 'tipo', enum: ['ida', 'regreso'] })
  @ApiProperty({
    description: 'Tipo',
    enum: ['ida', 'regreso'],
    example: 'ida',
  })
  tipo: 'ida' | 'regreso';

  @Column('smallint', { name: 'unit_number', default: 1 })
  @ApiProperty({
    description: 'Número de unidad dentro del sentido',
    example: 1,
  })
  unitNumber: number;

  @Column('enum', {
    name: 'zona',
    enum: ['montecarlo', 'majestic', 'domicilio'],
  })
  @ApiProperty({
    description: 'Zona',
    enum: ['montecarlo', 'majestic', 'domicilio'],
    example: 'montecarlo',
  })
  zona: 'montecarlo' | 'majestic' | 'domicilio';

  @Column('numeric', {
    name: 'tarifa',
    precision: 10,
    scale: 2,
    transformer: new ColumnNumericTransformer(),
  })
  @ApiProperty({ description: 'Tarifa', example: 1200.0 })
  tarifa: number;

  @Column('enum', {
    name: 'estado',
    enum: [
      'notificado',
      'aceptado',
      'en_camino',
      'llegado',
      'en_curso',
      'finalizado',
      'rechazado',
      'cancelado',
    ],
    default: 'notificado',
  })
  @ApiProperty({
    description: 'Estado',
    enum: [
      'notificado',
      'aceptado',
      'en_camino',
      'llegado',
      'en_curso',
      'finalizado',
      'rechazado',
      'cancelado',
    ],
    example: 'notificado',
  })
  estado:
    | 'notificado'
    | 'aceptado'
    | 'en_camino'
    | 'llegado'
    | 'en_curso'
    | 'finalizado'
    | 'rechazado'
    | 'cancelado';

  /*
   * Las correcciones a mano sobre un viaje: de que chofer venia si se reasigno,
   * y quien toco su estado. Los estados de un viaje solo avanzan, asi que sin
   * esto un toque equivocado --marcar "ya recogi" antes de tiempo-- no tenia
   * arreglo por ningun sitio.
   */
  @Column('uuid', { name: 'chofer_anterior_id', nullable: true })
  @ApiPropertyOptional({
    description: 'Chofer que tenía el viaje antes de reasignarlo',
  })
  choferAnteriorId: string | null;

  @Column('uuid', { name: 'corregido_por_user_id', nullable: true })
  @ApiPropertyOptional({ description: 'Quién corrigió el viaje a mano' })
  corregidoPorUserId: string | null;

  @Column('timestamp with time zone', { name: 'corregido_at', nullable: true })
  @ApiPropertyOptional({
    description: 'Momento de la corrección manual',
    type: String,
    format: 'date-time',
  })
  corregidoAt: Date | null;

  @Column('text', { name: 'motivo_correccion', nullable: true })
  @ApiPropertyOptional({ description: 'Por qué hubo que corregirlo a mano' })
  motivoCorreccion: string | null;

  @Column('character varying', {
    name: 'proveedor_transporte',
    length: 50,
    default: () => "'interno'",
  })
  @ApiProperty({
    description: 'Proveedor de transporte del viaje (interno o uber)',
    example: 'interno',
  })
  proveedorTransporte: string;

  @Column('varchar', {
    name: 'external_platform',
    length: 50,
    nullable: true,
  })
  @ApiPropertyOptional({ description: 'Plataforma externa (Uber, DiDi, otra)' })
  externalPlatform: string | null;

  @Column('text', { name: 'external_shared_link', nullable: true })
  @ApiPropertyOptional({ description: 'Enlace compartido del viaje externo' })
  externalSharedLink: string | null;

  @Column('text', { name: 'uber_screenshot_url', nullable: true })
  @ApiPropertyOptional({ description: 'URL permanente de la captura de Uber' })
  uberScreenshotUrl: string | null;

  @Column('timestamp with time zone', {
    name: 'uber_screenshot_uploaded_at',
    nullable: true,
  })
  @ApiPropertyOptional({ description: 'Fecha de almacenamiento en R2' })
  uberScreenshotUploadedAt: Date | null;

  @Column('numeric', {
    name: 'driver_payout',
    precision: 10,
    scale: 2,
    default: 0,
    transformer: new ColumnNumericTransformer(),
  })
  driverPayout: number;

  @Column('timestamp with time zone', {
    name: 'fare_confirmed_at',
    nullable: true,
  })
  fareConfirmedAt: Date | null;

  @Column('uuid', { name: 'fare_confirmed_by_user_id', nullable: true })
  fareConfirmedByUserId: string | null;

  @Column('boolean', { name: 'fare_confirmation_override', default: false })
  fareConfirmationOverride: boolean;

  /**
   * El viaje se cancelo cuando ya estaba despachado, asi que pudo costar
   * dinero de verdad. Mientras siga en `true` sin `fareConfirmedAt`, la oficina
   * debe cerrar el costo: confirmar la tarifa real o declarar que no salio.
   */
  @Column('boolean', { name: 'cancelado_con_costo', default: false })
  @ApiProperty({
    description:
      'El viaje se cancelo ya despachado y su costo sigue pendiente de cerrar',
    example: false,
  })
  canceladoConCosto: boolean;

  /**
   * Al cerrar el costo de un viaje cancelado, la oficina decide si ese monto se
   * le cobra al cliente o lo absorbe la casa. No hay regla fija: depende de si
   * la cancelacion fue culpa suya y de que tan tarde aviso.
   */
  @Column('boolean', { name: 'costo_cobrado_al_cliente', default: false })
  @ApiProperty({
    description: 'El costo del viaje cancelado se le cobra al cliente',
    example: false,
  })
  costoCobradoAlCliente: boolean;

  @Column('uuid', { name: 'driver_settlement_id', nullable: true })
  driverSettlementId: string | null;

  @Column('timestamp with time zone', {
    name: 'hora_notificacion',
    default: () => 'now()',
  })
  @ApiProperty({
    description: 'Hora Notificacion',
    type: String,
    format: 'date-time',
    example: '2026-07-09T12:00:00.000Z',
  })
  horaNotificacion: Date;

  @Column('timestamp with time zone', {
    name: 'hora_aceptacion',
    nullable: true,
  })
  @ApiPropertyOptional({
    description: 'Hora Aceptacion',
    type: String,
    format: 'date-time',
    example: '2026-07-09T12:00:00.000Z',
  })
  horaAceptacion: Date | null;

  @Column('timestamp with time zone', {
    name: 'hora_inicio_viaje',
    nullable: true,
  })
  @ApiPropertyOptional({
    description: 'Hora Inicio Viaje',
    type: String,
    format: 'date-time',
    example: '2026-07-09T12:00:00.000Z',
  })
  horaInicioViaje: Date | null;

  @Column('timestamp with time zone', {
    name: 'hora_fin_viaje',
    nullable: true,
  })
  @ApiPropertyOptional({
    description: 'Hora Fin Viaje',
    type: String,
    format: 'date-time',
    example: '2026-07-09T12:00:00.000Z',
  })
  horaFinViaje: Date | null;

  @Column('jsonb', {
    name: 'choferes_notificados',
    default: () => "'[]'::jsonb",
  })
  @ApiProperty({
    description: 'Choferes Notificados',
    type: [String],
    example: [],
  })
  choferesNotificados: string[];

  @ManyToOne(() => Choferes, (choferes) => choferes.viajes, {
    onDelete: 'RESTRICT',
    nullable: true,
  })
  @JoinColumn([{ name: 'chofer_id', referencedColumnName: 'id' }])
  @ApiPropertyOptional({ description: 'Chofer', type: () => Choferes })
  chofer: Choferes | null;

  @ManyToOne(() => Servicios, (servicios) => servicios.viajes, {
    onDelete: 'CASCADE',
  })
  @JoinColumn([{ name: 'servicio_id', referencedColumnName: 'id' }])
  @ApiProperty({ description: 'Servicio', type: () => Servicios })
  servicio: Servicios;

  @OneToMany(() => TripPassenger, (passenger) => passenger.trip)
  passengers: TripPassenger[];

  /**
   * Derivado de `reparto_reintentos`, sin columna: el reparto agoto sus
   * intentos y nadie tomara el viaje, asi que el panel del jefe debe pedirle
   * que lo resuelva en vez de seguir diciendo que se esta buscando chofer.
   * Solo se calcula al cargar la fila; un viaje recien guardado no lo trae.
   */
  @ApiPropertyOptional({
    description: 'El reparto agoto sus intentos y el viaje sigue sin chofer',
    type: Boolean,
  })
  sinChoferDisponible?: boolean;

  @AfterLoad()
  calcularSinChoferDisponible(): void {
    this.sinChoferDisponible = repartoAgotado(this);
  }
}
