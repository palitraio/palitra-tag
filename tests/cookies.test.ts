import { afterEach, describe, expect, it, vi } from "vitest";
import { installCookieJar, setPageUrl } from "./helpers/cookie-jar.ts";
import type { CookieJar } from "./helpers/cookie-jar.ts";

async function load(): Promise<typeof import("../src/cookies.ts")> {
  vi.resetModules();
  return import("../src/cookies.ts");
}

describe("cookies", () => {
  let jar: CookieJar | null = null;

  afterEach(() => {
    jar?.restore();
    jar = null;
    setPageUrl("http://localhost:3000/");
  });

  it("finds the registrable domain by skipping public suffixes", async () => {
    setPageUrl("https://www.shop.example.com/page");
    jar = installCookieJar({ publicSuffixes: ["com"] });
    const { cookieDomain } = await load();
    expect(cookieDomain()).toBe("example.com");
    expect(document.cookie).not.toContain("_plt_probe");
  });

  it("goes past a two-label public suffix", async () => {
    setPageUrl("https://shop.example.co.uk/");
    jar = installCookieJar({ publicSuffixes: ["uk", "co.uk"] });
    const { cookieDomain } = await load();
    expect(cookieDomain()).toBe("example.co.uk");
  });

  it.each(["http://localhost:3000/", "http://127.0.0.1:8080/", "http://[::1]:8080/"])(
    "uses a host-only cookie on %s",
    async (url) => {
      setPageUrl(url);
      jar = installCookieJar();
      const { cookieDomain, writeCookie, readCookie } = await load();
      expect(cookieDomain()).toBeNull();
      expect(writeCookie("_plt_x", "v", 60)).toBe(true);
      expect(readCookie("_plt_x")).toBe("v");
      expect(jar.writes.at(-1)).not.toMatch(/domain=/i);
    },
  );

  it("writes Path, SameSite, Max-Age, Domain and Secure on https", async () => {
    setPageUrl("https://app.example.com/");
    jar = installCookieJar();
    const { writeCookie } = await load();
    expect(writeCookie("_plt_x", "v", 1800)).toBe(true);
    const written = jar.writes.at(-1) ?? "";
    expect(written).toMatch(/^_plt_x=v;/);
    expect(written).toMatch(/Max-Age=1800/);
    expect(written).toMatch(/Path=\//);
    expect(written).toMatch(/SameSite=Lax/);
    expect(written).toMatch(/Domain=example\.com/);
    expect(written).toMatch(/Secure/);
  });

  it("leaves Secure off on http", async () => {
    setPageUrl("http://app.example.com/");
    jar = installCookieJar();
    const { writeCookie } = await load();
    writeCookie("_plt_x", "v", 60);
    expect(jar.writes.at(-1)).not.toMatch(/Secure/);
  });

  it("reports a refused write", async () => {
    setPageUrl("https://app.example.com/");
    jar = installCookieJar({ refuseAll: true });
    const { writeCookie, cookieDomain } = await load();
    expect(cookieDomain()).toBeNull();
    expect(writeCookie("_plt_x", "v", 60)).toBe(false);
  });

  it("reports a write when document.cookie throws", async () => {
    const descriptor = Object.getOwnPropertyDescriptor(Document.prototype, "cookie");
    Object.defineProperty(document, "cookie", {
      configurable: true,
      get: () => {
        throw new Error("denied");
      },
      set: () => {
        throw new Error("denied");
      },
    });
    try {
      const { writeCookie, readCookie } = await load();
      expect(writeCookie("_plt_x", "v", 60)).toBe(false);
      expect(readCookie("_plt_x")).toBeNull();
    } finally {
      delete (document as { cookie?: string }).cookie;
      if (descriptor) Object.defineProperty(Document.prototype, "cookie", descriptor);
    }
  });

  it("cookieScope is a stable 8-hex suffix that differs between tokens", async () => {
    const { cookieScope } = await load();
    expect(cookieScope("ptok_a")).toMatch(/^[0-9a-f]{8}$/);
    expect(cookieScope("ptok_a")).toBe(cookieScope("ptok_a"));
    expect(cookieScope("ptok_a")).not.toBe(cookieScope("ptok_b"));
  });

  it("readCookie returns the value of the named cookie only", async () => {
    jar = installCookieJar();
    document.cookie = "_ga=GA1.2.3";
    document.cookie = "_gab=other";
    const { readCookie } = await load();
    expect(readCookie("_ga")).toBe("GA1.2.3");
    expect(readCookie("missing")).toBeNull();
  });
});
