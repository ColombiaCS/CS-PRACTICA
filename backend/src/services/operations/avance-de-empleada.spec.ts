import { ConflictException } from '@nestjs/common';
import { resolverAvanceDeEmpleada } from './avance-de-empleada';
import type { ServiceOperationState } from './service-operation-state';

type Caso = [
  descripcion: string,
  estado: ServiceOperationState,
  tramo: 'ida' | 'regreso',
  avance: 'en_route' | 'arrived',
  esperado: 'avanzar' | 'ya-registrado' | 'error',
];

const CASOS: Caso[] = [
  [
    'sale de ida con el transporte asignado',
    'transporte_ida_asignado',
    'ida',
    'en_route',
    'avanzar',
  ],
  [
    'sale de regreso con el transporte asignado',
    'transporte_regreso_asignado',
    'regreso',
    'en_route',
    'avanzar',
  ],
  [
    'segundo toque de voy en camino, de ida',
    'empleada_en_camino',
    'ida',
    'en_route',
    'ya-registrado',
  ],
  [
    'segundo toque de voy de regreso',
    'empleada_de_regreso',
    'regreso',
    'en_route',
    'ya-registrado',
  ],
  [
    'sale sin transporte asignado',
    'esperando_transporte_ida',
    'ida',
    'en_route',
    'error',
  ],
  [
    'sale de regreso sin transporte',
    'preparando_regreso',
    'regreso',
    'en_route',
    'error',
  ],
  ['sale con el servicio ya en curso', 'en_curso', 'ida', 'en_route', 'error'],
  [
    'llega de ida estando en camino',
    'empleada_en_camino',
    'ida',
    'arrived',
    'avanzar',
  ],
  [
    'llega de regreso estando de regreso',
    'empleada_de_regreso',
    'regreso',
    'arrived',
    'avanzar',
  ],
  [
    'segundo toque de llegue, de ida',
    'empleada_llego',
    'ida',
    'arrived',
    'ya-registrado',
  ],
  [
    'segundo toque de llegue, de regreso',
    'finalizado',
    'regreso',
    'arrived',
    'ya-registrado',
  ],
  [
    'llega sin haber salido',
    'transporte_ida_asignado',
    'ida',
    'arrived',
    'error',
  ],
  [
    'llega de regreso sin haber salido',
    'transporte_regreso_asignado',
    'regreso',
    'arrived',
    'error',
  ],
];

describe('resolverAvanceDeEmpleada', () => {
  it.each(CASOS)('%s', (_descripcion, estado, tramo, avance, esperado) => {
    const llamar = () =>
      resolverAvanceDeEmpleada({
        estado,
        tieneEstadoOperativo: true,
        tramo,
        avance,
      });
    if (esperado === 'error') {
      expect(llamar).toThrow(ConflictException);
    } else {
      expect(llamar()).toBe(esperado);
    }
  });

  it('un servicio anterior a los estados operativos no se mueve ni da error', () => {
    for (const avance of ['en_route', 'arrived'] as const) {
      expect(
        resolverAvanceDeEmpleada({
          estado: 'esperando_transporte_ida',
          tieneEstadoOperativo: false,
          tramo: 'ida',
          avance,
        }),
      ).toBe('ya-registrado');
    }
  });

  it('el mensaje del error esta en español y dice que falta', () => {
    expect(() =>
      resolverAvanceDeEmpleada({
        estado: 'esperando_transporte_ida',
        tieneEstadoOperativo: true,
        tramo: 'ida',
        avance: 'en_route',
      }),
    ).toThrow('El transporte debe estar asignado antes de iniciar el trayecto');
    expect(() =>
      resolverAvanceDeEmpleada({
        estado: 'transporte_ida_asignado',
        tieneEstadoOperativo: true,
        tramo: 'ida',
        avance: 'arrived',
      }),
    ).toThrow('El trayecto debe estar en camino antes de registrar la llegada');
  });
});
