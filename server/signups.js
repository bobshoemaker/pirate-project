/**
 * Early-access sign-ups from the home page (home/): a list of email addresses, kept by the server in
 * server/data/signups.json as [{ email, at }], oldest first.
 */

/** A plausible address, trimmed and lowercased, or null. Deliberately loose: the real test is whether mail arrives. */
export function cleanEmail(raw) {
  if (typeof raw !== 'string') return null;
  const email = raw.trim().toLowerCase();
  if (email.length < 6 || email.length > 254 || /[\s<>(),;:"\\[\]]/.test(email)) return null;
  const at = email.lastIndexOf('@');
  if (at < 1 || email.indexOf('@') !== at) return null;
  const domain = email.slice(at + 1);
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(domain) || domain.split('.').some((p) => p.startsWith('-') || p.endsWith('-'))) return null;
  if (domain.split('.').pop().length < 2) return null;
  return email;
}

export class Signups {
  /** list: what was saved; max: stop taking new ones past this many, so a flood cannot fill the disk. */
  constructor(list = [], { max = 200000 } = {}) {
    this.list = Array.isArray(list) ? list.filter((s) => s && typeof s.email === 'string') : [];
    this.seen = new Set(this.list.map((s) => s.email));
    this.max = max;
  }

  /** Add an address. Returns 'added', 'known' (already on the list), 'invalid' or 'full'. */
  add(raw, at = new Date().toISOString()) {
    const email = cleanEmail(raw);
    if (!email) return 'invalid';
    if (this.seen.has(email)) return 'known';
    if (this.list.length >= this.max) return 'full';
    this.list.push({ email, at });
    this.seen.add(email);
    return 'added';
  }
}

/** At most `limit` tries from one address in `windowMs`, so the form cannot be hammered. */
export class Throttle {
  constructor(limit = 8, windowMs = 10 * 60 * 1000) { this.limit = limit; this.windowMs = windowMs; this.hits = new Map(); }

  /** Whether this key has used up its tries for now, without counting this as one. */
  full(key, now = Date.now()) { return (this.hits.get(key) || []).filter((t) => now - t < this.windowMs).length >= this.limit; }

  allow(key, now = Date.now()) {
    const recent = (this.hits.get(key) || []).filter((t) => now - t < this.windowMs);
    if (recent.length >= this.limit) { this.hits.set(key, recent); return false; }
    recent.push(now);
    this.hits.set(key, recent);
    if (this.hits.size > 5000) for (const [k, v] of this.hits) if (!v.some((t) => now - t < this.windowMs)) this.hits.delete(k);
    return true;
  }
}

/** The fields of a posted form, from JSON or from a plain HTML form. */
export function parseBody(text, type = '') {
  try {
    if (type.includes('application/json')) { const v = JSON.parse(text); return v && typeof v === 'object' ? v : {}; }
    return Object.fromEntries(new URLSearchParams(text));
  } catch { return {}; }
}
