import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

export const ESTADOS_DE_DUPLICADO = [
  'pendiente',
  'aprobado',
  'descartado',
] as const;
export type EstadoDeDuplicado = (typeof ESTADOS_DE_DUPLICADO)[number];

/**
 * Un comprobante cuya clave de rastreo ya sirvio para otro pago.
 *
 * El comprobante nuevo (`receiptId`) queda retenido y el original
 * (`originalReceiptId`) es contra el que se comparo. El cliente nunca se entera:
 * este registro solo lo leen el jefe, el admin y el auditor.
 */
@Index('uq_receipt_duplicate_receipt', ['receiptId'], { unique: true })
@Index('idx_receipt_duplicate_cliente', ['clienteId', 'createdAt'])
@Entity('receipt_duplicate_incidents')
export class ReceiptDuplicateIncident {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'receipt_id' })
  receiptId: string;

  @Column('uuid', { name: 'original_receipt_id', nullable: true })
  originalReceiptId: string | null;

  @Column('uuid', { name: 'cliente_id', nullable: true })
  clienteId: string | null;

  @Column('uuid', { name: 'servicio_id', nullable: true })
  servicioId: string | null;

  @Column('uuid', { name: 'jefe_id', nullable: true })
  jefeId: string | null;

  @Column('uuid', { name: 'jefe_secundario_id', nullable: true })
  jefeSecundarioId: string | null;

  @Column('varchar', { name: 'clave_rastreo', length: 100 })
  claveRastreo: string;

  /** Estado que el comprobante habria tenido sin el duplicado; se restaura al aprobar. */
  @Column('varchar', { name: 'estado_previo', length: 50 })
  estadoPrevio: string;

  @Column('varchar', { length: 20, default: 'pendiente' })
  estado: EstadoDeDuplicado;

  @Column('uuid', { name: 'resuelto_por_user_id', nullable: true })
  resueltoPorUserId: string | null;

  @Column('timestamp with time zone', { name: 'resuelto_at', nullable: true })
  resueltoAt: Date | null;

  @Column('varchar', { name: 'nota_resolucion', length: 500, nullable: true })
  notaResolucion: string | null;

  @Column('timestamp with time zone', {
    name: 'created_at',
    default: () => 'now()',
  })
  createdAt: Date;
}
