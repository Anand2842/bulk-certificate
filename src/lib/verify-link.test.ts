import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { issuingOrigin, verifyOrigin } from "./verify-link";

afterEach(() => vi.unstubAllEnvs());

describe("the address inside QR codes", () => {
  it("uses the site's own address, not the one the page was opened from", () => {
    vi.stubEnv("VITE_SITE_URL", "https://qertiva.example/");
    expect(issuingOrigin()).toBe("https://qertiva.example");
  });
  it("refuses a temporary hosting address for new codes, but still opens old ones", () => {
    vi.stubEnv("VITE_SITE_URL", "https://qertiva-preview-1.vercel.app");
    expect(() => issuingOrigin()).toThrow("temporary address");
    expect(verifyOrigin()).toBe("https://qertiva-preview-1.vercel.app");
  });
  it("issues from the first address, which is kept for good", () => {
    vi.stubEnv("VITE_SITE_URL", "https://qertiva.vercel.app");
    expect(issuingOrigin()).toBe("https://qertiva.vercel.app");
  });
});

describe("addresses on the live site", () => {
  const { rewrites } = JSON.parse(readFileSync("vercel.json", "utf8")) as { rewrites: { source: string }[] };
  const [single, nested] = rewrites.map(({ source }) => source.match(/\((.+?)\)/)![1].split("|"));
  const opensApp = (path: string) => {
    const [first, ...rest] = path.slice(1).split("/");
    return (rest.length ? nested : single).includes(first);
  };
  it("opens the app for every page in it", () => {
    const paths = [...readFileSync("src/App.tsx", "utf8").matchAll(/<Route path="(\/[^"]+)"/g)].map(([, path]) => path);
    expect(paths.length).toBeGreaterThan(12);
    for (const path of paths.filter((value) => value !== "/verify")) { // It has a file of its own.
      const full = path.replace("/:id?", "/x").replace(/:\w+/g, "x");
      expect(opensApp(full), path).toBe(true);
      if (path.endsWith("?")) expect(opensApp(path.replace("/:id?", "")), path).toBe(true);
    }
  });
  it("leaves unknown addresses to the 404 page", () => {
    for (const path of ["/nothing", "/terms-old", "/wp-admin/setup.php"]) expect(opensApp(path), path).toBe(false);
  });
});
