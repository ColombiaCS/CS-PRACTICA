import { leerZonas } from "./zonas-de-tarifa";

describe("leerZonas", () => {
  it("lee una zona por linea con radio por defecto", () => {
    const { zonas, errores } = leerZonas("Centro; 20.5888; -100.3899; 120");
    expect(errores).toEqual([]);
    expect(zonas).toEqual([
      { nombre: "Centro", centroLat: 20.5888, centroLng: -100.3899, radioM: 800, precio: 120, prioridad: 0 },
    ]);
  });

  it("acepta tabuladores, comas decimales y radio propio", () => {
    const { zonas } = leerZonas("El Refugio\t20,6\t-100,4\t150,5\t1200");
    expect(zonas[0]).toMatchObject({ centroLat: 20.6, precio: 150.5, radioM: 1200 });
  });

  it("ignora lineas vacias y reporta las malas con su numero", () => {
    const { zonas, errores } = leerZonas("Centro;20.5;-100.4;100\n\nMala;abc;-100;100\nCorta;1;2");
    expect(zonas).toHaveLength(1);
    expect(errores).toEqual([
      "Línea 3: latitud inválida.",
      "Línea 4: faltan campos (nombre; latitud; longitud; precio).",
    ]);
  });

  it("rechaza precio negativo y radio fuera de rango", () => {
    const { errores } = leerZonas("Zona A;20;-100;-5\nZona B;20;-100;50;10");
    expect(errores).toEqual(["Línea 1: precio inválido.", "Línea 2: el radio va de 50 a 50000 metros."]);
  });
});
