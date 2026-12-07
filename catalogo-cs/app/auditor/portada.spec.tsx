/** @jest-environment jsdom */
import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";
import { render, screen } from "@testing-library/react";

import AuditorPage from "./page";

describe("portada del auditor", () => {
  it("enlaza a las cuatro lecturas y no tiene botones", () => {
    render(<AuditorPage />);
    const destinos = screen
      .getAllByRole("link")
      .map((enlace) => enlace.getAttribute("href"));
    expect(destinos).toEqual([
      "/auditor/dinero",
      "/auditor/reportes",
      "/auditor/quejas",
      "/auditor/calificaciones",
    ]);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });
});

/*
 * El auditor no puede abrir /admin: cualquier enlace suyo hacia alla lo
 * devolvería a su portada. Las pantallas de reportes, quejas y calificaciones
 * y sus componentes no pueden nombrar rutas del admin.
 */
function archivos(dir: string): string[] {
  return readdirSync(dir).flatMap((nombre) => {
    const ruta = join(dir, nombre);
    if (statSync(ruta).isDirectory()) return archivos(ruta);
    return /\.(tsx|ts)$/.test(nombre) && !/\.spec\./.test(nombre) ? [ruta] : [];
  });
}

describe("pantallas de lectura del auditor", () => {
  const raiz = join(__dirname, "..", "..");
  const propios = [
    ...["reportes", "quejas", "calificaciones"].flatMap((carpeta) =>
      archivos(join(__dirname, carpeta)),
    ),
    ...archivos(join(raiz, "components", "auditor")),
  ];

  it("encuentra sus archivos", () => {
    expect(propios.length).toBeGreaterThan(5);
  });

  it.each(propios.map((ruta) => [ruta.slice(raiz.length + 1), ruta]))(
    "%s no enlaza a rutas del admin",
    (_nombre, ruta) => {
      const texto = readFileSync(ruta, "utf8");
      expect(texto).not.toMatch(/["'`]\/admin\//);
    },
  );
});
