import { Column, Entity, JoinColumn, ManyToOne } from 'typeorm';
import { Clientes } from '../../clients/entities/client.entity';
import { Usuarios } from '../../users/entities/user.entity';
import {
  ESTADOS_DE_ACCESO,
  EstadoDeAcceso,
} from '../acceso-del-cliente.constants';

/** Bitacora de solo insercion: nunca se actualiza ni se borra una fila. */
@Entity('accesos_de_cliente')
export class AccesoDeCliente {
  @Column('uuid', { primary: true, default: () => 'gen_random_uuid()' })
  id: string;

  @Column('uuid', { name: 'cliente_id' })
  clienteId: string;

  @ManyToOne(() => Clientes, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'cliente_id' })
  cliente: Clientes;

  @Column('enum', {
    name: 'estado_anterior',
    enum: ESTADOS_DE_ACCESO,
    enumName: 'acceso_cliente_estado',
    nullable: true,
  })
  estadoAnterior: EstadoDeAcceso | null;

  @Column('enum', {
    name: 'estado_nuevo',
    enum: ESTADOS_DE_ACCESO,
    enumName: 'acceso_cliente_estado',
  })
  estadoNuevo: EstadoDeAcceso;

  @Column('varchar', { name: 'origen', length: 30 })
  origen: string;

  @Column('text', { name: 'motivo' })
  motivo: string;

  /** Nulo cuando lo hizo el sistema (alta por registro abierto). */
  @Column('uuid', { name: 'actor_user_id', nullable: true })
  actorUserId: string | null;

  @ManyToOne(() => Usuarios, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'actor_user_id' })
  actor: Usuarios | null;

  @Column('timestamptz', { name: 'created_at', default: () => 'now()' })
  createdAt: Date;
}
