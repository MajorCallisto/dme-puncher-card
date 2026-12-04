import type { POST as Handler } from "./route";

const mockFetch = jest.fn();
const mockCreate = jest.fn();
const mockCommit = jest.fn();
const mockSet = jest.fn(() => ({ commit: mockCommit }));
const mockPatch = jest.fn<{ set: typeof mockSet }, [string]>(() => ({ set: mockSet }));

// The real Sanity clients are never built: no project, no token, no network.
jest.mock("@sanity-root/client", () => ({
  writeClient: { fetch: mockFetch, create: mockCreate, patch: mockPatch },
  sanityClient: { fetch: jest.fn() },
  sanityConfigured: true,
}));


const env = process.env as Record<string, string | undefined>;
const ORIGIN = "https://cards.example.com";
const HOST = "cards.example.com";
const COLS = 24;
const raster = (rows: number) => "01".repeat((COLS * rows) / 2);

const layer = {
  id: "L1",
  name: "Rectangle",
  kind: "rect",
  w: 4,
  h: 3,
  visible: true,
  fill: true,
  stroke: false,
  strokeWidth: 1,
  transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 },
};
const valid = () => ({ title: "Diamonds", rows: 60, raster: raster(60), layers: [layer], tiling: { left: true, right: false, top: true, bottom: false } });

let ipCounter = 0;
/** A save request as the editor sends it. Each one comes from a new address unless `ip` is given. */
const request = (body: unknown, { headers = {}, ip }: { headers?: Record<string, string>; ip?: string } = {}) =>
  new Request("http://internal.invalid/api/patterns", {
    method: "POST",
    headers: { origin: ORIGIN, host: HOST, "content-type": "application/json", "x-forwarded-for": ip ?? `198.51.100.${++ipCounter}`, ...headers },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
const errorOf = async (res: Response) => ((await res.json()) as { error?: string }).error;

describe("POST /api/patterns", () => {
  let POST: typeof Handler;
  let logged: jest.SpyInstance;

  beforeEach(async () => {
    // a fresh copy of the route and of the rate limiter it uses
    jest.resetModules();
    env.SANITY_WRITE_TOKEN = "test-token";
    delete env.ALLOWED_ORIGINS;
    mockCreate.mockResolvedValue({ _id: "new-id" });
    mockCommit.mockResolvedValue({ _id: "existing-id" });
    mockFetch.mockResolvedValue({ _type: "pattern" });
    logged = jest.spyOn(console, "error").mockImplementation(() => undefined);
    ({ POST } = await import("./route"));
  });
  afterEach(() => {
    logged.mockRestore();
    delete env.SANITY_WRITE_TOKEN;
  });

  const expectNoWrite = () => {
    expect(mockCreate).not.toHaveBeenCalled();
    expect(mockPatch).not.toHaveBeenCalled();
    expect(mockCommit).not.toHaveBeenCalled();
  };

  describe("before anything is read", () => {
    it("answers 501 when no write token is set, and does not touch Sanity", async () => {
      delete env.SANITY_WRITE_TOKEN;
      const res = await POST(request(valid()));
      expect(res.status).toBe(501);
      expect(mockFetch).not.toHaveBeenCalled();
      expectNoWrite();
    });

    it("answers 403 to a request from another site", async () => {
      const res = await POST(request(valid(), { headers: { origin: "https://evil.example" } }));
      expect(res.status).toBe(403);
      expectNoWrite();
    });

    it("answers 403 to a request with no Origin", async () => {
      const req = request(valid());
      req.headers.delete("origin");
      expect((await POST(req)).status).toBe(403);
      expectNoWrite();
    });

    it("answers 415 when the body is not sent as JSON", async () => {
      const res = await POST(request(valid(), { headers: { "content-type": "text/plain" } }));
      expect(res.status).toBe(415);
      expectNoWrite();
    });

    it("accepts a JSON content type with a charset", async () => {
      const res = await POST(request(valid(), { headers: { "content-type": "application/json; charset=utf-8" } }));
      expect(res.status).toBe(200);
    });
  });

  describe("rate limit", () => {
    it("allows 20 saves a minute from one address, then answers 429 with Retry-After", async () => {
      for (let i = 0; i < 20; i++) expect((await POST(request(valid(), { ip: "203.0.113.50" }))).status).toBe(200);
      const res = await POST(request(valid(), { ip: "203.0.113.50" }));
      expect(res.status).toBe(429);
      expect(Number(res.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
      expect(Number(res.headers.get("retry-after"))).toBeLessThanOrEqual(60);
      expect(mockCreate).toHaveBeenCalledTimes(20);
    });

    it("counts each address on its own", async () => {
      for (let i = 0; i < 21; i++) await POST(request(valid(), { ip: "203.0.113.51" }));
      expect((await POST(request(valid(), { ip: "203.0.113.52" }))).status).toBe(200);
    });

    it("counts refused saves too, so bad requests cannot be sent without limit", async () => {
      for (let i = 0; i < 20; i++) expect((await POST(request("{", { ip: "203.0.113.53" }))).status).toBe(400);
      expect((await POST(request(valid(), { ip: "203.0.113.53" }))).status).toBe(429);
    });

    it("does not count cross-origin requests against the visitor's address", async () => {
      for (let i = 0; i < 25; i++) await POST(request(valid(), { ip: "203.0.113.54", headers: { origin: "https://evil.example" } }));
      expect((await POST(request(valid(), { ip: "203.0.113.54" }))).status).toBe(200);
    });

    it("starts again after the window", async () => {
      jest.useFakeTimers({ doNotFake: ["nextTick", "queueMicrotask", "setImmediate"] });
      try {
        for (let i = 0; i < 21; i++) await POST(request(valid(), { ip: "203.0.113.55" }));
        expect((await POST(request(valid(), { ip: "203.0.113.55" }))).status).toBe(429);
        jest.advanceTimersByTime(60_000);
        expect((await POST(request(valid(), { ip: "203.0.113.55" }))).status).toBe(200);
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe("a body that cannot be read (400)", () => {
    it.each([
      ["broken JSON", "{not json"],
      ["an empty body", ""],
      ["a JSON array", "[]"],
      ["a JSON string", '"pattern"'],
      ["JSON null", "null"],
    ])("refuses %s", async (_name, body) => {
      const res = await POST(request(body));
      expect(res.status).toBe(400);
      expectNoWrite();
    });

    it("refuses a body whose stream breaks part way, and writes nothing", async () => {
      const body = new ReadableStream<Uint8Array>({ pull: (controller) => controller.error(new Error("connection reset")) });
      const req = new Request("http://internal.invalid/api/patterns", {
        method: "POST",
        headers: { origin: ORIGIN, host: HOST, "content-type": "application/json", "x-forwarded-for": "198.51.100.250" },
        body,
        duplex: "half",
      } as RequestInit);
      expect((await POST(req)).status).toBe(400);
      expectNoWrite();
    });

    it.each([
      ["no raster", { rows: 60 }],
      ["a raster one cell short", { rows: 60, raster: raster(60).slice(1) }],
      ["a raster one cell long", { rows: 60, raster: `${raster(60)}0` }],
      ["a raster with other characters", { rows: 60, raster: `${raster(60).slice(1)}2` }],
      ["a raster that is not text", { rows: 60, raster: Array.from({ length: COLS * 60 }, () => 0) }],
      ["a raster for 36 rows when rows is left out (60 is assumed)", { raster: raster(36) }],
    ])("refuses %s", async (_name, patch) => {
      const res = await POST(request({ ...valid(), raster: undefined, ...patch }));
      expect(res.status).toBe(400);
      expectNoWrite();
    });

    it.each([
      ["35 rows", 35],
      ["201 rows", 201],
      ["a fractional row count", 60.5],
      ["rows as text", "60"],
      ["zero rows", 0],
    ])("refuses %s", async (_name, rows) => {
      const size = typeof rows === "number" && Number.isInteger(rows) ? rows : 60;
      const res = await POST(request({ ...valid(), rows, raster: "0".repeat(COLS * size) }));
      expect(res.status).toBe(400);
      expectNoWrite();
    });

    it.each([
      ["a title that is not text", { title: 42 }],
      ["repeat settings missing a side", { tiling: { left: true, right: true, top: true } }],
      ["layers that are not a list", { layers: "[]" }],
      ["a malformed layer", { layers: [layer, { ...layer, kind: "script" }] }],
      ["more than 200 layers", { layers: Array.from({ length: 201 }, () => layer) }],
      ["preview settings that are not an object", { knit: "lace" }],
      ["a card spec that is not an object", { spec: [1, 2, 3] }],
    ])("refuses %s", async (_name, patch) => {
      const res = await POST(request({ ...valid(), ...patch }));
      expect(res.status).toBe(400);
      expectNoWrite();
    });

    it.each([
      ["a draft id", "drafts.abc123"],
      ["a system document id", "_.groups.administrator"],
      ["an id with a query in it", 'x" || _type == "sanity.imageAsset'],
      ["an empty id", ""],
      ["a numeric id", 12345],
      ["an object", { $ne: null }],
      ["an id over 128 characters", "a".repeat(129)],
    ])("refuses %s without asking Sanity about it", async (_name, id) => {
      const res = await POST(request({ ...valid(), id }));
      expect(res.status).toBe(400);
      expect(mockFetch).not.toHaveBeenCalled();
      expectNoWrite();
    });
  });

  describe("size limits (413)", () => {
    it("refuses a request that declares more than 1 MB without parsing it", async () => {
      const res = await POST(request(valid(), { headers: { "content-length": String(1024 * 1024 + 1) } }));
      expect(res.status).toBe(413);
      expectNoWrite();
    });

    it("refuses a body over 1 MB whatever its Content-Length says", async () => {
      const big = JSON.stringify({ ...valid(), padding: "x".repeat(1024 * 1024) });
      const res = await POST(request(big, { headers: { "content-length": "100" } }));
      expect(res.status).toBe(413);
      expectNoWrite();
    });

    it("refuses layers that would store more than 768 KB, even inside a body under 1 MB", async () => {
      // 200 well-formed path layers of 150 points each: every layer is within its own limits,
      // but together they would store more than the cap for layers
      const path = { ...layer, kind: "path", points: Array.from({ length: 150 }, (_, i) => ({ x: i + 0.123456, y: i + 0.654321 })) };
      const layers = Array.from({ length: 200 }, (_, i) => ({ ...path, id: `L${i}` }));
      const body = JSON.stringify({ ...valid(), layers });
      expect(body.length).toBeLessThan(1024 * 1024);
      expect(JSON.stringify(layers).length).toBeGreaterThan(768 * 1024);
      const res = await POST(request(body));
      expect(res.status).toBe(413);
      expectNoWrite();
    });

    it("accepts the largest card: 200 rows", async () => {
      const res = await POST(request({ ...valid(), rows: 200, raster: raster(200) }));
      expect(res.status).toBe(200);
      expect(mockCreate).toHaveBeenCalledWith(expect.objectContaining({ rows: 200, raster: raster(200) }));
    });

    it("accepts the smallest card: 36 rows", async () => {
      const res = await POST(request({ ...valid(), rows: 36, raster: raster(36) }));
      expect(res.status).toBe(200);
    });
  });

  describe("creating a pattern", () => {
    it("creates a pattern document and returns its id", async () => {
      const res = await POST(request(valid()));
      expect(res.status).toBe(200);
      await expect(res.json()).resolves.toEqual({ id: "new-id" });
      expect(mockCreate).toHaveBeenCalledTimes(1);
      expect(mockCreate).toHaveBeenCalledWith({
        _type: "pattern",
        title: "Diamonds",
        rows: 60,
        raster: raster(60),
        layers: JSON.stringify([layer]),
        tiling: { left: true, right: false, top: true, bottom: false },
        knit: "{}",
        spec: "{}",
      });
      expect(mockFetch).not.toHaveBeenCalled();
      expect(mockPatch).not.toHaveBeenCalled();
    });

    it("never trusts the caller's _type or _id, or any other field it does not know", async () => {
      const res = await POST(
        request({ ...valid(), _type: "sanity.imageAsset", _id: "drafts.takeover", _rev: "abc", slug: { current: "x" }, secret: "x" }),
      );
      expect(res.status).toBe(200);
      const doc = mockCreate.mock.calls[0][0] as Record<string, unknown>;
      expect(doc._type).toBe("pattern");
      expect(Object.keys(doc).sort()).toEqual(["_type", "knit", "layers", "raster", "rows", "spec", "tiling", "title"]);
    });

    it("treats a null id as a new pattern", async () => {
      const res = await POST(request({ ...valid(), id: null }));
      expect(res.status).toBe(200);
      expect(mockCreate).toHaveBeenCalledTimes(1);
      expect(mockPatch).not.toHaveBeenCalled();
    });

    it("fills in the defaults: 60 rows, a name, repeats on every side, no layers", async () => {
      const res = await POST(request({ raster: raster(60) }));
      expect(res.status).toBe(200);
      expect(mockCreate).toHaveBeenCalledWith({
        _type: "pattern",
        title: "Untitled pattern",
        rows: 60,
        raster: raster(60),
        layers: "[]",
        tiling: { left: true, right: true, top: true, bottom: true },
        knit: "{}",
        spec: "{}",
      });
    });

    it("cleans the title and the settings before storing them", async () => {
      await POST(
        request({
          ...valid(),
          title: `  Zig\nzag ${"x".repeat(200)}`,
          knit: { needles: 99_999, rows: -3, main: "red", contrast: "#123456", repeats: true, tech: "lace", extra: "x" },
          spec: { name: "KH260", width: 140.9, holePitchY: -1, unknown: 5, grid: true },
        }),
      );
      const doc = mockCreate.mock.calls[0][0] as { title: string; knit: string; spec: string };
      expect(doc.title).toHaveLength(120);
      expect(doc.title.startsWith("Zig zag x")).toBe(true);
      expect(JSON.parse(doc.knit)).toEqual({ needles: 400, rows: 4, main: "#fdfbf5", contrast: "#123456", repeats: true, tech: "lace" });
      expect(JSON.parse(doc.spec)).toEqual({ name: "KH260", width: 140.9, grid: true });
    });

    it("answers 502, without leaking the cause, when Sanity cannot be reached", async () => {
      mockCreate.mockRejectedValue(new Error("token sk-secret rejected"));
      const res = await POST(request(valid()));
      expect(res.status).toBe(502);
      expect(await errorOf(res)).not.toContain("sk-secret");
    });
  });

  describe("updating a pattern", () => {
    it("looks the id up first and patches only the pattern's own fields", async () => {
      const res = await POST(request({ ...valid(), id: "existing-id", _type: "other", _id: "other-id" }));
      expect(res.status).toBe(200);
      await expect(res.json()).resolves.toEqual({ id: "existing-id" });

      expect(mockFetch).toHaveBeenCalledTimes(1);
      const [query, params] = mockFetch.mock.calls[0] as [string, Record<string, unknown>];
      // the id travels as a parameter, never inside the query text
      expect(query).not.toContain("existing-id");
      expect(params).toEqual({ id: "existing-id" });

      expect(mockPatch).toHaveBeenCalledWith("existing-id");
      expect(mockSet).toHaveBeenCalledWith({
        title: "Diamonds",
        rows: 60,
        raster: raster(60),
        layers: JSON.stringify([layer]),
        tiling: { left: true, right: false, top: true, bottom: false },
        knit: "{}",
        spec: "{}",
      });
      expect(mockCommit).toHaveBeenCalledTimes(1);
      expect(mockCreate).not.toHaveBeenCalled();
      // the lookup happens before the write
      expect(mockFetch.mock.invocationCallOrder[0]).toBeLessThan(mockPatch.mock.invocationCallOrder[0]);
    });

    it("answers 404 and writes nothing when no document has that id", async () => {
      mockFetch.mockResolvedValue(null);
      const res = await POST(request({ ...valid(), id: "gone" }));
      expect(res.status).toBe(404);
      expectNoWrite();
    });

    it.each(["sanity.imageAsset", "system.group", "post", undefined])("answers 404 and writes nothing when the id belongs to a %s document", async (type) => {
      mockFetch.mockResolvedValue({ _type: type });
      const res = await POST(request({ ...valid(), id: "not-a-pattern" }));
      expect(res.status).toBe(404);
      expectNoWrite();
    });

    it("does not fall back to creating a copy when the update is refused", async () => {
      mockFetch.mockResolvedValue(null);
      await POST(request({ ...valid(), id: "gone" }));
      expect(mockCreate).not.toHaveBeenCalled();
    });

    it("answers 502 when the lookup fails, and writes nothing", async () => {
      mockFetch.mockRejectedValue(new Error("network"));
      const res = await POST(request({ ...valid(), id: "existing-id" }));
      expect(res.status).toBe(502);
      expectNoWrite();
    });

    it("answers 502 when the write fails", async () => {
      mockCommit.mockRejectedValue(new Error("network"));
      const res = await POST(request({ ...valid(), id: "existing-id" }));
      expect(res.status).toBe(502);
    });
  });
});
