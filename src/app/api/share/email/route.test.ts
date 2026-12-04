import type { POST as Handler } from "./route";

type ResendPayload = {
  from: string;
  to: string[];
  subject: string;
  html: string;
  text: string;
  attachments: { filename: string; content: string; content_type: string }[];
};

const env = process.env as Record<string, string | undefined>;
const ORIGIN = "https://cards.example.com";
const HOST = "cards.example.com";
const URL_ = "http://internal.invalid/api/share/email";
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const MB = 1024 * 1024;

/** Bytes that start like a PNG, padded to `size`. The route checks the signature, not the whole file. */
const png = (size = 64) => {
  const bytes = new Uint8Array(size);
  bytes.set(PNG_SIGNATURE);
  for (let i = PNG_SIGNATURE.length; i < Math.min(size, 256); i++) bytes[i] = i % 251;
  return bytes;
};

let ipCounter = 0;
const headers = (extra: Record<string, string> = {}, ip?: string) => ({ origin: ORIGIN, host: HOST, "x-forwarded-for": ip ?? `198.51.100.${++ipCounter}`, ...extra });

type Share = { to?: string; title?: string; image?: Uint8Array | string | null; filename?: string; type?: string };
/** The share sheet's form: `to`, `title` and the PNG as `image`. */
const share = ({ to = "maker@example.com", title = "Diamonds", image = png(), filename = "share.png", type = "image/png" }: Share = {}, opts: { headers?: Record<string, string>; ip?: string } = {}) => {
  const form = new FormData();
  if (to !== undefined) form.set("to", to);
  if (title !== undefined) form.set("title", title);
  if (typeof image === "string") form.set("image", image);
  else if (image) form.set("image", new File([image as Uint8Array<ArrayBuffer>], filename, { type }));
  return new Request(URL_, { method: "POST", headers: headers(opts.headers, opts.ip), body: form });
};

const mockResend = jest.fn<Promise<Response>, [RequestInfo | URL, RequestInit?]>();
const sent = (call = 0) => {
  const [url, init] = mockResend.mock.calls[call];
  return { url: String(url), init: init ?? {}, payload: JSON.parse(String(init?.body)) as ResendPayload };
};

describe("POST /api/share/email", () => {
  let POST: typeof Handler;
  let logged: jest.SpyInstance;

  beforeEach(async () => {
    // a fresh copy of the route and of the rate limiter it uses
    jest.resetModules();
    env.RESEND_API_KEY = "re_test_key";
    env.EMAIL_FROM = "Puncher Card <cards@example.com>";
    delete env.EMAIL_ALLOWLIST;
    delete env.ALLOWED_ORIGINS;
    mockResend.mockImplementation(async () => Response.json({ id: "email-1" }));
    globalThis.fetch = mockResend as unknown as typeof fetch;
    logged = jest.spyOn(console, "error").mockImplementation(() => undefined);
    ({ POST } = await import("./route"));
  });
  afterEach(() => {
    logged.mockRestore();
    for (const k of ["RESEND_API_KEY", "EMAIL_FROM", "EMAIL_ALLOWLIST", "ALLOWED_ORIGINS"]) delete env[k];
    env.NODE_ENV = "test";
  });

  describe("when email is not set up (501)", () => {
    it.each([
      ["no API key", "RESEND_API_KEY"],
      ["no sender", "EMAIL_FROM"],
    ])("stays off with %s", async (_name, missing) => {
      delete env[missing];
      const res = await POST(share());
      expect(res.status).toBe(501);
      expect(mockResend).not.toHaveBeenCalled();
    });

    it("stays off in production until EMAIL_ALLOWLIST is set", async () => {
      env.NODE_ENV = "production";
      const res = await POST(share());
      expect(res.status).toBe(501);
      expect(((await res.json()) as { error: string }).error).toContain("EMAIL_ALLOWLIST");
      expect(mockResend).not.toHaveBeenCalled();
    });

    it("stays off in production when EMAIL_ALLOWLIST holds only blanks", async () => {
      env.NODE_ENV = "production";
      env.EMAIL_ALLOWLIST = " , ,";
      expect((await POST(share())).status).toBe(501);
    });

    it("sends in production to an address on the allowlist", async () => {
      env.NODE_ENV = "production";
      env.EMAIL_ALLOWLIST = "maker@example.com";
      expect((await POST(share())).status).toBe(200);
      expect(mockResend).toHaveBeenCalledTimes(1);
    });

    it("works without an allowlist outside production", async () => {
      expect((await POST(share())).status).toBe(200);
    });
  });

  describe("same origin (403)", () => {
    it("refuses a request from another site", async () => {
      const res = await POST(share({}, { headers: { origin: "https://evil.example" } }));
      expect(res.status).toBe(403);
      expect(mockResend).not.toHaveBeenCalled();
    });

    it("refuses a request with no Origin", async () => {
      const req = share();
      req.headers.delete("origin");
      expect((await POST(req)).status).toBe(403);
      expect(mockResend).not.toHaveBeenCalled();
    });
  });

  describe("a share that cannot be read (400)", () => {
    it.each([
      ["no @", "maker.example.com"],
      ["no domain ending", "maker@example"],
      ["a one-letter ending", "maker@example.c"],
      ["a space", "maker @example.com"],
      ["two addresses", "maker@example.com, other@example.com"],
      ["a header injection attempt", "maker@example.com\r\nBcc: other@example.com"],
      ["nothing", ""],
      ["more than 254 characters", `${"a".repeat(250)}@example.com`],
    ])("refuses an address with %s", async (_name, to) => {
      const res = await POST(share({ to }));
      expect(res.status).toBe(400);
      expect(mockResend).not.toHaveBeenCalled();
    });

    it("refuses a form with no address field", async () => {
      const form = new FormData();
      form.set("image", new File([png() as Uint8Array<ArrayBuffer>], "share.png", { type: "image/png" }));
      const res = await POST(new Request(URL_, { method: "POST", headers: headers(), body: form }));
      expect(res.status).toBe(400);
    });

    it("refuses a share with no image", async () => {
      const res = await POST(share({ image: null }));
      expect(res.status).toBe(400);
      expect(mockResend).not.toHaveBeenCalled();
    });

    it("refuses an empty image", async () => {
      expect((await POST(share({ image: new Uint8Array(0) }))).status).toBe(400);
    });

    it("refuses an image sent as a text field", async () => {
      expect((await POST(share({ image: "data:image/png;base64,iVBORw0KGgo=" }))).status).toBe(400);
    });

    it.each([
      ["a JPEG", Uint8Array.of(0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46)],
      ["a GIF", new TextEncoder().encode("GIF89a........")],
      ["an SVG", new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')],
      ["an HTML page", new TextEncoder().encode("<!doctype html><script>alert(1)</script>")],
      ["a file shorter than the PNG signature", Uint8Array.from(PNG_SIGNATURE.slice(0, 7))],
      ["a file with the signature one byte out", Uint8Array.of(0, ...PNG_SIGNATURE)],
    ])("refuses %s even when it is declared as image/png", async (_name, image) => {
      const res = await POST(share({ image, filename: "share.png", type: "image/png" }));
      expect(res.status).toBe(400);
      expect(((await res.json()) as { error: string }).error).toContain("PNG");
      expect(mockResend).not.toHaveBeenCalled();
    });

    it("refuses a body that is not a form", async () => {
      const res = await POST(new Request(URL_, { method: "POST", headers: headers({ "content-type": "application/json" }), body: JSON.stringify({ to: "maker@example.com" }) }));
      expect(res.status).toBe(400);
      expect(mockResend).not.toHaveBeenCalled();
    });

    it("refuses a form whose body does not match its boundary", async () => {
      const res = await POST(new Request(URL_, { method: "POST", headers: headers({ "content-type": "multipart/form-data; boundary=----abc" }), body: "this is not multipart data" }));
      expect(res.status).toBe(400);
      expect(mockResend).not.toHaveBeenCalled();
    });

    it("refuses a form whose stream breaks part way", async () => {
      const body = new ReadableStream<Uint8Array>({ pull: (controller) => controller.error(new Error("connection reset")) });
      const req = new Request(URL_, { method: "POST", headers: headers({ "content-type": "multipart/form-data; boundary=----abc" }), body, duplex: "half" } as RequestInit);
      expect((await POST(req)).status).toBe(400);
      expect(mockResend).not.toHaveBeenCalled();
    });

    it("refuses a form with no boundary", async () => {
      const res = await POST(new Request(URL_, { method: "POST", headers: headers({ "content-type": "multipart/form-data" }), body: "x" }));
      expect(res.status).toBe(400);
    });
  });

  describe("size limits (413)", () => {
    it("refuses on the declared Content-Length before reading the form", async () => {
      const res = await POST(share({}, { headers: { "content-length": String(9 * MB) } }));
      expect(res.status).toBe(413);
      expect(mockResend).not.toHaveBeenCalled();
    });

    it("refuses a body over the cap whatever its Content-Length says", async () => {
      const res = await POST(share({ image: png(9 * MB) }, { headers: { "content-length": "1000" } }));
      expect(res.status).toBe(413);
      expect(mockResend).not.toHaveBeenCalled();
    });

    it("refuses an image just over 8 MB even when the whole form is under the body cap", async () => {
      const res = await POST(share({ image: png(8 * MB + 1) }));
      expect(res.status).toBe(413);
      expect(mockResend).not.toHaveBeenCalled();
    });

    it("accepts an image of exactly 8 MB", async () => {
      const res = await POST(share({ image: png(8 * MB) }));
      expect(res.status).toBe(200);
      expect(sent().payload.attachments[0].content).toHaveLength(Math.ceil((8 * MB) / 3) * 4);
    });
  });

  describe("allowlist (403)", () => {
    beforeEach(() => {
      env.EMAIL_ALLOWLIST = " Maker@Example.com , studio@example.com ";
    });

    it("refuses an address that is not on the list", async () => {
      const res = await POST(share({ to: "stranger@example.com" }));
      expect(res.status).toBe(403);
      expect(mockResend).not.toHaveBeenCalled();
    });

    it("accepts a listed address whatever its capitals", async () => {
      expect((await POST(share({ to: "MAKER@example.com" }))).status).toBe(200);
      expect((await POST(share({ to: "studio@example.com" }))).status).toBe(200);
      expect(mockResend).toHaveBeenCalledTimes(2);
    });

    it("does not accept an address that only contains a listed one", async () => {
      expect((await POST(share({ to: "maker@example.com.evil.example" }))).status).toBe(403);
      expect((await POST(share({ to: "xmaker@example.com" }))).status).toBe(403);
    });
  });

  describe("rate limit (429)", () => {
    it("allows five emails in ten minutes from one address, then answers 429 with Retry-After", async () => {
      for (let i = 0; i < 5; i++) expect((await POST(share({}, { ip: "203.0.113.60" }))).status).toBe(200);
      const res = await POST(share({}, { ip: "203.0.113.60" }));
      expect(res.status).toBe(429);
      expect(Number(res.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
      expect(Number(res.headers.get("retry-after"))).toBeLessThanOrEqual(600);
      expect(mockResend).toHaveBeenCalledTimes(5);
    });

    it("counts each address on its own", async () => {
      for (let i = 0; i < 6; i++) await POST(share({}, { ip: "203.0.113.61" }));
      expect((await POST(share({}, { ip: "203.0.113.62" }))).status).toBe(200);
    });

    it("counts refused shares too", async () => {
      for (let i = 0; i < 5; i++) expect((await POST(share({ to: "nope" }, { ip: "203.0.113.63" }))).status).toBe(400);
      expect((await POST(share({}, { ip: "203.0.113.63" }))).status).toBe(429);
      expect(mockResend).not.toHaveBeenCalled();
    });

    it("starts again after ten minutes", async () => {
      jest.useFakeTimers({ doNotFake: ["nextTick", "queueMicrotask", "setImmediate"] });
      try {
        for (let i = 0; i < 6; i++) await POST(share({}, { ip: "203.0.113.64" }));
        expect((await POST(share({}, { ip: "203.0.113.64" }))).status).toBe(429);
        jest.advanceTimersByTime(10 * 60_000);
        expect((await POST(share({}, { ip: "203.0.113.64" }))).status).toBe(200);
      } finally {
        jest.useRealTimers();
      }
    });
  });

  describe("sending", () => {
    it("posts one message to Resend with the key, sender, recipient and PNG", async () => {
      const image = png(300);
      const res = await POST(share({ to: "  maker@example.com ", title: "Diamonds", image }));
      expect(res.status).toBe(200);
      await expect(res.json()).resolves.toEqual({ ok: true });

      expect(mockResend).toHaveBeenCalledTimes(1);
      const { url, init, payload } = sent();
      expect(url).toBe("https://api.resend.com/emails");
      expect(init.method).toBe("POST");
      expect(init.headers).toEqual({ Authorization: "Bearer re_test_key", "Content-Type": "application/json" });
      expect(payload.from).toBe("Puncher Card <cards@example.com>");
      expect(payload.to).toEqual(["maker@example.com"]);
      expect(payload.subject).toBe("Diamonds · DME Puncher Card");
      expect(payload.html).toContain("<b>Diamonds</b>");
      expect(payload.text).toContain('"Diamonds"');
      expect(payload.attachments).toEqual([{ filename: "diamonds-dme-puncher-card.png", content: Buffer.from(image).toString("base64"), content_type: "image/png" }]);
    });

    it("attaches the bytes it received, unchanged", async () => {
      const image = png(1000);
      await POST(share({ image }));
      const back = Buffer.from(sent().payload.attachments[0].content, "base64");
      expect(back.equals(Buffer.from(image))).toBe(true);
    });

    it("strips markup characters from the title before it reaches the email", async () => {
      await POST(share({ title: `<img src=x onerror="alert('1')"> & Co` }));
      const { payload } = sent();
      expect(payload.subject).toBe("img src=x onerror=alert(1)  Co · DME Puncher Card");
      expect(payload.html).toBe("<p>Here’s your pattern <b>img src=x onerror=alert(1)  Co</b>, ready for your Story.</p><p>The PNG is attached at 1080 × 1920.</p>");
      expect(payload.text).toBe("Here’s your pattern \"img src=x onerror=alert(1)  Co\". The PNG is attached at 1080 × 1920.");
      expect(payload.attachments[0].filename).toBe("img-src-x-onerror-alert-1-co-dme-puncher-card.png");
    });

    it("removes line breaks and cuts a long title, so the subject cannot carry extra headers", async () => {
      await POST(share({ title: `Stripes\r\nBcc: other@example.com ${"x".repeat(300)}` }));
      const { payload } = sent();
      expect(payload.subject).not.toMatch(/[\r\n]/);
      expect(payload.subject.length).toBeLessThanOrEqual(120 + " · DME Puncher Card".length);
    });

    it("names a share with no title", async () => {
      const form = new FormData();
      form.set("to", "maker@example.com");
      form.set("image", new File([png() as Uint8Array<ArrayBuffer>], "share.png", { type: "image/png" }));
      await POST(new Request(URL_, { method: "POST", headers: headers(), body: form }));
      const { payload } = sent();
      expect(payload.subject).toBe("Untitled pattern · DME Puncher Card");
      expect(payload.attachments[0].filename).toBe("untitled-pattern-dme-puncher-card.png");
    });

    it.each([
      ["a path", "../../etc/passwd"],
      ["a program", "invoice.exe"],
      ["a double ending", "holiday.png.html"],
      ["header characters", 'x"\r\nContent-Type: text/html'],
    ])("never forwards the file name the client sent: %s", async (_name, filename) => {
      await POST(share({ title: "Diamonds", filename, type: "text/html" }));
      const body = String(sent().init.body);
      const [attachment] = sent().payload.attachments;
      expect(attachment.filename).toBe("diamonds-dme-puncher-card.png");
      expect(attachment.content_type).toBe("image/png");
      expect(body).not.toContain("passwd");
      expect(body).not.toContain(".exe");
      expect(body).not.toContain("text/html");
    });

    it.each([
      ["Étoile / Zig-Zag #2!", "toile-zig-zag-2-dme-puncher-card.png"],
      ["../../secret", "secret-dme-puncher-card.png"],
      ["***", "pattern-dme-puncher-card.png"],
      ["日本語", "pattern-dme-puncher-card.png"],
      ["A".repeat(120), `${"a".repeat(60)}-dme-puncher-card.png`],
    ])("builds a safe attachment name from the title %j", async (title, expected) => {
      await POST(share({ title }));
      const { filename } = sent().payload.attachments[0];
      expect(filename).toBe(expected);
      expect(filename).toMatch(/^[a-z0-9-]+\.png$/);
    });
  });

  describe("when the mail service fails (502)", () => {
    it("answers 502 when Resend refuses, without passing its reply on", async () => {
      mockResend.mockImplementation(async () => new Response(JSON.stringify({ message: "API key re_test_key is invalid" }), { status: 401 }));
      const res = await POST(share());
      expect(res.status).toBe(502);
      expect(JSON.stringify(await res.json())).not.toContain("re_test_key");
    });

    it("logs Resend's reply for the operator, cut to a sensible length", async () => {
      mockResend.mockImplementation(async () => new Response("x".repeat(5000), { status: 422 }));
      await POST(share());
      expect(logged).toHaveBeenCalledTimes(1);
      const [label, status, detail] = logged.mock.calls[0] as [string, number, string];
      expect([label, status, detail.length]).toEqual(["Resend error", 422, 500]);
    });

    it("answers 502 on a server error from Resend", async () => {
      mockResend.mockImplementation(async () => new Response("upstream down", { status: 503 }));
      expect((await POST(share())).status).toBe(502);
    });

    it("answers 502 when Resend cannot be reached", async () => {
      mockResend.mockRejectedValue(new TypeError("fetch failed"));
      const res = await POST(share());
      expect(res.status).toBe(502);
      await expect(res.json()).resolves.toEqual({ error: expect.stringContaining("couldn’t be reached") });
    });
  });
});
