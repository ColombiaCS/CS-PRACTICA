import {
  exigeAccesoDeCliente,
  MODO_POR_DEFECTO,
  textoDeAcceso,
  textoDeRegistro,
  tieneAccesoDeCliente,
} from "./acceso-cliente";

describe("tieneAccesoDeCliente", () => {
  it("solo el acceso concedido pasa, y un backend sin el dato no encierra a nadie", () => {
    expect(tieneAccesoDeCliente("concedido")).toBe(true);
    expect(tieneAccesoDeCliente(undefined)).toBe(true);
    expect(tieneAccesoDeCliente("en_espera")).toBe(false);
    expect(tieneAccesoDeCliente("rechazado")).toBe(false);
    expect(tieneAccesoDeCliente("revocado")).toBe(false);
    // Un cliente sin ficha llega como null: tampoco es concedido.
    expect(tieneAccesoDeCliente(null)).toBe(false);
  });
});

describe("exigeAccesoDeCliente", () => {
  it.each(["/feed", "/chats", "/chats/abc"])("%s exige acceso", (ruta) => {
    expect(exigeAccesoDeCliente(ruta)).toBe(true);
  });
  it.each(["/cuenta", "/", "/modelos/valentina", "/feedback"])(
    "%s no lo exige",
    (ruta) => {
      expect(exigeAccesoDeCliente(ruta)).toBe(false);
    },
  );
});

describe("textoDeAcceso", () => {
  it("la solicitud en espera se explica sin plazos", () => {
    const texto = textoDeAcceso("en_espera");
    expect(texto.titulo).toBe("Solicitud recibida");
    expect(texto.detalle).toMatch(/te avisaremos por correo/);
  });

  it("rechazado, revocado y sin ficha comparten texto y nunca dicen rechazado", () => {
    const textos = (["rechazado", "revocado", null] as const).map(textoDeAcceso);
    expect(new Set(textos.map((t) => t.titulo)).size).toBe(1);
    for (const t of textos) {
      expect(`${t.titulo} ${t.detalle}`).not.toMatch(/rechaz/i);
    }
  });
});

describe("textoDeRegistro", () => {
  it("abierto: el registro de siempre", () => {
    const t = textoDeRegistro(MODO_POR_DEFECTO);
    expect(t.titulo).toBe("Crear cuenta");
    expect(t.cerrado).toBe(false);
  });

  it("exclusivo con lista de espera: solicitar acceso", () => {
    const t = textoDeRegistro({ modo: "exclusivo", listaDeEspera: true });
    expect(t.etiqueta).toBe("Acceso por invitación");
    expect(t.boton).toBe("Solicitar acceso");
    expect(t.cerrado).toBe(false);
  });

  it("exclusivo con la lista cerrada: sin formulario", () => {
    const t = textoDeRegistro({ modo: "exclusivo", listaDeEspera: false });
    expect(t.cerrado).toBe(true);
    expect(t.introduccion).toMatch(/solo admitimos nuevos miembros por invitación/);
  });
});
