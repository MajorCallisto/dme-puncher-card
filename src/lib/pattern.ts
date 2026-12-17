/**
 * The shape of a saved pattern, and the checks applied to it on the way in (/api/patterns) and on the
 * way out (/patterns/[id]). The editor engine trusts what it is handed, so nothing reaches it, or the
 * library, without passing through here.
 */

export const COLS = 24;
export const MIN_ROWS = 36;
export const MAX_ROWS = 200;
export const MAX_TITLE = 120;
export const MAX_LAYERS = 200;

export type Tiling = { left: boolean; right: boolean; top: boolean; bottom: boolean };

export type PatternDoc = {
  id?: string;
  title: string;
  rows?: number;
  raster: string;
  layers: unknown[];
  tiling?: Tiling;
  knit?: Record<string, unknown>;
};

/** Library document ids: letters, digits, hyphen and underscore. No dots, so drafts and system documents never match. */
const PATTERN_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;
export const isPatternId = (v: unknown): v is string => typeof v === "string" && PATTERN_ID_RE.test(v);

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) <= 1e6;
const isBool = (v: unknown): v is boolean => typeof v === "boolean";
const isText = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max;
const optional = (v: unknown, check: (x: unknown) => boolean) => v === undefined || check(v);

export const isRows = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= MIN_ROWS && v <= MAX_ROWS;
export const isRaster = (v: unknown, rows: number): v is string => typeof v === "string" && v.length === COLS * rows && !/[^01]/.test(v);

/** A missing title becomes "Untitled pattern"; control characters go; anything but text is refused (null). */
export const cleanTitle = (v: unknown): string | null => {
  if (v === undefined || v === null) return "Untitled pattern";
  if (typeof v !== "string") return null;
  const t = v.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, MAX_TITLE);
  return t || "Untitled pattern";
};

/** Exactly four booleans. A missing value means "repeat on every side", the editor's default. */
export const parseTiling = (v: unknown): Tiling | null => {
  if (v === undefined || v === null) return { left: true, right: true, top: true, bottom: true };
  if (!isObject(v)) return null;
  const { left, right, top, bottom } = v;
  if (!isBool(left) || !isBool(right) || !isBool(top) || !isBool(bottom)) return null;
  return { left, right, top, bottom };
};

const isPoint = (v: unknown) => isObject(v) && isNum(v.x) && isNum(v.y);
/** A path point: an anchor with optional Bézier handles (`in`, `out`). Points saved before handles existed have neither. */
const isAnchor = (v: unknown) => isPoint(v) && optional((v as Record<string, unknown>).in, isPoint) && optional((v as Record<string, unknown>).out, isPoint);
const isTransform = (v: unknown) => isObject(v) && isNum(v.x) && isNum(v.y) && isNum(v.scaleX) && isNum(v.scaleY) && isNum(v.rotation);

/** Pathfinder modes and nesting depth (see src/editor/pathfinder.ts). */
const COMPOUND_MODES = ["unite", "minusFront", "intersect", "exclude", "minusBack"];
const MAX_COMPOUND_DEPTH = 4;

/**
 * One vector layer exactly as the editor builds it (see `base()` and the tools in src/editor/engine.js). A compound
 * (Pathfinder) holds other layers and a combine mode; patterns saved before compounds existed have none.
 */
export const isLayer = (v: unknown, depth = 0): boolean => {
  if (!isObject(v)) return false;
  if (v.kind === "compound") {
    return (
      depth < MAX_COMPOUND_DEPTH && isText(v.id, 64) && isText(v.name, 200) && isBool(v.visible) && optional(v.inverted, isBool) &&
      typeof v.mode === "string" && COMPOUND_MODES.includes(v.mode) &&
      Array.isArray(v.children) && v.children.length >= 1 && v.children.length <= MAX_LAYERS && v.children.every((c) => isLayer(c, depth + 1))
    );
  }
  if (!isText(v.id, 64) || !isText(v.name, 200) || !isBool(v.visible) || !isBool(v.fill) || !isBool(v.stroke)) return false;
  if (!isNum(v.strokeWidth) || !isTransform(v.transform)) return false;
  // inverted: the layer clears holes instead of punching them. Missing (every pattern saved before it existed) means normal.
  if (!optional(v.inverted, isBool)) return false;
  switch (v.kind) {
    case "path":
      return Array.isArray(v.points) && v.points.length <= 5000 && v.points.every(isAnchor) && optional(v.closed, isBool);
    case "rect":
      return isNum(v.w) && isNum(v.h);
    case "ellipse":
      return isNum(v.rx) && isNum(v.ry);
    case "polygon":
      return isNum(v.sides) && v.sides >= 3 && v.sides <= 1000 && isNum(v.radius);
    case "star":
      return isNum(v.points) && v.points >= 3 && v.points <= 1000 && isNum(v.outer) && isNum(v.inner);
    case "text":
      return isText(v.text, 500) && isNum(v.size) && isText(v.font, 200) && optional(v.bold, isBool);
    case "svg": {
      const vb = v.viewBox;
      return (
        Array.isArray(v.paths) && v.paths.length <= 5000 && v.paths.every((d) => typeof d === "string") &&
        isObject(vb) && isNum(vb.x) && isNum(vb.y) && isNum(vb.w) && isNum(vb.h) && vb.w > 0 && vb.h > 0 &&
        isNum(v.w)
      );
    }
    default:
      return false;
  }
};

/** How many layers there are, counting each compound and everything inside it. */
export const countLayers = (v: unknown[]): number =>
  v.reduce<number>((n, l) => n + 1 + (isObject(l) && l.kind === "compound" && Array.isArray(l.children) ? countLayers(l.children) : 0), 0);

/** A list of layers, every one well formed and no more than MAX_LAYERS in all (compounds and their contents included); null otherwise. */
export const parseLayers = (v: unknown): unknown[] | null => {
  if (v === undefined || v === null) return [];
  if (!Array.isArray(v) || v.length > MAX_LAYERS || !v.every((l) => isLayer(l)) || countLayers(v) > MAX_LAYERS) return null;
  return v;
};

/** Well-formed layers only, in order, stopping before the total would pass MAX_LAYERS. */
const keepLayers = (v: unknown[]): unknown[] => {
  const out: unknown[] = [];
  let n = 0;
  for (const l of v) {
    if (!isLayer(l)) continue;
    n += countLayers([l]);
    if (n > MAX_LAYERS) break;
    out.push(l);
  }
  return out;
};

const HEX = /^#[0-9a-f]{6}$/i;
const TECHS = ["fairisle", "tuck", "slip", "weave", "lace"];
const clampInt = (v: unknown, min: number, max: number, fallback: number) => (isNum(v) ? Math.min(max, Math.max(min, Math.round(v))) : fallback);

/**
 * Preview settings. Only the known keys are kept, each forced into range: the preview's drawing time
 * grows with needles × rows, so a stored value must not be able to hang the page that opens it.
 */
export const cleanKnit = (v: unknown): Record<string, unknown> | null => {
  if (v === undefined || v === null) return {};
  if (!isObject(v)) return null;
  return {
    needles: clampInt(v.needles, 4, 400, 114),
    rows: clampInt(v.rows, 4, 800, 90),
    main: typeof v.main === "string" && HEX.test(v.main) ? v.main : "#fdfbf5",
    contrast: typeof v.contrast === "string" && HEX.test(v.contrast) ? v.contrast : "#00a9ef",
    repeats: v.repeats === true,
    tech: typeof v.tech === "string" && TECHS.includes(v.tech) ? v.tech : "fairisle",
  };
};

const SPEC_NUMBERS = [
  "cols", "rows", "holePitchX", "holePitchY", "holeDiameter", "feedDiameter", "width", "feedInset", "patternOffset", "endMargin",
  "fullRows", "loopDiameter", "loopOutset", "loopRowA", "loopRowB", "indentDepth", "indentLength", "indentTaper", "cornerRadius", "rowOffset",
];

/** The card spec in mm used for laser output: known keys only, numbers between 0 and 10,000. */
export const cleanSpec = (v: unknown): Record<string, unknown> | null => {
  if (v === undefined || v === null) return {};
  if (!isObject(v)) return null;
  const out: Record<string, unknown> = {};
  if (isText(v.name, 80)) out.name = v.name;
  for (const k of SPEC_NUMBERS) {
    const n = v[k];
    if (isNum(n) && n >= 0 && n <= 10_000) out[k] = n;
  }
  out.grid = v.grid === true;
  return out;
};

const parseJson = (text: unknown): unknown => {
  if (typeof text !== "string" || !text) return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

/**
 * Turns a stored library document into what the editor loads, or null when it is missing or its card
 * cannot be read. Damaged extras do not lose the card: layers that are not well formed are dropped,
 * and bad repeat or preview settings fall back to the defaults.
 */
export const parseStoredPattern = (id: string, doc: unknown): PatternDoc | null => {
  if (!isObject(doc)) return null;
  const rows = doc.rows === undefined || doc.rows === null ? 60 : doc.rows;
  if (!isRows(rows) || !isRaster(doc.raster, rows)) return null;
  const layers = parseJson(doc.layers);
  return {
    id,
    title: cleanTitle(doc.title) ?? "Untitled pattern",
    rows,
    raster: doc.raster,
    layers: Array.isArray(layers) ? keepLayers(layers) : [],
    tiling: parseTiling(doc.tiling) ?? undefined,
    knit: cleanKnit(parseJson(doc.knit)) ?? {},
  };
};
