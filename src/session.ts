import { readCookie, writeCookie } from "./cookies.ts";
import { resolveSource } from "./source.ts";
import { schedulePalitraStrip } from "./url.ts";
import { randomId } from "./visitor.ts";
import type { ResolvedSource, SourceFields } from "./types.ts";
import { RESOLVED_SOURCE_KINDS, toSourceFields } from "./types.ts";

export const SESSION_COOKIE = "_plt_ses";

const SESSION_MAX_AGE_SECONDS = 30 * 60;
const MAX_COOKIE_VALUE_LENGTH = 3000;

interface SessionRecord {
  id: string;
  src: ResolvedSource;
}

let memory: SessionRecord | null = null;
let memoryOnly = false;

/**
 * Start or continue the visit. A session is shared by every subdomain of the site through the
 * first-party `_plt_ses` cookie and ends after 30 minutes without events. An arrival from a
 * different campaign (Linker or UTM) starts a new one even inside that window; the session's
 * traffic source is fixed when it starts.
 */
export function ensureSession(referrer: string): void {
  const current = memoryOnly ? memory : readRecord();
  const arrival = resolveSource(location.href, referrer);
  let record: SessionRecord;
  if (current !== null && !isNewCampaign(arrival, current.src)) {
    record = current;
  } else {
    record = { id: randomId(), src: arrival };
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

function isNewCampaign(arrival: ResolvedSource, src: ResolvedSource): boolean {
  if (arrival.kind !== "linker" && arrival.kind !== "utm") return false;
  return JSON.stringify(toSourceFields(arrival)) !== JSON.stringify(toSourceFields(src));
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
  const { id, src } = value as { id?: unknown; src?: unknown };
  return typeof id === "string" && id.length > 0 && isResolvedSource(src);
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
