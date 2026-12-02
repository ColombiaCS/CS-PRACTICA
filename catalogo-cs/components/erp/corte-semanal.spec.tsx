/** @jest-environment jsdom */
import { render, screen } from "@testing-library/react";
import CorteSemanal from "./corte-semanal";

it("la tarjeta de deuda usa la deuda pendiente y no el efectivo de las filas", () => {
  render(
    <CorteSemanal
      summary={[]}
      deuda={{ total: 2600, empleadas: 2 }}
      startDate="2026-11-30"
      endDate="2026-12-06"
    />,
  );
  expect(screen.getByText("Deuda pendiente")).toBeTruthy();
  expect(screen.getByText("2 empleadas con saldo abierto")).toBeTruthy();
  expect(screen.queryByText("Sin saldos abiertos")).toBeNull();
});

it("avisa si la cartera no se pudo leer en vez de decir 0", () => {
  render(
    <CorteSemanal
      summary={[]}
      deuda={null}
      startDate="2026-11-30"
      endDate="2026-12-06"
    />,
  );
  expect(screen.getByText("No disponible")).toBeTruthy();
});
