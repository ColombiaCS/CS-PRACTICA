import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { CreateServiceDto } from './create-service.dto';

const UUID = '11111111-1111-4111-8111-111111111111';
const CUERPO_VALIDO = {
  empleadaId: UUID,
  clienteId: UUID,
  metodoPago: 'efectivo',
  duracionPactadaHoras: 2,
  precioBaseHoraPactado: 3000,
};

async function conError(cuerpo: Record<string, unknown>) {
  const errores = await validate(
    plainToInstance(CreateServiceDto, { ...CUERPO_VALIDO, ...cuerpo }),
    { whitelist: true, forbidNonWhitelisted: true },
  );
  return errores.map((error) => error.property);
}

/*
 * SRV-08 y SRV-09: el alta aceptaba latitud 999, notas de 100 KB y fechas que
 * no eran fechas, y todo eso acababa guardado.
 */
describe('limites del alta de servicio', () => {
  it('acepta coordenadas y notas razonables', async () => {
    expect(
      await conError({
        ubicacionClienteLat: 20.59,
        ubicacionClienteLng: -100.39,
        notas: 'Torre B, piso 4',
        fechaProgramada: '2026-12-03T18:00:00.000Z',
      }),
    ).toEqual([]);
  });

  it('rechaza una latitud o longitud fuera de rango', async () => {
    expect(await conError({ ubicacionClienteLat: 999 })).toContain(
      'ubicacionClienteLat',
    );
    expect(await conError({ ubicacionClienteLng: -181 })).toContain(
      'ubicacionClienteLng',
    );
  });

  it('rechaza notas enormes y nombres libres desmedidos', async () => {
    expect(await conError({ notas: 'x'.repeat(100_000) })).toContain('notas');
    expect(await conError({ clienteNombreLibre: 'x'.repeat(500) })).toContain(
      'clienteNombreLibre',
    );
  });

  it('rechaza una fecha programada que no es una fecha', async () => {
    expect(await conError({ fechaProgramada: 'manana' })).toContain(
      'fechaProgramada',
    );
  });
});
