import { ADVISORY_LOCKS } from '../common/scheduling/advisory-lock';
import { PurgaDeConsultasScheduler } from './purga-de-consultas.scheduler';

jest.mock('../common/scheduling/advisory-lock', () => {
  const real = jest.requireActual('../common/scheduling/advisory-lock');
  return { ...real, withAdvisoryLock: jest.fn() };
});
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { withAdvisoryLock } = require('../common/scheduling/advisory-lock');

describe('PurgaDeConsultasScheduler', () => {
  beforeEach(() => {
    withAdvisoryLock.mockReset();
    withAdvisoryLock.mockImplementation(
      (_ds: unknown, _clave: number, fn: () => Promise<void>) => fn(),
    );
  });

  it('purga bajo su propia clave de advisory lock', async () => {
    const asistente = { purgarTextoVencido: jest.fn().mockResolvedValue(3) };
    const ds = {};
    await new PurgaDeConsultasScheduler(asistente as any, ds as any).runCycle();
    expect(withAdvisoryLock).toHaveBeenCalledWith(
      ds,
      ADVISORY_LOCKS.asistentePersonalPurga,
      expect.any(Function),
    );
    expect(asistente.purgarTextoVencido).toHaveBeenCalledTimes(1);
  });

  it('la clave no se repite con ninguna otra', () => {
    const valores = Object.values(ADVISORY_LOCKS);
    expect(new Set(valores).size).toBe(valores.length);
  });

  it('un fallo no se propaga', async () => {
    const asistente = {
      purgarTextoVencido: jest.fn().mockRejectedValue(new Error('x')),
    };
    await expect(
      new PurgaDeConsultasScheduler(asistente as any, {} as any).runCycle(),
    ).resolves.toBeUndefined();
  });
});
