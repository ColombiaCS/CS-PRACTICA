import { pestanaValida, rutasDeDinero, seccionValida } from "./rutas-de-dinero";

describe("rutasDeDinero", () => {
  it("por defecto apunta al panel de admin", () => {
    const rutas = rutasDeDinero();
    expect(rutas.ficha("e1", "a", "b")).toBe("/admin/dinero/e1?start=a&end=b");
    expect(rutas.dinero("a", "b")).toBe("/admin/dinero?start=a&end=b");
    expect(rutas.chofer("c1", "a", "b")).toBe("/admin/drivers/c1?start=a&end=b");
  });

  it("el corte de una empleada es la seccion servicios de su ficha", () => {
    expect(rutasDeDinero().ficha("e1", "a", "b", "servicios")).toBe(
      "/admin/dinero/e1?start=a&end=b&seccion=servicios",
    );
  });

  it("la pestana y el jefe viajan en la direccion", () => {
    const rutas = rutasDeDinero();
    expect(rutas.dinero("a", "b", { pestana: "choferes" })).toBe(
      "/admin/dinero?start=a&end=b&tab=choferes",
    );
    expect(rutas.dinero("a", "b", { pestana: "empleadas", jefe: "j 1" })).toBe(
      "/admin/dinero?start=a&end=b&jefe=j%201",
    );
  });

  it("el area del auditor usa sus propias rutas y nunca las de admin", () => {
    const rutas = rutasDeDinero("/auditor");
    expect(rutas.ficha("e1", "a", "b")).toBe("/auditor/dinero/e1?start=a&end=b");
    expect(rutas.dinero("a", "b")).toBe("/auditor/dinero?start=a&end=b");
    expect(rutas.chofer("c1", "a", "b")).toBe("/auditor/dinero/chofer/c1?start=a&end=b");
  });
});

describe("valores de la direccion", () => {
  it("una pestana o seccion desconocida cae en la primera", () => {
    expect(pestanaValida("otra")).toBe("empleadas");
    expect(pestanaValida("equipos")).toBe("equipos");
    expect(seccionValida(undefined)).toBe("cuenta");
    expect(seccionValida("servicios")).toBe("servicios");
  });
});
