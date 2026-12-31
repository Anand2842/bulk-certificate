import { afterEach, describe, expect, it, vi } from "vitest";
import { placeOf } from "../../api/place.js";

const rpc = vi.fn().mockResolvedValue({ error: null });
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc } }));
const load = async (on: string) => { vi.resetModules(); vi.stubEnv("VITE_SCAN_PLACES", on); return (await import("./scan-log")).logScan; };
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); rpc.mockClear(); });

describe("the place of a check", () => {
  it("names the city and state, and only the country outside India", () => {
    expect(placeOf(new Headers({ "x-vercel-ip-country": "IN", "x-vercel-ip-country-region": "MH", "x-vercel-ip-city": "Navi%20Mumbai" }))).toEqual({ city: "Navi Mumbai", region: "Maharashtra" });
    expect(placeOf(new Headers({ "x-vercel-ip-country": "AE", "x-vercel-ip-city": "Dubai" }))).toEqual({ city: "Dubai", region: "United Arab Emirates" });
    expect(placeOf(new Headers())).toEqual({ city: null, region: null });
  });
  it("asks for no place until it is switched on", async () => {
    const fetch = vi.fn(); vi.stubGlobal("fetch", fetch);
    await (await load("false"))("t", false);
    expect(fetch).not.toHaveBeenCalled(); expect(rpc.mock.calls[0][1]).toMatchObject({ _token: "t", _city: undefined });
  });
  it("still counts the check when the place cannot be found", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("offline")));
    await (await load("true"))("t", true);
    expect(rpc).toHaveBeenCalledOnce(); expect(rpc.mock.calls[0][1]).toMatchObject({ _typed: true, _city: undefined });
  });
});
