import { sesionVigenteSinRespuesta } from "./session-probe";
import { getBackendCookieHeader } from "@/lib/auth";

jest.mock("@/lib/auth", () => ({ getBackendCookieHeader: jest.fn() }));
jest.mock("@/lib/api-server", () => ({ getApiBaseUrl: () => "http://backend/api/v1" }));

const cookie = getBackendCookieHeader as jest.Mock;
const fetchMock = jest.fn();

beforeEach(() => {
  jest.resetAllMocks();
  global.fetch = fetchMock as never;
  cookie.mockResolvedValue("access_token=abc");
});

describe("sesionVigenteSinRespuesta", () => {
  it("sin cookie de acceso no hay sesion que conservar", async () => {
    cookie.mockResolvedValue("otra=1");
    await expect(sesionVigenteSinRespuesta()).resolves.toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("un 401 del backend es una sesion cortada de verdad", async () => {
    fetchMock.mockResolvedValue({ status: 401 });
    await expect(sesionVigenteSinRespuesta()).resolves.toBe(false);
  });

  it("con el backend caido la sesion se conserva", async () => {
    fetchMock.mockRejectedValue(new Error("ECONNREFUSED"));
    await expect(sesionVigenteSinRespuesta()).resolves.toBe(true);
  });

  it("un 502 o un 429 tampoco cortan la sesion", async () => {
    fetchMock.mockResolvedValue({ status: 502 });
    await expect(sesionVigenteSinRespuesta()).resolves.toBe(true);
    fetchMock.mockResolvedValue({ status: 429 });
    await expect(sesionVigenteSinRespuesta()).resolves.toBe(true);
  });
});
