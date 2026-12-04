import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installCookieJar, setPageUrl } from "./helpers/cookie-jar.ts";
import type { CookieJar } from "./helpers/cookie-jar.ts";
import { PALITRA_STRIP_DELAY_MS } from "../src/url.ts";

type SessionModule = typeof import("../src/session.ts");

async function load(): Promise<SessionModule> {
  vi.resetModules();
  return import("../src/session.ts");
}

function storedRecord(): { id: string; src: unknown } | null {
  const match = document.cookie.match(/(?:^|; )_plt_ses=([^;]*)/);
  return match?.[1] ? JSON.parse(decodeURIComponent(match[1])) : null;
}

describe("session", () => {
  let jar: CookieJar;
  let session: SessionModule;

  beforeEach(async () => {
    setPageUrl("https://www.example.com/");
    jar = installCookieJar();
    session = await load();
  });

  afterEach(() => {
    jar.restore();
    vi.useRealTimers();
    setPageUrl("http://localhost:3000/");
  });

  it("starts a session with an id and the resolved source in _plt_ses for 30 minutes", () => {
    history.replaceState(null, "", "/?utm_source=google&utm_campaign=spring");
    session.ensureSession("https://other.test/");
    const record = storedRecord();
    expect(record?.src).toEqual({
      kind: "utm",
      fields: { source: "google", campaign_id: "spring" },
    });
    expect(record?.id).toBe(session.getSessionId());
    const written = jar.writes.find((w) => w.startsWith("_plt_ses=")) ?? "";
    expect(written).toMatch(/Max-Age=1800/);
    expect(written).toMatch(/Domain=example\.com/);
    expect(session.SESSION_COOKIE).toBe("_plt_ses");
  });

  it("keeps the session and renews the cookie on later calls", () => {
    session.ensureSession("");
    const id = session.getSessionId();
    const writes = jar.writes.filter((w) => w.startsWith("_plt_ses=")).length;
    session.ensureSession("");
    expect(session.getSessionId()).toBe(id);
    expect(jar.writes.filter((w) => w.startsWith("_plt_ses=")).length).toBe(writes + 1);
  });

  it("keeps the session while the page URL still carries the same UTM", () => {
    history.replaceState(null, "", "/?utm_source=google");
    session.ensureSession("");
    const id = session.getSessionId();
    session.ensureSession("");
    session.ensureSession("");
    expect(session.getSessionId()).toBe(id);
  });

  it("starts a new session on a page load from a different campaign", async () => {
    history.replaceState(null, "", "/?utm_source=google");
    session.ensureSession("");
    const id = session.getSessionId();
    history.replaceState(null, "", "/?utm_source=facebook");
    const next = await load();
    next.ensureSession("");
    expect(next.getSessionId()).not.toBe(id);
    expect(next.getSourceFields()).toEqual({ source: "facebook" });
  });

  it("checks for a new campaign once per page load", () => {
    history.replaceState(null, "", "/?utm_source=google");
    session.ensureSession("");
    const id = session.getSessionId();
    history.replaceState(null, "", "/?utm_source=facebook");
    session.ensureSession("");
    expect(session.getSessionId()).toBe(id);
    expect(session.getSourceFields()).toEqual({ source: "google" });
  });

  it("keeps a Linker session after palitra= is stripped, on later events and on reload", async () => {
    vi.useFakeTimers();
    const linker = "v1||yd||cpc||c-1||g-1||a-1";
    history.replaceState(
      null,
      "",
      `/?palitra=${encodeURIComponent(linker)}&utm_source=yandex&utm_medium=cpc`,
    );
    session.ensureSession("");
    const id = session.getSessionId();
    vi.advanceTimersByTime(PALITRA_STRIP_DELAY_MS);
    expect(location.search).toBe("?utm_source=yandex&utm_medium=cpc");
    session.ensureSession("");
    expect(session.getSessionId()).toBe(id);
    const reloaded = await load();
    reloaded.ensureSession("");
    expect(reloaded.getSessionId()).toBe(id);
    expect(reloaded.getSourceFields()).toMatchObject({ source: "yd", campaign_id: "c-1" });
  });

  it("keeps the session's source on a plain referral inside the window", () => {
    history.replaceState(null, "", "/?utm_source=google");
    session.ensureSession("");
    const id = session.getSessionId();
    history.replaceState(null, "", "/next");
    session.ensureSession("https://news.example.org/");
    expect(session.getSessionId()).toBe(id);
    expect(session.getSourceFields()).toEqual({ source: "google" });
  });

  it("reads the session another page of the site started", async () => {
    history.replaceState(null, "", "/?utm_source=google&utm_campaign=spring");
    session.ensureSession("");
    const id = session.getSessionId();
    setPageUrl("https://app.example.com/register");
    const fresh = await load();
    fresh.ensureSession("https://www.example.com/");
    expect(fresh.getSessionId()).toBe(id);
    expect(fresh.getSourceFields()).toEqual({ source: "google", campaign_id: "spring" });
  });

  it.each([
    ["not JSON", "garbage"],
    ["unknown kind", encodeURIComponent(JSON.stringify({ id: "s-1", src: { kind: "x" } }))],
    ["missing id", encodeURIComponent(JSON.stringify({ src: { kind: "direct" } }))],
  ])("replaces a malformed cookie (%s)", (_label, value) => {
    document.cookie = `_plt_ses=${value}`;
    history.replaceState(null, "", "/?utm_source=fresh");
    session.ensureSession("");
    expect(session.getSourceFields()).toEqual({ source: "fresh" });
    expect(session.getSessionId()).not.toBe("s-1");
  });

  it("returns no source and no id before a session starts", () => {
    expect(session.getSourceFields()).toEqual({});
    expect(session.getSessionId()).toBeUndefined();
  });

  it("keeps an oversize session in memory and drops the cookie", () => {
    history.replaceState(null, "", `/?utm_source=google&utm_term=${"k".repeat(3000)}`);
    session.ensureSession("");
    const id = session.getSessionId();
    expect(id).toBeDefined();
    expect(storedRecord()).toBeNull();
    session.ensureSession("");
    expect(session.getSessionId()).toBe(id);
    expect(session.getSourceFields().source).toBe("google");
  });

  it("keeps the session in memory when cookies are refused", async () => {
    jar.restore();
    jar = installCookieJar({ refuseAll: true });
    session = await load();
    history.replaceState(null, "", "/?utm_source=google");
    session.ensureSession("");
    const id = session.getSessionId();
    session.ensureSession("");
    expect(session.getSessionId()).toBe(id);
    expect(session.getSourceFields()).toEqual({ source: "google" });
  });

  it("captures palitra= at once and strips it only after the delay, for a new session", () => {
    vi.useFakeTimers();
    const linker = "v1||yd||cpc||c-1||g-1||a-1";
    const landing = `/page?palitra=${encodeURIComponent(linker)}&keep=1`;
    history.replaceState(null, "", landing);
    session.ensureSession("");
    expect(location.pathname + location.search).toBe(landing);
    vi.advanceTimersByTime(PALITRA_STRIP_DELAY_MS);
    expect(location.pathname + location.search).toBe("/page?keep=1");
    expect(session.getSourceFields()).toEqual({
      source: "yd",
      medium: "cpc",
      campaign_id: "c-1",
      adgroup_id: "g-1",
      ad_id: "a-1",
    });
  });
});
