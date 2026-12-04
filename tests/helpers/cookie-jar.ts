// A browser-like document.cookie for tests: happy-dom accepts a cookie on a public suffix
// and keeps a cookie written with Max-Age=0, real browsers do neither.
interface JarOptions {
  publicSuffixes?: readonly string[];
  refuseAll?: boolean;
}

export interface CookieJar {
  writes: string[];
  restore: () => void;
}

export function installCookieJar(options: JarOptions = {}): CookieJar {
  const suffixes = new Set(options.publicSuffixes ?? ["com", "io", "co.uk"]);
  const store = new Map<string, string>();
  const writes: string[] = [];
  const original = Object.getOwnPropertyDescriptor(Document.prototype, "cookie");

  Object.defineProperty(document, "cookie", {
    configurable: true,
    get: () => [...store].map(([k, v]) => `${k}=${v}`).join("; "),
    set: (raw: string) => {
      writes.push(raw);
      if (options.refuseAll) return;
      const [pair = "", ...attrs] = raw.split(";").map((p) => p.trim());
      const eq = pair.indexOf("=");
      const name = pair.slice(0, eq);
      const value = pair.slice(eq + 1);
      let domain: string | null = null;
      let maxAge: number | null = null;
      for (const attr of attrs) {
        const [k = "", v = ""] = attr.split("=");
        if (k.toLowerCase() === "domain") domain = v.toLowerCase();
        if (k.toLowerCase() === "max-age") maxAge = Number(v);
      }
      const host = location.hostname;
      const onHost = domain !== null && (host === domain || host.endsWith(`.${domain}`));
      if (domain !== null && (suffixes.has(domain) || !onHost)) return;
      if (maxAge !== null && maxAge <= 0) {
        store.delete(name);
        return;
      }
      store.set(name, value);
    },
  });

  return {
    writes,
    restore: () => {
      delete (document as { cookie?: string }).cookie;
      if (original) Object.defineProperty(Document.prototype, "cookie", original);
    },
  };
}

export function setPageUrl(url: string): void {
  (window as unknown as { happyDOM: { setURL: (u: string) => void } }).happyDOM.setURL(url);
}
