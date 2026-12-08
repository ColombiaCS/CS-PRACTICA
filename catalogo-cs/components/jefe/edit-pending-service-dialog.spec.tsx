/** @jest-environment jsdom */

import React from "react";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import {
  getServiceFullNotes,
  updatePendingServiceAction,
} from "@/lib/actions/jefe-panel";
import type { Service } from "@/lib/types";
import { EditPendingServiceDialog } from "@/components/jefe/TeamOperations";

jest.mock("@/lib/actions/transferencias", () => ({
  marcarTransferencia: jest.fn(),
}));
jest.mock("@/lib/actions/jefe-panel", () => ({
  getServiceFullNotes: jest.fn(),
  updatePendingServiceAction: jest.fn(),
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

const mockedFullNotes = jest.mocked(getServiceFullNotes);
const mockedUpdate = jest.mocked(updatePendingServiceAction);

const EXTRACTO = "e".repeat(600);
const COMPLETA = "e".repeat(5000);

function servicio(overrides: Partial<Service> = {}): Service {
  return {
    id: "servicio-1",
    duracionPactadaHoras: "2",
    metodoPago: "efectivo",
    notas: EXTRACTO,
    notasRecortada: true,
    ...overrides,
  } as unknown as Service;
}

function abrir(service: Service) {
  return render(
    <EditPendingServiceDialog
      service={service}
      onClose={jest.fn()}
      onSaved={jest.fn()}
    />,
  );
}

describe("EditPendingServiceDialog con nota recortada", () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockedUpdate.mockResolvedValue({
      success: true,
      data: { id: "servicio-1" },
    } as never);
  });
  afterEach(cleanup);

  it("carga el texto completo al abrir y guarda la nota entera, no el extracto", async () => {
    mockedFullNotes.mockResolvedValue({ notas: COMPLETA, notasJefe: null });
    abrir(servicio());

    const campo = screen.getByLabelText(
      "Notas / Instrucciones del Cliente",
    ) as HTMLTextAreaElement;
    const guardar = screen.getByRole("button", { name: "Guardar Cambios" });
    // Mientras carga, no se puede guardar ni editar sobre el extracto.
    expect((guardar as HTMLButtonElement).disabled).toBe(true);
    expect(campo.disabled).toBe(true);

    await waitFor(() => expect(campo.value).toBe(COMPLETA));
    expect(mockedFullNotes).toHaveBeenCalledWith("servicio-1");

    fireEvent.click(guardar);
    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledTimes(1));
    expect(mockedUpdate.mock.calls[0][1]).toMatchObject({ notas: COMPLETA });
  });

  it("si no puede cargar el texto, no reescribe la nota con el extracto", async () => {
    mockedFullNotes.mockRejectedValue(new Error("sin red"));
    abrir(servicio());

    await screen.findByText(/No se pudo cargar la nota completa/);
    fireEvent.click(screen.getByRole("button", { name: "Guardar Cambios" }));

    await waitFor(() => expect(mockedUpdate).toHaveBeenCalledTimes(1));
    expect(mockedUpdate.mock.calls[0][1].notas).toBeUndefined();
  });

  it("una nota corta no pide nada y se edita al instante", () => {
    abrir(servicio({ notas: "Torre B", notasRecortada: undefined }));

    expect(mockedFullNotes).not.toHaveBeenCalled();
    const campo = screen.getByLabelText(
      "Notas / Instrucciones del Cliente",
    ) as HTMLTextAreaElement;
    expect(campo.value).toBe("Torre B");
    expect(campo.disabled).toBe(false);
  });
});
