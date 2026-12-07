import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  CambiarEstadoFinalDto,
  CorregirExtensionDto,
  CorregirServicioDto,
} from './admin-service-control.dto';

const MOTIVO = 'Correccion comprobada con el cliente';

async function errores<T extends object>(clase: new () => T, valor: object) {
  const fallos = await validate(plainToInstance(clase, valor));
  return fallos.map((fallo) => fallo.property);
}

describe('DTO de correccion del servicio', () => {
  it('acepta duraciones en multiplos de 0.25', async () => {
    expect(
      await errores(CorregirServicioDto, {
        reason: MOTIVO,
        duracionPactadaHoras: 1.75,
      }),
    ).toEqual([]);
  });

  it('rechaza horas que no son multiplo de 0.25', async () => {
    expect(
      await errores(CorregirServicioDto, {
        reason: MOTIVO,
        duracionPactadaHoras: 1.3,
      }),
    ).toEqual(['duracionPactadaHoras']);
  });

  it('exige un motivo de al menos diez caracteres', async () => {
    expect(
      await errores(CorregirServicioDto, {
        reason: 'corto',
        metodoPago: 'efectivo',
      }),
    ).toEqual(['reason']);
  });

  it('rechaza un precio de cero y un metodo de pago desconocido', async () => {
    expect(
      await errores(CorregirServicioDto, {
        reason: MOTIVO,
        precioBaseHoraPactado: 0,
        metodoPago: 'cripto',
      }),
    ).toEqual(['precioBaseHoraPactado', 'metodoPago']);
  });

  it('el cambio de estado final solo admite cancelado o finalizado', async () => {
    expect(
      await errores(CambiarEstadoFinalDto, {
        reason: MOTIVO,
        estado: 'en_curso',
      }),
    ).toEqual(['estado']);
  });

  it('las horas de una extension tambien van en cuartos', async () => {
    expect(
      await errores(CorregirExtensionDto, {
        reason: MOTIVO,
        horasAgregadas: 0.6,
      }),
    ).toEqual(['horasAgregadas']);
  });
});
