import { NextResponse } from "next/server";

/**
 * Shared guards for the two write endpoints (/api/patterns and /api/share/email):
 * a same-origin check, a per-address rate limit and a size-capped body reader.
 */

export const jsonError = (error: string, status: number, headers?: Record<string, string>) =>
  NextResponse.json({ error }, { status, headers });

/**
 * The caller's address as the hosting platform reports it. Behind a proxy that sets `x-forwarded-for`
 * (Vercel, Netlify, nginx) this is the real client. A Node server exposed directly to the internet
 * would see whatever the client sent in that header, so put a proxy in front of it.
 */
export const clientIp = (req: Request) =>
  (req.headers.get("x-forwarded-for")?.split(",")[0] || req.headers.get("x-real-ip") || "unknown").trim().slice(0, 64);

/**
 * True when the request comes from a page of this site. Browsers send `Origin` with every POST, and a
 * page on another site cannot forge it, so comparing it with the host the request arrived on stops
 * other sites from driving these endpoints through a visitor's browser. Requests with no `Origin`
 * (scripts, curl) are refused as well. `ALLOWED_ORIGINS` (comma separated, optional) lists extra
 * origins to accept, for a deployment whose proxy rewrites the host.
 */
export const sameOrigin = (req: Request) => {
  const origin = req.headers.get("origin")?.trim().toLowerCase().replace(/\/$/, "");
  if (!origin || origin === "null") return false;
  const extra = (process.env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim().toLowerCase().replace(/\/$/, "")).filter(Boolean);
  if (extra.includes(origin)) return true;
  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    return false;
  }
  const hosts = [req.headers.get("x-forwarded-host"), req.headers.get("host")]
    .flatMap((h) => (h ? h.split(",") : []))
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return hosts.includes(originHost);
};

type Bucket = { count: number; reset: number };
const buckets = new Map<string, Bucket>();
const MAX_KEYS = 10_000;
const OVERFLOW = "*overflow*";

/**
 * A fixed-window counter held in this server process's memory.
 *
 * It is per instance: it resets when the process restarts, and on serverless hosting (Vercel,
 * Netlify functions) every instance counts on its own, so the real ceiling is `limit` times the
 * number of warm instances. That is enough to blunt a casual flood. A deployment that needs a hard
 * limit should swap this for a shared store (Upstash, Redis, Vercel KV) or the platform's firewall.
 */
export const rateLimit = (key: string, limit: number, windowMs: number) => {
  const now = Date.now();
  let k = key;
  let bucket = buckets.get(k);
  if (!bucket || bucket.reset <= now) {
    if (buckets.size >= MAX_KEYS) {
      for (const [name, b] of buckets) if (b.reset <= now) buckets.delete(name);
      // still full of live keys: new callers share one bucket instead of growing the map without bound
      if (buckets.size >= MAX_KEYS) k = OVERFLOW;
    }
    bucket = buckets.get(k);
    if (!bucket || bucket.reset <= now) {
      bucket = { count: 0, reset: now + windowMs };
      buckets.set(k, bucket);
    }
  }
  bucket.count += 1;
  return { ok: bucket.count <= limit, retryAfter: Math.max(1, Math.ceil((bucket.reset - now) / 1000)) };
};

export const tooManyRequests = (retryAfter: number) =>
  jsonError("Too many requests. Wait a minute and try again.", 429, { "Retry-After": String(retryAfter) });

/**
 * Reads a request body up to `maxBytes`. Returns null when it is larger: the declared Content-Length
 * is checked before anything is read, and the stream is abandoned as soon as it runs over.
 */
export const readBody = async (req: Request, maxBytes: number): Promise<Uint8Array<ArrayBuffer> | null> => {
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (Number.isFinite(declared) && declared > maxBytes) return null;
  if (!req.body) return new Uint8Array();
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
};
