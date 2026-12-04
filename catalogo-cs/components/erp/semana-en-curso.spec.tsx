/** @jest-environment jsdom */

import { render, screen } from "@testing-library/react";
import { bloquesDeSemanaEnCurso } from "./semana-en-curso";
import type { PersonaPorAtender } from "@/lib/a-quien-atender";

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...resto }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...resto}>
      {children}
    </a>
  ),
}));
jest.mock("@/components/erp/ingreso-por-dia-chart", () => ({
  __esModule: true,
  default: () => null,
}));

function bloque(id: string, atender: PersonaPorAtender[] = []) {
  const bloques = bloquesDeSemanaEnCurso({
    services: [],
    summary: [
      {
        employeeId: "e1",
        employeeName: "Vale",
        status: "preview",
        netEmployeePay: 500,
        cashOutstanding: 900,
      } as never,
    ],
    deuda: { total: 0, empleadas: 0 },
    atender,
    startDate: "2026-11-23",
    endDate: "2026-11-29",
  });
  const encontrado = bloques.find((item) => item.id === id);
  if (!encontrado) throw new Error(`Falta el bloque ${id}`);
  return encontrado.contenido;
}

describe("Cierre semanal del Centro de Mando", () => {
  it("ya no muestra el efectivo por recaudar ni el nombre de la tabla", () => {
    render(<>{bloque("cierre-semanal")}</>);

    expect(screen.queryByText("Efectivo por recaudar")).toBeNull();
    expect(screen.queryByText(/liquidaciones_semanales/)).toBeNull();
    expect(screen.getByText("Se le paga")).toBeTruthy();
    expect(
      screen.getByText("Cuántas liquidaciones van y cuánto falta por pagar"),
    ).toBeTruthy();
  });
});

describe("A quién atender", () => {
  it("lista a las personas con enlace a su ficha", () => {
    render(
      <>
        {bloque("a-quien-atender", [
          {
            employeeId: "e9",
            nombre: "Camila",
            motivo: "debe",
            importe: 4150,
            origen: "efectivo",
          },
        ])}
      </>,
    );

    expect(screen.getByText("Camila")).toBeTruthy();
    expect(screen.getByText("Debe en efectivo")).toBeTruthy();
    const abrir = screen.getByRole("link", { name: "Abrir" });
    expect(abrir.getAttribute("href")).toBe(
      "/admin/dinero/e9?start=2026-11-23&end=2026-11-29",
    );
  });

  it("sin nadie que atender lo dice en vez de dejar un hueco", () => {
    render(<>{bloque("a-quien-atender")}</>);

    expect(
      screen.getByText("Nadie requiere atención en el dinero de esta semana."),
    ).toBeTruthy();
  });
});
