/** @jest-environment jsdom */

import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { Service } from "@/lib/types";
import { AcceptServiceDialog } from "@/components/jefe/TeamOperations";

jest.mock("@/lib/actions/transferencias", () => ({
  marcarTransferencia: jest.fn(),
}));
jest.mock("@/lib/actions/jefe-panel", () => ({
  getServiceFullNotes: jest.fn(),
  updatePendingServiceAction: jest.fn(),
  decidePendingService: jest.fn(),
}));
jest.mock("@/lib/data/services", () => ({}));
jest.mock("@/components/admin/evaluations/evaluation-history-sheet", () =>
  jest.fn(() => null),
);
jest.mock("@/components/services/create-service-dialog", () =>
  jest.fn(() => null),
);
jest.mock("@/components/services/cancel-service-dialog", () =>
  jest.fn(() => null),
);
jest.mock("@/components/services/service-reschedule-dialog", () =>
  jest.fn(() => null),
);
jest.mock("@/components/services/service-location-dialog", () =>
  jest.fn(() => null),
);
jest.mock("@/components/erp/galeria-fotos", () => jest.fn(() => null));
jest.mock("@/components/services/cerrar-por-oficina", () =>
  jest.fn(() => null),
);
jest.mock("@/components/services/reasignar-modelo", () =>
  jest.fn(() => null),
);
jest.mock("@/components/jefe/ManualServiceControls", () =>
  jest.fn(() => null),
);
jest.mock("@/components/jefe/GroupServiceOrganizer", () =>
  jest.fn(() => null),
);
jest.mock("@/components/jefe/uber-screenshot-uploader", () =>
  jest.fn(() => null),
);
jest.mock("@/components/jefe/CanalConModelo", () => jest.fn(() => null));


function servicio(extra: Partial<Service> = {}): Service {
  return {
    id: "servicio-1",
    estado: "pendiente",
    empleada: { nombreArtistico: "Camila" },
    ...extra,
  } as unknown as Service;
}

const VETADO = {
  cercaDeVetadoId: "loc-v",
  cercaDeVetadoNombre: "Motel Vetado",
  cercaDeVetadoDistanciaM: 60,
  cercaDeVetadoAprobadoAt: null,
};

function abrir(service: Service) {
  const onAccept = jest.fn();
  const onReject = jest.fn();
  render(
    <AcceptServiceDialog
      service={service}
      disabled={false}
      onClose={jest.fn()}
      onAccept={onAccept}
      onReject={onReject}
    />,
  );
  return { onAccept, onReject };
}

describe("AcceptServiceDialog con la ubicacion cerca de un lugar vetado", () => {
  afterEach(cleanup);

  it("sin advertencia acepta de corrido y no ofrece rechazar", () => {
    const { onAccept } = abrir(servicio());

    fireEvent.click(screen.getByRole("button", { name: "Enviar servicio a la empleada" }));

    expect(onAccept).toHaveBeenCalledWith("chofer", "", false);
    expect(screen.queryByRole("button", { name: "Rechazar servicio" })).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("muestra la advertencia y no deja aceptar hasta marcar la aprobacion", () => {
    const { onAccept } = abrir(servicio(VETADO));

    expect(screen.getByRole("alert").textContent).toContain(
      "Ubicación cerca de un lugar vetado: Motel Vetado (a 60 m)",
    );
    const aceptar = screen.getByRole("button", {
      name: "Enviar servicio a la empleada",
    }) as HTMLButtonElement;
    expect(aceptar.disabled).toBe(true);

    fireEvent.click(screen.getByRole("checkbox", { name: /Apruebo esta ubicación/ }));
    expect(aceptar.disabled).toBe(false);
    fireEvent.click(aceptar);

    expect(onAccept).toHaveBeenCalledWith("chofer", "", true);
  });

  it("permite rechazar el servicio sin aprobar la ubicacion", () => {
    const { onAccept, onReject } = abrir(servicio(VETADO));

    fireEvent.click(screen.getByRole("button", { name: "Rechazar servicio" }));

    expect(onReject).toHaveBeenCalledTimes(1);
    expect(onAccept).not.toHaveBeenCalled();
  });

  it("una advertencia ya aprobada no vuelve a pedir confirmacion", () => {
    const { onAccept } = abrir(
      servicio({ ...VETADO, cercaDeVetadoAprobadoAt: "2026-12-01T10:00:00Z" }),
    );

    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Enviar servicio a la empleada" }));
    expect(onAccept).toHaveBeenCalledWith("chofer", "", false);
  });

  it("dice con que lugar se cobro el transporte", () => {
    abrir(servicio({ cobradoComoLugarNombre: "Motel Venus", cobradoComoDistanciaM: 45 }));

    expect(screen.getByText("Cobrado como: Motel Venus (a 45 m)")).toBeTruthy();
  });
});
