import { Column, Entity, JoinColumn, ManyToOne } from 'typeorm';
import { Usuarios } from '../../users/entities/user.entity';
import { ModoDeAcceso } from '../acceso-del-cliente.constants';

/** Singleton (id = 1), igual que `transport_settings`. */
@Entity('ajustes_de_acceso_cliente')
export class AjustesDeAccesoCliente {
  @Column('smallint', { primary: true, default: 1 })
  id: number;

  @Column('varchar', { name: 'modo', length: 20, default: 'abierto' })
  modo: ModoDeAcceso;

  @Column('boolean', { name: 'lista_de_espera_abierta', default: true })
  listaDeEsperaAbierta: boolean;

  @Column('uuid', { name: 'updated_by_user_id', nullable: true })
  updatedByUserId: string | null;

  @Column('timestamptz', { name: 'updated_at', default: () => 'now()' })
  updatedAt: Date;

  @ManyToOne(() => Usuarios, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'updated_by_user_id' })
  updatedBy: Usuarios | null;
}
