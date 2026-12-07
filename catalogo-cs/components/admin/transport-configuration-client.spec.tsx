/** @jest-environment jsdom */

import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import type { TransportConfiguration } from "@/app/admin/transport/actions";
import TransportConfigurationClient from "./transport-configuration-client";

const savePresetLocation = jest.fn();
jest.mock("@/app/admin/transport/actions", () => ({
  savePresetLocation: (...args: unknown[]) => savePresetLocation(...args),
  deletePresetLocation: jest.fn(),
  updateCoverageArea: jest.fn(),
  updateTransportFee: jest.fn(),
  cambiarVetoDeLugar: jest.fn(),
}));
jest.mock("next/dynamic", () => () => () => null);
jest.mock("sonner", () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

const configuracion = {
  externalLocationFee: 150,
  coverageCity: "Querétaro",
  coverageCenterLat: 20.5888,
  coverageCenterLng: -100.3899,
  coverageRadiusKm: 45,
  locations: [
    {
      id: "l1",
      name: "Motel Uno",
      address: "Calle 1",
      latitude: 20.5,
      longitude: -100.4,
      active: true,
      sortOrder: 0,
      transportCharge: 600,
      radiusM: 350,
      vetoed: false,
      vetoedReason: null,
      vetoedAt: null,
    },
  ],
} as unknown as TransportConfiguration;

describe("TransportConfigurationClient radio de cobro por cercania", () => {
  beforeEach(() => {
    savePresetLocation.mockReset().mockResolvedValue({});
  });
  afterEach(cleanup);

  it("un lugar nuevo arranca con 200 m y el texto de ayuda explica el cobro", () => {
    render(<TransportConfigurationClient initial={configuracion} />);
    fireEvent.click(screen.getByRole("button", { name: /Nueva ubicación/ }));

    const campo = screen.getByLabelText(/Radio de cobro por cercanía/) as HTMLInputElement;
    expect(campo.value).toBe("200");
    expect(screen.getByText(/se le cobra el transporte de este lugar/)).toBeTruthy();
    expect(screen.getByText(/con 0 no se cobra por cercanía/)).toBeTruthy();
  });

  it("al editar carga el radio del lugar y lo manda al guardar", async () => {
    render(<TransportConfigurationClient initial={configuracion} />);
    fireEvent.click(screen.getByRole("button", { name: /Editar/ }));

    const campo = screen.getByLabelText(/Radio de cobro por cercanía/) as HTMLInputElement;
    expect(campo.value).toBe("350");
    fireEvent.change(campo, { target: { value: "500" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar ubicación" }));

    await waitFor(() => expect(savePresetLocation).toHaveBeenCalledTimes(1));
    expect(savePresetLocation.mock.calls[0][0]).toBe("l1");
    expect(savePresetLocation.mock.calls[0][1]).toMatchObject({ radiusM: 500 });
  });

  it("no guarda un radio fuera de 0 a 2000 m", () => {
    render(<TransportConfigurationClient initial={configuracion} />);
    fireEvent.click(screen.getByRole("button", { name: /Editar/ }));

    fireEvent.change(screen.getByLabelText(/Radio de cobro por cercanía/), {
      target: { value: "2500" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Guardar ubicación" }));

    expect(savePresetLocation).not.toHaveBeenCalled();
  });
});
