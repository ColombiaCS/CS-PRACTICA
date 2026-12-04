import { formatearRangoDeFechas } from "./locale";

describe("formatearRangoDeFechas", () => {
  it("no deja la fecha ISO a la vista y no la corre un dia por la zona", () => {
    const texto = formatearRangoDeFechas("2026-11-30", "2026-12-06");
    expect(texto).not.toContain("2026-");
    expect(texto).toMatch(/^30 nov al 6 dic/);
    expect(texto).toContain("2026");
  });

  it("repite el anio en los dos extremos solo si el rango cruza de uno a otro", () => {
    const texto = formatearRangoDeFechas("2026-12-28", "2027-01-03");
    expect(texto).toContain("2026");
    expect(texto).toContain("2027");
  });

  it("devuelve el texto tal cual si no es una fecha", () => {
    expect(formatearRangoDeFechas("ayer", "hoy")).toBe("ayer al hoy");
  });
});
