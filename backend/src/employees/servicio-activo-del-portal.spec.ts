import { elegirServicioActivo } from './servicio-activo-del-portal';

const servicio = (id: string, estado: string) => ({ id, estado });

describe('elegirServicioActivo', () => {
  it('prefiere el servicio en curso aunque haya uno pendiente antes', () => {
    const lista = [
      servicio('pendiente', 'pendiente'),
      servicio('agendado', 'agendado'),
      servicio('en-curso', 'en_curso'),
    ];
    expect(elegirServicioActivo(lista)?.id).toBe('en-curso');
  });

  it('sin ninguno en curso, enseña el primero de la lista', () => {
    const lista = [servicio('a', 'pendiente'), servicio('b', 'agendado')];
    expect(elegirServicioActivo(lista)?.id).toBe('a');
  });

  it('un servicio finalizado con regreso abierto cede ante el que esta en curso', () => {
    const lista = [
      servicio('regreso', 'finalizado'),
      servicio('x', 'en_curso'),
    ];
    expect(elegirServicioActivo(lista)?.id).toBe('x');
  });

  it('sin candidatos no devuelve nada', () => {
    expect(elegirServicioActivo([])).toBeUndefined();
  });
});
