/** @jest-environment node */

import { marcarComoPagada } from "./actions";

const apiFetch = jest.fn();

jest.mock("next/cache", () => ({ revalidatePath: jest.fn() }));
jest.mock("@/lib/api-server", () => ({
  apiFetch: (...args: unknown[]) => apiFetch(...args),
}));
jest.mock("@/lib/auth", () => ({ isRedirectError: () => false }));

beforeEach(() => {
  apiFetch.mockReset();
  apiFetch.mockResolvedValue({ id: "s1" });
});

const cuerpoEnviado = () =>
  JSON.parse((apiFetch.mock.calls[0][1] as { body: string }).body);

describe("marcarComoPagada", () => {
  it("envia el porcentaje a deuda cuando es mayor que cero", async () => {
    await marcarComoPagada("e1", "2026-11-23", "2026-11-29", 40);

    expect(apiFetch.mock.calls[0][0]).toBe("/liquidations/weekly-settlements/confirm");
    expect(cuerpoEnviado()).toEqual({
      employeeId: "e1",
      startDate: "2026-11-23",
      endDate: "2026-11-29",
      porcentajeADeuda: 40,
    });
  });

  it("sin porcentaje no manda el campo: el backend lo toma como 0", async () => {
    await marcarComoPagada("e1", "2026-11-23", "2026-11-29");

    expect(cuerpoEnviado()).not.toHaveProperty("porcentajeADeuda");
  });
});
