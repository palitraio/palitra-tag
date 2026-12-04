const PROBE_COOKIE = "_plt_probe";
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;

let cachedDomain: string | null | undefined;

/**
 * A short, stable suffix for the Tag's cookie names, from the project token: projects that share
 * a registrable domain (sites on subdomains of one hosting domain) keep separate cookies, while
 * pages of one project on several subdomains share them.
 */
export function cookieScope(token: string): string {
  return shortHash(token);
}

/** FNV-1a, 32 bits, as eight hex characters: short and stable, not a secret. */
export function shortHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

export function readCookie(name: string): string | null {
  let cookieString: string;
  try {
    cookieString = document.cookie;
  } catch {
    return null;
  }
  for (const cookie of cookieString.split(";")) {
    const eq = cookie.indexOf("=");
    if (eq === -1) continue;
    if (cookie.slice(0, eq).trim() === name) {
      return cookie.slice(eq + 1);
    }
  }
  return null;
}

/**
 * The site's registrable domain (`example.com` for `www.shop.example.com`), so every subdomain
 * of the site shares the Tag's cookies. Browsers refuse a cookie on a public suffix (`com`,
 * `co.uk`), so the first suffix that accepts a throwaway cookie, shortest first, is it.
 * `null` means a host-only cookie: a single-label host, an IP address, or cookies refused.
 */
export function cookieDomain(): string | null {
  if (cachedDomain === undefined) {
    cachedDomain = probeDomain(location.hostname);
  }
  return cachedDomain;
}

function probeDomain(hostname: string): string | null {
  if (!hostname.includes(".") || hostname.includes(":") || hostname.startsWith("[")) return null;
  if (IPV4.test(hostname)) return null;
  const labels = hostname.split(".");
  for (let start = labels.length - 2; start >= 0; start--) {
    const candidate = labels.slice(start).join(".");
    if (!setCookie(PROBE_COOKIE, "1", 60, candidate)) continue;
    const accepted = readCookie(PROBE_COOKIE) === "1";
    setCookie(PROBE_COOKIE, "", 0, candidate);
    if (accepted) return candidate;
  }
  return null;
}

/** Write a cookie on {@link cookieDomain}; `true` when it reads back. `value` is cookie-safe. */
export function writeCookie(name: string, value: string, maxAgeSeconds: number): boolean {
  if (!setCookie(name, value, maxAgeSeconds, cookieDomain())) return false;
  return readCookie(name) === value;
}

function setCookie(
  name: string,
  value: string,
  maxAgeSeconds: number,
  domain: string | null,
): boolean {
  let cookie = `${name}=${value}; Max-Age=${maxAgeSeconds}; Path=/; SameSite=Lax`;
  if (domain !== null) cookie += `; Domain=${domain}`;
  if (location.protocol === "https:") cookie += "; Secure";
  try {
    document.cookie = cookie;
    return true;
  } catch {
    return false;
  }
}
