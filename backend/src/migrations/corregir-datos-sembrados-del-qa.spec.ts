import { CorregirDatosSembradosDelQA1900000000012 } from './1900000000012-CorregirDatosSembradosDelQA';

function sqlDe(llamadas: unknown[][]) {
  return llamadas.map(([sentencia]) => String(sentencia)).join('\n');
}

describe('CorregirDatosSembradosDelQA migration', () => {
  it('crea el disparador de updated_at de forma repetible', async () => {
    const query = jest.fn();
    await new CorregirDatosSembradosDelQA1900000000012().up({ query } as never);

    const sql = sqlDe(query.mock.calls);
    expect(sql).toContain(
      'CREATE OR REPLACE FUNCTION touch_servicios_updated_at',
    );
    expect(sql).toContain(
      'DROP TRIGGER IF EXISTS trg_servicios_touch_updated_at',
    );
    expect(sql).toContain('BEFORE UPDATE ON servicios');
  });

  it('solo convierte las opciones que son cadenas sueltas', async () => {
    const query = jest.fn();
    await new CorregirDatosSembradosDelQA1900000000012().up({ query } as never);

    const sql = sqlDe(query.mock.calls);
    expect(sql).toContain("jsonb_typeof(e.o) = 'string'");
    expect(sql).toContain("jsonb_build_object('text'");
  });

  it('reescribe el reglamento solo mientras conserve el texto original', async () => {
    const query = jest.fn();
    await new CorregirDatosSembradosDelQA1900000000012().up({ query } as never);

    const reglamento = query.mock.calls.find(([sentencia]) =>
      String(sentencia).includes('UPDATE employee_regulations'),
    );
    expect(String(reglamento?.[0])).toContain("LIKE '%manipular alimentos%'");
    // El texto nuevo ya no habla del negocio equivocado.
    expect(String(reglamento?.[1][0])).not.toMatch(
      /alimento|receta|ingrediente/i,
    );
  });

  it('el down retira el disparador y su funcion', async () => {
    const query = jest.fn();
    await new CorregirDatosSembradosDelQA1900000000012().down({
      query,
    } as never);

    const sql = sqlDe(query.mock.calls);
    expect(sql).toContain('DROP TRIGGER IF EXISTS');
    expect(sql).toContain('DROP FUNCTION IF EXISTS');
  });
});
