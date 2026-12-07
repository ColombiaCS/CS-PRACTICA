import { Column, Entity, Index } from 'typeorm';
import { ColumnNumericTransformer } from '../../common/transformers/column-numeric.transformer';

/**
 * Ajuste manual al pago de un chofer: importe con signo (positivo a su favor)
 * y motivo. Mientras `driverSettlementId` esta vacio sigue por aplicar al
 * proximo corte; al pagarlo se engancha a el, y deshacer el corte lo libera.
 */
@Index('idx_driver_adjustments_settlement', ['driverSettlementId'])
@Entity('driver_adjustments')
export class DriverAdjustment {
  @Column('uuid', { primary: true, default: () => 'gen_random_uuid()' })
  id: string;

  @Column('uuid', { name: 'driver_id' })
  driverId: string;

  @Column('numeric', {
    precision: 12,
    scale: 2,
    transformer: new ColumnNumericTransformer(),
  })
  amount: number;

  @Column('text')
  reason: string;

  @Column('timestamptz', { name: 'occurred_at', default: () => 'now()' })
  occurredAt: Date;

  @Column('uuid', { name: 'driver_settlement_id', nullable: true })
  driverSettlementId: string | null;

  /** Multa que este ajuste devuelve, para no devolverla dos veces. */
  @Column('uuid', { name: 'sanction_id', nullable: true })
  sanctionId: string | null;

  @Column('uuid', { name: 'created_by_user_id' })
  createdByUserId: string;

  @Column('timestamptz', { name: 'created_at', default: () => 'now()' })
  createdAt: Date;
}
