/** @jest-environment jsdom */

import { act, fireEvent, render, screen } from "@testing-library/react";

import { resincronizarServicio } from "@/lib/actions/conciliacion";
import BotonResincronizar from "./boton-resincronizar";

const refresh = jest.fn();

jest.mock("@/lib/actions/conciliacion", () => ({
  resincronizarServicio: jest.fn(),
}));
jest.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

describe("BotonResincronizar", () => {
  beforeEach(() => jest.clearAllMocks());

  it("refresca la pagina al regenerar para que la cabecera no quede obsoleta", async () => {
    (resincronizarServicio as jest.Mock).mockResolvedValue({ ok: true, data: undefined });
    render(<BotonResincronizar servicioId="s1" />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Regenerar registro" }));
    });

    expect(resincronizarServicio).toHaveBeenCalledWith("s1");
    expect(refresh).toHaveBeenCalledTimes(1);
  });

  it("no refresca si el backend se niega", async () => {
    (resincronizarServicio as jest.Mock).mockResolvedValue({ ok: false, error: "Corte confirmado" });
    render(<BotonResincronizar servicioId="s1" />);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Regenerar registro" }));
    });

    expect(refresh).not.toHaveBeenCalled();
  });
});
