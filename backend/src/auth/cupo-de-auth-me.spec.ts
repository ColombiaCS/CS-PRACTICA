import { AuthController } from './auth.controller';
import { LIMITE_DE_CONSULTAS_DE_SESION } from './auth.constants';

/*
 * Cada pantalla del panel consulta `/auth/me` varias veces y Next precarga
 * decenas de enlaces de la barra lateral. Con el cupo general (100 por minuto
 * y sesion) unas cuatro pantallas seguidas daban 429 y el middleware sacaba al
 * usuario al login.
 */
// Claves con las que `@Throttle` guarda el limite en el metodo.
const THROTTLER_LIMIT = 'THROTTLER:LIMIT';
const THROTTLER_TTL = 'THROTTLER:TTL';

// Se leen como objetos para no desligar los metodos de su instancia.
const metodosDelControlador = AuthController.prototype as unknown as Record<
  string,
  object
>;

describe('cupo de GET /auth/me', () => {
  const CUPO_GENERAL = 100;
  const metadato = (clave: string) =>
    Reflect.getMetadata(clave + 'default', metodosDelControlador.me) as
      number | undefined;

  it('tiene un cupo propio, declarado en el controlador', () => {
    expect(metadato(THROTTLER_LIMIT)).toBe(LIMITE_DE_CONSULTAS_DE_SESION.limit);
    expect(metadato(THROTTLER_TTL)).toBe(LIMITE_DE_CONSULTAS_DE_SESION.ttl);
  });

  it('es bastante mayor que el general: aguanta varias pantallas por minuto', () => {
    // Una pantalla del admin llega a costar unas 30 consultas con las precargas.
    expect(LIMITE_DE_CONSULTAS_DE_SESION.limit).toBeGreaterThanOrEqual(
      CUPO_GENERAL * 5,
    );
  });

  it('sigue acotado: no es ilimitado', () => {
    expect(Number.isFinite(LIMITE_DE_CONSULTAS_DE_SESION.limit)).toBe(true);
    expect(LIMITE_DE_CONSULTAS_DE_SESION.limit).toBeLessThanOrEqual(2000);
    expect(LIMITE_DE_CONSULTAS_DE_SESION.ttl).toBe(60_000);
  });

  it('el login conserva su cupo estricto', () => {
    const limiteLogin = Reflect.getMetadata(
      THROTTLER_LIMIT + 'default',
      metodosDelControlador.login,
    ) as number;
    expect(limiteLogin).toBe(5);
  });
});
