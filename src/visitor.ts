import { readCookie, writeCookie } from "./cookies.ts";

export const VISITOR_COOKIE_PREFIX = "_plt_id_";

const VISITOR_MAX_AGE_SECONDS = 365 * 24 * 60 * 60;
const VISITOR_ID_PATTERN = /^[A-Za-z0-9-]{1,128}$/;

const memoryIds = new Map<string, string>();

/** A random UUID v4. */
export function randomId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  const groups = [hex.slice(0, 8), hex.slice(8, 12), hex.slice(12, 16), hex.slice(16, 20)];
  return [...groups, hex.slice(20)].join("-");
}

/**
 * The visitor's id, kept in the first-party `_plt_id_<scope>` cookie for a year and renewed on
 * every call. When cookies are refused, the id lives in memory for the page's life.
 */
export function getPalitraId(scope: string): string {
  const name = VISITOR_COOKIE_PREFIX + scope;
  const stored = readCookie(name);
  const valid = stored !== null && VISITOR_ID_PATTERN.test(stored);
  const id = valid ? stored : (memoryIds.get(scope) ?? randomId());
  memoryIds.set(scope, id);
  writeCookie(name, id, VISITOR_MAX_AGE_SECONDS);
  return id;
}
