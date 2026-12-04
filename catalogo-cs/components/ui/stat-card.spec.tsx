/** @jest-environment jsdom */

import { render } from "@testing-library/react";
import { Users } from "lucide-react";

import StatCard from "./stat-card";

describe("StatCard", () => {
  it("la cifra compacta usa la tipografia del proyecto, no font-serif", () => {
    const { container } = render(
      <StatCard title="Equipo" value={12} icon={Users} variant="compact" />,
    );
    expect(container.querySelector(".font-serif")).toBeNull();
    expect(container.querySelector(".font-heading")).not.toBeNull();
  });
});
