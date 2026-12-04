/** @jest-environment jsdom */
import { act, fireEvent, render, screen } from "@testing-library/react";
import CashDeliveryPanel from "./CashDeliveryPanel";
import type { CashObligationSummary } from "@/lib/types";
import { registerJefeCashPayment } from "@/lib/actions/jefe-panel";

jest.mock("@/lib/actions/jefe-panel", () => ({
  closeJefeCashObligation: jest.fn(),
  registerJefeCashPayment: jest.fn(),
}));

function obligacion(
  id: string,
  amount: number,
  calculationStatus: "ready" | "provisional",
  employeeId = "emp-1",
) {
  return {
    id,
    serviceId: `servicio-${id}-000000`,
    employeeId,
    amount,
    paidAmount: 0,
    status: "pending" as const,
    calculationStatus,
    pendingReason: calculationStatus === "provisional" ? "Falta el Uber" : null,
    customerTotal: amount,
    uberDeduction: 0,
    createdAt: "2026-12-01T10:00:00.000Z",
  };
}

const empleadas = [
  { id: "emp-1", name: "Ana" },
  { id: "emp-2", name: "Bea" },
];

describe("CashDeliveryPanel", () => {
  it("tolera una obligacion sin servicio asociado", () => {
    const sinServicio = { ...obligacion("a", 100, "ready"), serviceId: null };
    const summary: CashObligationSummary = {
      obligations: [sinServicio],
      employees: empleadas,
      total: 100,
      provisionalTotal: 0,
    };
    render(
      <CashDeliveryPanel summary={summary} pending={false} run={jest.fn()} />,
    );
    expect(screen.getByText("Sin servicio asociado")).toBeTruthy();
  });

  it("titula con lo exigible y deja lo provisional aparte", () => {
    const summary: CashObligationSummary = {
      obligations: [
        obligacion("a", 100, "ready"),
        obligacion("b", 1022419, "provisional"),
      ],
      employees: empleadas,
      total: 100,
      provisionalTotal: 1022419,
    };
    const { container } = render(
      <CashDeliveryPanel summary={summary} pending={false} run={jest.fn()} />,
    );
    // El titulo es 100, no la suma de 1,022,519 con lo provisional.
    expect(container.textContent).not.toContain("1,022,519");
    expect(container.textContent).toContain("1,022,419");
    expect(screen.getByText(/Provisional, sin abonar/)).toBeTruthy();
    // Con exigible, Abonar sigue disponible para esa empleada.
    expect(
      (screen.getByRole("button", { name: "Abonar" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false);
  });

  it("sin nada exigible no se puede abonar", () => {
    const summary: CashObligationSummary = {
      obligations: [obligacion("b", 500, "provisional")],
      employees: empleadas,
      total: 0,
      provisionalTotal: 500,
    };
    render(
      <CashDeliveryPanel summary={summary} pending={false} run={jest.fn()} />,
    );
    expect(
      (screen.getByRole("button", { name: "Abonar" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
  });

  describe("monto recibido", () => {
    const summary: CashObligationSummary = {
      obligations: [obligacion("a", 5000, "ready")],
      employees: empleadas,
      total: 5000,
      provisionalTotal: 0,
    };

    async function abonar(resultado: { success: boolean; error?: string }) {
      (registerJefeCashPayment as jest.Mock).mockResolvedValue(resultado);
      // `run` del panel real ejecuta la accion y devuelve su resultado.
      const run = jest.fn(
        async (accion: () => Promise<{ success: boolean }>) => {
          await accion();
        },
      );
      render(<CashDeliveryPanel summary={summary} pending={false} run={run} />);
      const campo = screen.getByLabelText("Monto recibido") as HTMLInputElement;
      fireEvent.change(campo, { target: { value: "1000" } });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Abonar" }));
      });
      return campo;
    }

    it("se limpia tras un abono exitoso", async () => {
      const campo = await abonar({ success: true });
      expect(campo.value).toBe("");
    });

    it("se conserva si el abono falla", async () => {
      const campo = await abonar({ success: false, error: "Sin saldo" });
      expect(campo.value).toBe("1000");
    });
  });
});
