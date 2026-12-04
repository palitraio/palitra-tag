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
    const { getPalitraId, VISITOR_COOKIE_PREFIX } = await load();
    const id = getPalitraId("s1");
    expect(id).toMatch(UUID_V4);
    expect(VISITOR_COOKIE_PREFIX).toBe("_plt_id_");
    expect(document.cookie).toContain(`_plt_id_s1=${id}`);
    const written = jar.writes.find((w) => w.startsWith("_plt_id_s1=")) ?? "";
    expect(written).toMatch(/Max-Age=31536000/);
    expect(written).toMatch(/Domain=example\.com/);
  });

  it("keeps the stored id and renews the cookie on every call", async () => {
    const { getPalitraId } = await load();
    const first = getPalitraId("s1");
    const writesBefore = jar.writes.filter((w) => w.startsWith("_plt_id_s1=")).length;
    expect(getPalitraId("s1")).toBe(first);
    expect(jar.writes.filter((w) => w.startsWith("_plt_id_s1=")).length).toBe(writesBefore + 1);
  });

  it("reads an id another page of the site already set", async () => {
    document.cookie = "_plt_id_s1=existing-id-1";
    const { getPalitraId } = await load();
    expect(getPalitraId("s1")).toBe("existing-id-1");
  });

  it.each(["a%20b", "", "x".repeat(129)])("replaces a malformed stored id %j", async (bad) => {
    document.cookie = `_plt_id_s1=${bad}`;
    const { getPalitraId } = await load();
    expect(getPalitraId("s1")).toMatch(UUID_V4);
  });

  it("keeps one in-memory id for the page when cookies are refused", async () => {
    jar.restore();
    jar = installCookieJar({ refuseAll: true });
    const { getPalitraId } = await load();
    const first = getPalitraId("s1");
    expect(first).toMatch(UUID_V4);
    expect(getPalitraId("s1")).toBe(first);
  });

  it("keeps a separate id per scope", async () => {
    const { getPalitraId } = await load();
    expect(getPalitraId("s1")).not.toBe(getPalitraId("s2"));
    expect(document.cookie).toMatch(/_plt_id_s1=/);
    expect(document.cookie).toMatch(/_plt_id_s2=/);
  });

  it("builds a v4 UUID from getRandomValues when randomUUID is missing", async () => {
    const real = globalThis.crypto;
    vi.stubGlobal("crypto", { getRandomValues: real.getRandomValues.bind(real) });
    const { randomId } = await load();
    expect(randomId()).toMatch(UUID_V4);
    expect(randomId()).not.toBe(randomId());
  });
});
