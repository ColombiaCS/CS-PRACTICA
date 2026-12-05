import { describirEvento, traducirDetalle } from './historial-de-la-modelo';

describe('traducirDetalle', () => {
  it('traduce los trozos que son codigos y deja el texto libre', () => {
    expect(
      traducirDetalle('cliente_desistio · llego tarde el cliente · por admin'),
    ).toBe('El cliente desistió · llego tarde el cliente · por administración');
  });

  it('no inventa detalle donde no hay', () => {
    expect(traducirDetalle(null)).toBeNull();
    expect(traducirDetalle('')).toBeNull();
  });
});

describe('describirEvento', () => {
  it('traduce las claves fijas', () => {
    expect(describirEvento('servicio_cancelado')).toEqual({
      categoria: 'servicio',
      titulo: 'Servicio cancelado',
      tono: 'atencion',
    });
  });

  it('traduce las claves con prefijo', () => {
    expect(describirEvento('op:EMPLOYEE_ACCEPTANCE_ESCALATED')).toMatchObject({
      titulo: 'No respondió a tiempo',
      tono: 'grave',
    });
    expect(describirEvento('viaje:finalizado').categoria).toBe('viaje');
    expect(describirEvento('sancion:fine').titulo).toBe('Multada');
    expect(describirEvento('calif:driver_to_employee').categoria).toBe(
      'calificacion',
    );
  });

  it('no pierde un tipo nuevo: sale legible y en la categoria de su prefijo', () => {
    expect(describirEvento('op:SERVICE_SOMETHING_NEW')).toEqual({
      categoria: 'servicio',
      titulo: 'Service something new',
      tono: 'neutro',
    });
    expect(describirEvento('viaje:desconocido')).toMatchObject({
      categoria: 'viaje',
      titulo: 'Desconocido',
    });
    expect(describirEvento('clave_rara').titulo).toBe('Clave rara');
  });
});
