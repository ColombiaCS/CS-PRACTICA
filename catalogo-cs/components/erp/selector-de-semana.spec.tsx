/** @jest-environment jsdom */

import { render, screen } from "@testing-library/react";
import SelectorDeSemana, { semanaVecina } from "./selector-de-semana";

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...resto }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...resto}>
      {children}
    </a>
  ),
}));

const hrefPara = (inicio: string, fin: string) => `/destino?start=${inicio}&end=${fin}`;

describe("semanaVecina", () => {
  const hoy = new Date("2026-12-02T18:00:00Z"); // miercoles de la semana 30 nov a 6 dic

  it("la anterior y la siguiente son semanas completas de lunes a domingo", () => {
    expect(semanaVecina("2026-11-23", -1, hoy)).toEqual({
      startDate: "2026-11-16",
      endDate: "2026-11-22",
    });
    expect(semanaVecina("2026-11-23", 1, hoy)).toEqual({
      startDate: "2026-11-30",
      endDate: "2026-12-06",
    });
  });

  it("cruza el cambio de año sin saltarse ni repetir semanas", () => {
    expect(semanaVecina("2026-12-28", 1, new Date("2027-02-01T12:00:00Z"))).toEqual({
      startDate: "2027-01-04",
      endDate: "2027-01-10",
    });
  });

  it("no ofrece una semana futura", () => {
    expect(semanaVecina("2026-11-30", 1, hoy)).toBeNull();
  });
});

describe("SelectorDeSemana", () => {
  beforeEach(() => {
    jest.useFakeTimers().setSystemTime(new Date("2026-12-02T18:00:00Z"));
  });
  afterEach(() => jest.useRealTimers());

  it("lleva a las semanas vecinas conservando el resto de la direccion", () => {
    render(<SelectorDeSemana startDate="2026-11-23" endDate="2026-11-29" hrefPara={hrefPara} />);
    expect(screen.getByRole("link", { name: "Semana anterior" }).getAttribute("href")).toBe(
      "/destino?start=2026-11-16&end=2026-11-22",
    );
    expect(screen.getByRole("link", { name: "Semana siguiente" }).getAttribute("href")).toBe(
      "/destino?start=2026-11-30&end=2026-12-06",
    );
    expect(screen.getByRole("link", { name: "Esta semana" })).toBeTruthy();
  });

  it("en la semana en curso no hay siguiente ni enlace de regreso", () => {
    render(<SelectorDeSemana startDate="2026-11-30" endDate="2026-12-06" hrefPara={hrefPara} />);
    expect(screen.queryByRole("link", { name: "Semana siguiente" })).toBeNull();
    expect(screen.queryByRole("link", { name: "Esta semana" })).toBeNull();
    expect(screen.getByText("Semana 49")).toBeTruthy();
  });

  it("escribe el rango con fechas del calendario, sin correrlo por zona horaria", () => {
    render(<SelectorDeSemana startDate="2026-11-23" endDate="2026-11-29" hrefPara={hrefPara} />);
    expect(screen.getByText(/23 nov.* al 29 nov/)).toBeTruthy();
  });
});
