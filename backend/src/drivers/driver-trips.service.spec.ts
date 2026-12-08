import { ConflictException, ForbiddenException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { DriverTripsService } from './driver-trips.service';
import { Viajes } from '../trips/entities/trip.entity';
import { Choferes } from './entities/driver.entity';
import { ServicesService } from '../services/services.service';
import { Servicios } from '../services/entities/service.entity';
import { RealtimeEventsService } from '../realtime/realtime.service';
import { SettlementsService } from '../transport-operations/settlements.service';
import { AiMessageService } from '../ai/ai-message.service';
import { NotificationsService } from '../notifications/notifications.service';

const CHOFER = 'chofer-1';
const AJENO = 'chofer-2';

function viaje(overrides: Partial<Viajes> = {}): Viajes {
  return {
    id: 'viaje-1',
    servicioId: 'servicio-1',
    choferId: CHOFER,
    estado: 'aceptado',
    tipo: 'ida',
    servicio: {
      id: 'servicio-1',
      // Los dos ids por los que se enrutan los avisos en vivo a sus canales.
      empleadaId: 'empleada-1',
      jefeId: 'jefe-1',
      jefe: null,
      empleada: {
        nombreArtistico: 'Valentina',
        usuarioId: 'usuario-modelo',
        usuario: {},
        jefe: null,
      },
      cliente: { nombre: 'Andrés' },
    },
    ...overrides,
  } as unknown as Viajes;
}

function montar(trip: Viajes | null, afectadas = 1) {
  const update = jest.fn(() => Promise.resolve({ affected: 1 }));
  const viajesFind = jest.fn<Promise<Viajes[]>, []>(() => Promise.resolve([]));
  const clearWaitTimeout = jest.fn();
  const viajesCount = jest.fn(() => Promise.resolve(0));
  const serviciosUpdate = jest.fn(() => Promise.resolve({ affected: 1 }));
  const syncDriverSettlement = jest.fn(() => Promise.resolve());
  const choferesUpdate = jest.fn(() => Promise.resolve({ affected: 1 }));
  // `afectadas` decide si el UPDATE condicionado se lleva la oferta: con 0 se
  // simula que otro chofer llego antes.
  const ejecutar = jest.fn(() => Promise.resolve({ affected: afectadas }));
  const managerUpdate = jest.fn(() => Promise.resolve({ affected: 1 }));
  const pasajerasQuery = jest.fn(() =>
    Promise.resolve([] as Array<{ usuario_id: string }>),
  );
  const dataSource = {
    query: pasajerasQuery,
    transaction: (cb: (m: unknown) => unknown) =>
      Promise.resolve(
        cb({
          update: managerUpdate,
          createQueryBuilder: () => ({
            update: () => ({
              set: () => ({ where: () => ({ execute: ejecutar }) }),
            }),
          }),
        }),
      ),
  } as unknown as DataSource;
  const startWaitTimeout = jest.fn();
  const markTransportAssigned = jest.fn(() => Promise.resolve());
  const markEmployeeTripProgress = jest.fn(() => Promise.resolve());

  /*
   * Se construye por nombre y no por posicion.
   *
   * Con la lista posicional, cada dependencia nueva del servicio desplazaba
   * todos los dobles y las pruebas empezaban a fallar por un motivo que no
   * tenia nada que ver con lo que probaban. Ha pasado tres veces. Asi, anadir
   * una dependencia solo rompe si de verdad hace falta un doble nuevo.
   */
  const dependencias: Record<string, unknown> = {
    // El registro va como doble porque `Object.create` no ejecuta los campos
    // inicializados de la clase, y varios caminos lo usan al tragarse un fallo.
    logger: { error: jest.fn(), warn: jest.fn(), log: jest.fn() },
    dataSource,
    viajes: {
      findOne: jest.fn(() => Promise.resolve(trip)),
      find: viajesFind,
      count: viajesCount,
      update,
    },
    choferes: {
      findOne: jest.fn(() =>
        Promise.resolve({
          id: CHOFER,
          usuarioId: 'usuario-chofer',
          nombre: 'Luis',
          telefono: '555',
          vehiculoPlaca: 'ABC-123',
        }),
      ),
      update: choferesUpdate,
    },
    servicios: { update: serviciosUpdate },
    realtime: {
      emitToBoss: jest.fn(),
      emitToClient: jest.fn(),
      emitToDriver: jest.fn(),
      emitToEmployee: jest.fn(),
    },
    settlements: { syncDriverSettlement },
    notifications: { notificar: jest.fn(() => Promise.resolve(0)) },
    aiMessages: { generate: jest.fn(() => Promise.resolve('Ya llegué')) },
    servicesService: {
      startWaitTimeout,
      clearWaitTimeout,
      clearDispatchTimeout: jest.fn(),
      rechazarOfertaManual: jest.fn(() => Promise.resolve()),
      notifyScheduledServiceStarted: jest.fn(() => Promise.resolve()),
      sendFinalReceiptAndAward: jest.fn(() => Promise.resolve()),
      markTransportAssigned,
      markEmployeeTripProgress,
    },
  };

  const service = Object.create(
    DriverTripsService.prototype,
  ) as DriverTripsService;
  Object.assign(service, dependencias);

  return {
    service,
    realtime: dependencias.realtime as Record<string, jest.Mock>,
    update,
    viajesFind,
    viajesCount,
    pasajerasQuery,
    startWaitTimeout,
    clearWaitTimeout,
    notificar: (dependencias.notifications as { notificar: jest.Mock })
      .notificar,
    serviciosUpdate,
    syncDriverSettlement,
    choferesUpdate,
    managerUpdate,
    markTransportAssigned,
    markEmployeeTripProgress,
  };
}

describe('DriverTripsService.marcarLlegada', () => {
  /*
   * Al personal le llega todo por la plataforma: la modelo se entera
   * por push y el jefe por el evento del panel (y su push, via el puente).
   */
  it('deja el viaje en llegado y avisa a la modelo por push', async () => {
    const { service, update, notificar, startWaitTimeout } = montar(viaje());

    const resultado = await service.marcarLlegada('viaje-1', CHOFER);

    expect(resultado.estado).toBe('llegado');
    expect(update).toHaveBeenCalledWith('viaje-1', { estado: 'llegado' });
    expect(notificar).toHaveBeenCalledWith(
      'usuario-modelo',
      expect.objectContaining({
        titulo: 'Tu chofer ya llegó',
        dedupeKey: 'employee:trip_status_updated:servicio-1:driver_arrived',
      }),
    );
    // El margen de espera de la modelo arranca con la llegada, no antes.
    expect(startWaitTimeout).toHaveBeenCalledWith('servicio-1', 600_000);
  });

  describe('en un grupal', () => {
    const grupal = () => {
      const trip = viaje();
      (trip.servicio as unknown as { serviceType: string }).serviceType =
        'grupal';
      return trip;
    };

    it('avisa a cada pasajera de su unidad, con una clave por viaje', async () => {
      const { service, notificar, pasajerasQuery } = montar(grupal());
      pasajerasQuery.mockResolvedValue([
        { usuario_id: 'usuario-a' },
        { usuario_id: 'usuario-b' },
      ]);

      await service.marcarLlegada('viaje-1', CHOFER);

      const avisos = notificar.mock.calls.filter(
        ([, aviso]) =>
          (aviso as { titulo: string }).titulo === 'Tu chofer ya llegó',
      ) as Array<[string, { dedupeKey: string }]>;
      expect(avisos.map(([usuario]) => usuario).sort()).toEqual([
        'usuario-a',
        'usuario-b',
      ]);
      expect(avisos.map(([, aviso]) => aviso.dedupeKey).sort()).toEqual([
        'employee:trip_driver_arrived:viaje-1:usuario-a',
        'employee:trip_driver_arrived:viaje-1:usuario-b',
      ]);
    });

    it('un servicio individual conserva su aviso unico a la titular', async () => {
      const { service, notificar, pasajerasQuery } = montar(viaje());
      await service.marcarLlegada('viaje-1', CHOFER);
      expect(pasajerasQuery).not.toHaveBeenCalled();
      expect(notificar).toHaveBeenCalledWith(
        'usuario-modelo',
        expect.objectContaining({
          dedupeKey: 'employee:trip_status_updated:servicio-1:driver_arrived',
        }),
      );
    });
  });

  it('el aviso no lleva nombre ni placa: se lee en la pantalla de bloqueo', async () => {
    const { service, notificar } = montar(viaje());

    await service.marcarLlegada('viaje-1', CHOFER);

    const [, aviso] = notificar.mock.calls[0] as [
      string,
      { titulo: string; cuerpo: string },
    ];
    expect(`${aviso.titulo} ${aviso.cuerpo}`).not.toContain('Luis');
    expect(`${aviso.titulo} ${aviso.cuerpo}`).not.toContain('ABC-123');
  });

  it('no deja que un chofer toque el viaje de otro', async () => {
    const { service, update } = montar(viaje());

    await expect(
      service.marcarLlegada('viaje-1', AJENO),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(update).not.toHaveBeenCalled();
  });

  it('rechaza la llegada si el viaje no venia aceptado', async () => {
    // Sin esto, tocar dos veces el boton --o tocarlo desde el chat y desde el
    // portal a la vez-- volveria a avisar a la modelo de una llegada ya dada.
    const { service, update } = montar(viaje({ estado: 'en_curso' }));

    await expect(
      service.marcarLlegada('viaje-1', CHOFER),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(update).not.toHaveBeenCalled();
  });

  it('un fallo del push no deshace la llegada', async () => {
    const { service, update, notificar } = montar(viaje());
    // El chofer ya esta fisicamente alli: el viaje avanza igual.
    notificar.mockRejectedValue(new Error('push caido'));

    const resultado = await service.marcarLlegada('viaje-1', CHOFER);

    expect(resultado.estado).toBe('llegado');
    expect(update).toHaveBeenCalledWith('viaje-1', { estado: 'llegado' });
  });
});

/**
 * El avance del viaje tiene que llegar a las tres pantallas.
 *
 * Los tres pasos del chofer salian solo por el chat del grupo del jefe: su
 * panel no se enteraba, el portal de la modelo tampoco --y es ella la que esta
 * esperando el coche abajo-- y el propio chofer veia su pantalla igual hasta
 * recargar a mano.
 */
describe('DriverTripsService avisa del avance a las tres pantallas', () => {
  const casos = [
    ['marcarLlegada', {}, 'driver_arrived'],
    ['marcarRecogida', { estado: 'llegado' }, 'employee_picked_up'],
  ] as const;

  for (const [metodo, estado, accion] of casos) {
    it(`emite ${accion} al jefe, a la modelo y al chofer`, async () => {
      const { service, realtime } = montar(viaje(estado));

      await (
        service as unknown as Record<
          string,
          (a: string, b: string) => Promise<unknown>
        >
      )[metodo]('viaje-1', CHOFER);

      const esperado = expect.objectContaining({
        type: 'trip_status_updated',
        data: expect.objectContaining({ action: accion, tripId: 'viaje-1' }),
      });
      expect(realtime.emitToBoss).toHaveBeenCalledWith('jefe-1', esperado);
      expect(realtime.emitToEmployee).toHaveBeenCalledWith(
        'empleada-1',
        esperado,
      );
      expect(realtime.emitToDriver).toHaveBeenCalledWith(CHOFER, esperado);
    });
  }
});

describe('DriverTripsService.marcarRecogida', () => {
  it('arranca el trayecto y detiene el conteo de espera', async () => {
    const { service, update, clearWaitTimeout } = montar(
      viaje({ estado: 'llegado', servicioId: 'servicio-1' }),
    );

    const resultado = await service.marcarRecogida('viaje-1', CHOFER);

    expect(resultado.estado).toBe('en_curso');
    expect(update).toHaveBeenCalledWith(
      'viaje-1',
      expect.objectContaining({ estado: 'en_curso' }),
    );
    // La espera deja de contar en cuanto sube al coche: si no, se le seguiria
    // cobrando al cliente un tiempo que ya no espera nadie.
    expect(clearWaitTimeout).toHaveBeenCalledWith('servicio-1');
  });

  it('admite recoger sin haber marcado la llegada', async () => {
    // Hay choferes que recogen sin pasar por el boton de llegada; bloquearlo
    // dejaria el viaje atascado en un estado del que no se sale.
    const { service } = montar(viaje({ estado: 'aceptado' }));

    await expect(
      service.marcarRecogida('viaje-1', CHOFER),
    ).resolves.toMatchObject({ estado: 'en_curso' });
  });

  it('no recoge un viaje que ya iba en curso', async () => {
    const { service, update } = montar(viaje({ estado: 'en_curso' }));

    await expect(
      service.marcarRecogida('viaje-1', CHOFER),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(update).not.toHaveBeenCalled();
  });

  it('no deja que un chofer recoja el viaje de otro', async () => {
    const { service, update } = montar(viaje({ estado: 'llegado' }));

    await expect(
      service.marcarRecogida('viaje-1', AJENO),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(update).not.toHaveBeenCalled();
  });
});

describe('DriverTripsService.finalizarViaje', () => {
  it('cierra el viaje, libera al chofer y sincroniza su liquidacion', async () => {
    const { service, update, choferesUpdate, syncDriverSettlement } = montar(
      viaje({ estado: 'en_curso' }),
    );

    const resultado = await service.finalizarViaje('viaje-1', CHOFER);

    expect(resultado.estado).toBe('finalizado');
    expect(update).toHaveBeenCalledWith(
      'viaje-1',
      expect.objectContaining({ estado: 'finalizado' }),
    );
    // Vuelve a estar libre en cuanto suelta a la pasajera.
    expect(choferesUpdate).toHaveBeenCalledWith(CHOFER, { disponible: true });
    expect(syncDriverSettlement).toHaveBeenCalledWith('viaje-1');
    expect(choferesUpdate).toHaveBeenCalledTimes(1);
  });

  it('no libera al chofer si conserva otro viaje abierto', async () => {
    const { service, choferesUpdate, viajesFind } = montar(
      viaje({ estado: 'en_curso' }),
    );
    viajesFind.mockResolvedValueOnce([{ id: 'otro-viaje-abierto' } as Viajes]);

    await service.finalizarViaje('viaje-1', CHOFER);

    expect(choferesUpdate).not.toHaveBeenCalled();
  });

  it('en la ida espera el inicio explícito de la empleada', async () => {
    const trip = viaje({ estado: 'en_curso', tipo: 'ida' });
    (trip.servicio as unknown as { estado: string }).estado = 'agendado';
    const { service, serviciosUpdate, markEmployeeTripProgress } = montar(trip);

    await service.finalizarViaje('viaje-1', CHOFER);

    // Un UPDATE sin valores revienta en TypeORM: en la ida no se escribe nada.
    expect(serviciosUpdate).not.toHaveBeenCalled();
    expect(markEmployeeTripProgress).toHaveBeenCalledWith(
      'servicio-1',
      'ida',
      'arrived',
      expect.objectContaining({ type: 'chofer' }),
    );
  });

  it('en el regreso cierra la liquidacion cuando no queda cobro pendiente', async () => {
    const trip = viaje({
      estado: 'en_curso',
      tipo: 'regreso',
    });
    (
      trip.servicio as unknown as { cobroFinalPendiente: boolean }
    ).cobroFinalPendiente = false;
    const { service, serviciosUpdate } = montar(trip);

    await service.finalizarViaje('viaje-1', CHOFER);

    expect(serviciosUpdate).toHaveBeenCalledWith(
      'servicio-1',
      expect.objectContaining({ estadoLiquidacion: 'cerrada' }),
    );
  });

  describe('regreso de un grupal con varias unidades', () => {
    function regresoGrupal() {
      const trip = viaje({ estado: 'en_curso', tipo: 'regreso' });
      Object.assign(trip.servicio as object, {
        serviceType: 'grupal',
        cobroFinalPendiente: false,
      });
      return trip;
    }

    it('con otra unidad de regreso abierta no cierra la liquidacion ni manda el recibo final', async () => {
      const { service, serviciosUpdate, viajesCount } = montar(regresoGrupal());
      viajesCount.mockResolvedValue(1);
      const recibo = (
        service as unknown as {
          servicesService: { sendFinalReceiptAndAward: jest.Mock };
        }
      ).servicesService.sendFinalReceiptAndAward;

      await service.finalizarViaje('viaje-1', CHOFER);

      expect(serviciosUpdate).not.toHaveBeenCalledWith(
        'servicio-1',
        expect.objectContaining({ estadoLiquidacion: expect.anything() }),
      );
      expect(recibo).not.toHaveBeenCalled();
    });

    it('la ultima unidad de regreso si cierra la liquidacion', async () => {
      const { service, serviciosUpdate, viajesCount } = montar(regresoGrupal());
      viajesCount.mockResolvedValue(0);

      await service.finalizarViaje('viaje-1', CHOFER);

      expect(serviciosUpdate).toHaveBeenCalledWith(
        'servicio-1',
        expect.objectContaining({ estadoLiquidacion: 'cerrada' }),
      );
    });
  });

  it('en el regreso deja el transporte pendiente si falta el cobro final', async () => {
    // Con duracion abierta el cobro se hace al terminar: dar la liquidacion
    // por cerrada aqui perderia ese dinero.
    const trip = viaje({
      estado: 'en_curso',
      tipo: 'regreso',
    });
    (
      trip.servicio as unknown as { cobroFinalPendiente: boolean }
    ).cobroFinalPendiente = true;
    const { service, serviciosUpdate } = montar(trip);

    await service.finalizarViaje('viaje-1', CHOFER);

    expect(serviciosUpdate).toHaveBeenCalledWith(
      'servicio-1',
      expect.objectContaining({ estadoLiquidacion: 'transporte_pendiente' }),
    );
  });

  it('no finaliza un viaje que no iba en curso', async () => {
    const { service, update } = montar(viaje({ estado: 'llegado' }));

    await expect(
      service.finalizarViaje('viaje-1', CHOFER),
    ).rejects.toBeInstanceOf(ConflictException);
    expect(update).not.toHaveBeenCalled();
  });
});

describe('DriverTripsService.finalizarViaje pide las calificaciones por push', () => {
  it('a la modelo y al chofer, cada uno a su portal', async () => {
    const { service, notificar } = montar(
      viaje({ estado: 'en_curso', tipo: 'regreso' }),
    );

    await service.finalizarViaje('viaje-1', CHOFER);

    expect(notificar).toHaveBeenCalledWith(
      'usuario-modelo',
      expect.objectContaining({
        url: '/empleada/portal',
        dedupeKey: 'employee:rate_driver:viaje-1',
      }),
    );
    expect(notificar).toHaveBeenCalledWith(
      'usuario-chofer',
      expect.objectContaining({
        url: '/chofer/portal',
        dedupeKey: 'driver:rate_employee:viaje-1',
      }),
    );
  });

  it('en la ida le dice a la modelo que ya llego, por push', async () => {
    const { service, notificar } = montar(
      viaje({ estado: 'en_curso', tipo: 'ida' }),
    );

    await service.finalizarViaje('viaje-1', CHOFER);

    expect(notificar).toHaveBeenCalledWith(
      'usuario-modelo',
      expect.objectContaining({
        titulo: 'Llegaste al destino',
        dedupeKey: 'employee:trip_finished:viaje-1',
      }),
    );
  });
});

describe('DriverTripsService.aceptarOferta', () => {
  it('toma la oferta y deja al chofer ocupado', async () => {
    const { service, managerUpdate, markTransportAssigned, realtime } = montar(
      viaje({ estado: 'notificado' }),
      1,
    );

    const { aceptado } = await service.aceptarOferta('viaje-1', CHOFER);

    expect(aceptado).toBe(true);
    // Deja de estar disponible y se le borra la racha de rechazos.
    expect(managerUpdate).toHaveBeenCalledWith(
      expect.anything(),
      CHOFER,
      expect.objectContaining({ disponible: false, rechazosConsecutivos: 0 }),
    );
    expect(markTransportAssigned).toHaveBeenCalledWith(
      'servicio-1',
      'usuario-chofer',
      'chofer',
    );
    expect(realtime.emitToBoss).toHaveBeenCalledWith(
      'jefe-1',
      expect.objectContaining({ type: 'trip_accepted' }),
    );
    expect(realtime.emitToEmployee).toHaveBeenCalledWith(
      'empleada-1',
      expect.objectContaining({ type: 'trip_accepted' }),
    );
  });

  it('no la toma si otro chofer llego antes', async () => {
    // La condicion vive dentro del UPDATE: si no afecta a ninguna fila es que
    // el viaje ya no estaba en `notificado`. No es un error, es una carrera
    // perdida, y no debe tocar nada del chofer.
    const { service, managerUpdate } = montar(
      viaje({ estado: 'notificado' }),
      0,
    );

    const { aceptado, viaje: resultado } = await service.aceptarOferta(
      'viaje-1',
      CHOFER,
    );

    expect(aceptado).toBe(false);
    expect(resultado).toBeNull();
    expect(managerUpdate).not.toHaveBeenCalled();
  });

  it('responde 404 si el viaje no existe', async () => {
    // CHO-07: antes decia "otro chofer lo tomo" para un id inventado.
    const { service } = montar(null, 0);

    await expect(service.aceptarOferta('viaje-x', CHOFER)).rejects.toThrow(
      'Viaje no encontrado',
    );
  });

  it('distingue la oferta vencida de la que tomo otro chofer', async () => {
    // CHO-08: la oferta soltada (sin dueno) o vencida es "expirada"; si ya la
    // tiene otro chofer, es la carrera perdida de siempre.
    const vencida = montar(viaje({ estado: 'notificado', choferId: null }), 0);
    await expect(
      vencida.service.aceptarOferta('viaje-1', CHOFER),
    ).resolves.toMatchObject({ aceptado: false, motivo: 'expirada' });

    const ajena = montar(viaje({ estado: 'aceptado', choferId: AJENO }), 0);
    await expect(
      ajena.service.aceptarOferta('viaje-1', CHOFER),
    ).resolves.toMatchObject({ aceptado: false, motivo: 'otro_chofer' });
  });
});

describe('DriverTripsService.rechazarOferta', () => {
  function conRechazo(rechazado: boolean) {
    const montaje = montar(viaje({ estado: 'notificado' }));
    (
      montaje.service as unknown as {
        servicesService: { rechazarOfertaManual: jest.Mock };
      }
    ).servicesService.rechazarOfertaManual.mockResolvedValue(rechazado);
    return montaje;
  }

  it('reconcilia la disponibilidad en vez de ponerla en true a secas', async () => {
    const { service, viajesFind, choferesUpdate } = conRechazo(true);
    // Conserva otro viaje abierto: no puede quedar libre.
    viajesFind.mockResolvedValue([{ id: 'otro' } as Viajes]);

    await service.rechazarOferta('viaje-1', CHOFER);

    expect(choferesUpdate).not.toHaveBeenCalled();
  });

  it('lo deja libre si no le queda ningun viaje abierto', async () => {
    const { service, choferesUpdate } = conRechazo(true);

    await service.rechazarOferta('viaje-1', CHOFER);

    expect(choferesUpdate).toHaveBeenCalledWith(CHOFER, { disponible: true });
  });

  it('un rechazo que no era suyo no toca su disponibilidad', async () => {
    const { service, choferesUpdate } = conRechazo(false);

    await service.rechazarOferta('viaje-1', CHOFER);

    expect(choferesUpdate).not.toHaveBeenCalled();
  });
});
