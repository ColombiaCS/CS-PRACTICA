import { inicioParaRol, puedeEntrarEn } from "./roles";

describe("inicioParaRol", () => {
  it.each([
    ["admin", "/admin/dashboard"],
    ["jefe", "/jefe"],
    ["empleada", "/empleada/portal"],
    ["chofer", "/chofer/portal"],
    ["auditor", "/auditor"],
    // La red social es la portada del cliente; los chats quedan en su barra.
    ["cliente", "/feed"],
  ])("manda a %s a %s", (rol, destino) => {
    expect(inicioParaRol(rol)).toBe(destino);
  });

  it.each([null, undefined, "", "desconocido"])(
    "un rol ausente o desconocido (%p) va al login unico, nunca a un area interna",
    (rol) => {
      expect(inicioParaRol(rol)).toBe("/ingresar");
    },
  );
});

describe("puedeEntrarEn", () => {
  it("el cliente no entra en ningun area del personal", () => {
    expect(puedeEntrarEn("admin", "cliente")).toBe(false);
    expect(puedeEntrarEn("jefe", "cliente")).toBe(false);
  });

  it("el auditor entra en su area y en ninguna otra del personal", () => {
    expect(puedeEntrarEn("auditor", "auditor")).toBe(true);
    expect(puedeEntrarEn("admin", "auditor")).toBe(false);
    expect(puedeEntrarEn("jefe", "auditor")).toBe(false);
  });

  it("el admin entra tambien en el area del auditor para previsualizarla", () => {
    expect(puedeEntrarEn("auditor", "admin")).toBe(true);
    expect(puedeEntrarEn("auditor", "jefe")).toBe(false);
    expect(puedeEntrarEn("auditor", "cliente")).toBe(false);
  });

  it("el admin entra tambien en el area del jefe", () => {
    expect(puedeEntrarEn("jefe", "admin")).toBe(true);
    expect(puedeEntrarEn("admin", "jefe")).toBe(false);
  });
});
