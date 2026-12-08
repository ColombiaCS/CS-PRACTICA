import {
  debeMostrarse,
  esRolConTutorial,
  inicioDelRol,
  leerTutorialVisto,
  marcarVisto,
  VERSION_DEL_TUTORIAL,
} from "./tutorial-portal";

describe("tutorial-portal", () => {
  const visto = { version: 1, como: "omitido", en: "2026-01-01T00:00:00.000Z" };

  it.each([null, undefined, [], "texto", 4, { chofer: "x" }, { chofer: { version: 0 } }])(
    "trata %p como no visto",
    (valor) => {
      expect(leerTutorialVisto(valor)).toEqual({});
      expect(debeMostrarse("chofer", leerTutorialVisto(valor))).toBe(true);
    },
  );

  it("lee un valor bien formado y descarta lo ajeno", () => {
    expect(leerTutorialVisto({ chofer: visto, admin: visto })).toEqual({ chofer: visto });
  });

  it("no muestra la version vigente ya vista, omitida o completada", () => {
    expect(debeMostrarse("chofer", { chofer: visto as never })).toBe(false);
    expect(debeMostrarse("chofer", { chofer: { ...visto, como: "completado" } as never })).toBe(false);
  });

  it("vuelve a mostrar si sube la version", () => {
    // Una version vigente anterior (0 no es valida, se simula con un rol cuya version sube).
    const antes = { ...VERSION_DEL_TUTORIAL };
    VERSION_DEL_TUTORIAL.empleada = 2;
    expect(debeMostrarse("empleada", { empleada: visto as never })).toBe(true);
    Object.assign(VERSION_DEL_TUTORIAL, antes);
  });

  it("marcarVisto fusiona sin borrar otros roles", () => {
    const fusionado = marcarVisto({ jefe: visto as never }, "chofer", "completado", new Date("2026-02-02T00:00:00Z"));
    expect(fusionado.jefe).toEqual(visto);
    expect(fusionado.chofer).toEqual({
      version: VERSION_DEL_TUTORIAL.chofer,
      como: "completado",
      en: "2026-02-02T00:00:00.000Z",
    });
  });

  it("conoce los roles y sus pantallas de inicio", () => {
    expect(esRolConTutorial("jefe")).toBe(true);
    expect(esRolConTutorial("admin")).toBe(false);
    expect(inicioDelRol("chofer")).toBe("/chofer/portal");
    expect(inicioDelRol("empleada")).toBe("/empleada/portal");
    expect(inicioDelRol("jefe")).toBe("/jefe");
  });
});
