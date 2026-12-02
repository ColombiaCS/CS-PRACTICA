import { renderToStaticMarkup } from "react-dom/server";
import OperacionClient from "./operacion-client";
import type { Employee } from "@/lib/types";

const propsDelDialogo = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: jest.fn() }),
}));
jest.mock("@/components/services/service-detail-dialog", () => () => null);
jest.mock("@/components/services/create-service-dialog", () => ({
  __esModule: true,
  default: (props: unknown) => {
    propsDelDialogo(props);
    return null;
  },
}));
jest.mock("@/components/erp/acciones-del-servicio", () => () => null);
jest.mock("@/components/erp/corregir-estado-viaje", () => () => null);
jest.mock("@/components/erp/reasignar-chofer", () => () => null);
jest.mock("@/components/erp/comprobantes-transferencia", () => () => null);

describe("Nuevo servicio desde el panel del admin", () => {
  /*
   * El dialogo se abria sin empleadas: el selector quedaba vacio y es
   * obligatorio, asi que el admin no podia crear ningun servicio desde aqui.
   */
  it("le pasa las empleadas al dialogo de creacion", () => {
    const empleada = { id: "e1", nombreArtistico: "Ana" } as Employee;

    renderToStaticMarkup(
      <OperacionClient services={[]} employees={[empleada]} jefes={[]} />,
    );

    expect(propsDelDialogo).toHaveBeenCalledWith(
      expect.objectContaining({ initialEmployees: [empleada] }),
    );
  });
});
