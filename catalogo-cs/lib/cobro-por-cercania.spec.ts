import {
  advertenciaPorAprobar,
  cobradoComo,
  ubicacionCercaDeVetado,
} from "./cobro-por-cercania";

describe("textos del cobro por cercania", () => {
  it("dice con que lugar se cobro y a cuantos metros, redondeado", () => {
    expect(cobradoComo({ cobradoComoLugarNombre: "Motel Venus", cobradoComoDistanciaM: 44.6 })).toBe(
      "Cobrado como: Motel Venus (a 45 m)",
    );
  });

  it("sin distancia no inventa una", () => {
    expect(cobradoComo({ cobradoComoLugarNombre: "Motel Venus" })).toBe("Cobrado como: Motel Venus");
  });

  it("sin lugar equivalente no hay texto", () => {
    expect(cobradoComo({})).toBeNull();
    expect(ubicacionCercaDeVetado({})).toBeNull();
  });

  it("redacta la advertencia de lugar vetado", () => {
    expect(
      ubicacionCercaDeVetado({ cercaDeVetadoNombre: "Motel Vetado", cercaDeVetadoDistanciaM: 60 }),
    ).toBe("Ubicación cerca de un lugar vetado: Motel Vetado (a 60 m)");
  });

  it("la advertencia pide aprobacion hasta que alguien la apruebe", () => {
    expect(advertenciaPorAprobar({ cercaDeVetadoNombre: "Motel Vetado" })).toBe(true);
    expect(
      advertenciaPorAprobar({
        cercaDeVetadoNombre: "Motel Vetado",
        cercaDeVetadoAprobadoAt: "2026-12-01T10:00:00Z",
      }),
    ).toBe(false);
    expect(advertenciaPorAprobar({})).toBe(false);
  });
});
