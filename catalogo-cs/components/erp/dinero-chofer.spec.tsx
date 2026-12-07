/** @jest-environment jsdom */

import { act, fireEvent, render, screen } from "@testing-library/react";
import DineroChofer from "./dinero-chofer";
import { formatCurrency } from "@/lib/calculations";
import type { DriverMoneyRow } from "./dinero/types";
import type { DriverLiquidationReport } from "@/components/liquidations/types";

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...resto }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...resto}>
      {children}
    </a>
  ),
}));
jest.mock("@/app/admin/transport/actions", () => ({
  payDriverSettlement: jest.fn(),
  undoDriverSettlement: jest.fn(),
}));
jest.mock("@/app/admin/dinero/actions", () => ({
  crearAjusteDeChofer: jest.fn(),
}));
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));

const reporte: DriverLiquidationReport = {
  driver: { id: "c1", name: "Chofer QA" },
  period: { startDate: "2026-11-23", endDate: "2026-11-29" },
  trips: [
    { id: "v1", tipo: "ida", zona: "Centro", driverPayout: 210, horaFinViaje: "2026-11-24T18:00:00Z" },
    { id: "v2", tipo: "regreso", zona: "Juriquilla", driverPayout: 240, horaFinViaje: null },
  ],
  weeklySettlement: { status: "preview", totalPay: 400, confirmedAt: null },
};

const fila = (parcial: Partial<DriverMoneyRow> = {}): DriverMoneyRow => ({
  driverId: "c1",
  driverName: "Chofer QA",
  outboundCount: 1,
  outboundAmount: 210,
  returnCount: 1,
  returnAmount: 240,
  tripsCount: 2,
  finesTotal: 50,
  totalPay: 400,
  status: "preview",
  confirmedAt: null,
  ...parcial,
});

function pintar(props: Partial<React.ComponentProps<typeof DineroChofer>> = {}) {
  render(
    <DineroChofer
      fila={fila()}
      reporte={reporte}
      startDate="2026-11-23"
      endDate="2026-11-29"
      esAdmin
      {...props}
    />,
  );
}

describe("DineroChofer", () => {
  it("lo que se le paga va primero y la cuenta lo desglosa en ida, regreso y multas", () => {
    pintar();
    expect(screen.getAllByText(formatCurrency(400)).length).toBeGreaterThan(1);
    expect(screen.getByText("Viajes de ida (1)")).toBeTruthy();
    expect(screen.getByText("Viajes de regreso (1)")).toBeTruthy();
    expect(screen.getByText("Multas")).toBeTruthy();
    expect(screen.getByText("Ida - Centro")).toBeTruthy();
  });

  it("el selector de semana usa la direccion del perfil del chofer", () => {
    pintar();
    expect(screen.getByRole("link", { name: "Semana anterior" }).getAttribute("href")).toBe(
      "/admin/drivers/c1?start=2026-11-16&end=2026-11-22",
    );
  });

  it("sin pagar, el admin puede marcar pagado", async () => {
    const { payDriverSettlement } = jest.requireMock("@/app/admin/transport/actions");
    payDriverSettlement.mockResolvedValueOnce({});
    pintar();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Marcar pagado" }));
    });
    expect(payDriverSettlement).toHaveBeenCalledWith("c1", "2026-11-23", "2026-11-29");
  });

  it("pagado, reabrir pide un motivo completo antes de llamar", async () => {
    const { undoDriverSettlement } = jest.requireMock("@/app/admin/transport/actions");
    undoDriverSettlement.mockResolvedValueOnce({});
    pintar({ fila: fila({ status: "paid" }) });

    fireEvent.click(screen.getByRole("button", { name: "Reabrir semana" }));
    fireEvent.change(screen.getByLabelText(/Por qué hay que reabrir/), { target: { value: "corto" } });
    fireEvent.click(screen.getByRole("button", { name: "Reabrir semana" }));
    expect(undoDriverSettlement).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText(/Por qué hay que reabrir/), {
      target: { value: "Faltaba un viaje del martes" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Reabrir semana" }));
    });
    expect(undoDriverSettlement).toHaveBeenCalledWith("c1", "2026-11-23", "Faltaba un viaje del martes");
  });

  it("con soloLectura no ofrece marcar pagado ni reabrir", () => {
    pintar({ esAdmin: false, soloLectura: true, rutaBase: "/auditor" });
    expect(screen.getAllByText(formatCurrency(400)).length).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /Marcar pagado/ })).toBeNull();
    expect(screen.queryByRole("button", { name: /Reabrir/ })).toBeNull();
    expect(screen.getByRole("link", { name: "Semana anterior" }).getAttribute("href")).toBe(
      "/auditor/dinero/chofer/c1?start=2026-11-16&end=2026-11-22",
    );
  });

  it("con soloLectura tampoco reabre una semana pagada", () => {
    pintar({ fila: fila({ status: "paid" }), esAdmin: false, soloLectura: true });
    expect(screen.queryByRole("button", { name: /Reabrir/ })).toBeNull();
  });

  it("un chofer sin viajes en la semana muestra la cuenta en cero, no un error", () => {
    pintar({
      fila: null,
      reporte: { ...reporte, trips: [], weeklySettlement: { status: "preview", totalPay: 0, confirmedAt: null } },
    });
    expect(screen.getByText("Sin viajes finalizados en esta semana.")).toBeTruthy();
  });
});
