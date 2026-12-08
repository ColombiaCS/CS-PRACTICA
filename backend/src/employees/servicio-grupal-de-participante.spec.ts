import type { Servicios } from '../services/entities/service.entity';
import type { Viajes } from '../trips/entities/trip.entity';
import {
  accionesDeLaParticipante,
  grupalVigenteParaParticipante,
  servicioDeParticipante,
  viajeDeLaParticipante,
} from './servicio-grupal-de-participante';

/*
 * Un grupal cuelga de la responsable, asi que el portal de las demas no lo
 * encontraba: no veian a su chofer, no marcaban su Uber ni recibian el aviso.
 * La tarjeta de la participante lleva lo suyo y nunca el total del cliente.
 */
const viaje = (extra: Partial<Viajes> & Record<string, unknown>): Viajes =>
  ({
    id: 'v',
    tipo: 'ida',
    estado: 'aceptado',
    proveedorTransporte: 'uber',
    passengers: [],
    ...extra,
  }) as unknown as Viajes;

const grupal = (extra: Record<string, unknown> = {}): Servicios =>
  ({
    id: 's1',
    serviceType: 'grupal',
    estado: 'en_curso',
    metodoPago: 'efectivo',
    duracionPactadaHoras: 3,
    totalFinal: 99999,
    totalBase: 90000,
    horaInicioServicio: new Date('2026-12-08T20:00:00Z'),
    participantes: [
      {
        id: 'p-resp',
        employeeId: 'resp',
        role: 'responsable',
        status: 'activa',
        employee: { nombreArtistico: 'Valentina' },
      },
      {
        id: 'p-mia',
        employeeId: 'yo',
        role: 'participante',
        status: 'activa',
        hourlyRateSnapshot: 1000,
        billableHours: 2,
        confirmedSubtotal: 2000,
        employee: { nombreArtistico: 'Luna' },
      },
    ],
    viajes: [
      viaje({
        id: 'ida-ajena',
        passengers: [{ employeeId: 'resp' }] as never,
        estado: 'en_curso',
      }),
      viaje({
        id: 'ida-mia',
        passengers: [{ employeeId: 'yo' }] as never,
        chofer: { nombre: 'Luis' } as never,
      }),
    ],
    extrasServicios: [],
    ...extra,
  }) as unknown as Servicios;

describe('el viaje de la participante', () => {
  it('es en el que va de pasajera, no el de otra', () => {
    expect(viajeDeLaParticipante(grupal(), 'yo')?.id).toBe('ida-mia');
  });

  it('con el servicio cerrado solo importa su regreso abierto', () => {
    const servicio = grupal({
      estado: 'finalizado',
      viajes: [
        viaje({
          id: 'ida',
          passengers: [{ employeeId: 'yo' }] as never,
          estado: 'finalizado',
        }),
        viaje({
          id: 'vuelta',
          tipo: 'regreso',
          passengers: [{ employeeId: 'yo' }] as never,
          estado: 'aceptado',
        }),
      ],
    });
    expect(viajeDeLaParticipante(servicio, 'yo')?.id).toBe('vuelta');
  });

  it('sin viaje suyo no hay tarjeta de transporte', () => {
    expect(viajeDeLaParticipante(grupal(), 'otra')).toBeNull();
  });
});

describe('lo que puede pulsar', () => {
  it('en un Uber aceptado, subir; en curso, llegar', () => {
    expect(accionesDeLaParticipante(viaje({ estado: 'aceptado' }))).toEqual([
      'marcar_en_camino',
    ]);
    expect(accionesDeLaParticipante(viaje({ estado: 'en_curso' }))).toEqual([
      'marcar_llegada',
    ]);
    expect(
      accionesDeLaParticipante(viaje({ tipo: 'regreso', estado: 'en_curso' })),
    ).toEqual(['marcar_llegada_regreso']);
  });

  it('con chofer propio no hay nada que marcar: lo avanza el chofer', () => {
    expect(
      accionesDeLaParticipante(viaje({ proveedorTransporte: 'interno' })),
    ).toEqual([]);
  });

  it('nunca finalizar, extender ni aceptar: eso es de la responsable', () => {
    const acciones = accionesDeLaParticipante(viaje({ estado: 'en_curso' }));
    expect(acciones).not.toContain('finalizar_servicio');
    expect(acciones).not.toContain('extender_servicio');
    expect(acciones).not.toContain('aceptar_servicio');
  });
});

describe('cuando un grupal sigue siendo suyo en el portal', () => {
  const sinRegreso = () => false;

  it('en curso, si va dentro', () => {
    expect(grupalVigenteParaParticipante(grupal(), 'yo', sinRegreso)).toBe(
      true,
    );
  });

  it('un grupal ajeno donde no participa no le aparece', () => {
    expect(grupalVigenteParaParticipante(grupal(), 'otra', sinRegreso)).toBe(
      false,
    );
  });

  it('cerrado, solo mientras le quede el regreso por marcar', () => {
    const cerrado = grupal({
      estado: 'finalizado',
      participantes: [
        { id: 'p', employeeId: 'yo', role: 'participante', status: 'retirada' },
      ],
    });
    expect(grupalVigenteParaParticipante(cerrado, 'yo', () => true)).toBe(true);
    expect(grupalVigenteParaParticipante(cerrado, 'yo', () => false)).toBe(
      false,
    );
  });

  it('uno individual nunca', () => {
    expect(
      grupalVigenteParaParticipante(
        grupal({ serviceType: 'individual' }),
        'yo',
        sinRegreso,
      ),
    ).toBe(false);
  });
});

describe('la tarjeta de la participante', () => {
  it('lleva sus horas, su ganancia, su chofer y quien es la responsable', () => {
    const tarjeta = servicioDeParticipante(grupal(), 'yo');
    expect(tarjeta.esParticipante).toBe(true);
    expect(tarjeta.responsable).toBe('Valentina');
    expect(tarjeta.duracionHoras).toBe(2);
    expect(tarjeta.tarifaHora).toBe(1000);
    expect(tarjeta.gananciaEstimada).toBeGreaterThan(0);
    expect(tarjeta.gananciaEstimada).toBeLessThan(2000);
    expect(tarjeta.transporte).toEqual(
      expect.objectContaining({ id: 'ida-mia', choferNombre: 'Luis' }),
    );
    expect(tarjeta.accionesDisponibles).toEqual(['marcar_en_camino']);
  });

  it('nunca expone el total del cliente ni el de las demas', () => {
    const texto = JSON.stringify(servicioDeParticipante(grupal(), 'yo'));
    expect(texto).not.toContain('99999');
    expect(texto).not.toContain('90000');
  });
});
