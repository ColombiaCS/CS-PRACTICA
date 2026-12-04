import { rotuloDelEje } from "./tendencia-chart";

describe("rotuloDelEje", () => {
  it("conserva el valor real en saltos de 1,500", () => {
    expect([0, 1500, 3000, 4500, 6000].map(rotuloDelEje)).toEqual([
      "0",
      "1.5k",
      "3k",
      "4.5k",
      "6k",
    ]);
  });

  it("no redondea por debajo de mil", () => {
    expect(rotuloDelEje(750)).toBe("750");
  });
});
