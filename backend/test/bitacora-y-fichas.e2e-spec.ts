import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { atribuirCambiosDePerfil } from '../src/common/bitacora/atribuir-cambios';
import { DriverHistoryService } from '../src/drivers/driver-history.service';
import { ServiceRecordService } from '../src/services/service-record.service';
import { StaffHistoryService } from '../src/users/staff-history.service';

const IDS = {
  admin: '00000000-0000-4000-8000-0000000000f1',
  jefe: '11111111-1111-4111-8111-1111111111f1',
  userA: '22222222-2222-4222-8222-2222222222f1',
  userCh1: '22222222-2222-4222-8222-2222222222f2',
  userCh2: '22222222-2222-4222-8222-2222222222f3',
  empA: '33333333-3333-4333-8333-3333333333f1',
  ch1: '55555555-5555-4555-8555-5555555555f1',
  ch2: '55555555-5555-4555-8555-5555555555f2',
  servicio: '77777777-7777-4777-8777-7777777777f1',
  cancelado: '77777777-7777-4777-8777-7777777777f2',
  viajeTomado: '88888888-8888-4888-8888-8888888888f1',
  viajeAjeno: '88888888-8888-4888-8888-8888888888f2',
} as const;

/**
 * La bitacora (migracion `BitacoraDePersonas`) y las fichas de chofer y jefe.
 *
 * Los triggers son la parte que no se puede ver en una prueba unitaria: que la
 * reapertura automatica de jornada se distinga del boton, que la ubicacion no
 * guarde cada pulso del GPS y que la contrasena cambiada quede anotada sin su
 * valor.
 */
describe('bitacora de personas y fichas', () => {
  let moduleFixture: TestingModule;
  let app: INestApplication;
  let dataSource: DataSource;

  beforeAll(async () => {
    moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleFixture.createNestApplication();
    await app.init();
    dataSource = moduleFixture.get(DataSource);

    await dataSource.query(
      'TRUNCATE TABLE "usuarios", "clientes", "choferes" CASCADE',
    );
    await dataSource.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo)
       VALUES ($1, 'admin-bf@example.com', 'hash', 'admin', 'Ana', true),
              ($2, 'jefe-bf@example.com', 'hash', 'jefe', 'Beto', true),
              ($3, 'a-bf@example.com', 'hash', 'empleada', 'A', true),
              ($4, 'ch1-bf@example.com', 'hash', 'chofer', 'Gerardo', true),
              ($5, 'ch2-bf@example.com', 'hash', 'chofer', 'Hugo', true)`,
      [IDS.admin, IDS.jefe, IDS.userA, IDS.userCh1, IDS.userCh2],
    );
    await dataSource.query(
      `INSERT INTO "empleadas"
        (id, usuario_id, nombre_real, nombre_artistico, slug_catalogo,
         precio_base_hora, disponible, catalogo_activo, jefe_id)
       VALUES ($1, $2, 'A Real', 'Aurora', 'a-bf', 2500, true, true, $3)`,
      [IDS.empA, IDS.userA, IDS.jefe],
    );
    await dataSource.query(
      `INSERT INTO "choferes" (id, usuario_id, nombre, telefono, disponible)
       VALUES ($1, $2, 'Gerardo', '4420000001', true),
              ($3, $4, 'Hugo', '4420000002', true)`,
      [IDS.ch1, IDS.userCh1, IDS.ch2, IDS.userCh2],
    );
    const servicio = `INSERT INTO "servicios"
        (id, empleada_id, jefe_id, metodo_pago, duracion_pactada_horas,
         ubicacion_cliente_lat, ubicacion_cliente_lng, precio_base_hora_pactado, estado)
       VALUES ($1, $2, $3, 'efectivo', 2, 20.59, -100.39, 2500, $4)`;
    await dataSource.query(servicio, [
      IDS.servicio,
      IDS.empA,
      IDS.jefe,
      'finalizado',
    ]);
    await dataSource.query(servicio, [
      IDS.cancelado,
      IDS.empA,
      IDS.jefe,
      'cancelado',
    ]);
    await dataSource.query(
      `UPDATE servicios SET motivo_cancelacion = 'rechazado_por_jefe',
              cancelado_por_user_id = $2, cancelado_at = now()
        WHERE id = $1`,
      [IDS.cancelado, IDS.jefe],
    );
    /* Gerardo tomo el de ida; el de regreso se le ofrecio y lo tomo Hugo. */
    await dataSource.query(
      `INSERT INTO viajes (id, servicio_id, chofer_id, tipo, zona, tarifa, estado,
                           hora_notificacion, hora_aceptacion, choferes_notificados)
       VALUES ($1, $3, $4, 'ida', 'domicilio', 300, 'finalizado',
               now() - interval '10 minutes', now() - interval '8 minutes',
               jsonb_build_array($6::text)),
              ($2, $3, $5, 'regreso', 'domicilio', 300, 'finalizado',
               now() - interval '5 minutes', now() - interval '4 minutes',
               jsonb_build_array($6::text, $7::text))`,
      [
        IDS.viajeTomado,
        IDS.viajeAjeno,
        IDS.servicio,
        IDS.ch1,
        IDS.ch2,
        String(IDS.ch1),
        String(IDS.ch2),
      ],
    );
    await dataSource.query(
      `INSERT INTO employee_cash_payments (employee_id, amount, registered_by_user_id, origin)
       VALUES ($1, 800, $2, 'manual')`,
      [IDS.empA, IDS.jefe],
    );
  });

  afterAll(async () => {
    await app.close();
  });

  it('distingue el boton de la reapertura automatica de la jornada', async () => {
    await dataSource.query(
      `UPDATE usuarios SET en_jornada = false, jornada_actualizada_at = now(),
              jornada_motivo = 'cita medica'
        WHERE id = $1`,
      [IDS.userA],
    );
    await dataSource.query(
      `UPDATE usuarios SET en_jornada = true WHERE id = $1`,
      [IDS.userA],
    );
    const filas: Array<{
      en_jornada: boolean;
      motivo: string | null;
      origen: string;
    }> = await dataSource.query(
      `SELECT en_jornada, motivo, origen FROM registro_de_jornada
          WHERE usuario_id = $1 ORDER BY registrado_at, en_jornada`,
      [IDS.userA],
    );
    expect(filas).toEqual([
      { en_jornada: false, motivo: 'cita medica', origen: 'persona' },
      { en_jornada: true, motivo: null, origen: 'sistema' },
    ]);
  });

  it('guarda la ubicacion solo si paso tiempo o se movio de verdad', async () => {
    const mover = (lat: number, segundos: number) =>
      dataSource.query(
        `UPDATE choferes SET ubicacion_lat = $2, ubicacion_lng = -100.39,
                ultima_ubicacion_at = now() + make_interval(secs => $3)
          WHERE id = $1`,
        [IDS.ch1, lat, segundos],
      );
    await mover(20.59, 1);
    await mover(20.5905, 2); // unos 55 m: no cuenta
    await mover(20.6, 3); // mas de 1 km: si cuenta
    const [{ puntos }]: Array<{ puntos: number }> = await dataSource.query(
      `SELECT COUNT(*)::int AS puntos FROM historial_de_ubicacion
        WHERE sujeto_tipo = 'chofer' AND sujeto_id = $1`,
      [IDS.ch1],
    );
    expect(puntos).toBe(2);
  });

  it('anota los cambios de perfil, sin el valor de la contrasena, y su autor', async () => {
    await dataSource.query(
      `UPDATE empleadas SET precio_base_hora = 2800 WHERE id = $1`,
      [IDS.empA],
    );
    await dataSource.query(
      `UPDATE usuarios SET password_hash = 'otro', last_login_at = now() WHERE id = $1`,
      [IDS.userA],
    );
    await atribuirCambiosDePerfil(dataSource, IDS.admin, [
      { entidad: 'empleada', id: IDS.empA },
      { entidad: 'usuario', id: IDS.userA },
    ]);
    const cambios: Array<{
      campo: string;
      antes: string | null;
      despues: string | null;
      actor_user_id: string | null;
    }> = await dataSource.query(
      `SELECT campo, antes, despues, actor_user_id FROM cambios_de_perfil
        WHERE entidad_id IN ($1, $2) ORDER BY campo`,
      [IDS.empA, IDS.userA],
    );
    expect(cambios).toEqual([
      {
        campo: 'password_hash',
        antes: null,
        despues: null,
        actor_user_id: IDS.admin,
      },
      {
        campo: 'precio_base_hora',
        antes: '2500.00',
        despues: '2800.00',
        actor_user_id: IDS.admin,
      },
    ]);
  });

  it('la ficha del chofer cuenta la oferta que no tomo', async () => {
    const h = await moduleFixture.get(DriverHistoryService).build(IDS.ch1);

    expect(h.resumen).toMatchObject({
      viajesTotales: 1,
      completados: 1,
      ofertasRecibidas: 2,
      ofertasNoTomadas: 1,
      tasaDeAceptacion: 50,
      minutosParaAceptar: 2,
    });
    expect(h.modelos).toEqual([
      expect.objectContaining({ nombre: 'Aurora', viajes: 1 }),
    ]);
    expect(
      h.eventos.some(
        (e) =>
          e.titulo === 'Le ofrecieron un viaje y no lo tomó' &&
          e.detalle?.includes('Hugo'),
      ),
    ).toBe(true);
    expect(h.bitacora.ubicaciones).toHaveLength(2);
  });

  it('la ficha del jefe junta lo que hizo sobre otros', async () => {
    const h = await moduleFixture.get(StaffHistoryService).build(IDS.jefe);

    expect(h.resumen).toMatchObject({
      equipo: 1,
      solicitudes: 2,
      rechazados: 1,
      efectivoRegistrado: 800,
    });
    expect(h.equipo).toEqual([
      expect.objectContaining({ nombre: 'Aurora', principal: true }),
    ]);
    const titulos = h.eventos.map((e) => e.titulo);
    expect(titulos).toEqual(
      expect.arrayContaining([
        'Rechazó una solicitud',
        'Registró una entrega de efectivo',
      ]),
    );
  });

  it('el expediente del servicio dice quien hizo cada cosa, con nombre', async () => {
    const records = moduleFixture.get(ServiceRecordService);
    const hecho = await records.build(IDS.servicio);

    expect(hecho.personas.modelo?.nombre).toBe('Aurora');
    expect(hecho.personas.jefe).toMatchObject({ nombre: 'Beto', rol: 'jefe' });
    expect(hecho.viajes.map((v) => [v.tipo, v.chofer?.nombre])).toEqual([
      ['ida', 'Gerardo'],
      ['regreso', 'Hugo'],
    ]);
    expect(hecho.viajes[1].choferesNotificados).toBe(2);
    expect(hecho.eventos.map((e) => e.titulo)).toEqual(
      expect.arrayContaining([
        'El cliente pidió el servicio',
        'Un chofer tomó el viaje',
      ]),
    );

    const caido = await records.build(IDS.cancelado);
    expect(caido.personas.canceladoPor).toBe('Beto (jefe)');
    expect(caido.cancelacion?.motivo).toBe('Rechazado por el jefe');
  });
});
