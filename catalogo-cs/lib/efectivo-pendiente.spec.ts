import { resumirEfectivoPendiente } from "./efectivo-pendiente";

describe("resumirEfectivoPendiente", () => {
  it("separa lo exigible de lo provisional y ignora lo pagado", () => {
    expect(
      resumirEfectivoPendiente([
        { amount: "100.00", paidAmount: "0", calculationStatus: "ready" },
        {
          amount: "1022419.00",
          paidAmount: "0",
          calculationStatus: "provisional",
        },
        { amount: "50.00", paidAmount: "50.00", calculationStatus: "paid" },
      ]),
    ).toEqual({ exigible: 100, provisional: 1022419 });
  });

  it("suma en centavos sin arrastrar error de coma flotante", () => {
    expect(
      resumirEfectivoPendiente([
        { amount: 0.1, paidAmount: 0, calculationStatus: "ready" },
        { amount: 0.2, paidAmount: 0, calculationStatus: "ready" },
      ]).exigible,
    ).toBe(0.3);
  });
});
