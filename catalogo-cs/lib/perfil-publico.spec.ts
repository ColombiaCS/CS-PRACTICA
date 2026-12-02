import { slugDelSegmento, slugsPublicos } from "./perfil-publico";

describe("slugsPublicos", () => {
  it("deja los slugs del catalogo y descarta inactivas y fuera de catalogo", () => {
    const slugs = slugsPublicos([
      { slugCatalogo: "valentina", availabilityStatus: "disponible" },
      { slugCatalogo: "camila", catalogoActivo: true },
      { slugCatalogo: "baja", availabilityStatus: "inactiva" },
      { slugCatalogo: "oculta", catalogoActivo: false },
      { slugCatalogo: "" },
      { nombre: "sin slug" },
      null,
    ]);

    expect([...slugs!].sort()).toEqual(["camila", "valentina"]);
  });

  it("devuelve null si la respuesta no es una lista", () => {
    expect(slugsPublicos({ error: "x" })).toBeNull();
    expect(slugsPublicos(undefined)).toBeNull();
  });
});

describe("slugDelSegmento", () => {
  it("decodifica y tolera un porcentaje invalido", () => {
    expect(slugDelSegmento("mar%C3%ADa")).toBe("maría");
    expect(slugDelSegmento("100%")).toBe("100%");
  });
});
