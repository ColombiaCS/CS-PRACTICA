import { rutasDeDinero } from "./rutas-de-dinero";

describe("rutasDeDinero", () => {
  it("por defecto apunta al panel de admin con sus nombres historicos", () => {
    const rutas = rutasDeDinero();
    expect(rutas.cortes).toBe("/admin/liquidations");
    expect(rutas.corte("e1", "2026-11-16", "2026-11-22")).toBe(
      "/admin/liquidations/e1?start=2026-11-16&end=2026-11-22",
    );
    expect(rutas.ficha("e1", "a", "b")).toBe("/admin/dinero/e1?start=a&end=b");
    expect(rutas.dinero("a", "b")).toBe("/admin/dinero?start=a&end=b");
  });

  it("el area del auditor usa sus propias rutas y nunca las de admin", () => {
    const rutas = rutasDeDinero("/auditor");
    expect(rutas.cortes).toBe("/auditor/cortes");
    expect(rutas.corte("e1", "a", "b")).toBe("/auditor/cortes/e1?start=a&end=b");
    expect(rutas.ficha("e1", "a", "b")).toBe("/auditor/dinero/e1?start=a&end=b");
    expect(rutas.dinero("a", "b")).toBe("/auditor/dinero?start=a&end=b");
  });
});
