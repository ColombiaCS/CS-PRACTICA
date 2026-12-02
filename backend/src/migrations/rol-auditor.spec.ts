import { RolAuditor1900000000013 } from './1900000000013-RolAuditor';

describe('RolAuditor migration', () => {
  it('agrega el valor auditor al enum con IF NOT EXISTS', async () => {
    const query = jest.fn();
    await new RolAuditor1900000000013().up({ query } as any);

    expect(query).toHaveBeenCalledTimes(1);
    expect(String(query.mock.calls[0][0])).toContain(
      `ALTER TYPE "public"."usuarios_rol_enum" ADD VALUE IF NOT EXISTS 'auditor'`,
    );
  });

  it('down no toca la base', async () => {
    await expect(new RolAuditor1900000000013().down()).resolves.toBeUndefined();
  });
});
