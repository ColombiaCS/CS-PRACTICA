import { DataSource } from 'typeorm';

/**
 * El rol auditor contra el esquema migrado de verdad.
 *
 * Cubre lo que los unitarios no ven: que `1900000000013-RolAuditor` deja el
 * valor en el enum de Postgres y que una cuenta con ese rol se puede guardar.
 * La solo lectura por HTTP la fijan los specs de guards e invariantes.
 */
describe('rol auditor: esquema real', () => {
  let base: DataSource;

  beforeAll(async () => {
    base = new DataSource({
      type: 'postgres',
      host: process.env.DATABASE_HOST,
      port: Number(process.env.DATABASE_PORT),
      username: process.env.DATABASE_USER,
      password: process.env.DATABASE_PASSWORD,
      database: process.env.DATABASE_NAME,
    });
    await base.initialize();
  });

  afterAll(async () => {
    await base.destroy();
  });

  it('el enum usuarios_rol_enum incluye auditor', async () => {
    const filas: Array<{ valor: string }> = await base.query(
      `SELECT e.enumlabel AS valor
         FROM pg_enum e
         JOIN pg_type t ON t.oid = e.enumtypid
        WHERE t.typname = 'usuarios_rol_enum'`,
    );
    expect(filas.map((fila) => fila.valor)).toContain('auditor');
  });

  it('se puede guardar una cuenta auditor', async () => {
    const correo = `auditor.e2e.${Date.now()}@ejemplo.local`;
    const filas: Array<{ rol: string }> = await base.query(
      `INSERT INTO usuarios (email, password_hash, rol, nombre)
       VALUES ($1, 'hash-de-prueba', 'auditor', 'Auditor E2E')
       RETURNING rol`,
      [correo],
    );
    expect(filas[0].rol).toBe('auditor');
    await base.query(`DELETE FROM usuarios WHERE email = $1`, [correo]);
  });
});
