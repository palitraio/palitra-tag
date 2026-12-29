import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installCookieJar, setPageUrl } from "./helpers/cookie-jar.ts";
import type { CookieJar } from "./helpers/cookie-jar.ts";
import { PALITRA_STRIP_DELAY_MS } from "../src/url.ts";

type SessionModule = typeof import("../src/session.ts");

const SCOPE = "s1";

async function load(): Promise<SessionModule> {
  vi.resetModules();
  return import("../src/session.ts");
}

function storedRecord(): { id: string; src: unknown } | null {
  const match = document.cookie.match(/(?:^|; )_plt_ses_s1=([^;]*)/);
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
    session.ensureSession("https://other.test/", SCOPE);
    const record = storedRecord();
    expect(record?.src).toEqual({
      kind: "utm",
      fields: { source: "google", campaign_id: "spring" },
    });
    expect(record?.id).toBe(session.getSessionId(SCOPE));
    const written = jar.writes.find((w) => w.startsWith("_plt_ses_s1=")) ?? "";
    expect(written).toMatch(/Max-Age=1800/);
    expect(written).toMatch(/Domain=example\.com/);
    expect(session.SESSION_COOKIE_PREFIX).toBe("_plt_ses_");
  });

  it("keeps the session and renews the cookie on later calls", () => {
    session.ensureSession("", SCOPE);
    const id = session.getSessionId(SCOPE);
    const writes = jar.writes.filter((w) => w.startsWith("_plt_ses_s1=")).length;
    session.ensureSession("", SCOPE);
    expect(session.getSessionId(SCOPE)).toBe(id);
    expect(jar.writes.filter((w) => w.startsWith("_plt_ses_s1=")).length).toBe(writes + 1);
  });

  it("keeps the session while the page URL still carries the same UTM", () => {
    history.replaceState(null, "", "/?utm_source=google");
    session.ensureSession("", SCOPE);
    const id = session.getSessionId(SCOPE);
    session.ensureSession("", SCOPE);
    session.ensureSession("", SCOPE);
    expect(session.getSessionId(SCOPE)).toBe(id);
  });

  it("starts a new session on a page load from a different campaign", async () => {
    history.replaceState(null, "", "/?utm_source=google");
    session.ensureSession("", SCOPE);
    const id = session.getSessionId(SCOPE);
    history.replaceState(null, "", "/?utm_source=facebook");
    const next = await load();
    next.ensureSession("", SCOPE);
    expect(next.getSessionId(SCOPE)).not.toBe(id);
    expect(next.getSourceFields(SCOPE)).toEqual({ source: "facebook" });
  });

  it("checks for a new campaign once per page load", () => {
    history.replaceState(null, "", "/?utm_source=google");
    session.ensureSession("", SCOPE);
    const id = session.getSessionId(SCOPE);
    history.replaceState(null, "", "/?utm_source=facebook");
    session.ensureSession("", SCOPE);
    expect(session.getSessionId(SCOPE)).toBe(id);
    expect(session.getSourceFields(SCOPE)).toEqual({ source: "google" });
  });

  it("keeps a Linker session after palitra= is stripped, on later events and reload", async () => {
    vi.useFakeTimers();
    const linker = "v1||yd||cpc||c-1||g-1||a-1";
    history.replaceState(
      null,
      "",
      `/?palitra=${encodeURIComponent(linker)}&utm_source=yandex&utm_medium=cpc`,
    );
    session.ensureSession("", SCOPE);
    const id = session.getSessionId(SCOPE);
    vi.advanceTimersByTime(PALITRA_STRIP_DELAY_MS);
    expect(location.search).toBe("?utm_source=yandex&utm_medium=cpc");
    session.ensureSession("", SCOPE);
    expect(session.getSessionId(SCOPE)).toBe(id);
    const reloaded = await load();
    reloaded.ensureSession("", SCOPE);
    expect(reloaded.getSessionId(SCOPE)).toBe(id);
    expect(reloaded.getSourceFields(SCOPE)).toMatchObject({ source: "yd", campaign_id: "c-1" });
  });

  it("keeps the session's source on a plain referral inside the window", () => {
    history.replaceState(null, "", "/?utm_source=google");
    session.ensureSession("", SCOPE);
    const id = session.getSessionId(SCOPE);
    history.replaceState(null, "", "/next");
    session.ensureSession("https://news.example.org/", SCOPE);
    expect(session.getSessionId(SCOPE)).toBe(id);
    expect(session.getSourceFields(SCOPE)).toEqual({ source: "google" });
  });

  it("reads the session another page of the site started", async () => {
    history.replaceState(null, "", "/?utm_source=google&utm_campaign=spring");
    session.ensureSession("", SCOPE);
    const id = session.getSessionId(SCOPE);
    setPageUrl("https://app.example.com/register");
    const fresh = await load();
    fresh.ensureSession("https://www.example.com/", SCOPE);
    expect(fresh.getSessionId(SCOPE)).toBe(id);
    expect(fresh.getSourceFields(SCOPE)).toEqual({ source: "google", campaign_id: "spring" });
  });

  it.each([
    ["not JSON", "garbage"],
    ["unknown kind", encodeURIComponent(JSON.stringify({ id: "s-1", src: { kind: "x" } }))],
    ["missing id", encodeURIComponent(JSON.stringify({ src: { kind: "direct" } }))],
  ])("replaces a malformed cookie (%s)", (_label, value) => {
    document.cookie = `_plt_ses_s1=${value}`;
    history.replaceState(null, "", "/?utm_source=fresh");
    session.ensureSession("", SCOPE);
    expect(session.getSourceFields(SCOPE)).toEqual({ source: "fresh" });
    expect(session.getSessionId(SCOPE)).not.toBe("s-1");
  });

  it("keeps separate sessions for separate scopes", () => {
    history.replaceState(null, "", "/?utm_source=google");
    session.ensureSession("", SCOPE);
    const id = session.getSessionId(SCOPE);
    expect(document.cookie).not.toMatch(/_plt_ses_s2=/);
    expect(storedRecord()?.id).toBe(id);
  });

  it("returns no source and no id before a session starts", () => {
    expect(session.getSourceFields(SCOPE)).toEqual({});
    expect(session.getSessionId(SCOPE)).toBeUndefined();
  });

  it("stores the landing's campaigns as short keys", () => {
    history.replaceState(null, "", `/?utm_source=google&utm_term=${"k".repeat(500)}`);
    session.ensureSession("", SCOPE);
    const entry = (storedRecord() as { entry?: string[] } | null)?.entry ?? [];
    expect(entry.length).toBeGreaterThan(0);
    expect(entry.every((key) => /^[0-9a-f]{8}$/.test(key))).toBe(true);
  });

  it("keeps an oversize session in memory and drops the cookie", () => {
    history.replaceState(null, "", `/?utm_source=google&utm_term=${"k".repeat(3000)}`);
    session.ensureSession("", SCOPE);
    const id = session.getSessionId(SCOPE);
    expect(id).toBeDefined();
    expect(storedRecord()).toBeNull();
    session.ensureSession("", SCOPE);
    expect(session.getSessionId(SCOPE)).toBe(id);
    expect(session.getSourceFields(SCOPE).source).toBe("google");
  });

  it("keeps the session in memory when cookies are refused", async () => {
    jar.restore();
    jar = installCookieJar({ refuseAll: true });
    session = await load();
    history.replaceState(null, "", "/?utm_source=google");
    session.ensureSession("", SCOPE);
    const id = session.getSessionId(SCOPE);
    session.ensureSession("", SCOPE);
    expect(session.getSessionId(SCOPE)).toBe(id);
    expect(session.getSourceFields(SCOPE)).toEqual({ source: "google" });
  });

  it("captures palitra= at once and strips it only after the delay, for a new session", () => {
    vi.useFakeTimers();
    const linker = "v1||yd||cpc||c-1||g-1||a-1";
    const landing = `/page?palitra=${encodeURIComponent(linker)}&keep=1`;
    history.replaceState(null, "", landing);
    session.ensureSession("", SCOPE);
    expect(location.pathname + location.search).toBe(landing);
    vi.advanceTimersByTime(PALITRA_STRIP_DELAY_MS);
    expect(location.pathname + location.search).toBe("/page?keep=1");
    expect(session.getSourceFields(SCOPE)).toEqual({
      source: "yd",
      medium: "cpc",
      campaign_id: "c-1",
      adgroup_id: "g-1",
      ad_id: "a-1",
    });
  });
});
