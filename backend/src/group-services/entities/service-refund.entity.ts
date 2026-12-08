import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
} from 'typeorm';
import { ColumnNumericTransformer } from '../../common/transformers/column-numeric.transformer';
import { Servicios } from '../../services/entities/service.entity';

export type EstadoDeReembolso = 'pendiente' | 'pagado' | 'descartado';

/**
 * Dinero que se le debe devolver al cliente de un servicio. Lo crea una
 * cancelacion con dinero cobrado o una reduccion de un grupo ya pagado, y el
 * administrador lo resuelve como pagado o descartado.
 */
@Entity('reembolsos_de_servicio')
@Index('idx_reembolsos_servicio_service', ['serviceId'])
export class ServiceRefund {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column('uuid', { name: 'service_id' })
  serviceId: string;

  @Column('numeric', {
    precision: 12,
    scale: 2,
    transformer: new ColumnNumericTransformer(),
  })
  monto: number;

  @Column('varchar', { length: 20, default: 'pendiente' })
  estado: EstadoDeReembolso;

  @Column('varchar', { length: 300 })
  motivo: string;

  @Column('uuid', { name: 'creado_por', nullable: true })
  creadoPor: string | null;

  @Column('uuid', { name: 'resuelto_por', nullable: true })
  resueltoPor: string | null;

  @Column('timestamp with time zone', { name: 'resuelto_at', nullable: true })
  resueltoAt: Date | null;

  @Column('varchar', { name: 'nota_resolucion', length: 300, nullable: true })
  notaResolucion: string | null;

  @CreateDateColumn({ name: 'created_at', type: 'timestamp with time zone' })
  createdAt: Date;

  @ManyToOne(() => Servicios, { onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'service_id' })
  service: Servicios;
}
