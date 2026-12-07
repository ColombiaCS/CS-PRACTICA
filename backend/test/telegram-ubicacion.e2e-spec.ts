import {
  INestApplication,
  RequestMethod,
  ValidationPipe,
  VersioningType,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import { createHmac } from 'crypto';
import request from 'supertest';
import { DataSource } from 'typeorm';
import { AuthService } from '../src/auth/auth.service';
import { opcionesDeValidacion } from '../src/common/validation/mensajes-de-validacion';
import { NotificationsService } from '../src/notifications/notifications.service';
import { RealtimeEventsService } from '../src/realtime/realtime.service';
import { ServicesService } from '../src/services/services.service';
import { TelegramApi } from '../src/telegram-ubicacion/telegram-api';
import { TelegramApiFalsa } from '../src/telegram-ubicacion/telegram-api.falsa';
import { TelegramAvisoScheduler } from '../src/telegram-ubicacion/telegram-aviso.scheduler';
import { Usuarios } from '../src/users/entities/user.entity';

const IDS = {
  admin: '00000000-0000-4000-8000-0000000000a1',
  jefe: '11111111-1111-4111-8111-1111111111a1',
  userModelo: '22222222-2222-4222-8222-2222222222a1',
  modelo: '33333333-3333-4333-8333-3333333333a1',
  userOtra: '22222222-2222-4222-8222-2222222222a2',
  otra: '33333333-3333-4333-8333-3333333333a2',
  userChofer: '44444444-4444-4444-8444-4444444444a1',
  chofer: '55555555-5555-4555-8555-5555555555a1',
  servicio: '77777777-7777-4777-8777-7777777777a1',
  viaje: '88888888-8888-4888-8888-8888888888a1',
} as const;

const SECRETO = 'e2e-secreto-del-webhook-0123456789';
const api = '/api/v1';
const CHAT = 777_001;
const OTRO_CHAT = 999_002;

/** Segundos de Unix, como los pone Telegram en `date` y `edit_date`. */
const ahoraS = () => Math.floor(Date.now() / 1000);

type Sesion = { cookies: string[]; csrf: string };

/**
 * Ubicacion por Telegram contra PostgreSQL real, con la Bot API sustituida por
 * una falsa. Todo entra por HTTP, como entraria Telegram: el webhook con su
 * secreto y la modelo con su sesion web.
 *
 * Lo que no se puede ver aqui es a Telegram de verdad: los formatos de update
 * de una comparticion en tiempo real estan escritos de la documentacion de la
 * Bot API, no capturados de un bot.
 */
describe('ubicacion por Telegram (PostgreSQL)', () => {
  let moduleFixture: TestingModule;
  let app: INestApplication;
  let dataSource: DataSource;
  let auth: AuthService;
  let servicios: ServicesService;
  let scheduler: TelegramAvisoScheduler;
  let emitToEmployee: jest.SpyInstance;
  let emitToBoss: jest.SpyInstance;
  const telegram = new TelegramApiFalsa();
  const notifications = {
    notificar: jest.fn().mockResolvedValue(1),
    notificarJefeServicioPendiente: jest.fn().mockResolvedValue(undefined),
  };
  const entorno = { ...process.env };

  beforeAll(async () => {
    process.env.TELEGRAM_MODO = 'webhook';
    process.env.TELEGRAM_BOT_TOKEN = '123456:token-e2e';
    process.env.TELEGRAM_BOT_USERNAME = 'colombia_sexys_e2e_bot';
    process.env.TELEGRAM_WEBHOOK_SECRET = SECRETO;
    // Con la variable fijada, `AppModule` valida su esquema al importarse.
    const { AppModule } = await import('../src/app.module');

    moduleFixture = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(TelegramApi)
      .useValue(telegram)
      .overrideProvider(NotificationsService)
      .useValue(notifications)
      .compile();

    app = moduleFixture.createNestApplication();
    app.use(cookieParser(process.env.COOKIE_SECRET));
    app.useGlobalPipes(new ValidationPipe(opcionesDeValidacion()));
    app.setGlobalPrefix('api', {
      exclude: [
        { path: 'health/live', method: RequestMethod.GET },
        { path: 'health/ready', method: RequestMethod.GET },
      ],
    });
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    await app.init();

    dataSource = moduleFixture.get(DataSource);
    auth = moduleFixture.get(AuthService);
    servicios = moduleFixture.get(ServicesService);
    scheduler = moduleFixture.get(TelegramAvisoScheduler);
    const realtime = moduleFixture.get(RealtimeEventsService);
    emitToEmployee = jest.spyOn(realtime, 'emitToEmployee');
    emitToBoss = jest.spyOn(realtime, 'emitToBoss');

    await dataSource.query(
      'TRUNCATE TABLE "usuarios", "clientes", "vinculos_telegram" CASCADE',
    );
    await dataSource.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo)
       VALUES ($1, 'admin-tg@example.com', 'hash', 'admin', 'Admin', true),
              ($2, 'jefe-tg@example.com', 'hash', 'jefe', 'Jefe', true),
              ($3, 'modelo-tg@example.com', 'hash', 'empleada', 'Modelo', true),
              ($4, 'otra-tg@example.com', 'hash', 'empleada', 'Otra', true),
              ($5, 'chofer-tg@example.com', 'hash', 'chofer', 'Chofer', true)`,
      [IDS.admin, IDS.jefe, IDS.userModelo, IDS.userOtra, IDS.userChofer],
    );
    await dataSource.query(
      `INSERT INTO "empleadas"
        (id, usuario_id, nombre_real, nombre_artistico, slug_catalogo,
         precio_base_hora, disponible, catalogo_activo, jefe_id)
       VALUES ($1, $2, 'Modelo Real', 'Modelo Art', 'modelo-tg', 2500, true, true, $3),
              ($4, $5, 'Otra Real', 'Otra Art', 'otra-tg', 2500, true, true, $3)`,
      [IDS.modelo, IDS.userModelo, IDS.jefe, IDS.otra, IDS.userOtra],
    );
    // Un chofer a 500 m de donde estara la modelo, con ubicacion fresca.
    await dataSource.query(
      `INSERT INTO "choferes"
        (id, usuario_id, nombre, telefono, disponible, ubicacion_lat,
         ubicacion_lng, ultima_ubicacion_at)
       VALUES ($1, $2, 'Chofer', '5550000000', true, 20.5945, -100.39, now())`,
      [IDS.chofer, IDS.userChofer],
    );
    await dataSource.query(
      `INSERT INTO "servicios"
        (id, empleada_id, jefe_id, metodo_pago, duracion_pactada_horas,
         ubicacion_cliente_lat, ubicacion_cliente_lng,
         precio_base_hora_pactado, estado, estado_operativo, service_type)
       VALUES ($1, $2, $3, 'efectivo', 2, 20.6, -100.4, 2500, 'pendiente',
               'preparado', 'individual')`,
      [IDS.servicio, IDS.modelo, IDS.jefe],
    );
    await dataSource.query(
      `INSERT INTO viajes (id, servicio_id, tipo, zona, tarifa, estado)
       VALUES ($1, $2, 'ida', 'montecarlo', 100, 'notificado')`,
      [IDS.viaje, IDS.servicio],
    );
  });

  afterAll(async () => {
    await app?.close();
    for (const clave of Object.keys(process.env)) {
      if (clave.startsWith('TELEGRAM_')) delete process.env[clave];
    }
    Object.assign(process.env, entorno);
  });

  // ------------------------------------------------------------------ ayudas

  function cookieFirmada(nombre: string, valor: string): string {
    const firma = createHmac('sha256', process.env.COOKIE_SECRET as string)
      .update(valor)
      .digest('base64')
      .replace(/=+$/, '');
    return `${nombre}=${encodeURIComponent(`s:${valor}.${firma}`)}`;
  }

  async function sesion(usuarioId: string): Promise<Sesion> {
    const usuario = await dataSource
      .getRepository(Usuarios)
      .findOneByOrFail({ id: usuarioId });
    const { accessToken } = await auth.issueSessionFor(usuario, 'e2e-telegram');
    const csrf = `csrf-${usuarioId.slice(-6)}`;
    return {
      cookies: [
        cookieFirmada('access_token', accessToken),
        `csrf_token=${csrf}`,
      ],
      csrf,
    };
  }

  const webhook = (update: object, secreto: string | null = SECRETO) => {
    const req = request(app.getHttpServer()).post(`${api}/telegram/webhook`);
    if (secreto !== null) req.set('X-Telegram-Bot-Api-Secret-Token', secreto);
    return req.send(update);
  };

  const mensaje = (chat: number, extra: object, id = 10) => ({
    update_id: Math.floor(Math.random() * 1e9),
    message: {
      message_id: id,
      chat: { id: chat, type: 'private' },
      date: ahoraS(),
      ...extra,
    },
  });

  const edicion = (chat: number, editDate: number, lat: number, id = 10) => ({
    update_id: Math.floor(Math.random() * 1e9),
    edited_message: {
      message_id: id,
      chat: { id: chat, type: 'private' },
      date: ahoraS() - 600,
      edit_date: editDate,
      location: { latitude: lat, longitude: -100.39, live_period: 28800 },
    },
  });

  async function vinculo() {
    const [fila] = await dataSource.query(
      `SELECT * FROM vinculos_telegram WHERE empleada_id = $1`,
      [IDS.modelo],
    );
    return fila as Record<string, any> | undefined;
  }

  async function empleada(id: string = IDS.modelo) {
    const [fila] = await dataSource.query(
      `SELECT ubicacion_lat AS lat, ultima_ubicacion_at AS marca
         FROM empleadas WHERE id = $1`,
      [id],
    );
    return fila as { lat: number | null; marca: Date | null };
  }

  // ------------------------------------------------------------------- tests

  describe('webhook', () => {
    it('sin el secreto, o con uno malo, responde 401 y no procesa nada', async () => {
      const update = mensaje(CHAT, { text: '/start cualquiera' });
      await webhook(update, null).expect(401);
      await webhook(update, 'secreto-equivocado-0123456789').expect(401);
      expect(telegram.enviados).toHaveLength(0);
    });

    it('un chat no vinculado no mueve nada, aunque traiga ubicacion', async () => {
      const antes = await empleada();

      await webhook(
        mensaje(OTRO_CHAT, {
          location: { latitude: 20.5, longitude: -100.3, live_period: 28800 },
        }),
      ).expect(200);

      expect(await empleada()).toEqual(antes);
      expect(await vinculo()).toBeUndefined();
    });

    it('basura con el secreto correcto se responde 200 sin lanzar', async () => {
      await webhook({ cualquier: 'cosa' }).expect(200);
    });
  });

  describe('vinculacion', () => {
    let modelo: Sesion;
    let codigo: string;

    beforeAll(async () => {
      modelo = await sesion(IDS.userModelo);
    });

    it('la modelo pide un codigo y recibe los dos enlaces', async () => {
      const res = await request(app.getHttpServer())
        .post(`${api}/employee-portal/telegram/codigo`)
        .set('Cookie', modelo.cookies)
        .set('x-csrf-token', modelo.csrf)
        .expect(200);

      codigo = new URL(res.body.enlace).searchParams.get('start')!;
      expect(res.body.enlace).toMatch(
        /^https:\/\/t\.me\/colombia_sexys_e2e_bot\?start=/,
      );
      expect(res.body.enlaceApp).toBe(
        `tg://resolve?domain=colombia_sexys_e2e_bot&start=${codigo}`,
      );
      const fila = await vinculo();
      expect(fila!.codigo_hash).toHaveLength(64);
      expect(JSON.stringify(fila)).not.toContain(codigo);
    });

    it('un jefe no puede pedir el codigo: es de la modelo', async () => {
      const jefe = await sesion(IDS.jefe);
      await request(app.getHttpServer())
        .post(`${api}/employee-portal/telegram/codigo`)
        .set('Cookie', jefe.cookies)
        .set('x-csrf-token', jefe.csrf)
        .expect(403);
    });

    it('/start con el codigo vincula el chat y el bot explica como compartir', async () => {
      await webhook(mensaje(CHAT, { text: `/start ${codigo}` })).expect(200);

      const fila = await vinculo();
      expect(fila!.chat_id).toBe(String(CHAT));
      expect(fila!.codigo_hash).toBeNull();
      expect(telegram.enviados.at(-1)).toMatchObject({
        chatId: String(CHAT),
        texto: expect.stringContaining('Compartir ubicación en tiempo real'),
      });

      const estado = await request(app.getHttpServer())
        .get(`${api}/employee-portal/telegram`)
        .set('Cookie', modelo.cookies)
        .expect(200);
      expect(estado.body).toMatchObject({
        disponible: true,
        estado: 'sin_compartir',
        motivo: 'nunca',
      });
    });

    it('el mismo codigo no sirve dos veces ni desde otro chat', async () => {
      await webhook(mensaje(OTRO_CHAT, { text: `/start ${codigo}` })).expect(
        200,
      );

      expect((await vinculo())!.chat_id).toBe(String(CHAT));
      expect(telegram.enviados.at(-1)!.texto).toContain('ya no sirve');
    });
  });

  describe('ubicacion en vivo', () => {
    it('antes de compartir, el reparto espera: no hay ubicacion de la modelo', async () => {
      await servicios.dispatchViaje(IDS.viaje);

      const [viaje] = await dataSource.query(
        `SELECT chofer_id FROM viajes WHERE id = $1`,
        [IDS.viaje],
      );
      expect(viaje.chofer_id).toBeNull();
    });

    it('al empezar la ubicacion en tiempo real se guarda y el reparto ya la usa', async () => {
      const inicio = ahoraS();
      await webhook({
        update_id: 1,
        message: {
          message_id: 10,
          chat: { id: CHAT, type: 'private' },
          date: inicio,
          location: { latitude: 20.59, longitude: -100.39, live_period: 28800 },
        },
      }).expect(200);

      const modelo = await empleada();
      expect(Number(modelo.lat)).toBeCloseTo(20.59, 5);
      expect(modelo.marca).not.toBeNull();
      const fila = await vinculo();
      expect(fila!.live_mensaje_id).toBe('10');
      expect(fila!.live_periodo_s).toBe(28800);

      await servicios.dispatchViaje(IDS.viaje);
      const [viaje] = await dataSource.query(
        `SELECT chofer_id FROM viajes WHERE id = $1`,
        [IDS.viaje],
      );
      expect(viaje.chofer_id).toBe(IDS.chofer);

      const sesionModelo = await sesion(IDS.userModelo);
      const estado = await request(app.getHttpServer())
        .get(`${api}/employee-portal/telegram`)
        .set('Cookie', sesionModelo.cookies)
        .expect(200);
      expect(estado.body.estado).toBe('compartiendo');
    });

    it('una edicion mas nueva mueve la posicion; una mas vieja se descarta', async () => {
      const base = ahoraS();
      await webhook(edicion(CHAT, base + 120, 20.7)).expect(200);
      expect(Number((await empleada()).lat)).toBeCloseTo(20.7, 5);

      // Llega tarde: su marca es anterior a la ya aceptada.
      await webhook(edicion(CHAT, base + 60, 20.8)).expect(200);
      expect(Number((await empleada()).lat)).toBeCloseTo(20.7, 5);
    });

    it('la comparticion detenida se anota y el estado lo dice', async () => {
      await webhook({
        update_id: 9,
        edited_message: {
          message_id: 10,
          chat: { id: CHAT, type: 'private' },
          date: ahoraS() - 600,
          edit_date: ahoraS() + 300,
          location: { latitude: 20.7, longitude: -100.39 },
        },
      }).expect(200);

      expect((await vinculo())!.detenida_at).not.toBeNull();
      const sesionModelo = await sesion(IDS.userModelo);
      const estado = await request(app.getHttpServer())
        .get(`${api}/employee-portal/telegram`)
        .set('Cookie', sesionModelo.cookies);
      expect(estado.body).toMatchObject({
        estado: 'sin_compartir',
        motivo: 'detenida',
      });
    });

    it('guarda la ubicacion aunque la modelo este fuera de jornada', async () => {
      await dataSource.query(
        `UPDATE usuarios SET en_jornada = false WHERE id = $1`,
        [IDS.userModelo],
      );

      await webhook(edicion(CHAT, ahoraS() + 600, 20.65)).expect(200);

      expect(Number((await empleada()).lat)).toBeCloseTo(20.65, 5);
      await dataSource.query(
        `UPDATE usuarios SET en_jornada = true WHERE id = $1`,
        [IDS.userModelo],
      );
    });
  });

  describe('aviso por falta de ubicacion', () => {
    const silenciar = (minutos: number) =>
      dataSource.query(
        `UPDATE empleadas SET ultima_ubicacion_at = now() - make_interval(mins => $2)
          WHERE id = $1`,
        [IDS.modelo, minutos],
      );

    const reiniciarEpisodio = () =>
      dataSource.query(
        `UPDATE vinculos_telegram
            SET vinculado_at = now() - interval '2 hours',
                bloqueado_at = NULL, ultimo_aviso_at = NULL,
                avisos_en_episodio = 0
          WHERE empleada_id = $1`,
        [IDS.modelo],
      );

    const envejecerAviso = () =>
      dataSource.query(
        `UPDATE vinculos_telegram
            SET ultimo_aviso_at = now() - interval '11 minutes'
          WHERE empleada_id = $1`,
        [IDS.modelo],
      );

    beforeEach(async () => {
      jest.clearAllMocks();
      emitToEmployee.mockClear();
      emitToBoss.mockClear();
      telegram.enviados.length = 0;
      telegram.bloqueados.clear();
      await reiniciarEpisodio();
    });

    it('con una ubicacion fresca no hay aviso', async () => {
      await silenciar(2);
      await scheduler.runCycle();
      expect(notifications.notificar).not.toHaveBeenCalled();
    });

    it('con mas silencio que el umbral avisa por push, por SSE, al jefe y por el bot', async () => {
      await silenciar(12);

      await scheduler.runCycle();

      expect(notifications.notificar).toHaveBeenCalledTimes(1);
      expect(notifications.notificar).toHaveBeenCalledWith(
        IDS.userModelo,
        expect.objectContaining({
          url: '/empleada/portal',
          tag: 'ubicacion-modelo',
        }),
      );
      expect(emitToEmployee).toHaveBeenCalledWith(
        IDS.modelo,
        expect.objectContaining({ type: 'EMPLOYEE_TELEGRAM_UBICACION' }),
      );
      expect(emitToBoss).toHaveBeenCalledWith(
        IDS.jefe,
        expect.objectContaining({ type: 'EMPLOYEE_TELEGRAM_UBICACION' }),
      );
      expect(telegram.enviados).toHaveLength(1);
      expect(telegram.enviados[0].opciones).toEqual({ botonUbicacion: true });
    });

    it('fuera de jornada no se avisa', async () => {
      await silenciar(12);
      await dataSource.query(
        `UPDATE usuarios SET en_jornada = false WHERE id = $1`,
        [IDS.userModelo],
      );

      await scheduler.runCycle();

      expect(notifications.notificar).not.toHaveBeenCalled();
      expect(telegram.enviados).toHaveLength(0);
      await dataSource.query(
        `UPDATE usuarios SET en_jornada = true WHERE id = $1`,
        [IDS.userModelo],
      );
    });

    it('con el bot bloqueado no se avisa', async () => {
      await silenciar(12);
      await dataSource.query(
        `UPDATE vinculos_telegram SET bloqueado_at = now() WHERE empleada_id = $1`,
        [IDS.modelo],
      );

      await scheduler.runCycle();

      expect(notifications.notificar).not.toHaveBeenCalled();
    });

    it('el reaviso espera el enfriamiento y no pasa de tres por episodio', async () => {
      await silenciar(12);

      await scheduler.runCycle();
      await scheduler.runCycle(); // sin enfriamiento: no sale
      expect(notifications.notificar).toHaveBeenCalledTimes(1);

      await envejecerAviso();
      await scheduler.runCycle();
      await envejecerAviso();
      await scheduler.runCycle();
      expect(notifications.notificar).toHaveBeenCalledTimes(3);

      await envejecerAviso();
      await scheduler.runCycle(); // el cuarto supera el maximo
      expect(notifications.notificar).toHaveBeenCalledTimes(3);
      expect((await vinculo())!.avisos_en_episodio).toBe(3);

      // Al jefe solo le llego el primero.
      expect(emitToBoss).toHaveBeenCalledTimes(1);
    });

    it('si llega una ubicacion el episodio se reinicia y el siguiente silencio avisa de nuevo', async () => {
      await silenciar(12);
      await scheduler.runCycle();
      await envejecerAviso();
      await scheduler.runCycle();
      expect((await vinculo())!.avisos_en_episodio).toBe(2);

      // Pasa un rato y llega una ubicacion por cualquier via (aqui, hace dos
      // minutos), posterior al ultimo aviso: la modelo vuelve a estar al dia...
      await dataSource.query(
        `UPDATE vinculos_telegram
            SET ultimo_aviso_at = now() - interval '30 minutes'
          WHERE empleada_id = $1`,
        [IDS.modelo],
      );
      await silenciar(2);
      await scheduler.runCycle();
      expect(notifications.notificar).toHaveBeenCalledTimes(2);

      // ...y vuelve a callarse: es un episodio nuevo, con el contador en uno.
      await silenciar(12);
      await scheduler.runCycle();
      expect(notifications.notificar).toHaveBeenCalledTimes(3);
      expect((await vinculo())!.avisos_en_episodio).toBe(1);
    });

    it('un bot que responde 403 se marca bloqueado y el push ya habia salido', async () => {
      await silenciar(12);
      telegram.bloqueados.add(String(CHAT));

      await scheduler.runCycle();

      expect(notifications.notificar).toHaveBeenCalledTimes(1);
      expect((await vinculo())!.bloqueado_at).not.toBeNull();
    });
  });

  describe('desvincular', () => {
    it('el admin desvincula desde la ficha, y la ficha muestra el estado', async () => {
      const admin = await sesion(IDS.admin);

      const ficha = await request(app.getHttpServer())
        .get(`${api}/employees/${IDS.modelo}`)
        .set('Cookie', admin.cookies)
        .expect(200);
      expect(ficha.body.ubicacionTelegram.estado).not.toBe('sin_vincular');

      await request(app.getHttpServer())
        .delete(`${api}/employees/${IDS.modelo}/telegram`)
        .set('Cookie', admin.cookies)
        .set('x-csrf-token', admin.csrf)
        .expect(200);

      expect(await vinculo()).toBeUndefined();
    });

    it('un jefe no puede desvincular desde la ficha', async () => {
      const jefe = await sesion(IDS.jefe);
      await request(app.getHttpServer())
        .delete(`${api}/employees/${IDS.modelo}/telegram`)
        .set('Cookie', jefe.cookies)
        .set('x-csrf-token', jefe.csrf)
        .expect(403);
    });

    it('la modelo se desvincula sola', async () => {
      const otra = await sesion(IDS.userOtra);
      await dataSource.query(
        `INSERT INTO vinculos_telegram (empleada_id, chat_id, vinculado_at)
         VALUES ($1, $2, now())`,
        [IDS.otra, OTRO_CHAT],
      );

      await request(app.getHttpServer())
        .delete(`${api}/employee-portal/telegram`)
        .set('Cookie', otra.cookies)
        .set('x-csrf-token', otra.csrf)
        .expect(200);

      const filas = await dataSource.query(
        `SELECT 1 FROM vinculos_telegram WHERE empleada_id = $1`,
        [IDS.otra],
      );
      expect(filas).toHaveLength(0);
    });
  });
});
