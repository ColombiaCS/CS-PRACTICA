import {
  eventoAfectaPorAceptar,
  minutosEsperando,
  ordenarPorAntiguedad,
  textoDeEspera,
  urgenciaDeEspera,
} from "@/lib/por-aceptar";

describe("ordenarPorAntiguedad", () => {
  it("pone primero al que mas lleva esperando y no muta la lista", () => {
    const original = [
      { id: "b", createdAt: "2026-12-07T12:10:00.000Z" },
      { id: "a", createdAt: "2026-12-07T12:00:00.000Z" },
      { id: "c", createdAt: "2026-12-07T12:20:00.000Z" },
    ];

    expect(ordenarPorAntiguedad(original).map((s) => s.id)).toEqual([
      "a",
      "b",
      "c",
    ]);
    expect(original.map((s) => s.id)).toEqual(["b", "a", "c"]);
  });
});

describe("espera", () => {
  const ahora = new Date("2026-12-07T12:30:00.000Z").getTime();

  it("cuenta minutos completos y nunca baja de cero", () => {
    expect(minutosEsperando("2026-12-07T12:00:00.000Z", ahora)).toBe(30);
    expect(minutosEsperando("2026-12-07T12:29:31.000Z", ahora)).toBe(0);
    expect(minutosEsperando("2026-12-07T13:00:00.000Z", ahora)).toBe(0);
    expect(minutosEsperando("no es una fecha", ahora)).toBe(0);
  });

  it("sube la urgencia con los minutos", () => {
    expect(urgenciaDeEspera(0)).toBe("normal");
    expect(urgenciaDeEspera(4)).toBe("normal");
    expect(urgenciaDeEspera(5)).toBe("atencion");
    expect(urgenciaDeEspera(14)).toBe("atencion");
    expect(urgenciaDeEspera(15)).toBe("urgente");
  });

  it("redacta la espera en palabras", () => {
    expect(textoDeEspera(0)).toBe("Hace un momento");
    expect(textoDeEspera(12)).toBe("12 min");
    expect(textoDeEspera(60)).toBe("1 h");
    expect(textoDeEspera(125)).toBe("2 h 5 min");
    expect(textoDeEspera(60 * 24)).toBe("1 día");
    expect(textoDeEspera(60 * 24 * 3)).toBe("3 días");
  });
});

describe("eventoAfectaPorAceptar", () => {
  it("reconoce los eventos que cambian la lista", () => {
    for (const tipo of [
      "new_service",
      "service_requested",
      "service_accepted",
      "service_rejected",
      "service_cancelled",
      "manual_service_requested",
      "group_service_request_created",
      "group_location_needs_approval",
    ]) {
      expect(eventoAfectaPorAceptar(tipo)).toBe(true);
    }
  });

  it("ignora el resto, incluido el latido", () => {
    for (const tipo of ["heartbeat", "driver.offer.rejected", "post_pending"]) {
      expect(eventoAfectaPorAceptar(tipo)).toBe(false);
    }
    expect(eventoAfectaPorAceptar(undefined)).toBe(false);
  });
});
