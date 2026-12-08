/** @jest-environment jsdom */

import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { GroupServiceRequest } from "@/lib/types";
import { ActiveGroupEditor } from "@/components/jefe/GroupServiceOrganizer";
import {
  approveGroupLocation,
  cancelGroupService,
  startGroupService,
} from "@/lib/actions/jefe-panel";

jest.mock("next/dynamic", () => () => () => null);
jest.mock("sonner", () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock("@/lib/actions/jefe-panel", () => ({
  startGroupService: jest.fn(),
  approveGroupLocation: jest.fn(),
  cancelGroupService: jest.fn(),
}));

const VETADO = {
  cercaDeVetadoId: "loc-v",
  cercaDeVetadoNombre: "Motel Vetado",
  cercaDeVetadoDistanciaM: 60,
};

function solicitud(servicio: Record<string, unknown> = {}): GroupServiceRequest {
  return {
    id: "req-1",
    service: {
      id: "serv-1",
      estado: "pendiente",
      metodoPago: "efectivo",
      pendingBalance: 0,
      participantes: [],
      viajes: [],
      ...servicio,
    },
  } as unknown as GroupServiceRequest;
}

function montar(servicio?: Record<string, unknown>) {
  const run = jest.fn((accion: () => unknown) => void accion());
  render(
    <ActiveGroupEditor
      request={solicitud(servicio)}
      candidates={[]}
      duration="2"
      setDuration={jest.fn()}
      pending={false}
      run={run as never}
    />,
  );
  return run;
}

describe("iniciar un grupo junto a un lugar vetado", () => {
  afterEach(() => {
    cleanup();
    jest.clearAllMocks();
  });

  it("sin advertencia inicia de corrido y no pide aprobacion", () => {
    montar();
    expect(screen.queryByText("Rechazar servicio")).toBeNull();
    fireEvent.click(screen.getByText("Iniciar servicio grupal"));
    expect(startGroupService).toHaveBeenCalledWith("serv-1", false);
  });

  it("con la advertencia pendiente bloquea iniciar hasta marcar la aprobacion", () => {
    montar(VETADO);
    expect(screen.getByRole("alert").textContent).toContain("Motel Vetado");
    const boton = screen.getByText("Iniciar servicio grupal") as HTMLButtonElement;
    expect(boton.disabled).toBe(true);

    fireEvent.click(screen.getByLabelText(/Apruebo esta ubicación/));
    expect(boton.disabled).toBe(false);
    fireEvent.click(boton);
    expect(startGroupService).toHaveBeenCalledWith("serv-1", true);
  });

  it("ofrece aprobar la ubicacion aparte, aun con saldo pendiente, y explica la pausa de pagos", () => {
    montar({ ...VETADO, metodoPago: "transferencia", pendingBalance: 500 });
    expect(screen.getByRole("status").textContent).toContain(
      "Ubicación pendiente de aprobación",
    );
    fireEvent.click(screen.getByText("Aprobar ubicación"));
    expect(approveGroupLocation).toHaveBeenCalledWith("serv-1");
    expect(startGroupService).not.toHaveBeenCalled();
  });

  it("ofrece rechazar el servicio, que es cancelarlo", () => {
    jest.spyOn(window, "confirm").mockReturnValue(true);
    montar(VETADO);
    fireEvent.click(screen.getByText("Rechazar servicio"));
    expect(cancelGroupService).toHaveBeenCalledWith(
      "serv-1",
      "rechazado_por_jefe",
      expect.any(String),
    );
    expect(startGroupService).not.toHaveBeenCalled();
  });

  it("ya aprobada no vuelve a pedir la confirmacion", () => {
    montar({ ...VETADO, cercaDeVetadoAprobadoAt: "2026-12-07T10:00:00Z" });
    expect(screen.queryByLabelText(/Apruebo esta ubicación/)).toBeNull();
    expect(screen.queryByText("Aprobar ubicación")).toBeNull();
    expect(
      (screen.getByText("Iniciar servicio grupal") as HTMLButtonElement).disabled,
    ).toBe(false);
  });
});
