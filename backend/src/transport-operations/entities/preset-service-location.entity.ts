import { Column, Entity, Index } from 'typeorm';
import { ColumnNumericTransformer } from '../../common/transformers/column-numeric.transformer';

@Index('idx_preset_service_locations_active_order', ['active', 'sortOrder'])
@Index('idx_preset_service_locations_vetoed', ['vetoed'], {
  where: '"vetoed" = true',
})
@Entity('preset_service_locations')
export class PresetServiceLocation {
  @Column('uuid', { primary: true, default: () => 'gen_random_uuid()' })
  id: string;
  @Column('varchar', { length: 80 }) name: string;
  @Column('varchar', { length: 240 }) address: string;
  @Column('numeric', {
    precision: 10,
    scale: 7,
    transformer: new ColumnNumericTransformer(),
  })
  latitude: number;
  @Column('numeric', {
    precision: 10,
    scale: 7,
    transformer: new ColumnNumericTransformer(),
  })
  longitude: number;
  @Column('boolean', { default: true }) active: boolean;
  /** Cargo al cliente por ir a este lugar; 0 es sin cargo. */
  @Column('numeric', {
    name: 'transport_charge',
    precision: 12,
    scale: 2,
    default: 0,
    transformer: new ColumnNumericTransformer(),
  })
  transportCharge: number;
  /**
   * Hasta donde, en metros, un pin del cliente se cobra como si fuera a este
   * lugar. 0 apaga el cobro por cercania de este lugar.
   */
  @Column('integer', { name: 'radius_m', default: 200 }) radiusM: number;
  /** Un lugar vetado no recibe servicios aunque siga activo. */
  @Column('boolean', { default: false }) vetoed: boolean;
  @Column('varchar', { name: 'vetoed_reason', length: 240, nullable: true })
  vetoedReason: string | null;
  @Column('timestamptz', { name: 'vetoed_at', nullable: true })
  vetoedAt: Date | null;
  @Column('integer', { name: 'sort_order', default: 0 }) sortOrder: number;
  @Column('timestamptz', { name: 'created_at', default: () => 'now()' })
  createdAt: Date;
  @Column('timestamptz', { name: 'updated_at', default: () => 'now()' })
  updatedAt: Date;
}
