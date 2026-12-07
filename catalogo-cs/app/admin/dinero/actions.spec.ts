/** @jest-environment node */

import {
  corregirDeuda,
  crearAjuste,
  crearAjusteDeChofer,
  deshacerAbono,
  deshacerDeuda,
  deshacerEfectivo,
  deshacerLiquidacion,
  marcarComoPagada,
} from "./actions";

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

describe("correcciones con motivo", () => {
  const MOTIVO = "Se corrige por una prueba";

  it("deshacer la liquidacion manda el motivo", async () => {
    await deshacerLiquidacion("e1", "2026-11-23", "2026-11-29", MOTIVO);

    expect(apiFetch.mock.calls[0][0]).toBe("/liquidations/weekly-settlements/undo");
    expect(cuerpoEnviado()).toMatchObject({ employeeId: "e1", reason: MOTIVO });
  });

  it("deshacer un abono de efectivo manda el motivo", async () => {
    await deshacerEfectivo("p1", "e1", MOTIVO);

    expect(apiFetch.mock.calls[0][0]).toBe(
      "/transport-operations/cash-payments/p1/revert",
    );
    expect(cuerpoEnviado()).toEqual({ reason: MOTIVO });
  });

  it("borrar una deuda y un abono mandan el motivo en el cuerpo del DELETE", async () => {
    await deshacerDeuda("e1", "d1", MOTIVO);
    await deshacerAbono("e1", "d1", "a1", MOTIVO);

    for (const llamada of apiFetch.mock.calls) {
      expect(llamada[1]).toMatchObject({
        method: "DELETE",
        body: JSON.stringify({ reason: MOTIVO }),
      });
    }
  });

  it("corregir una deuda hace PATCH con los cambios y el motivo", async () => {
    await corregirDeuda("e1", "d1", { amount: 900 }, MOTIVO);

    expect(apiFetch.mock.calls[0][0]).toBe("/liquidations/employees/e1/debts/d1");
    expect(apiFetch.mock.calls[0][1]).toMatchObject({ method: "PATCH" });
    expect(cuerpoEnviado()).toEqual({ amount: 900, reason: MOTIVO });
  });

  it("los ajustes de modelo y de chofer viajan con signo y motivo", async () => {
    await crearAjuste("e1", -250, MOTIVO);
    await crearAjusteDeChofer("c1", 100, MOTIVO);

    expect(apiFetch.mock.calls[0][0]).toBe("/liquidations/employees/e1/adjustments");
    expect(JSON.parse(apiFetch.mock.calls[0][1].body)).toEqual({
      amount: -250,
      reason: MOTIVO,
    });
    expect(apiFetch.mock.calls[1][0]).toBe(
      "/transport-operations/driver-settlements/c1/adjustments",
    );
  });

  it("un fallo del servidor vuelve como valor, no como excepcion", async () => {
    apiFetch.mockRejectedValueOnce(new Error("El importe no puede ser menor"));

    await expect(corregirDeuda("e1", "d1", { amount: 1 }, MOTIVO)).resolves.toEqual({
      falloDeAccion: "El importe no puede ser menor",
    });
  });
});
