/** @jest-environment jsdom */

import { cleanup, render, screen, within } from "@testing-library/react";
import DineroListado from "./dinero-listado";
import { formatCurrency } from "@/lib/calculations";
import type { DriversMoneyOverview, MoneyOverviewRow } from "./dinero/types";

jest.mock("next/link", () => ({
  __esModule: true,
  default: ({ href, children, ...resto }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...resto}>
      {children}
    </a>
  ),
}));

const fila = (parcial: Partial<MoneyOverviewRow> = {}): MoneyOverviewRow => ({
  employeeId: "e1",
  employeeName: "Valentina",
  realName: null,
  active: true,
  jefes: [],
  servicesCount: 1,
  salesTotal: 1000,
  totalCollected: 1000,
  companyCommission: 400,
  finesTotal: 0,
  employeeGrossPay: 600,
  cashOffset: 600,
  debtOffset: 0,
  netEmployeePay: 0,
  cashOutstanding: 1000,
  debtOutstanding: 100,
  remainingCashDebt: 400,
  cashProvisional: 0,
  balance: -500,
  settlementStatus: "preview",
  confirmedAt: null,
  salesDeltaPct: null,
  ...parcial,
});

function pintar(
  filas: MoneyOverviewRow[],
  extra: Partial<React.ComponentProps<typeof DineroListado>> = {},
) {
  render(
    <DineroListado
      filas={filas}
      startDate="2026-11-23"
      endDate="2026-11-29"
      esAdmin
      {...extra}
    />,
  );
}

/** Celdas de la fila de la tabla de escritorio de una persona. */
function celdasDe(nombre: string) {
  const renglon = screen
    .getAllByText(nombre)
    .map((nodo) => nodo.closest("tr"))
    .find(Boolean)!;
  return within(renglon).getAllByRole("cell");
}

describe("DineroListado: las columnas suman al saldo", () => {
  /*
   * Se le paga, menos efectivo por entregar, menos deuda, igual a saldo. El
   * efectivo que no alcanza a compensarse va en una sola columna: antes salia
   * en "Efectivo" (el exigible entero) y otra vez dentro de "Deuda".
   */
  it("pone el efectivo por entregar en su columna y la deuda sola en la suya", () => {
    pintar([fila()]);
    const textos = celdasDe("Valentina").map((celda) => celda.textContent);

    // Persona, Generado, Ganancia, Compensado, Se le paga, Efectivo, Deuda, Saldo (con su estado debajo).
    expect(textos[3]).toBe(formatCurrency(600));
    expect(textos[4]).toBe(formatCurrency(0));
    expect(textos[5]).toBe(formatCurrency(400));
    expect(textos[6]).toBe(formatCurrency(100));
    expect(textos[7]).toBe(`${formatCurrency(-500)}Debe`);
  });

  it("no pinta el efectivo exigible antes de compensar", () => {
    pintar([fila()]);
    const renglon = celdasDe("Valentina")[0].closest("tr")!;

    expect(within(renglon).queryByText(formatCurrency(1000), { selector: "span" })).toBeNull();
  });

  it("rotula las columnas con el vocabulario de la cuenta", () => {
    pintar([fila()]);

    expect(screen.getByRole("columnheader", { name: "Se le paga" })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Efectivo por entregar" })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Deuda" })).toBeTruthy();
    expect(screen.getByRole("columnheader", { name: "Saldo" })).toBeTruthy();
  });

  it("el efectivo provisional se anota aparte y no cambia el saldo", () => {
    pintar([fila({ cashProvisional: 300 })]);

    expect(screen.getAllByText(/Provisional/).length).toBeGreaterThan(0);
    expect(celdasDe("Valentina")[7].textContent).toBe(`${formatCurrency(-500)}Debe`);
  });

  it("el pie suma las mismas columnas que las filas", () => {
    pintar([
      fila({ netEmployeePay: 300, balance: -200 }),
      fila({
        employeeId: "e2",
        employeeName: "Camila",
        remainingCashDebt: 200,
        debtOutstanding: 0,
        netEmployeePay: 0,
        balance: -200,
      }),
    ]);
    const pie = document.querySelector("tfoot tr")!;
    const celdas = within(pie as HTMLElement).getAllByRole("cell");

    expect(celdas[4].textContent).toBe(formatCurrency(300));
    expect(celdas[5].textContent).toBe(formatCurrency(600));
    expect(celdas[6].textContent).toBe(formatCurrency(100));
    expect(celdas[7].textContent).toBe(formatCurrency(-400));
  });

  it("sin abonos a deuda no hay columna de abono; con ellos aparece y suma", () => {
    pintar([fila()]);
    expect(screen.queryByRole("columnheader", { name: "Abono a deuda" })).toBeNull();
    cleanup();

    pintar([fila({ debtOffset: 400, settlementStatus: "confirmed" })]);
    expect(screen.getByRole("columnheader", { name: "Abono a deuda" })).toBeTruthy();
    const pie = within(document.querySelector("tfoot tr") as HTMLElement).getAllByRole("cell");
    expect(pie[4].textContent).toBe(formatCurrency(400));
  });

  it("la tabla no tiene una columna Estado que desborde: el estado va bajo el saldo", () => {
    pintar([fila()]);
    expect(screen.queryByRole("columnheader", { name: "Estado" })).toBeNull();
    expect(screen.queryByRole("columnheader", { name: "Servicios" })).toBeNull();
  });

  it("la tarjeta movil explica el saldo: generado, compensado y abono a deuda", () => {
    pintar([fila({ debtOffset: 400 })]);
    const enlace = screen
      .getAllByRole("link")
      .find((a) => a.getAttribute("href") === "/admin/dinero/e1?start=2026-11-23&end=2026-11-29")!;
    expect(within(enlace).getByText("Generado")).toBeTruthy();
    expect(within(enlace).getByText("Compensado")).toBeTruthy();
    expect(within(enlace).getByText("Abono a deuda")).toBeTruthy();
  });
});

describe("DineroListado: lo importante primero", () => {
  it("separa lo que se paga de lo que se cobra y cuenta el cierre", () => {
    pintar([
      fila({
        employeeId: "a",
        employeeName: "Ana",
        balance: 600,
        netEmployeePay: 600,
        remainingCashDebt: 0,
        debtOutstanding: 0,
        settlementStatus: "confirmed",
      }),
      fila({ employeeId: "b", employeeName: "Bea", balance: -400 }),
    ]);

    const valorDe = (etiqueta: string) =>
      screen.getByText(etiqueta, { selector: "span" }).closest("div")!.parentElement!.textContent;
    expect(valorDe("Por pagar")).toContain(formatCurrency(600));
    expect(valorDe("Por cobrar")).toContain(formatCurrency(400));
    expect(screen.getByText("1 de 2")).toBeTruthy();
    expect(
      screen.getByRole("progressbar", { name: "Avance del cierre" }).getAttribute("aria-valuenow"),
    ).toBe("1");
  });

  it("en movil cada persona es una tarjeta con el saldo grande y enlace a su ficha", () => {
    pintar([fila()]);
    const enlace = screen
      .getAllByRole("link")
      .find((a) => a.getAttribute("href") === "/admin/dinero/e1?start=2026-11-23&end=2026-11-29");
    expect(enlace).toBeTruthy();
    expect(within(enlace!).getByText("Saldo")).toBeTruthy();
    expect(within(enlace!).getByText(formatCurrency(-500))).toBeTruthy();
  });

  it("el selector de semana conserva la pestana", () => {
    pintar([fila()], { pestana: "equipos" });
    expect(screen.getByRole("link", { name: "Semana anterior" }).getAttribute("href")).toBe(
      "/admin/dinero?start=2026-11-16&end=2026-11-22&tab=equipos",
    );
  });
});

describe("DineroListado: pestana Equipos y filtro por jefe", () => {
  const equipo = [
    fila({
      employeeId: "a",
      employeeName: "Ana",
      jefes: [{ id: "j1", nombre: "Andres" }],
      balance: 500,
      netEmployeePay: 500,
      remainingCashDebt: 0,
      debtOutstanding: 0,
    }),
    fila({
      employeeId: "b",
      employeeName: "Bea",
      jefes: [{ id: "j2", nombre: "Carlos" }],
      balance: -100,
    }),
  ];

  it("una fila por jefe enlaza al listado filtrado por ese jefe", () => {
    pintar(equipo, { pestana: "equipos" });
    const enlace = screen.getAllByRole("link", { name: "Andres" })[0];
    expect(enlace.getAttribute("href")).toBe(
      "/admin/dinero?start=2026-11-23&end=2026-11-29&jefe=j1",
    );
  });

  it("el auditor ve Equipo 1 y Equipo 2 sin nombres de jefe", () => {
    const anonimas = equipo.map((f) => ({
      ...f,
      jefes: f.jefes.map((j) => ({ ...j, nombre: null })),
    }));
    pintar(anonimas, {
      pestana: "equipos",
      esAdmin: false,
      soloLectura: true,
      rutaBase: "/auditor",
    });

    expect(screen.getAllByText("Equipo 1").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Equipo 2").length).toBeGreaterThan(0);
    expect(document.body.textContent).not.toMatch(/Andres|Carlos/);
  });

  it("con un jefe elegido solo salen las personas de su equipo", () => {
    pintar(equipo, { jefeInicial: "j2" });
    expect(screen.queryAllByText("Ana")).toHaveLength(0);
    expect(screen.getAllByText("Bea").length).toBeGreaterThan(0);
  });
});

describe("DineroListado: pestana Choferes", () => {
  const resumen: DriversMoneyOverview = {
    drivers: [
      {
        driverId: "c1",
        driverName: "Jorge",
        outboundCount: 2,
        outboundAmount: 400,
        returnCount: 1,
        returnAmount: 200,
        tripsCount: 3,
        finesTotal: 50,
        totalPay: 550,
        status: "preview",
        confirmedAt: null,
      },
    ],
    totals: {
      driversCount: 1,
      tripsCount: 3,
      outboundAmount: 400,
      returnAmount: 200,
      finesTotal: 50,
      totalPay: 550,
      pendingPay: 550,
      paidCount: 0,
    },
  };

  it("pinta el corte agregado y enlaza al perfil del chofer", () => {
    pintar([], { pestana: "choferes", choferes: resumen });
    expect(screen.getAllByText(formatCurrency(550)).length).toBeGreaterThan(0);
    const enlace = screen
      .getAllByRole("link")
      .find((a) => a.getAttribute("href") === "/admin/drivers/c1?start=2026-11-23&end=2026-11-29");
    expect(enlace).toBeTruthy();
    // El efectivo y el saldo de las empleadas no aparecen aqui.
    expect(screen.queryByText("Por cobrar")).toBeNull();
  });

  it("el auditor abre al chofer en su propia pagina de solo lectura", () => {
    pintar([], {
      pestana: "choferes",
      choferes: resumen,
      esAdmin: false,
      soloLectura: true,
      rutaBase: "/auditor",
    });
    const enlace = screen
      .getAllByRole("link")
      .find((a) => a.getAttribute("href")?.startsWith("/auditor/dinero/chofer/c1"));
    expect(enlace).toBeTruthy();
  });

  it("avisa si la fuente no respondio en vez de pintar ceros", () => {
    pintar([], { pestana: "choferes", choferes: null });
    expect(screen.getByText(/No se pudo leer el corte de choferes/)).toBeTruthy();
  });

  it("un jefe no ve la pestana Choferes", () => {
    pintar([fila()], { esAdmin: false, puedeVerChoferes: false });
    expect(screen.queryByRole("link", { name: "Choferes" })).toBeNull();
    expect(screen.getByRole("link", { name: "Equipos" })).toBeTruthy();
  });
});
