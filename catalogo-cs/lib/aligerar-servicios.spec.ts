import {
  aligerarServicio,
  LARGO_EXTRACTO_NOTA,
} from "@/lib/aligerar-servicios";
import type { Service } from "@/lib/types";

function servicioCompleto(): Service {
  return {
    id: "s1",
    estado: "en_curso",
    notas: "nota",
    empleada: {
      id: "e1",
      nombreArtistico: "Ana",
      fotoPerfilUrl: "https://cdn/ana.jpg",
      descripcion: "x".repeat(500),
      estiloHabla: "y".repeat(500),
      linkX: "https://x.com/ana",
      contactLabel: "contacto",
      politicaBesos: "si",
    },
    viajes: [
      {
        id: "v1",
        tipo: "ida",
        chofer: {
          id: "c1",
          nombre: "Luis",
          vehiculoMarca: "Kia",
          vehiculoModelo: "Rio",
          vehiculoColor: "Gris",
          vehiculoPlaca: "ABC123",
          rechazosConsecutivos: 3,
          ultimoRechazoAt: "2026-12-01T00:00:00Z",
        },
        passengers: [{ id: "p1", employee: { id: "e1" } }],
      },
    ],
    participantes: [{ id: "pa1", employeeId: "e1", employee: { id: "e1" } }],
    receiptValidations: [
      { id: "r1", estado: "validado", jsonIA: { a: 1 }, draftPayload: { b: 2 } },
    ],
  } as unknown as Service;
}

describe("aligerarServicio", () => {
  it("quita lo que el panel no pinta y conserva lo que si", () => {
    const resultado = aligerarServicio(servicioCompleto());

    expect(resultado.empleada).toEqual({
      id: "e1",
      nombreArtistico: "Ana",
      fotoPerfilUrl: "https://cdn/ana.jpg",
    });
    expect(resultado.viajes?.[0]).not.toHaveProperty("passengers");
    expect(resultado.viajes?.[0].chofer).toEqual({
      id: "c1",
      nombre: "Luis",
      vehiculoMarca: "Kia",
      vehiculoModelo: "Rio",
      vehiculoColor: "Gris",
      vehiculoPlaca: "ABC123",
    });
    expect(resultado.participantes?.[0]).not.toHaveProperty("employee");
    expect(resultado.receiptValidations?.[0]).toEqual({
      id: "r1",
      estado: "validado",
    });
    // Lo que no es relacion queda tal cual: la nota la edita el jefe.
    expect(resultado.notas).toBe("nota");
  });

  it("recorta las notas largas a un extracto y lo marca; las cortas pasan enteras", () => {
    const servicio = {
      ...servicioCompleto(),
      notas: "n".repeat(100_000),
      notasJefe: "j".repeat(700),
    };
    const resultado = aligerarServicio(servicio);

    expect(resultado.notas).toHaveLength(LARGO_EXTRACTO_NOTA);
    expect(resultado.notasRecortada).toBe(true);
    expect(resultado.notasJefe).toHaveLength(LARGO_EXTRACTO_NOTA);
    expect(resultado.notasJefeRecortada).toBe(true);
    expect(JSON.stringify(resultado).length).toBeLessThan(10_000);

    const corta = aligerarServicio({ ...servicioCompleto(), notasJefe: "ok" });
    expect(corta.notas).toBe("nota");
    expect(corta.notasRecortada).toBeUndefined();
    expect(corta.notasJefeRecortada).toBeUndefined();
  });

  it("no toca el servicio original", () => {
    const original = servicioCompleto();
    aligerarServicio(original);
    expect(original.empleada).toHaveProperty("descripcion");
    expect(original.viajes?.[0]).toHaveProperty("passengers");
  });

  it("deja pasar un servicio sin relaciones", () => {
    const solo = { id: "s2", estado: "pendiente" } as unknown as Service;
    const resultado = aligerarServicio(solo);
    expect(resultado.id).toBe("s2");
    expect(resultado.viajes).toBeUndefined();
  });

  it("reduce de forma medible el peso de una lista", () => {
    const lista = Array.from({ length: 50 }, servicioCompleto);
    const antes = JSON.stringify(lista).length;
    const despues = JSON.stringify(lista.map(aligerarServicio)).length;
    expect(despues).toBeLessThan(antes * 0.6);
  });
});
