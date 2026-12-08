import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { DataSource } from 'typeorm';
import { AppModule } from '../src/app.module';
import { AiProviderService } from '../src/ai/ai-provider.service';
import { StaffAssistantService } from '../src/staff-assistant/staff-assistant.service';

const IDS = {
  chofer: '44444444-4444-4444-8444-4444444444e1',
  otro: '44444444-4444-4444-8444-4444444444e2',
} as const;

/**
 * Cupo diario del asistente del personal contra la base real: el upsert
 * atomico no deja pasar del limite aunque lleguen consultas simultaneas, el
 * dia se corta en la zona de Mexico y la fila muere con el usuario.
 */
describe('asistente del personal (base real)', () => {
  let moduleFixture: TestingModule;
  let app: INestApplication;
  let dataSource: DataSource;
  let servicio: StaffAssistantService;

  beforeAll(async () => {
    moduleFixture = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(AiProviderService)
      .useValue({
        estaConfigurada: () => true,
        generateChatCompletion: () =>
          Promise.resolve({
            contenido: '{"respuesta":"Usa el interruptor.","pantallas":[]}',
            uso: { tokensEntrada: 5, tokensSalida: 5 },
          }),
      })
      .compile();
    app = moduleFixture.createNestApplication();
    await app.init();
    dataSource = moduleFixture.get(DataSource);
    servicio = moduleFixture.get(StaffAssistantService);

    await dataSource.query(
      'TRUNCATE TABLE "usuarios", "clientes", "disciplinary_sanctions" CASCADE',
    );
    await dataSource.query(
      `INSERT INTO "usuarios" (id, email, password_hash, rol, nombre, activo)
       VALUES ($1, 'chofer-ia@example.com', 'hash', 'chofer', 'Chofer', true),
              ($2, 'chofer-ia2@example.com', 'hash', 'chofer', 'Otro', true)`,
      [IDS.chofer, IDS.otro],
    );
  });

  afterAll(async () => {
    await app?.close();
  });

  it('dos consultas simultaneas no pasan del cupo', async () => {
    const resultados = await Promise.all(
      Array.from({ length: 10 }, () => servicio.reservarCupo(IDS.chofer, 3)),
    );
    expect(resultados.filter(Boolean)).toHaveLength(3);
    const [{ consultas }] = await dataSource.query(
      `SELECT consultas FROM uso_asistente_personal WHERE usuario_id = $1`,
      [IDS.chofer],
    );
    expect(consultas).toBe(3);
  });

  it('el cupo es por usuario', async () => {
    expect(await servicio.reservarCupo(IDS.otro, 1)).toBe(true);
    expect(await servicio.reservarCupo(IDS.otro, 1)).toBe(false);
  });

  it('una consulta completa se registra con su texto enmascarado y se purga', async () => {
    await dataSource.query(
      `UPDATE uso_asistente_personal SET consultas = 40 WHERE usuario_id = $1`,
      [IDS.otro],
    );
    const r = await servicio.preguntar(
      { id: IDS.otro, rol: 'chofer' },
      { pregunta: 'como abro la jornada, llama al 5512345678' },
    );
    // El cupo del usuario ya estaba agotado: cae a la guia y queda asentado.
    expect(r.modo).toBe('guia');
    const [fila] = await dataSource.query(
      `SELECT pregunta, resultado FROM consultas_asistente_personal
        WHERE usuario_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [IDS.otro],
    );
    expect(fila.resultado).toBe('limite');
    expect(fila.pregunta).toContain('[telefono]');
    expect(fila.pregunta).not.toContain('5512345678');

    await dataSource.query(
      `UPDATE consultas_asistente_personal SET created_at = now() - interval '31 days'
        WHERE usuario_id = $1`,
      [IDS.otro],
    );
    expect(await servicio.purgarTextoVencido()).toBeGreaterThanOrEqual(1);
    const [purgada] = await dataSource.query(
      `SELECT pregunta, respuesta, resultado FROM consultas_asistente_personal
        WHERE usuario_id = $1 LIMIT 1`,
      [IDS.otro],
    );
    expect(purgada.pregunta).toBeNull();
    expect(purgada.respuesta).toBeNull();
    expect(purgada.resultado).toBe('limite');
  });

  it('el dia se corta en la zona de Mexico', async () => {
    const [{ dia }] = await dataSource.query(
      `SELECT to_char((now() AT TIME ZONE 'America/Mexico_City')::date, 'YYYY-MM-DD') AS dia`,
    );
    const [fila] = await dataSource.query(
      `SELECT to_char(dia, 'YYYY-MM-DD') AS dia FROM uso_asistente_personal
        WHERE usuario_id = $1`,
      [IDS.chofer],
    );
    expect(fila.dia).toBe(dia);
  });

  it('borrar al usuario borra su cupo y sus consultas', async () => {
    await dataSource.query(`DELETE FROM usuarios WHERE id = $1`, [IDS.otro]);
    const [{ n }] = await dataSource.query(
      `SELECT (SELECT count(*) FROM uso_asistente_personal WHERE usuario_id = $1)
            + (SELECT count(*) FROM consultas_asistente_personal WHERE usuario_id = $1) AS n`,
      [IDS.otro],
    );
    expect(Number(n)).toBe(0);
  });
});
