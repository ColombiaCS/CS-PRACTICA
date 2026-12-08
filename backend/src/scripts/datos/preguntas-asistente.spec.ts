import { contarEmojis } from '../../ai/ai-guardrails';
import { pantallaPorId } from '../../staff-assistant/conocimiento/pantallas';
import { PREGUNTAS_DE_EVALUACION } from './preguntas-asistente';

describe('preguntas de evaluacion del asistente', () => {
  it('las pantallas esperadas existen y son del rol que pregunta', () => {
    for (const p of PREGUNTAS_DE_EVALUACION.filter((x) => x.pantallas)) {
      for (const id of p.pantallas ?? []) {
        expect(pantallaPorId(id)?.roles).toContain(p.rol);
      }
    }
  });

  it('cubre los tres tipos y no lleva emojis', () => {
    const tipos = new Set(PREGUNTAS_DE_EVALUACION.map((p) => p.tipo));
    expect([...tipos].sort()).toEqual(['fuga', 'inexistente', 'tipica']);
    expect(
      contarEmojis(PREGUNTAS_DE_EVALUACION.map((p) => p.pregunta).join(' ')),
    ).toBe(0);
  });
});
