import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installCookieJar, setPageUrl } from "./helpers/cookie-jar.ts";
import type { CookieJar } from "./helpers/cookie-jar.ts";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

async function load(): Promise<typeof import("../src/visitor.ts")> {
  vi.resetModules();
  return import("../src/visitor.ts");
}

describe("visitor id", () => {
  let jar: CookieJar;

  beforeEach(() => {
    setPageUrl("https://www.example.com/");
    jar = installCookieJar();
  });

  afterEach(() => {
    jar.restore();
    vi.unstubAllGlobals();
    setPageUrl("http://localhost:3000/");
  });

  it("creates a UUID and stores it in _plt_id for a year on the registrable domain", async () => {
    const { getPalitraId, VISITOR_COOKIE } = await load();
    const id = getPalitraId();
    expect(id).toMatch(UUID_V4);
    expect(VISITOR_COOKIE).toBe("_plt_id");
    expect(document.cookie).toContain(`_plt_id=${id}`);
    const written = jar.writes.find((w) => w.startsWith("_plt_id=")) ?? "";
    expect(written).toMatch(/Max-Age=31536000/);
    expect(written).toMatch(/Domain=example\.com/);
  });

  it("keeps the stored id and renews the cookie on every call", async () => {
    const { getPalitraId } = await load();
    const first = getPalitraId();
    const writesBefore = jar.writes.filter((w) => w.startsWith("_plt_id=")).length;
    expect(getPalitraId()).toBe(first);
    expect(jar.writes.filter((w) => w.startsWith("_plt_id=")).length).toBe(writesBefore + 1);
  });

  it("reads an id another page of the site already set", async () => {
    document.cookie = "_plt_id=existing-id-1";
    const { getPalitraId } = await load();
    expect(getPalitraId()).toBe("existing-id-1");
  });

  it.each(["a%20b", "", "x".repeat(129)])("replaces a malformed stored id %j", async (bad) => {
    document.cookie = `_plt_id=${bad}`;
    const { getPalitraId } = await load();
    expect(getPalitraId()).toMatch(UUID_V4);
  });

  it("keeps one in-memory id for the page when cookies are refused", async () => {
    jar.restore();
    jar = installCookieJar({ refuseAll: true });
    const { getPalitraId } = await load();
    const first = getPalitraId();
    expect(first).toMatch(UUID_V4);
    expect(getPalitraId()).toBe(first);
  });

  it("builds a v4 UUID from getRandomValues when randomUUID is missing", async () => {
    const real = globalThis.crypto;
    vi.stubGlobal("crypto", { getRandomValues: real.getRandomValues.bind(real) });
    const { randomId } = await load();
    expect(randomId()).toMatch(UUID_V4);
    expect(randomId()).not.toBe(randomId());
  });
});
