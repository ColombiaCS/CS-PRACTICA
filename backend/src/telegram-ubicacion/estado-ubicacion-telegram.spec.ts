import {
  estadoDeUbicacionTelegram,
  type VinculoParaEstado,
} from './estado-ubicacion-telegram';

const AHORA = new Date('2026-12-07T18:00:00Z');
const hace = (minutos: number) => new Date(AHORA.getTime() - minutos * 60_000);

const compartiendo: VinculoParaEstado = {
  chatId: '777',
  bloqueadoAt: null,
  liveMensajeId: '10',
  liveInicioAt: hace(30),
  livePeriodoS: 8 * 3600,
  detenidaAt: null,
  ultimoUpdateAt: hace(1),
};

const estado = (cambios: Partial<VinculoParaEstado> | null) =>
  estadoDeUbicacionTelegram(
    cambios === null ? null : { ...compartiendo, ...cambios },
    10,
    AHORA,
  );

describe('estadoDeUbicacionTelegram', () => {
  it('sin fila o sin chat no esta vinculada', () => {
    expect(estado(null).estado).toBe('sin_vincular');
    expect(estado({ chatId: null }).estado).toBe('sin_vincular');
  });

  it('bloqueado gana sobre todo lo demas', () => {
    expect(estado({ bloqueadoAt: hace(5) })).toEqual({
      estado: 'bloqueado',
      motivo: null,
    });
  });

  it('con comparticion viva y noticias recientes, comparte', () => {
    expect(estado({})).toEqual({ estado: 'compartiendo', motivo: null });
  });

  it('vinculada pero sin ninguna posicion es "nunca"', () => {
    expect(
      estado({ liveMensajeId: null, liveInicioAt: null, ultimoUpdateAt: null }),
    ).toEqual({ estado: 'sin_compartir', motivo: 'nunca' });
  });

  it('una comparticion detenida lo dice aunque el ultimo update sea reciente', () => {
    expect(estado({ detenidaAt: hace(1) })).toEqual({
      estado: 'sin_compartir',
      motivo: 'detenida',
    });
  });

  it('un periodo cumplido es "vencida"', () => {
    expect(
      estado({ liveInicioAt: hace(9 * 60), ultimoUpdateAt: hace(2) }).motivo,
    ).toBe('vencida');
  });

  it('mas silencio que el umbral es "sin noticias", y justo en el umbral no', () => {
    expect(estado({ ultimoUpdateAt: hace(11) }).motivo).toBe('sin_noticias');
    expect(estado({ ultimoUpdateAt: hace(10) }).estado).toBe('compartiendo');
  });

  it('una ubicacion suelta reciente no cuenta como compartir en vivo', () => {
    expect(
      estado({
        liveMensajeId: null,
        liveInicioAt: null,
        ultimoUpdateAt: hace(1),
      }).motivo,
    ).toBe('sin_noticias');
  });

  it('la misma posicion repetida no es motivo: solo importa que lleguen noticias', () => {
    // El estado no recibe coordenadas a proposito: una modelo parada manda
    // siempre el mismo punto y no por eso dejo de compartir.
    expect(estado({ ultimoUpdateAt: hace(3) }).estado).toBe('compartiendo');
  });
});
