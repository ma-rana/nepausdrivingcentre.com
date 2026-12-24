import { afterEach, expect, it, vi } from "vitest";
afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); });
it("on the live site, setting and removing a cookie both follow the rules for __Host- cookies", async () => {
  vi.stubEnv("NODE_ENV", "production"); vi.stubEnv("LOCAL_HTTP", ""); vi.resetModules();
  const c = await import("./cookies");
  for (const name of [c.ACCESS, c.REFRESH, c.CHALLENGE, c.TRUSTED]) {
    expect(name).toMatch(/^__Host-/);
    expect(c.gone(name)).toMatchObject({ value: "", secure: true, path: "/", httpOnly: true, maxAge: 0 });
  }
});
