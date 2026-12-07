import { destinoDeFila, fechaHora, nombreOTipo } from "./disciplina-etiquetas";

describe("destinoDeFila", () => {
  it("con servicio abre el caso del auditor", () => {
    expect(destinoDeFila("s1", "employee", "e1")).toBe("/auditor/reportes/caso/s1");
  });

  it("sin servicio abre el expediente de la persona, en el area del auditor", () => {
    expect(destinoDeFila(null, "driver", "c1")).toBe("/auditor/calificaciones/driver/c1");
    expect(destinoDeFila(undefined, "boss", "j1")).toBe("/auditor/calificaciones/boss/j1");
  });
});

describe("nombreOTipo y fechaHora", () => {
  it("cae al tipo de persona si el backend no resolvio el nombre", () => {
    expect(nombreOTipo("Aurora", "employee")).toBe("Aurora");
    expect(nombreOTipo(null, "boss")).toBe("Jefe de zona");
  });

  it("devuelve null si falta la fecha o no se puede leer", () => {
    expect(fechaHora(null)).toBeNull();
    expect(fechaHora("no es fecha")).toBeNull();
    expect(fechaHora("2026-11-10T12:00:00Z")).toContain("2026");
  });
});
