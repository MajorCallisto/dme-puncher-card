/**
 * Pattern files: the editor's Save and Open. A file is the library's pattern shape (see ./pattern.ts) with a format tag,
 * a version and the card spec, written as JSON. Opening runs entirely in the browser through the same checks the library
 * uses, so a file and a library pattern are one format and nothing unchecked reaches the editor.
 */
import { cleanKnit, cleanSpec, cleanTitle, isRaster, isRows, parseLayers, parseTiling, type PatternDoc, type Tiling } from "./pattern";

export const FILE_FORMAT = "dme-punchcard";
export const FILE_VERSION = 1;
export const FILE_EXT = ".punchcard.json";
/** Far above any real pattern (200 rows, 200 layers); stops a wrong file being read into memory. */
export const MAX_FILE_BYTES = 5_000_000;

export type PatternFile = {
  format: typeof FILE_FORMAT;
  version: number;
  savedAt: string;
  title: string;
  rows: number;
  raster: string;
  layers: unknown[];
  tiling: Tiling;
  knit: Record<string, unknown>;
  spec: Record<string, unknown>;
};
/** What the editor loads from a file: a library pattern plus the card spec it was made for. */
export type OpenedPattern = Required<Pick<PatternDoc, "title" | "rows" | "raster" | "layers" | "tiling" | "knit">> & { spec: Record<string, unknown> };
export type OpenResult = { ok: true; pattern: OpenedPattern } | { ok: false; error: string };

/** The editor's state as a pattern file, pretty-printed. */
export const serialisePattern = (p: Omit<PatternFile, "format" | "version" | "savedAt">, savedAt: Date = new Date()) =>
  JSON.stringify(
    { format: FILE_FORMAT, version: FILE_VERSION, savedAt: savedAt.toISOString(), title: p.title, rows: p.rows, raster: p.raster, layers: p.layers, tiling: p.tiling, knit: p.knit, spec: p.spec } satisfies PatternFile,
    null,
    1,
  );

/** A safe file name from the title: lower case, letters and digits joined by hyphens, "pattern" when nothing is left. */
export const patternFileName = (title: unknown) => {
  const slug = String(title ?? "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/, "");
  return (slug || "pattern") + FILE_EXT;
};

const fail = (error: string): OpenResult => ({ ok: false, error });
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Reads a pattern file. Anything that is not a whole, valid pattern is refused with a short reason, so the editor is
 * only ever handed something it can show. Settings with safe defaults (repeat sides, preview, spec) may be missing.
 */
export const parsePatternFile = (text: unknown): OpenResult => {
  if (typeof text !== "string" || !text.trim()) return fail("That file is empty.");
  if (text.length > MAX_FILE_BYTES) return fail("That file is too large to be a pattern.");
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return fail("That isn’t a pattern file.");
  }
  if (!isObject(doc) || doc.format !== FILE_FORMAT) return fail("That isn’t a pattern file.");
  if (typeof doc.version !== "number" || !Number.isInteger(doc.version) || doc.version < 1) return fail("That pattern file is damaged.");
  if (doc.version > FILE_VERSION) return fail("That file is from a newer version of the editor. Update and try again.");
  const { rows, raster } = doc;
  if (!isRows(rows) || !isRaster(raster, rows)) return fail("That pattern file is damaged.");
  const title = cleanTitle(doc.title), layers = parseLayers(doc.layers), tiling = parseTiling(doc.tiling), knit = cleanKnit(doc.knit), spec = cleanSpec(doc.spec);
  if (title === null || layers === null || tiling === null || knit === null || spec === null) return fail("That pattern file is damaged.");
  return { ok: true, pattern: { title, rows, raster, layers, tiling, knit, spec } };
};
