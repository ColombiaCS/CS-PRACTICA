/** @jest-environment jsdom */

import { act, fireEvent, render, screen } from "@testing-library/react";
import ConfirmarConMotivo from "./confirmar-con-motivo";
import AjusteManual from "./ajuste-manual";

describe("ConfirmarConMotivo", () => {
  function pintar(onConfirmar = jest.fn()) {
    const onCancelar = jest.fn();
    render(
      <ConfirmarConMotivo
        pregunta="¿Por qué se deshace?"
        etiquetaConfirmar="Deshacer"
        onConfirmar={onConfirmar}
        onCancelar={onCancelar}
      />,
    );
    return { onConfirmar, onCancelar };
  }

  it("no marca error mientras no se intenta confirmar", () => {
    pintar();
    fireEvent.change(screen.getByLabelText("¿Por qué se deshace?"), {
      target: { value: "corto" },
    });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("un motivo corto muestra el error y no confirma", async () => {
    const { onConfirmar } = pintar();
    fireEvent.change(screen.getByLabelText("¿Por qué se deshace?"), {
      target: { value: "corto" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Deshacer" }));
    });

    expect(onConfirmar).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("al menos 10");
    expect(
      screen.getByLabelText("¿Por qué se deshace?").getAttribute("aria-invalid"),
    ).toBe("true");
  });

  it("confirma con el motivo recortado", async () => {
    const { onConfirmar } = pintar();
    fireEvent.change(screen.getByLabelText("¿Por qué se deshace?"), {
      target: { value: "  Faltaba un viaje del martes  " },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Deshacer" }));
    });

    expect(onConfirmar).toHaveBeenCalledWith("Faltaba un viaje del martes");
  });

  it("cancelar avisa a quien lo usa", () => {
    const { onCancelar } = pintar();
    fireEvent.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onCancelar).toHaveBeenCalled();
  });
});

describe("AjusteManual", () => {
  function pintar(onGuardar = jest.fn().mockResolvedValue(true)) {
    render(
      <AjusteManual titulo="Ajustar" subtitulo="Con motivo" onGuardar={onGuardar} />,
    );
    return onGuardar;
  }

  const llenar = (monto: string, motivo: string) => {
    fireEvent.change(screen.getByLabelText("Importe"), {
      target: { value: monto },
    });
    fireEvent.change(screen.getByLabelText("Motivo"), {
      target: { value: motivo },
    });
  };

  it("un ajuste a su favor se manda con signo positivo", async () => {
    const onGuardar = pintar();
    llenar("150", "Bono por la semana completa");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Registrar ajuste" }));
    });

    expect(onGuardar).toHaveBeenCalledWith(150, "Bono por la semana completa");
  });

  it("un ajuste en su contra se manda con signo negativo", async () => {
    const onGuardar = pintar();
    fireEvent.change(screen.getByLabelText("Sentido"), {
      target: { value: "contra" },
    });
    llenar("80.5", "Pago hecho por fuera del sistema");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Registrar ajuste" }));
    });

    expect(onGuardar).toHaveBeenCalledWith(
      -80.5,
      "Pago hecho por fuera del sistema",
    );
  });

  it("sin motivo suficiente no guarda y avisa", async () => {
    const onGuardar = pintar();
    llenar("100", "corto");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Registrar ajuste" }));
    });

    expect(onGuardar).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain("al menos 10");
  });

  it("si el servidor lo rechaza conserva lo escrito", async () => {
    const onGuardar = pintar(jest.fn().mockResolvedValue(false));
    llenar("100", "Un motivo suficientemente largo");
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Registrar ajuste" }));
    });

    expect((screen.getByLabelText("Importe") as HTMLInputElement).value).toBe(
      "100",
    );
    expect(onGuardar).toHaveBeenCalledTimes(1);
  });
});
