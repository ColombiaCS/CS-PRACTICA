/** @jest-environment jsdom */
import { fireEvent, render, screen } from "@testing-library/react";
import CarruselMedia from "./CarruselMedia";
import type { MediaDelPost } from "@/lib/posts";

jest.mock("next/image", () => ({
  __esModule: true,
  default: ({ alt, src }: { alt: string; src: string }) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img alt={alt} src={src} />
  ),
}));

function foto(id: string, position: number): MediaDelPost {
  return {
    id,
    kind: "imagen",
    url: `https://cdn.ejemplo.test/${id}.jpg`,
    posterUrl: null,
    width: 1080,
    height: 1350,
    durationMs: null,
    position,
  };
}

describe("CarruselMedia", () => {
  beforeEach(() => {
    window.matchMedia = jest.fn().mockReturnValue({ matches: true }) as never;
    Element.prototype.scrollTo = jest.fn();
    // jsdom no maqueta: cada diapositiva queda a 1000 px de la anterior.
    Object.defineProperty(HTMLElement.prototype, "offsetLeft", {
      configurable: true,
      get() {
        const padre = (this as HTMLElement).parentElement;
        return padre ? Array.from(padre.children).indexOf(this) * 1000 : 0;
      },
    });
  });

  it("usa snap de proximidad: nunca snap obligatorio (scroll natural)", () => {
    const { container } = render(
      <CarruselMedia
        media={[foto("a", 0), foto("b", 1)]}
        nombreModelo="Valentina"
        prioridad={false}
      />,
    );
    const pista = container.querySelector('[aria-label="Diapositivas"]')!;
    expect(pista.className).toContain("snap-proximity");
    expect(pista.className).not.toContain("snap-mandatory");
    expect(container.innerHTML).not.toContain("snap-mandatory");
  });

  it("mantiene la paginacion por botones y puntos", () => {
    render(
      <CarruselMedia
        media={[foto("a", 0), foto("b", 1)]}
        nombreModelo="Valentina"
        prioridad={false}
      />,
    );
    const siguiente = screen.getByRole("button", {
      name: "Diapositiva siguiente",
    });
    expect(
      (screen.getByRole("button", { name: "Diapositiva anterior" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    fireEvent.click(siguiente);
    expect(Element.prototype.scrollTo).toHaveBeenCalled();
    expect(screen.getByRole("group", { name: "Elegir diapositiva" })).toBeTruthy();
  });
});
