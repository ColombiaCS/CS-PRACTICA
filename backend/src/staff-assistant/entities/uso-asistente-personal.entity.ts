import { Column, Entity, PrimaryColumn } from 'typeorm';

/** Cupo diario por usuario; el dia se corta en la zona horaria del negocio. */
@Entity('uso_asistente_personal')
export class UsoAsistentePersonal {
  @PrimaryColumn('uuid', { name: 'usuario_id' })
  usuarioId: string;

  @PrimaryColumn('date', { name: 'dia' })
  dia: string;

  @Column('integer', { name: 'consultas', default: 0 })
  consultas: number;
}
