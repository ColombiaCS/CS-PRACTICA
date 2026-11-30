import { Column, Entity, Index, JoinColumn, ManyToOne } from 'typeorm';
import { Clientes } from '../../clients/entities/client.entity';

/**
 * Codigo de verificacion del telefono. En la base solo vive la huella del
 * codigo, y los intentos fallidos se cuentan para cortar el adivinado: un
 * codigo de seis digitos solo aguanta unos pocos intentos.
 */
@Index('idx_verificaciones_telefono_cliente', ['clienteId', 'createdAt'])
@Entity('verificaciones_telefono', { schema: 'public' })
export class VerificacionTelefono {
  @Column('uuid', {
    primary: true,
    name: 'id',
    default: () => 'gen_random_uuid()',
  })
  id: string;

  @Column('uuid', { name: 'cliente_id' })
  clienteId: string;

  @ManyToOne(() => Clientes, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'cliente_id' })
  cliente: Clientes;

  @Column('character varying', { name: 'telefono', length: 20 })
  telefono: string;

  @Column('char', { name: 'codigo_hash', length: 64 })
  codigoHash: string;

  @Column('timestamp with time zone', { name: 'expira_at' })
  expiraAt: Date;

  @Column('smallint', { name: 'intentos', default: 0 })
  intentos: number;

  @Column('timestamp with time zone', { name: 'usado_at', nullable: true })
  usadoAt: Date | null;

  @Column('timestamp with time zone', {
    name: 'created_at',
    default: () => 'now()',
  })
  createdAt: Date;
}
