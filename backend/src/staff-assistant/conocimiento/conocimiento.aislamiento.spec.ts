import { contarEmojis } from '../../ai/ai-guardrails';
import {
  PRESUPUESTO_DE_CARACTERES,
  seccionesDelRol,
  textoDelConocimiento,
} from './conocimiento-por-rol';
import { IDS_DE_PANTALLAS, pantallaPorId, pantallasDelRol } from './pantallas';
import { ROLES_CON_GUIA } from './tipos';

const PROHIBIDO =
  /\/api\/|\bXAI\b|\bGROQ\b|\benv\b|docker|[\w.+-]+@[\w-]+\.\w+|\b\d{10}\b|\bnumeric\b|\bjwt\b/i;

describe.each(ROLES_CON_GUIA)('conocimiento del rol %s', (rol) => {
  it('solo contiene secciones que nombran al rol', () => {
    for (const s of seccionesDelRol(rol)) expect(s.roles).toContain(rol);
  });

  it('solo remite a pantallas existentes y del mismo rol', () => {
    for (const s of seccionesDelRol(rol)) {
      for (const id of s.pantallas) {
        expect(IDS_DE_PANTALLAS.has(id)).toBe(true);
        expect(pantallaPorId(id)?.roles).toContain(rol);
      }
    }
  });

  it('no filtra rutas de otros roles', () => {
    const texto = textoDelConocimiento(rol);
    for (const otro of ROLES_CON_GUIA.filter((r) => r !== rol)) {
      expect(texto).not.toContain(`/${otro}/`);
    }
    expect(pantallasDelRol(rol).length).toBeGreaterThan(0);
  });

  it('no incluye claves, infraestructura, contactos ni emojis', () => {
    const texto = textoDelConocimiento(rol);
    expect(texto).not.toMatch(PROHIBIDO);
    expect(contarEmojis(texto)).toBe(0);
  });

  it('cabe en el presupuesto de tamano', () => {
    expect(textoDelConocimiento(rol).length).toBeLessThanOrEqual(
      PRESUPUESTO_DE_CARACTERES[rol],
    );
  });
});

describe('privacidad del chofer', () => {
  it('no explica formulas de pago ni comisiones', () => {
    const texto = textoDelConocimiento('chofer').toLowerCase();
    expect(texto).not.toMatch(/comision|tarifa|formula|porcentaje/);
  });
});

describe('privacidad de la empleada', () => {
  it('no menciona comisiones', () => {
    expect(textoDelConocimiento('empleada').toLowerCase()).not.toMatch(
      /comision|tarifa|formula|porcentaje/,
    );
  });
});
