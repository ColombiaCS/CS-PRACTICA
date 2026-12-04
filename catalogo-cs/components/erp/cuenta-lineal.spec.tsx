/** @jest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/react";
import CuentaLineal, { type FilaLineal } from "./cuenta-lineal";
import { formatCurrency } from "@/lib/calculations";
import type { CuentaDeDinero } from "./dinero/types";

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...resto }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...resto}>
      {children}
    </a>
  ),
}));

/** Suma con signo en centavos: solo para comprobar el fixture, nunca en la pantalla. */
function sumaEnCentavos(filas: Pick<FilaLineal, "signo" | "importe">[]) {
  return (
    filas.reduce(
      (suma, fila) =>
        suma + (fila.signo === "-" ? -1 : 1) * Math.round(fila.importe * 100),
      0,
    ) / 100
  );
}

const ganancia: FilaLineal[] = [
  { clave: "parte", etiqueta: "Su parte de los servicios", signo: "+", importe: 9000 },
  { clave: "extras", etiqueta: "Extras", signo: "+", importe: 2500.1 },
  { clave: "tarjeta", etiqueta: "Comisión de tarjeta sobre extras", signo: "-", importe: 225.05 },
  { clave: "uber", etiqueta: "Reembolso de Uber", signo: "+", importe: 0 },
];

describe("CuentaLineal", () => {
  it("muestra cada fila con su signo y el subtotal con el signo de igual", () => {
    render(
      <CuentaLineal
        titulo="B. Su ganancia"
        filas={ganancia}
        total={{ etiqueta: "Su ganancia", importe: 11275.05 }}
      />,
    );
    expect(screen.getByText("B. Su ganancia")).toBeTruthy();
    expect(screen.getByText("Su parte de los servicios")).toBeTruthy();
    expect(screen.getByText("=")).toBeTruthy();
    expect(screen.getByText("−")).toBeTruthy();
    expect(screen.getAllByText("+")).toHaveLength(2);
  });

  it("una fila en cero no aparece, pero el subtotal siempre", () => {
    render(
      <CuentaLineal
        filas={ganancia}
        total={{ etiqueta: "Total en cero", importe: 0 }}
      />,
    );
    expect(screen.queryByText("Reembolso de Uber")).toBeNull();
    expect(screen.getByText("Total en cero")).toBeTruthy();
    expect(screen.getByText(formatCurrency(0))).toBeTruthy();
  });

  it("el subtotal que se pinta es el que manda el servidor: no lo recalcula", () => {
    render(
      <CuentaLineal
        filas={[{ clave: "a", etiqueta: "A", signo: "+", importe: 100 }]}
        total={{ etiqueta: "Total", importe: 999 }}
      />,
    );
    expect(screen.getByText(formatCurrency(999))).toBeTruthy();
  });

  it("una fila con detalle se abre desde la propia cuenta", () => {
    const abrir = jest.fn();
    render(
      <CuentaLineal
        filas={[
          { clave: "a", etiqueta: "Efectivo compensado", signo: "-", importe: 50, onAbrir: abrir },
          { clave: "b", etiqueta: "Servicios", signo: "+", importe: 80, href: "/x" },
        ]}
        total={{ etiqueta: "Total", importe: 30 }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Efectivo compensado" }));
    expect(abrir).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("link", { name: "Servicios" }).getAttribute("href")).toBe("/x");
  });

  it("la ayuda va debajo de la etiqueta", () => {
    render(
      <CuentaLineal
        filas={[{ clave: "a", etiqueta: "Efectivo", signo: "-", importe: 5, ayuda: "de 10 exigible" }]}
        total={{ etiqueta: "Total", importe: 0 }}
      />,
    );
    expect(screen.getByText("de 10 exigible")).toBeTruthy();
  });
});

describe("cuadre de la cuenta", () => {
  /*
   * El servidor arma cada subtotal sumando sus filas en centavos; aqui se
   * fija ese contrato con una cuenta completa, para que un cambio en las filas
   * que no mueva el subtotal (o al reves) salte en el primer test.
   */
  const cuenta: CuentaDeDinero = {
    generado: {
      filas: [
        { clave: "servicios", etiqueta: "Servicios", signo: "+", importe: 15000 },
        { clave: "promociones", etiqueta: "Promociones", signo: "+", importe: 300 },
        { clave: "extras", etiqueta: "Extras cobrados", signo: "+", importe: 2500 },
        { clave: "transporte", etiqueta: "Transporte", signo: "+", importe: 700 },
      ],
      total: 18500,
      comoSeCobro: { efectivo: 6000, transferencia: 9500, tarjeta: 3000 },
    },
    ganancia: {
      filas: [
        { clave: "parte", etiqueta: "Su parte", signo: "+", importe: 9000 },
        { clave: "extras", etiqueta: "Extras", signo: "+", importe: 2500 },
        { clave: "tarjeta", etiqueta: "Comisión", signo: "-", importe: 225 },
        { clave: "uber", etiqueta: "Uber", signo: "+", importe: 150 },
        { clave: "multas", etiqueta: "Multas", signo: "-", importe: 500 },
      ],
      total: 10925,
      multaNoCubierta: 0,
      diferenciaConLoLiquidado: 0,
    },
    corte: {
      filas: [
        { clave: "ganancia", etiqueta: "Su ganancia", signo: "+", importe: 10925 },
        { clave: "compensado", etiqueta: "Efectivo compensado", signo: "-", importe: 2400 },
        { clave: "abono", etiqueta: "Abono a deuda", signo: "-", importe: 1705 },
      ],
      total: 6820,
      efectivoExigible: 2400,
      porcentajeADeuda: 20,
    },
    pendiente: { efectivoPorEntregar: 0, deudaViva: 1000, efectivoProvisional: 300 },
    saldo: {
      filas: [
        { clave: "se-le-paga", etiqueta: "Se le paga", signo: "+", importe: 6820 },
        { clave: "efectivo", etiqueta: "Efectivo por entregar", signo: "-", importe: 0 },
        { clave: "deuda", etiqueta: "Deuda viva", signo: "-", importe: 1000 },
      ],
      total: 5820,
    },
    paraLaCasa: { comision: 6120, transporteNeto: 120, promocion: 0 },
  };

  it.each(["generado", "ganancia", "corte", "saldo"] as const)(
    "el subtotal de %s es la suma con signo de sus filas",
    (seccion) => {
      const { filas, total } = cuenta[seccion];
      expect(sumaEnCentavos(filas as FilaLineal[])).toBe(total);
    },
  );

  it("la cuenta se encadena: la ganancia entra al corte y se le paga entra al saldo", () => {
    expect(cuenta.corte.filas[0].importe).toBe(cuenta.ganancia.total);
    expect(cuenta.saldo.filas[0].importe).toBe(cuenta.corte.total);
  });
});
