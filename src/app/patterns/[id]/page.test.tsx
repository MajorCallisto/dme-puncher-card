import { isValidElement, type ReactElement } from "react";
import type { PatternDoc } from "@/lib/pattern";

const mockFetch = jest.fn();
const mockSanity = { configured: true, library: true };
const mockNotFound = jest.fn(() => {
  throw new Error("NOT_FOUND");
});

// The real Sanity client is never built, and the editor (a large client component) is replaced by a stand-in:
// these tests cover what the page decides, not what the editor draws.
jest.mock("@sanity-root/client", () => ({
  sanityClient: { fetch: mockFetch },
  get sanityConfigured() {
    return mockSanity.configured;
  },
  get libraryConfigured() {
    return mockSanity.library;
  },
}));
jest.mock("@/components/Editor", () => ({ __esModule: true, default: () => null }));
jest.mock("next/navigation", () => ({ notFound: mockNotFound }));

type PageModule = typeof import("./page");
let PatternPage: PageModule["default"];
let revalidate: PageModule["revalidate"];
let Editor: (typeof import("@/components/Editor"))["default"];

const COLS = 24;
const stored = { title: "Diamonds", rows: 36, raster: "1".repeat(COLS * 36), layers: "[]", tiling: null, knit: null };
const open = (id: string) => PatternPage({ params: Promise.resolve({ id }) });
const expectNotFound = async (id: string) => {
  await expect(open(id)).rejects.toThrow("NOT_FOUND");
  expect(mockNotFound).toHaveBeenCalledTimes(1);
};

describe("/patterns/[id]", () => {
  beforeAll(async () => {
    ({ default: PatternPage, revalidate } = await import("./page"));
    ({ default: Editor } = await import("@/components/Editor"));
  });
  beforeEach(() => {
    mockSanity.configured = true;
    mockSanity.library = true;
    mockFetch.mockResolvedValue(stored);
  });

  it("offers Save to library only when the library can save", async () => {
    expect(((await open("abc123")) as ReactElement<{ library: boolean }>).props.library).toBe(true);
    mockSanity.library = false; // readable, but no write token
    expect(((await open("abc123")) as ReactElement<{ library: boolean }>).props.library).toBe(false);
  });

  it("always loads the pattern fresh", () => {
    expect(revalidate).toBe(0);
  });

  it("hands a stored pattern to the editor, keyed by its id", async () => {
    const page = (await open("abc123")) as ReactElement<{ initial: PatternDoc }>;
    expect(isValidElement(page)).toBe(true);
    expect(page.type).toBe(Editor);
    expect(page.key).toBe("abc123");
    expect(page.props.initial).toEqual({
      id: "abc123",
      title: "Diamonds",
      rows: 36,
      raster: stored.raster,
      layers: [],
      tiling: { left: true, right: true, top: true, bottom: true },
      knit: {},
    });
    expect(mockNotFound).not.toHaveBeenCalled();
  });

  it("asks Sanity for a pattern only, with the id as a parameter", async () => {
    await open("abc123");
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [query, params] = mockFetch.mock.calls[0] as [string, Record<string, unknown>];
    expect(query).toContain('_type == "pattern"');
    expect(query).toContain("_id == $id");
    expect(query).not.toContain("abc123");
    expect(params).toEqual({ id: "abc123" });
  });

  it.each([
    ["a draft id", "drafts.abc123"],
    ["markup", "<not an id>"],
    ["a query fragment", 'x" || true || "'],
    ["a path", "../studio"],
    ["an empty id", ""],
    ["an over-long id", "a".repeat(129)],
  ])("shows not found for %s without asking Sanity", async (_name, id) => {
    await expectNotFound(id);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("shows not found without asking Sanity when no project is configured", async () => {
    mockSanity.configured = false;
    await expectNotFound("abc123");
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it("shows not found when there is no such pattern", async () => {
    mockFetch.mockResolvedValue(null);
    await expectNotFound("abc123");
  });

  it("shows not found, not a server error, when Sanity does not answer", async () => {
    mockFetch.mockRejectedValue(new Error("network"));
    await expectNotFound("abc123");
  });

  it.each([
    ["a raster that does not match its rows", { ...stored, raster: "1".repeat(COLS * 35) }],
    ["a raster with other characters", { ...stored, raster: `${"1".repeat(COLS * 36 - 1)}x` }],
    ["no raster", { ...stored, raster: undefined }],
    ["too few rows", { ...stored, rows: 10, raster: "1".repeat(COLS * 10) }],
    ["a document of the wrong shape", "pattern"],
  ])("shows not found for a stored card with %s", async (_name, doc) => {
    mockFetch.mockResolvedValue(doc);
    await expectNotFound("abc123");
  });

  it("still opens the card when the stored layers or settings are not valid JSON", async () => {
    mockFetch.mockResolvedValue({ ...stored, layers: "[{broken", knit: "{broken", tiling: { left: "yes" } });
    const page = (await open("abc123")) as ReactElement<{ initial: PatternDoc }>;
    expect(page.props.initial).toMatchObject({ id: "abc123", raster: stored.raster, layers: [], knit: {} });
    expect(mockNotFound).not.toHaveBeenCalled();
  });
});
