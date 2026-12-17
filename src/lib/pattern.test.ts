import {
  COLS,
  MAX_LAYERS,
  MAX_ROWS,
  MAX_TITLE,
  MIN_ROWS,
  cleanKnit,
  cleanSpec,
  cleanTitle,
  isLayer,
  isPatternId,
  isRaster,
  isRows,
  parseLayers,
  parseStoredPattern,
  parseTiling,
} from "./pattern";

const raster = (rows: number, fill = "0") => fill.repeat(COLS * rows);

const layerBase = {
  id: "L1",
  name: "Layer",
  visible: true,
  fill: true,
  stroke: false,
  strokeWidth: 1,
  transform: { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 },
};
const rect = { ...layerBase, kind: "rect", w: 4, h: 3 };
const path = { ...layerBase, kind: "path", points: [{ x: 0, y: 0 }, { x: 1, y: 2 }], closed: true };

describe("isRows", () => {
  it.each([MIN_ROWS, 60, MAX_ROWS])("accepts %d rows", (rows) => {
    expect(isRows(rows)).toBe(true);
  });

  it.each([
    ["one under the minimum", MIN_ROWS - 1],
    ["one over the maximum", MAX_ROWS + 1],
    ["zero", 0],
    ["a negative count", -60],
    ["a fraction", 60.5],
    ["NaN", Number.NaN],
    ["Infinity", Number.POSITIVE_INFINITY],
    ["a numeric string", "60"],
    ["null", null],
    ["undefined", undefined],
  ])("refuses %s", (_name, rows) => {
    expect(isRows(rows)).toBe(false);
  });

  it("keeps the documented limits of 36 and 200 rows on a 24 stitch card", () => {
    expect([COLS, MIN_ROWS, MAX_ROWS]).toEqual([24, 36, 200]);
  });
});

describe("isRaster", () => {
  it.each([MIN_ROWS, 60, MAX_ROWS])("accepts a raster of exactly 24 x %d cells", (rows) => {
    expect(isRaster(raster(rows), rows)).toBe(true);
    expect(isRaster(raster(rows, "1"), rows)).toBe(true);
  });

  it("accepts a mix of punched and unpunched cells", () => {
    expect(isRaster("01".repeat((COLS * 60) / 2), 60)).toBe(true);
  });

  it("refuses a raster that is one cell short or one cell long", () => {
    expect(isRaster(raster(60).slice(1), 60)).toBe(false);
    expect(isRaster(`${raster(60)}0`, 60)).toBe(false);
  });

  it("refuses a raster whose length belongs to a different row count", () => {
    expect(isRaster(raster(36), 60)).toBe(false);
  });

  it.each(["2", " ", "x", "\n", "１"])("refuses a raster containing %j", (ch) => {
    expect(isRaster(raster(60).slice(1) + ch, 60)).toBe(false);
    expect(isRaster(ch + raster(60).slice(1), 60)).toBe(false);
  });

  it("refuses anything that is not a string", () => {
    expect(isRaster(undefined, 60)).toBe(false);
    expect(isRaster(null, 60)).toBe(false);
    expect(isRaster(Array.from({ length: COLS * 60 }, () => "0"), 60)).toBe(false);
    expect(isRaster(Number(raster(1)), 1)).toBe(false);
  });
});

describe("isPatternId", () => {
  it.each(["a", "A1", "abc-DEF_123", "0", "9f3c2a1e-7b6d-4c5a-8e9f-0a1b2c3d4e5f", "a".repeat(128)])("accepts %j", (id) => {
    expect(isPatternId(id)).toBe(true);
  });

  it.each([
    ["an empty string", ""],
    ["a draft id", "drafts.abc123"],
    ["a system document id", "_.groups.public"],
    ["a leading hyphen", "-abc"],
    ["a leading underscore", "_abc"],
    ["a space", "abc def"],
    ["a slash", "abc/def"],
    ["a query fragment", 'abc" || true'],
    ["a trailing newline", "abc\n"],
    ["129 characters", "a".repeat(129)],
    ["a number", 123],
    ["null", null],
    ["undefined", undefined],
    ["an object", { id: "abc" }],
  ])("refuses %s", (_name, id) => {
    expect(isPatternId(id)).toBe(false);
  });
});

describe("cleanTitle", () => {
  it("names a missing title", () => {
    expect(cleanTitle(undefined)).toBe("Untitled pattern");
    expect(cleanTitle(null)).toBe("Untitled pattern");
    expect(cleanTitle("")).toBe("Untitled pattern");
    expect(cleanTitle("   \t ")).toBe("Untitled pattern");
  });

  it("refuses anything that is not text", () => {
    expect(cleanTitle(42)).toBeNull();
    expect(cleanTitle(true)).toBeNull();
    expect(cleanTitle(["Title"])).toBeNull();
    expect(cleanTitle({ title: "Title" })).toBeNull();
  });

  it("trims the ends and keeps ordinary text, accents included", () => {
    expect(cleanTitle("  Étoile & stripes  ")).toBe("Étoile & stripes");
  });

  it("replaces control characters with spaces", () => {
    expect(cleanTitle("Line\r\none\u0000two\u007fthree")).toBe("Line  one two three");
    expect(cleanTitle("\n\t")).toBe("Untitled pattern");
  });

  it("keeps a title of exactly the limit and cuts a longer one to it", () => {
    expect(MAX_TITLE).toBe(120);
    expect(cleanTitle("a".repeat(MAX_TITLE))).toBe("a".repeat(MAX_TITLE));
    expect(cleanTitle("a".repeat(MAX_TITLE + 1))).toBe("a".repeat(MAX_TITLE));
    expect(cleanTitle("b".repeat(5000))).toHaveLength(MAX_TITLE);
  });
});

describe("parseTiling", () => {
  it("defaults to repeating on every side", () => {
    const all = { left: true, right: true, top: true, bottom: true };
    expect(parseTiling(undefined)).toEqual(all);
    expect(parseTiling(null)).toEqual(all);
  });

  it("keeps four booleans as given", () => {
    expect(parseTiling({ left: false, right: true, top: false, bottom: true })).toEqual({ left: false, right: true, top: false, bottom: true });
  });

  it("drops any extra keys", () => {
    expect(parseTiling({ left: true, right: true, top: true, bottom: false, _type: "system" })).toEqual({ left: true, right: true, top: true, bottom: false });
  });

  it.each([
    ["a missing side", { left: true, right: true, top: true }],
    ["a side that is a string", { left: "true", right: true, top: true, bottom: true }],
    ["a side that is a number", { left: 1, right: true, top: true, bottom: true }],
    ["a side that is null", { left: true, right: true, top: true, bottom: null }],
    ["an array", [true, true, true, true]],
    ["a string", "all"],
    ["a boolean", true],
  ])("refuses %s", (_name, value) => {
    expect(parseTiling(value)).toBeNull();
  });
});

describe("isLayer", () => {
  it.each([
    ["a rectangle", rect],
    ["a closed path", path],
    ["a path with no points and no closed flag", { ...layerBase, kind: "path", points: [] }],
    ["an ellipse", { ...layerBase, kind: "ellipse", rx: 3, ry: 2 }],
    ["a triangle", { ...layerBase, kind: "polygon", sides: 3, radius: 5 }],
    ["a star", { ...layerBase, kind: "star", points: 5, outer: 6, inner: 3 }],
    ["text", { ...layerBase, kind: "text", text: "KNIT", size: 8, font: "Inter", bold: true }],
    ["an imported SVG", { ...layerBase, kind: "svg", paths: ["M0 0L1 1"], viewBox: { x: 0, y: 0, w: 10, h: 10 }, w: 12 }],
    ["an inverted layer", { ...rect, inverted: true }],
    ["a layer that is not inverted", { ...rect, inverted: false }],
    ["a path with Bézier handles", { ...path, points: [{ x: 0, y: 0, out: { x: 0, y: 1 } }, { x: 2, y: 0, in: { x: 2, y: 1 }, out: { x: 2, y: -1 } }] }],
  ])("accepts %s", (_name, layer) => {
    expect(isLayer(layer)).toBe(true);
  });

  it.each([
    ["null", null],
    ["a string", "rect"],
    ["an array", [rect]],
    ["an unknown kind", { ...rect, kind: "script" }],
    ["no kind", { ...layerBase }],
    ["a missing id", { ...rect, id: undefined }],
    ["an id over 64 characters", { ...rect, id: "x".repeat(65) }],
    ["a name over 200 characters", { ...rect, name: "x".repeat(201) }],
    ["visible as a string", { ...rect, visible: "yes" }],
    ["a stroke width that is not a number", { ...rect, strokeWidth: "1" }],
    ["a missing transform", { ...rect, transform: undefined }],
    ["a transform with a NaN", { ...rect, transform: { ...layerBase.transform, rotation: Number.NaN } }],
    ["a transform missing its scale", { ...rect, transform: { x: 0, y: 0, rotation: 0 } }],
    ["a rectangle with an infinite width", { ...rect, w: Number.POSITIVE_INFINITY }],
    ["a rectangle wider than a million units", { ...rect, w: 1e6 + 1 }],
    ["a path whose points are not points", { ...path, points: [{ x: 0 }] }],
    ["a path with more than 5,000 points", { ...path, points: Array.from({ length: 5001 }, () => ({ x: 0, y: 0 })) }],
    ["a path with closed as a string", { ...path, closed: "yes" }],
    ["a path whose handle is not a point", { ...path, points: [{ x: 0, y: 0, out: { x: 1 } }, { x: 1, y: 1 }] }],
    ["a path whose handle is a number", { ...path, points: [{ x: 0, y: 0, in: 3 }, { x: 1, y: 1 }] }],
    ["inverted as a string", { ...rect, inverted: "yes" }],
    ["a polygon with two sides", { ...layerBase, kind: "polygon", sides: 2, radius: 5 }],
    ["a polygon with 1,001 sides", { ...layerBase, kind: "polygon", sides: 1001, radius: 5 }],
    ["a star with two points", { ...layerBase, kind: "star", points: 2, outer: 6, inner: 3 }],
    ["text over 500 characters", { ...layerBase, kind: "text", text: "x".repeat(501), size: 8, font: "Inter" }],
    ["text with bold as a number", { ...layerBase, kind: "text", text: "A", size: 8, font: "Inter", bold: 1 }],
    ["an SVG with an empty view box", { ...layerBase, kind: "svg", paths: [], viewBox: { x: 0, y: 0, w: 0, h: 10 }, w: 12 }],
    ["an SVG whose paths are not strings", { ...layerBase, kind: "svg", paths: [{ d: "M0 0" }], viewBox: { x: 0, y: 0, w: 10, h: 10 }, w: 12 }],
  ])("refuses %s", (_name, layer) => {
    expect(isLayer(layer)).toBe(false);
  });

  it("accepts values exactly at the limits", () => {
    expect(isLayer({ ...rect, id: "x".repeat(64), name: "x".repeat(200), w: 1e6, h: -1e6 })).toBe(true);
    expect(isLayer({ ...path, points: Array.from({ length: 5000 }, () => ({ x: 0, y: 0 })) })).toBe(true);
    expect(isLayer({ ...layerBase, kind: "polygon", sides: 1000, radius: 5 })).toBe(true);
    expect(isLayer({ ...layerBase, kind: "text", text: "x".repeat(500), size: 8, font: "Inter" })).toBe(true);
  });
});

describe("parseLayers", () => {
  it("treats a missing list as no layers", () => {
    expect(parseLayers(undefined)).toEqual([]);
    expect(parseLayers(null)).toEqual([]);
  });

  it("returns a list of well-formed layers unchanged", () => {
    const layers = [rect, path];
    expect(parseLayers(layers)).toBe(layers);
    expect(parseLayers([])).toEqual([]);
  });

  it("accepts exactly the maximum number of layers and refuses one more", () => {
    expect(MAX_LAYERS).toBe(200);
    expect(parseLayers(Array.from({ length: MAX_LAYERS }, () => rect))).toHaveLength(MAX_LAYERS);
    expect(parseLayers(Array.from({ length: MAX_LAYERS + 1 }, () => rect))).toBeNull();
  });

  it("refuses the whole list when one layer is malformed", () => {
    expect(parseLayers([rect, { ...rect, kind: "unknown" }])).toBeNull();
    expect(parseLayers([rect, null])).toBeNull();
  });

  it("refuses anything that is not a list", () => {
    expect(parseLayers(JSON.stringify([rect]))).toBeNull();
    expect(parseLayers({ 0: rect, length: 1 })).toBeNull();
    expect(parseLayers(7)).toBeNull();
  });
});

describe("cleanKnit", () => {
  const defaults = { needles: 114, rows: 90, main: "#fdfbf5", contrast: "#00a9ef", repeats: false, tech: "fairisle" };

  it("gives an empty object for missing settings and refuses non-objects", () => {
    expect(cleanKnit(undefined)).toEqual({});
    expect(cleanKnit(null)).toEqual({});
    expect(cleanKnit("lace")).toBeNull();
    expect(cleanKnit([1, 2])).toBeNull();
  });

  it("fills in defaults for an empty object", () => {
    expect(cleanKnit({})).toEqual(defaults);
  });

  it("keeps valid values", () => {
    const knit = { needles: 60, rows: 120, main: "#112233", contrast: "#AABBCC", repeats: true, tech: "lace" };
    expect(cleanKnit(knit)).toEqual(knit);
  });

  it("forces needles and rows into range so a stored value cannot hang the preview", () => {
    expect(cleanKnit({ needles: 1e6, rows: 1e6 })).toMatchObject({ needles: 400, rows: 800 });
    expect(cleanKnit({ needles: -5, rows: 0 })).toMatchObject({ needles: 4, rows: 4 });
    expect(cleanKnit({ needles: 59.6, rows: 10.2 })).toMatchObject({ needles: 60, rows: 10 });
    expect(cleanKnit({ needles: "200", rows: Number.NaN })).toMatchObject({ needles: 114, rows: 90 });
  });

  it("replaces bad colours, technique and repeat flag with the defaults", () => {
    expect(cleanKnit({ main: "red", contrast: "#12345", repeats: "true", tech: "intarsia" })).toEqual(defaults);
    expect(cleanKnit({ main: "#12345g", contrast: "url(javascript:1)" })).toMatchObject({ main: defaults.main, contrast: defaults.contrast });
  });

  it("keeps only the known keys", () => {
    expect(Object.keys(cleanKnit({ needles: 60, extra: "x" }) ?? {}).sort()).toEqual(Object.keys(defaults).sort());
  });
});

describe("cleanSpec", () => {
  it("gives an empty object for a missing spec and refuses non-objects", () => {
    expect(cleanSpec(undefined)).toEqual({});
    expect(cleanSpec(null)).toEqual({});
    expect(cleanSpec("spec")).toBeNull();
    expect(cleanSpec([])).toBeNull();
  });

  it("keeps known numbers in range, the name and the grid flag", () => {
    expect(cleanSpec({ name: "Brother KH260", width: 140.9, holePitchX: 4.5, cornerRadius: 0, grid: true })).toEqual({
      name: "Brother KH260",
      width: 140.9,
      holePitchX: 4.5,
      cornerRadius: 0,
      grid: true,
    });
  });

  it("drops unknown keys and numbers out of range", () => {
    expect(cleanSpec({ width: -1, holePitchY: 10_001, rows: "60", feedInset: Number.NaN, script: "<b>", grid: "yes" })).toEqual({ grid: false });
    expect(cleanSpec({ width: 10_000 })).toEqual({ width: 10_000, grid: false });
  });

  it("drops a name over 80 characters", () => {
    expect(cleanSpec({ name: "x".repeat(81) })).toEqual({ grid: false });
    expect(cleanSpec({ name: "x".repeat(80) })).toEqual({ name: "x".repeat(80), grid: false });
  });
});

describe("parseStoredPattern", () => {
  const stored = {
    title: "Diamonds",
    rows: 60,
    raster: raster(60, "1"),
    layers: JSON.stringify([rect]),
    tiling: { left: true, right: false, top: true, bottom: false },
    knit: JSON.stringify({ needles: 60, rows: 100, main: "#000000", contrast: "#ffffff", repeats: true, tech: "tuck" }),
  };

  it("turns a complete document into what the editor loads", () => {
    expect(parseStoredPattern("abc123", stored)).toEqual({
      id: "abc123",
      title: "Diamonds",
      rows: 60,
      raster: stored.raster,
      layers: [rect],
      tiling: stored.tiling,
      knit: { needles: 60, rows: 100, main: "#000000", contrast: "#ffffff", repeats: true, tech: "tuck" },
    });
  });

  it.each([
    ["null (no such document)", null],
    ["undefined", undefined],
    ["a string", "pattern"],
    ["an array", [stored]],
  ])("gives null for %s", (_name, doc) => {
    expect(parseStoredPattern("abc123", doc)).toBeNull();
  });

  it("assumes 60 rows when the row count was never stored", () => {
    expect(parseStoredPattern("abc123", { raster: raster(60) })?.rows).toBe(60);
    expect(parseStoredPattern("abc123", { rows: null, raster: raster(60) })?.rows).toBe(60);
    expect(parseStoredPattern("abc123", { raster: raster(36) })).toBeNull();
  });

  it.each([MIN_ROWS, MAX_ROWS])("reads a card of %d rows", (rows) => {
    expect(parseStoredPattern("abc123", { rows, raster: raster(rows) })?.rows).toBe(rows);
  });

  it.each([
    ["35 rows", { rows: 35, raster: raster(35) }],
    ["201 rows", { rows: 201, raster: raster(201) }],
    ["rows stored as text", { rows: "60", raster: raster(60) }],
    ["a raster that does not match the rows", { rows: 60, raster: raster(59) }],
    ["a raster with other characters", { rows: 60, raster: raster(60).replace("0", "x") }],
    ["no raster", { rows: 60 }],
  ])("gives null for a card that cannot be read: %s", (_name, doc) => {
    expect(parseStoredPattern("abc123", doc)).toBeNull();
  });

  it("falls back to defaults when the extras are missing", () => {
    expect(parseStoredPattern("abc123", { rows: 36, raster: raster(36) })).toEqual({
      id: "abc123",
      title: "Untitled pattern",
      rows: 36,
      raster: raster(36),
      layers: [],
      tiling: { left: true, right: true, top: true, bottom: true },
      knit: {},
    });
  });

  it("keeps the card when the layers are not valid JSON", () => {
    const out = parseStoredPattern("abc123", { ...stored, layers: "[{not json" });
    expect(out?.raster).toBe(stored.raster);
    expect(out?.layers).toEqual([]);
  });

  it("keeps the card when the layers are JSON of the wrong shape", () => {
    expect(parseStoredPattern("abc123", { ...stored, layers: JSON.stringify({ kind: "rect" }) })?.layers).toEqual([]);
    expect(parseStoredPattern("abc123", { ...stored, layers: "null" })?.layers).toEqual([]);
    expect(parseStoredPattern("abc123", { ...stored, layers: [rect] })?.layers).toEqual([]);
  });

  it("drops only the malformed layers", () => {
    const layers = JSON.stringify([rect, { kind: "rect" }, "x", path, null]);
    expect(parseStoredPattern("abc123", { ...stored, layers })?.layers).toEqual([rect, path]);
  });

  it("keeps no more than the maximum number of layers", () => {
    const layers = JSON.stringify(Array.from({ length: MAX_LAYERS + 5 }, () => rect));
    expect(parseStoredPattern("abc123", { ...stored, layers })?.layers).toHaveLength(MAX_LAYERS);
  });

  it("falls back to defaults for bad repeat and preview settings", () => {
    const out = parseStoredPattern("abc123", { ...stored, tiling: { left: "yes" }, knit: "{broken" });
    expect(out?.tiling).toBeUndefined();
    expect(out?.knit).toEqual({});
    expect(parseStoredPattern("abc123", { ...stored, knit: JSON.stringify([1, 2]) })?.knit).toEqual({});
  });

  it("forces stored preview settings into range", () => {
    const out = parseStoredPattern("abc123", { ...stored, knit: JSON.stringify({ needles: 99999, rows: 99999, tech: "x" }) });
    expect(out?.knit).toMatchObject({ needles: 400, rows: 800, tech: "fairisle" });
  });

  it("cleans the stored title and replaces one that is not text", () => {
    expect(parseStoredPattern("abc123", { ...stored, title: "  A\nB  " })?.title).toBe("A B");
    expect(parseStoredPattern("abc123", { ...stored, title: 42 })?.title).toBe("Untitled pattern");
  });

  it("returns only the editor's fields, whatever else was stored", () => {
    const out = parseStoredPattern("abc123", { ...stored, _type: "pattern", _id: "other", spec: "{}", secret: "x" });
    expect(Object.keys(out ?? {}).sort()).toEqual(["id", "knit", "layers", "raster", "rows", "tiling", "title"]);
    expect(out?.id).toBe("abc123");
  });
});

describe("Pathfinder compounds in saved patterns", () => {
  const compound = { id: "K1", name: "Compound shape", kind: "compound", visible: true, mode: "minusFront", children: [rect, { ...path, id: "L2" }] };

  it.each([
    ["a compound", compound],
    ["an inverted compound", { ...compound, inverted: true }],
    ["each mode", { ...compound, mode: "unite" }],
    ["a compound inside a compound", { ...compound, children: [compound, rect] }],
    ["a compound of one shape", { ...compound, children: [rect] }],
  ])("accepts %s", (_name, layer) => {
    expect(isLayer(layer)).toBe(true);
  });

  it("accepts all five modes", () => {
    for (const mode of ["unite", "minusFront", "intersect", "exclude", "minusBack"]) expect(isLayer({ ...compound, mode })).toBe(true);
  });

  it.each([
    ["an unknown mode", { ...compound, mode: "divide" }],
    ["no mode", { ...compound, mode: undefined }],
    ["no children", { ...compound, children: [] }],
    ["children that are not a list", { ...compound, children: rect }],
    ["a malformed child", { ...compound, children: [rect, { kind: "rect" }] }],
    ["visible as a string", { ...compound, visible: "yes" }],
    ["inverted as a string", { ...compound, inverted: "yes" }],
    ["compounds nested five deep", [1, 2, 3, 4].reduce((k) => ({ ...compound, children: [k] }), compound as Record<string, unknown>)],
  ])("refuses %s", (_name, layer) => {
    expect(isLayer(layer)).toBe(false);
  });

  it("accepts compounds nested four deep", () => {
    expect(isLayer([1, 2, 3].reduce((k) => ({ ...compound, children: [k] }), compound as Record<string, unknown>))).toBe(true);
  });

  it("counts the layers inside compounds towards the limit", () => {
    const big = { ...compound, children: Array.from({ length: 150 }, () => rect) };
    expect(parseLayers([big])).toHaveLength(1);
    expect(parseLayers([big, big])).toBeNull();
    const stored = parseStoredPattern("abc123", { rows: 60, raster: raster(60), layers: JSON.stringify([big, rect, big]) });
    expect(stored?.layers).toEqual([big, rect]);
  });

  it("round-trips a compound through the library", () => {
    const out = parseStoredPattern("abc123", { rows: 60, raster: raster(60), layers: JSON.stringify([rect, compound]) });
    expect(out?.layers).toEqual([rect, compound]);
  });

  it("opens a pattern saved before compounds (and inverted layers) existed unchanged", () => {
    const old = [
      { id: "Lx", name: "Diamond", visible: true, fill: false, stroke: true, strokeWidth: 1.2, kind: "polygon", sides: 4, radius: 7, transform: { x: 12, y: 44, scaleX: 1, scaleY: 1, rotation: 0 } },
      { id: "Ly", name: "Pen path", visible: true, fill: true, stroke: false, strokeWidth: 1, kind: "path", points: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 2, y: 3 }], closed: true, transform: { x: 3, y: 3, scaleX: 1, scaleY: 1, rotation: 0 } },
    ];
    const doc = { title: "Old", rows: 60, raster: raster(60, "1"), layers: JSON.stringify(old) };
    expect(parseStoredPattern("abc123", doc)?.layers).toEqual(old);
    expect(parseLayers(old)).toBe(old);
  });
});
