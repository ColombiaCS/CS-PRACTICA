import { Column, Entity, Index, PrimaryGeneratedColumn } from 'typeorm';

/**
 * Un cambio en un comprobante de transferencia: quien lo marco, de que estado a
 * cual y con que nota. Es el rastro que permite encontrar en que paso no
 * cuadro el dinero.
 */
@Index('idx_receipt_events_receipt', ['receiptId', 'createdAt'])
@Index('idx_receipt_events_estado', ['estadoNuevo', 'createdAt'])
@Entity('payment_receipt_events')
export class PaymentReceiptEvent {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'receipt_id' })
  receiptId: string;

  @Column('uuid', { name: 'servicio_id', nullable: true })
  servicioId: string | null;

  @Column('varchar', { name: 'estado_anterior', length: 50, nullable: true })
  estadoAnterior: string | null;

  @Column('varchar', { name: 'estado_nuevo', length: 50 })
  estadoNuevo: string;

  @Column('varchar', { name: 'nota', length: 300, nullable: true })
  nota: string | null;

  @Column('uuid', { name: 'usuario_id', nullable: true })
  usuarioId: string | null;

  @Column('timestamp with time zone', {
    name: 'created_at',
    default: () => 'now()',
  })
  createdAt: Date;
}
