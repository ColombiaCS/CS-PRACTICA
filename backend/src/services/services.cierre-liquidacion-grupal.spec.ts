import { ServicesService } from './services.service';

/*
 * Un grupal tiene un regreso por unidad. La liquidacion solo se cierra cuando
 * todos terminaron; antes bastaba con que el primero estuviera finalizado.
 */
type Instancia = any;

function montar(servicio: Record<string, unknown>) {
  const update = jest.fn();
  const instancia = Object.create(ServicesService.prototype) as Instancia;
  Object.assign(instancia, {
    serviciosRepository: {
      findOne: jest.fn().mockResolvedValue(servicio),
      update,
    },
    realtimeEventsService: { emitToBoss: jest.fn() },
  });
  return { instancia, update };
}

const regreso = (estado: string, extra: object = {}) => ({
  tipo: 'regreso',
  estado,
  proveedorTransporte: 'interno',
  ...extra,
});

describe('ServicesService.cerrarLiquidacionSiProcede con varias unidades', () => {
  it('un grupal con otro regreso abierto sigue esperando', async () => {
    const { instancia, update } = montar({
      id: 's1',
      jefeId: 'j1',
      serviceType: 'grupal',
      estado: 'finalizado',
      estadoLiquidacion: 'transporte_pendiente',
      viajes: [regreso('finalizado'), regreso('en_curso')],
    });
    await instancia.cerrarLiquidacionSiProcede('s1');
    expect(update).not.toHaveBeenCalled();
  });

  it('un grupal con todos los regresos terminados (o cancelados) cierra', async () => {
    const { instancia, update } = montar({
      id: 's1',
      jefeId: 'j1',
      serviceType: 'grupal',
      estado: 'finalizado',
      estadoLiquidacion: 'transporte_pendiente',
      viajes: [
        regreso('finalizado'),
        regreso('finalizado'),
        regreso('cancelado'),
      ],
    });
    await instancia.cerrarLiquidacionSiProcede('s1');
    expect(update).toHaveBeenCalledWith('s1', { estadoLiquidacion: 'cerrada' });
  });

  it('el servicio individual conserva su regla de siempre', async () => {
    const { instancia, update } = montar({
      id: 's1',
      jefeId: 'j1',
      serviceType: 'individual',
      estado: 'finalizado',
      estadoLiquidacion: 'transporte_pendiente',
      viajes: [regreso('finalizado'), regreso('en_curso')],
    });
    await instancia.cerrarLiquidacionSiProcede('s1');
    expect(update).toHaveBeenCalledWith('s1', { estadoLiquidacion: 'cerrada' });
  });
});
