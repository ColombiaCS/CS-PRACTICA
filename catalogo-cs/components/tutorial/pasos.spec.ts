import {
  ANCLAS_DEL_TUTORIAL,
  LARGO_MAXIMO_DEL_TEXTO,
  PASOS_DEL_TUTORIAL,
} from "./pasos";
import type { RolConTutorial } from "@/lib/tutorial-portal";

const ROLES = Object.keys(PASOS_DEL_TUTORIAL) as RolConTutorial[];

describe("pasos del tutorial", () => {
  it("hay un recorrido para chofer, empleada y jefe", () => {
    expect([...ROLES].sort()).toEqual(["chofer", "empleada", "jefe"]);
  });

  it.each(ROLES)("%s tiene entre 5 y 7 pasos con ids unicos", (rol) => {
    const pasos = PASOS_DEL_TUTORIAL[rol];
    expect(pasos.length).toBeGreaterThanOrEqual(5);
    expect(pasos.length).toBeLessThanOrEqual(7);
    expect(new Set(pasos.map((paso) => paso.id)).size).toBe(pasos.length);
  });

  it.each(ROLES)("%s no usa emojis ni textos largos", (rol) => {
    for (const paso of PASOS_DEL_TUTORIAL[rol]) {
      expect(`${paso.titulo} ${paso.texto}`).not.toMatch(/\p{Extended_Pictographic}/u);
      expect(paso.texto.length).toBeLessThanOrEqual(LARGO_MAXIMO_DEL_TEXTO);
      expect(paso.titulo.length).toBeGreaterThan(0);
    }
  });

  it("todas las anclas salen de la lista cerrada y tienen el prefijo de su rol", () => {
    for (const rol of ROLES) {
      for (const paso of PASOS_DEL_TUTORIAL[rol]) {
        for (const ancla of paso.anclas ?? []) {
          expect(ANCLAS_DEL_TUTORIAL).toContain(ancla);
          expect(ancla.startsWith(`${rol}-`)).toBe(true);
        }
      }
    }
  });

  it("la modelo confirma y no acepta: lo autoriza el jefe", () => {
    const texto = PASOS_DEL_TUTORIAL.empleada.map((p) => `${p.titulo} ${p.texto}`).join(" ");
    expect(texto).toMatch(/confirmar/i);
    expect(texto).not.toMatch(/acept/i);
  });

  it("el chofer no lee de Telegram ni de prorrogas", () => {
    const texto = PASOS_DEL_TUTORIAL.chofer.map((p) => `${p.titulo} ${p.texto}`).join(" ");
    expect(texto).not.toMatch(/telegram|pr[oó]rroga/i);
  });
});
