/** @jest-environment jsdom */
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import NotaTruncada from "./NotaTruncada";

it("deja intacta una nota corta", () => {
  render(<NotaTruncada texto="Torre B, piso 4" />);
  expect(screen.getByText("Torre B, piso 4")).toBeTruthy();
  expect(screen.queryByRole("button")).toBeNull();
});

it("recorta una nota de 100 KB y la abre a peticion", () => {
  const larga = "x".repeat(100_000);
  const { container } = render(<NotaTruncada texto={larga} />);
  expect(container.textContent!.length).toBeLessThan(700);

  fireEvent.click(screen.getByRole("button", { name: "Ver completa" }));
  expect(container.textContent).toContain(larga);
  fireEvent.click(screen.getByRole("button", { name: "Ver menos" }));
  expect(container.textContent!.length).toBeLessThan(700);
});

it("con extracto del backend pide el texto completo solo al pulsar", async () => {
  const completa = "z".repeat(100_000);
  const cargar = jest.fn().mockResolvedValue(completa);
  const { container } = render(
    <NotaTruncada texto={"z".repeat(600)} recortada cargarCompleta={cargar} />,
  );
  expect(cargar).not.toHaveBeenCalled();
  expect(container.textContent!.length).toBeLessThan(700);

  fireEvent.click(screen.getByRole("button", { name: "Ver completa" }));
  await waitFor(() => expect(container.textContent).toContain(completa));
  expect(cargar).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole("button", { name: "Ver menos" }));
  expect(container.textContent!.length).toBeLessThan(700);
  fireEvent.click(screen.getByRole("button", { name: "Ver completa" }));
  expect(cargar).toHaveBeenCalledTimes(1);
});

it("si la carga falla avisa y no abre", async () => {
  const cargar = jest.fn().mockRejectedValue(new Error("red"));
  render(
    <NotaTruncada texto={"z".repeat(600)} recortada cargarCompleta={cargar} />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Ver completa" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.getByRole("button", { name: "Ver completa" })).toBeTruthy();
});
