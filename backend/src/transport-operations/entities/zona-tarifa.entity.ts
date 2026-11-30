import { Column, Entity, Index } from 'typeorm';
import { ColumnNumericTransformer } from '../../common/transformers/column-numeric.transformer';

/**
 * Zona con precio de traslado: un punto, un radio y lo que se cobra al cliente
 * cuando su pin cae dentro. El chofer cobra la mitad (regla vigente).
 */
@Index('uq_zonas_tarifa_nombre', { synchronize: false })
@Entity('zonas_tarifa')
export class ZonaTarifa {
  @Column('uuid', { primary: true, default: () => 'gen_random_uuid()' })
  id: string;

  @Column('varchar', { length: 80 }) nombre: string;

  @Column('numeric', {
    name: 'centro_lat',
    precision: 10,
    scale: 7,
    transformer: new ColumnNumericTransformer(),
  })
  centroLat: number;

  @Column('numeric', {
    name: 'centro_lng',
    precision: 10,
    scale: 7,
    transformer: new ColumnNumericTransformer(),
  })
  centroLng: number;

  /** Radio en metros alrededor del centro. */
  @Column('integer', { name: 'radio_m' }) radioM: number;

  @Column('numeric', {
    precision: 10,
    scale: 2,
    transformer: new ColumnNumericTransformer(),
  })
  precio: number;

  /** Entre zonas que contienen el punto y empatan en cercania, gana la mayor. */
  @Column('integer', { default: 0 }) prioridad: number;

  @Column('boolean', { default: true }) activa: boolean;

  @Column('timestamptz', { name: 'created_at', default: () => 'now()' })
  createdAt: Date;

  @Column('timestamptz', { name: 'updated_at', default: () => 'now()' })
  updatedAt: Date;
}
