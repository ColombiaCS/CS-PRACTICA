/** @jest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";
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
