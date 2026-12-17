import { FILE_FORMAT, FILE_VERSION, parsePatternFile, patternFileName, serialisePattern } from "./pattern-file";

const ROWS = 36;
const raster = "01".repeat((24 * ROWS) / 2);
const layer = { id: "L1", name: "Band", visible: true, fill: true, stroke: false, strokeWidth: 1, transform: { x: 0, y: 24, scaleX: 1, scaleY: 1, rotation: 0 }, kind: "rect", w: 24, h: 1 };
const knit = { needles: 114, rows: 90, main: "#fdfbf5", contrast: "#00a9ef", repeats: false, tech: "tuck" };
const tiling = { left: true, right: false, top: true, bottom: false };
const spec = { name: "Brother KH260", cols: 24, rows: ROWS, holePitchX: 4.5, holePitchY: 5, width: 140.9, grid: false };
const state = { title: "Diamonds", rows: ROWS, raster, layers: [layer], tiling, knit, spec };
const file = (over: Record<string, unknown> = {}) => JSON.stringify({ ...JSON.parse(serialisePattern(state)), ...over });
const error = (text: unknown) => {
  const r = parsePatternFile(text);
  return r.ok ? null : r.error;
};

describe("serialisePattern and parsePatternFile", () => {
  it("round-trips the pattern unchanged", () => {
    const r = parsePatternFile(serialisePattern(state));
    expect(r).toEqual({ ok: true, pattern: state });
  });

  it("keeps inverted layers and curved path points, and opens older files as normal, straight layers", () => {
    const curve = { ...layer, id: "L2", kind: "path", closed: true, inverted: true, points: [{ x: 0, y: 0, out: { x: 0, y: 2 } }, { x: 4, y: 0, in: { x: 4, y: 2 } }, { x: 2, y: -2 }] };
    delete (curve as Record<string, unknown>).w;
    delete (curve as Record<string, unknown>).h;
    const res = parsePatternFile(serialisePattern({ ...state, layers: [layer, curve] }));
    expect(res.ok && res.pattern.layers).toEqual([layer, curve]);
    const old = parsePatternFile(serialisePattern(state));
    expect(old.ok && (old.pattern.layers[0] as Record<string, unknown>).inverted).toBeUndefined();
  });

  it("tags the file with its format, version and save time", () => {
    const doc = JSON.parse(serialisePattern(state, new Date("2026-12-05T10:00:00Z")));
    expect([doc.format, doc.version, doc.savedAt]).toEqual([FILE_FORMAT, FILE_VERSION, "2026-12-05T10:00:00.000Z"]);
  });

  it("fills in safe defaults for missing settings", () => {
    const r = parsePatternFile(JSON.stringify({ format: FILE_FORMAT, version: 1, rows: ROWS, raster }));
    expect(r.ok && r.pattern).toMatchObject({ title: "Untitled pattern", layers: [], tiling: { left: true, right: true, top: true, bottom: true }, knit: {}, spec: {} });
  });

  it("keeps only the known preview and spec settings, in range", () => {
    const r = parsePatternFile(file({ knit: { ...knit, needles: 99999, extra: 1 }, spec: { ...spec, evil: "x" } }));
    expect(r.ok && r.pattern.knit).toMatchObject({ needles: 400 });
    expect(r.ok && "extra" in r.pattern.knit).toBe(false);
    expect(r.ok && "evil" in r.pattern.spec).toBe(false);
  });
});

describe("parsePatternFile refuses", () => {
  it("anything that is not a pattern file", () => {
    for (const t of ["", "   ", "not json", "[]", "null", JSON.stringify({ rows: ROWS, raster }), file({ format: "something-else" }), 42])
      expect(error(t)).toBe(t === "" || t === "   " || t === 42 ? "That file is empty." : "That isn’t a pattern file.");
  });

  it("a damaged card or settings", () => {
    for (const over of [{ rows: 35 }, { rows: 201 }, { raster: raster.slice(1) }, { raster: raster.replace(/^0/, "2") }, { title: 7 }, { layers: [{ kind: "rect" }] }, { layers: "[]" }, { tiling: { left: "yes" } }, { knit: [] }, { spec: "kh260" }, { version: 0 }, { version: 1.5 }, { version: "1" }])
      expect(error(file(over))).toBe("That pattern file is damaged.");
  });

  it("a file from a newer version, saying so", () => {
    expect(error(file({ version: FILE_VERSION + 1 }))).toMatch(/newer version/);
  });

  it("a file too large to be a pattern", () => {
    expect(error(" ".repeat(5_000_001) + "{}")).toMatch(/too large/);
  });
});

describe("patternFileName", () => {
  it("makes a safe name from the title", () => {
    expect(patternFileName("My Pattern")).toBe("my-pattern.punchcard.json");
    expect(patternFileName("  Étoile · 60 rows! ")).toBe("etoile-60-rows.punchcard.json");
    expect(patternFileName("../../etc/passwd")).toBe("etc-passwd.punchcard.json");
    expect(patternFileName('a<b>c:"d"|e?f*g')).toBe("a-b-c-d-e-f-g.punchcard.json");
  });

  it("falls back to 'pattern' and keeps names short", () => {
    expect(patternFileName("")).toBe("pattern.punchcard.json");
    expect(patternFileName("★★★")).toBe("pattern.punchcard.json");
    expect(patternFileName(undefined)).toBe("pattern.punchcard.json");
    expect(patternFileName("x".repeat(200)).length).toBe(60 + ".punchcard.json".length);
  });
});
