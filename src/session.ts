import { readCookie, writeCookie } from "./cookies.ts";
import { resolveSource } from "./source.ts";
import { schedulePalitraStrip, withoutPalitraParam } from "./url.ts";
import { randomId } from "./visitor.ts";
import type { ResolvedSource, SourceFields } from "./types.ts";
import { RESOLVED_SOURCE_KINDS, toSourceFields } from "./types.ts";

export const SESSION_COOKIE = "_plt_ses";

const SESSION_MAX_AGE_SECONDS = 30 * 60;
const MAX_COOKIE_VALUE_LENGTH = 3000;

interface SessionRecord {
  id: string;
  src: ResolvedSource;
  // Campaigns the session's landing resolves to, with and without `palitra=`: the Tag strips
  // that parameter after load, and a reload of the stripped URL is the same arrival.
  entry: string[];
}

let memory: SessionRecord | null = null;
let memoryOnly = false;
let arrivalChecked = false;

/**
 * Start or continue the visit. A session is shared by every subdomain of the site through the
 * first-party `_plt_ses` cookie and ends after 30 minutes without events. A page load from a
 * different campaign (Linker or UTM) starts a new one even inside that window; the session's
 * traffic source is fixed when it starts. The campaign is checked once per page load, so later
 * events of the page — after `palitra=` is stripped, or in an SPA — keep the session.
 */
export function ensureSession(referrer: string): void {
  const current = memoryOnly ? memory : readRecord();
  const checkArrival = !arrivalChecked;
  arrivalChecked = true;
  const arrival = resolveSource(location.href, referrer);
  let record: SessionRecord;
  if (current !== null && !(checkArrival && isNewCampaign(arrival, current))) {
    record = current;
  } else {
    record = { id: randomId(), src: arrival, entry: entryKeys(arrival, referrer) };
    schedulePalitraStrip();
  }
  memory = record;
  writeRecord(record);
}

export function getSourceFields(): SourceFields {
  const record = currentRecord();
  return record === null ? {} : toSourceFields(record.src);
}

export function getSessionId(): string | undefined {
  return currentRecord()?.id;
}

function currentRecord(): SessionRecord | null {
  if (memoryOnly) return memory;
  return readRecord() ?? memory;
}

function isCampaign(src: ResolvedSource): boolean {
  return src.kind === "linker" || src.kind === "utm";
}

function campaignKey(src: ResolvedSource): string {
  return JSON.stringify(toSourceFields(src));
}

function entryKeys(arrival: ResolvedSource, referrer: string): string[] {
  const stripped = resolveSource(withoutPalitraParam(location.href), referrer);
  const keys = [arrival, stripped].filter(isCampaign).map(campaignKey);
  return [...new Set(keys)];
}

function isNewCampaign(arrival: ResolvedSource, current: SessionRecord): boolean {
  return isCampaign(arrival) && !current.entry.includes(campaignKey(arrival));
}

function readRecord(): SessionRecord | null {
  const raw = readCookie(SESSION_COOKIE);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(decodeURIComponent(raw)) as unknown;
    return isSessionRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function isSessionRecord(value: unknown): value is SessionRecord {
  if (!value || typeof value !== "object") return false;
  const { id, src, entry } = value as { id?: unknown; src?: unknown; entry?: unknown };
  return (
    typeof id === "string" &&
    id.length > 0 &&
    isResolvedSource(src) &&
    Array.isArray(entry) &&
    entry.every((key) => typeof key === "string")
  );
}

function isResolvedSource(value: unknown): value is ResolvedSource {
  if (!value || typeof value !== "object") return false;
  const kind = (value as { kind?: unknown }).kind;
  return typeof kind === "string" && RESOLVED_SOURCE_KINDS.has(kind as ResolvedSource["kind"]);
}

function writeRecord(record: SessionRecord): void {
  const value = encodeURIComponent(JSON.stringify(record));
  if (value.length > MAX_COOKIE_VALUE_LENGTH) {
    writeCookie(SESSION_COOKIE, "", 0);
    memoryOnly = true;
    return;
  }
  memoryOnly = !writeCookie(SESSION_COOKIE, value, SESSION_MAX_AGE_SECONDS);
}
