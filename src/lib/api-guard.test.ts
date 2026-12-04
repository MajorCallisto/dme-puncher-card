import { clientIp, jsonError, rateLimit, readBody, sameOrigin, tooManyRequests } from "./api-guard";

type GuardModule = typeof import("./api-guard");

const env = process.env as Record<string, string | undefined>;
const post = (headers: Record<string, string> = {}, body?: BodyInit) => new Request("http://internal.invalid/api", { method: "POST", headers, body });

/** A body delivered in pieces, the way a network stream arrives. `onCancel` records an abandoned read. */
const streamed = (chunks: Uint8Array[], headers: Record<string, string> = {}, onCancel?: () => void) => {
  let i = 0;
  const body = new ReadableStream<Uint8Array>({
    pull: (controller) => {
      if (i < chunks.length) controller.enqueue(chunks[i++]);
      else controller.close();
    },
    cancel: () => onCancel?.(),
  });
  return new Request("http://internal.invalid/api", { method: "POST", headers, body, duplex: "half" } as RequestInit);
};

describe("jsonError", () => {
  it("answers with the message as JSON and the given status", async () => {
    const res = jsonError("Nope", 418);
    expect(res.status).toBe(418);
    expect(res.headers.get("content-type")).toMatch(/^application\/json/);
    await expect(res.json()).resolves.toEqual({ error: "Nope" });
  });

  it("adds extra headers when given", () => {
    expect(jsonError("Nope", 400, { "X-Test": "1" }).headers.get("x-test")).toBe("1");
  });
});

describe("tooManyRequests", () => {
  it("answers 429 with a Retry-After header in seconds", async () => {
    const res = tooManyRequests(42);
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBe("42");
    await expect(res.json()).resolves.toEqual({ error: expect.stringContaining("Too many requests") });
  });
});

describe("clientIp", () => {
  it("takes the first address in x-forwarded-for", () => {
    expect(clientIp(post({ "x-forwarded-for": "203.0.113.7, 10.0.0.1, 10.0.0.2" }))).toBe("203.0.113.7");
    expect(clientIp(post({ "x-forwarded-for": "  203.0.113.8  " }))).toBe("203.0.113.8");
  });

  it("falls back to x-real-ip, then to a shared key", () => {
    expect(clientIp(post({ "x-real-ip": "198.51.100.4" }))).toBe("198.51.100.4");
    expect(clientIp(post())).toBe("unknown");
  });

  it("prefers x-forwarded-for over x-real-ip", () => {
    expect(clientIp(post({ "x-forwarded-for": "203.0.113.7", "x-real-ip": "198.51.100.4" }))).toBe("203.0.113.7");
  });

  it("cuts an over-long value to 64 characters so it cannot bloat the limiter's keys", () => {
    expect(clientIp(post({ "x-forwarded-for": "9".repeat(500) }))).toHaveLength(64);
  });
});

describe("sameOrigin", () => {
  beforeEach(() => {
    delete env.ALLOWED_ORIGINS;
  });
  afterAll(() => {
    delete env.ALLOWED_ORIGINS;
  });

  it("accepts an Origin whose host matches the Host header", () => {
    expect(sameOrigin(post({ origin: "https://cards.example.com", host: "cards.example.com" }))).toBe(true);
    expect(sameOrigin(post({ origin: "http://localhost:3000", host: "localhost:3000" }))).toBe(true);
  });

  it("ignores case and a trailing slash", () => {
    expect(sameOrigin(post({ origin: "HTTPS://Cards.Example.com/", host: "cards.EXAMPLE.com" }))).toBe(true);
  });

  it("refuses another site", () => {
    expect(sameOrigin(post({ origin: "https://evil.example", host: "cards.example.com" }))).toBe(false);
  });

  it("refuses a look-alike host", () => {
    expect(sameOrigin(post({ origin: "https://cards.example.com.evil.example", host: "cards.example.com" }))).toBe(false);
    expect(sameOrigin(post({ origin: "https://evil-cards.example.com", host: "cards.example.com" }))).toBe(false);
  });

  it("treats a different port as a different origin", () => {
    expect(sameOrigin(post({ origin: "http://localhost:4000", host: "localhost:3000" }))).toBe(false);
  });

  it("refuses a request with no Origin, even when the Host is right", () => {
    expect(sameOrigin(post({ host: "cards.example.com" }))).toBe(false);
    expect(sameOrigin(post())).toBe(false);
  });

  it("refuses the opaque origin 'null' (sandboxed frames, file pages)", () => {
    expect(sameOrigin(post({ origin: "null", host: "cards.example.com" }))).toBe(false);
  });

  it("refuses an Origin that is not a URL", () => {
    expect(sameOrigin(post({ origin: "cards.example.com", host: "cards.example.com" }))).toBe(false);
    expect(sameOrigin(post({ origin: "not a url", host: "not a url" }))).toBe(false);
  });

  it("refuses when there is no Host to compare with", () => {
    expect(sameOrigin(post({ origin: "https://cards.example.com" }))).toBe(false);
  });

  it("accepts the public host a proxy reports in x-forwarded-host", () => {
    expect(sameOrigin(post({ origin: "https://cards.example.com", host: "10.0.0.5:3000", "x-forwarded-host": "cards.example.com" }))).toBe(true);
  });

  it("accepts any host in a chained x-forwarded-host", () => {
    expect(sameOrigin(post({ origin: "https://cards.example.com", host: "10.0.0.5:3000", "x-forwarded-host": "edge.internal, cards.example.com" }))).toBe(true);
  });

  it("still refuses another site behind a proxy", () => {
    expect(sameOrigin(post({ origin: "https://evil.example", host: "10.0.0.5:3000", "x-forwarded-host": "cards.example.com" }))).toBe(false);
  });

  it("accepts extra origins listed in ALLOWED_ORIGINS", () => {
    env.ALLOWED_ORIGINS = " https://Preview.Example.com/ , https://staging.example.com";
    expect(sameOrigin(post({ origin: "https://preview.example.com", host: "internal:3000" }))).toBe(true);
    expect(sameOrigin(post({ origin: "https://staging.example.com", host: "internal:3000" }))).toBe(true);
    expect(sameOrigin(post({ origin: "https://other.example.com", host: "internal:3000" }))).toBe(false);
  });

  it("compares ALLOWED_ORIGINS by full origin, scheme included", () => {
    env.ALLOWED_ORIGINS = "https://preview.example.com";
    expect(sameOrigin(post({ origin: "http://preview.example.com", host: "internal:3000" }))).toBe(false);
  });

  it("is not opened up by an empty ALLOWED_ORIGINS", () => {
    env.ALLOWED_ORIGINS = " , ";
    expect(sameOrigin(post({ host: "cards.example.com" }))).toBe(false);
    expect(sameOrigin(post({ origin: "https://evil.example", host: "cards.example.com" }))).toBe(false);
  });
});

describe("rateLimit", () => {
  // each test gets its own copy of the module, and so an empty set of counters
  let limit: GuardModule["rateLimit"];

  beforeEach(async () => {
    jest.resetModules();
    jest.useFakeTimers();
    jest.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    ({ rateLimit: limit } = await import("./api-guard"));
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it("allows calls up to the limit and blocks the next one", () => {
    const results = Array.from({ length: 4 }, () => limit("a", 3, 60_000).ok);
    expect(results).toEqual([true, true, true, false]);
  });

  it("keeps blocking for the rest of the window", () => {
    for (let i = 0; i < 3; i++) limit("a", 3, 60_000);
    jest.advanceTimersByTime(59_999);
    expect(limit("a", 3, 60_000).ok).toBe(false);
  });

  it("starts a fresh count once the window has passed", () => {
    for (let i = 0; i < 4; i++) limit("a", 3, 60_000);
    jest.advanceTimersByTime(60_000);
    expect(limit("a", 3, 60_000).ok).toBe(true);
    expect(limit("a", 3, 60_000).ok).toBe(true);
    expect(limit("a", 3, 60_000).ok).toBe(true);
    expect(limit("a", 3, 60_000).ok).toBe(false);
  });

  it("uses a fixed window: later calls do not push the reset back", () => {
    limit("a", 1, 60_000);
    jest.advanceTimersByTime(30_000);
    expect(limit("a", 1, 60_000).ok).toBe(false);
    jest.advanceTimersByTime(30_000);
    expect(limit("a", 1, 60_000).ok).toBe(true);
  });

  it("counts each key on its own", () => {
    expect(limit("a", 1, 60_000).ok).toBe(true);
    expect(limit("a", 1, 60_000).ok).toBe(false);
    expect(limit("b", 1, 60_000).ok).toBe(true);
  });

  it("reports how many seconds are left, never less than one", () => {
    expect(limit("a", 1, 60_000).retryAfter).toBe(60);
    jest.advanceTimersByTime(15_500);
    expect(limit("a", 1, 60_000).retryAfter).toBe(45);
    jest.advanceTimersByTime(44_499);
    expect(limit("a", 1, 60_000).retryAfter).toBe(1);
  });

  it("puts new callers in one shared bucket when 10,000 live keys are already held", () => {
    for (let i = 0; i < 10_000; i++) limit(`key-${i}`, 2, 60_000);
    // two new addresses share the overflow bucket: together they get the limit of one caller
    expect(limit("new-1", 2, 60_000).ok).toBe(true);
    expect(limit("new-2", 2, 60_000).ok).toBe(true);
    expect(limit("new-3", 2, 60_000).ok).toBe(false);
    // a caller who already had a counter is not affected
    expect(limit("key-0", 2, 60_000).ok).toBe(true);
    expect(limit("key-0", 2, 60_000).ok).toBe(false);
  });

  it("clears expired keys when full, so new callers get their own counters again", () => {
    for (let i = 0; i < 10_000; i++) limit(`key-${i}`, 1, 60_000);
    expect(limit("new-1", 1, 60_000).ok).toBe(true);
    expect(limit("new-2", 1, 60_000).ok).toBe(false); // shared overflow bucket is used up
    jest.advanceTimersByTime(60_000);
    expect(limit("new-2", 1, 60_000).ok).toBe(true);
    expect(limit("new-3", 1, 60_000).ok).toBe(true);
  });

  it("shares its counters with every importer of the module (it is per process, not per route)", async () => {
    const again = await import("./api-guard");
    limit("a", 1, 60_000);
    expect(again.rateLimit("a", 1, 60_000).ok).toBe(false);
  });
});

describe("the module-level rate limiter", () => {
  it("is the one the statically imported routes share", () => {
    const key = `static-${Math.random()}`;
    expect(rateLimit(key, 1, 1000).ok).toBe(true);
    expect(rateLimit(key, 1, 1000).ok).toBe(false);
  });
});

describe("readBody", () => {
  const bytes = (n: number, fill = 7) => new Uint8Array(n).fill(fill);

  it("reads a body under the cap", async () => {
    const out = await readBody(post({}, "hello"), 10);
    expect(new TextDecoder().decode(out ?? undefined)).toBe("hello");
  });

  it("reads a body of exactly the cap", async () => {
    const out = await readBody(post({}, bytes(10)), 10);
    expect(out).toHaveLength(10);
  });

  it("refuses a body one byte over the cap", async () => {
    await expect(readBody(post({}, bytes(11)), 10)).resolves.toBeNull();
  });

  it("gives an empty result for a request with no body", async () => {
    const out = await readBody(post(), 10);
    expect(out).toHaveLength(0);
  });

  it("joins a body that arrives in several chunks, in order", async () => {
    const out = await readBody(streamed([Uint8Array.of(1, 2), Uint8Array.of(3), Uint8Array.of(4, 5, 6)]), 6);
    expect(Array.from(out ?? [])).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("refuses on the declared Content-Length before reading anything", async () => {
    const pulled = jest.fn();
    const body = new ReadableStream<Uint8Array>({ pull: pulled }, { highWaterMark: 0 });
    const req = new Request("http://internal.invalid/api", { method: "POST", headers: { "content-length": "11" }, body, duplex: "half" } as RequestInit);
    await expect(readBody(req, 10)).resolves.toBeNull();
    expect(pulled).not.toHaveBeenCalled();
  });

  it("accepts a declared Content-Length of exactly the cap", async () => {
    const out = await readBody(streamed([bytes(10)], { "content-length": "10" }), 10);
    expect(out).toHaveLength(10);
  });

  it("is not fooled by a Content-Length that understates the body, and abandons the stream", async () => {
    const cancelled = jest.fn();
    const req = streamed([bytes(6), bytes(6), bytes(6), bytes(6)], { "content-length": "4" }, cancelled);
    await expect(readBody(req, 10)).resolves.toBeNull();
    expect(cancelled).toHaveBeenCalledTimes(1);
  });

  it("does not trust a Content-Length that overstates a small body", async () => {
    // refused on the declaration alone: the caller said it would send more than is accepted
    await expect(readBody(streamed([bytes(2)], { "content-length": "999" }), 10)).resolves.toBeNull();
  });

  it("measures the body itself when Content-Length is not a number", async () => {
    expect(await readBody(streamed([bytes(5)], { "content-length": "lots" }), 10)).toHaveLength(5);
    await expect(readBody(streamed([bytes(11)], { "content-length": "lots" }), 10)).resolves.toBeNull();
  });

  it("measures the body itself when Content-Length is missing", async () => {
    await expect(readBody(streamed([bytes(8), bytes(8)]), 10)).resolves.toBeNull();
  });
});
