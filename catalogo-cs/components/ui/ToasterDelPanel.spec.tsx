/** @jest-environment jsdom */
import { act, render } from "@testing-library/react";
import ToasterDelPanel from "./ToasterDelPanel";

const posiciones: string[] = [];
jest.mock("sonner", () => ({
  Toaster: ({ position }: { position: string }) => {
    posiciones.push(position);
    return null;
  },
}));

beforeEach(() => {
  posiciones.length = 0;
  document.body.innerHTML = "";
});

it("avisa abajo y sube cuando hay un dialogo modal abierto", async () => {
  render(<ToasterDelPanel />);
  expect(posiciones.at(-1)).toBe("bottom-center");

  const dialogo = document.createElement("div");
  dialogo.setAttribute("role", "dialog");
  dialogo.setAttribute("aria-modal", "true");
  await act(async () => {
    document.body.appendChild(dialogo);
    await new Promise((r) => setTimeout(r, 60));
  });
  expect(posiciones.at(-1)).toBe("top-center");

  await act(async () => {
    dialogo.remove();
    await new Promise((r) => setTimeout(r, 60));
  });
  expect(posiciones.at(-1)).toBe("bottom-center");
});
