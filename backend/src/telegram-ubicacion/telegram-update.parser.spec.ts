import { parsearUpdate } from './telegram-update.parser';

const privado = { id: 777, type: 'private' };
const FECHA = 1_700_000_000;

const mensaje = (extra: Record<string, unknown>) => ({
  update_id: 1,
  message: { message_id: 10, chat: privado, date: FECHA, ...extra },
});

describe('parsearUpdate', () => {
  it('lee el /start con codigo, con o sin el nombre del bot', () => {
    expect(parsearUpdate(mensaje({ text: '/start abc_DEF-123' }))).toEqual({
      tipo: 'start',
      chatId: '777',
      codigo: 'abc_DEF-123',
    });
    expect(parsearUpdate(mensaje({ text: '/start@MiBot abc' }))).toMatchObject({
      tipo: 'start',
      codigo: 'abc',
    });
  });

  it('un /start sin codigo y un texto cualquiera son eventos distintos', () => {
    expect(parsearUpdate(mensaje({ text: '/start' }))).toEqual({
      tipo: 'start',
      chatId: '777',
      codigo: null,
    });
    expect(parsearUpdate(mensaje({ text: 'hola' }))).toEqual({
      tipo: 'texto',
      chatId: '777',
    });
  });

  it('reconoce el inicio de una ubicacion en tiempo real', () => {
    expect(
      parsearUpdate(
        mensaje({
          location: { latitude: 20.59, longitude: -100.39, live_period: 28800 },
        }),
      ),
    ).toEqual({
      tipo: 'inicio_vivo',
      chatId: '777',
      lat: 20.59,
      lng: -100.39,
      mensajeId: '10',
      periodoS: 28800,
      marca: new Date(FECHA * 1000),
    });
  });

  it('una ubicacion sin periodo es una ubicacion suelta', () => {
    expect(
      parsearUpdate(mensaje({ location: { latitude: 20, longitude: -100 } })),
    ).toMatchObject({ tipo: 'ubicacion', mensajeId: '10' });
  });

  it('una edicion con periodo es una actualizacion y usa edit_date como marca', () => {
    const evento = parsearUpdate({
      update_id: 2,
      edited_message: {
        message_id: 10,
        chat: privado,
        date: FECHA,
        edit_date: FECHA + 30,
        location: { latitude: 20.6, longitude: -100.4, live_period: 28800 },
      },
    });
    expect(evento).toMatchObject({
      tipo: 'edicion',
      mensajeId: '10',
      marca: new Date((FECHA + 30) * 1000),
    });
  });

  it('una edicion sin periodo es la ubicacion detenida', () => {
    expect(
      parsearUpdate({
        update_id: 3,
        edited_message: {
          message_id: 10,
          chat: privado,
          date: FECHA,
          edit_date: FECHA + 60,
          location: { latitude: 20.6, longitude: -100.4 },
        },
      }),
    ).toEqual({
      tipo: 'detenida',
      chatId: '777',
      mensajeId: '10',
      marca: new Date((FECHA + 60) * 1000),
    });
  });

  it('my_chat_member distingue bloqueo y desbloqueo', () => {
    const cambio = (status: string) => ({
      update_id: 4,
      my_chat_member: { chat: privado, new_chat_member: { status } },
    });
    expect(parsearUpdate(cambio('kicked'))).toEqual({
      tipo: 'bloqueo',
      chatId: '777',
      bloqueado: true,
    });
    expect(parsearUpdate(cambio('member'))).toMatchObject({
      bloqueado: false,
    });
    expect(parsearUpdate(cambio('left')).tipo).toBe('ignorado');
  });

  it.each([
    ['un grupo', { chat: { id: -100, type: 'supergroup' } }],
    ['un canal', { chat: { id: -200, type: 'channel' } }],
    ['un reenvio', { forward_origin: { type: 'user' } }],
    ['un reenvio antiguo', { forward_date: FECHA }],
  ])('ignora %s aunque traiga ubicacion', (_nombre, extra) => {
    expect(
      parsearUpdate(
        mensaje({ location: { latitude: 20, longitude: -100 }, ...extra }),
      ).tipo,
    ).toBe('ignorado');
  });

  it.each([
    ['latitud fuera de rango', { latitude: 91, longitude: 0 }],
    ['longitud fuera de rango', { latitude: 0, longitude: 181 }],
    ['coordenadas no numericas', { latitude: '20', longitude: '-100' }],
    ['NaN', { latitude: NaN, longitude: 0 }],
  ])('ignora %s', (_nombre, location) => {
    expect(parsearUpdate(mensaje({ location })).tipo).toBe('ignorado');
  });

  it.each([
    ['null', null],
    ['una cadena', 'hola'],
    ['un arreglo', []],
    ['un objeto vacio', {}],
    ['un tipo no usado', { update_id: 1, callback_query: {} }],
    ['un mensaje sin chat', { message: { message_id: 1, text: 'x' } }],
  ])('ignora %s sin lanzar', (_nombre, update) => {
    expect(parsearUpdate(update).tipo).toBe('ignorado');
  });
});
