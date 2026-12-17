/**
 * Pure helpers for the marquee and lasso selections, used by the engine. A selection is a bounding box in cell
 * coordinates (x = stitch, y = display row from the bottom of the pattern area) plus an optional mask over that box:
 * no mask means every cell in the box (the marquee), a mask marks the cells a lasso caught. A box may run past the
 * right or top edge after a move; the cells carry on round the card, which `idx` takes care of by wrapping them onto
 * the grid. Nothing here touches the DOM or the editor's state.
 */

/** Corners of the box (either way round, as the marquee drags them) and, for a lasso, a mask over it (row by row, 1 = selected). */
export type Sel = { x0: number; y0: number; x1: number; y1: number; mask?: Uint8Array | null };
export type Rect = { x: number; y: number; w: number; h: number };
/** Raster index of a cell, wrapping cells that sit past an edge onto the grid. */
export type Idx = (x: number, y: number) => number;
/** Copied cells: the box size, a value per box cell, and the mask for a lasso copy. */
export type Clip = { w: number; h: number; cells: number[]; mask?: Uint8Array | null };
export type Pt = { x: number; y: number };

export const wrap = (i: number, n: number) => ((i % n) + n) % n;

/** The selection's box, whichever way its corners were dragged. */
export const selRect = (s: Sel | null | undefined): Rect | null =>
  s ? { x: Math.min(s.x0, s.x1), y: Math.min(s.y0, s.y1), w: Math.abs(s.x1 - s.x0), h: Math.abs(s.y1 - s.y0) } : null;

/** Whether cell (x, y), in the selection's own unwrapped coordinates, is selected. */
export const selHas = (s: Sel | null | undefined, x: number, y: number) => {
  const r = selRect(s);
  if (!r) return false;
  const lx = x - r.x, ly = y - r.y;
  if (lx < 0 || ly < 0 || lx >= r.w || ly >= r.h) return false;
  return !s!.mask || s!.mask[ly * r.w + lx] === 1;
};

/** Whether a cell on the card is selected, counting the part of a selection that has wrapped round an edge. */
export const selHit = (s: Sel | null | undefined, cx: number, cy: number, cols: number, rows: number) =>
  [-cols, 0, cols].some((ox) => [-rows, 0, rows].some((oy) => selHas(s, cx + ox, cy + oy)));

/** Every selected cell, in the selection's own (unwrapped) coordinates, row by row from the bottom. */
export const selCells = (s: Sel | null | undefined): [number, number][] => {
  const r = selRect(s), out: [number, number][] = [];
  if (!r) return out;
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) if (!s!.mask || s!.mask[y * r.w + x] === 1) out.push([r.x + x, r.y + y]);
  return out;
};

/** The selection moved by (dx, dy), with its corner put back on the card: a whole lap round is the same place. */
export const shiftSel = (s: Sel, dx: number, dy: number, cols: number, rows: number): Sel => {
  const m = { x0: s.x0 + dx, y0: s.y0 + dy, x1: s.x1 + dx, y1: s.y1 + dy };
  const kx = Math.floor(Math.min(m.x0, m.x1) / cols) * cols, ky = Math.floor(Math.min(m.y0, m.y1) / rows) * rows;
  return { x0: m.x0 - kx, y0: m.y0 - ky, x1: m.x1 - kx, y1: m.y1 - ky, mask: s.mask ?? null };
};

/**
 * Lifts the selected holes and puts them down (dx, dy) away, wrapping round the edges. Holes already under the
 * destination stay punched. Changes `raster` in place.
 */
export const moveCells = (raster: Uint8Array, s: Sel, dx: number, dy: number, idx: Idx) => {
  const cells = selCells(s), buf = cells.map(([x, y]) => raster[idx(x, y)]);
  for (const [x, y] of cells) raster[idx(x, y)] = 0;
  cells.forEach(([x, y], i) => { if (buf[i]) raster[idx(x + dx, y + dy)] = 1; });
};

/**
 * Mirrors the selected holes within the selection's box ("h": left to right, "v": top to bottom) and returns the
 * selection mirrored with them. For a marquee this swaps the holes exactly; a lasso's shape flips too.
 */
export const flipCells = (raster: Uint8Array, s: Sel, axis: "h" | "v", idx: Idx): Sel => {
  const r = selRect(s)!, cells = selCells(s), buf = cells.map(([x, y]) => raster[idx(x, y)]);
  const mx = (x: number) => (axis === "h" ? r.x + r.w - 1 - (x - r.x) : x), my = (y: number) => (axis === "v" ? r.y + r.h - 1 - (y - r.y) : y);
  for (const [x, y] of cells) raster[idx(x, y)] = 0;
  cells.forEach(([x, y], i) => { if (buf[i]) raster[idx(mx(x), my(y))] = 1; });
  if (!s.mask) return { ...s, mask: null };
  const mask = new Uint8Array(r.w * r.h);
  for (const [x, y] of cells) mask[(my(y) - r.y) * r.w + (mx(x) - r.x)] = 1;
  return { ...s, mask };
};

/** Whether point p is inside the polygon (even-odd rule). */
export const inPolygon = (p: Pt, poly: Pt[]) => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
};

/**
 * The selection a freehand lasso makes: the cells on the card whose centres fall inside the polygon, boxed tightly.
 * Null when it catches no cell. A lasso that catches a whole box comes back as a plain box (no mask).
 */
export const lassoSel = (points: Pt[], cols: number, rows: number): Sel | null => {
  if (points.length < 3) return null;
  let ax = Infinity, ay = Infinity, bx = -Infinity, by = -Infinity;
  for (const p of points) { ax = Math.min(ax, p.x); ay = Math.min(ay, p.y); bx = Math.max(bx, p.x); by = Math.max(by, p.y); }
  const hits: [number, number][] = [];
  for (let y = Math.max(0, Math.floor(ay)); y <= Math.min(rows - 1, Math.ceil(by)); y++)
    for (let x = Math.max(0, Math.floor(ax)); x <= Math.min(cols - 1, Math.ceil(bx)); x++) if (inPolygon({ x: x + 0.5, y: y + 0.5 }, points)) hits.push([x, y]);
  if (!hits.length) return null;
  const x0 = Math.min(...hits.map((h) => h[0])), y0 = Math.min(...hits.map((h) => h[1]));
  const x1 = Math.max(...hits.map((h) => h[0])) + 1, y1 = Math.max(...hits.map((h) => h[1])) + 1, w = x1 - x0;
  const mask = new Uint8Array(w * (y1 - y0));
  for (const [x, y] of hits) mask[(y - y0) * w + (x - x0)] = 1;
  return { x0, y0, x1, y1, mask: hits.length === mask.length ? null : mask };
};

/** A copy of the selection from `src`: a value for every box cell (unselected cells read 0) and the mask, if any. */
export const copySel = (src: ArrayLike<number>, s: Sel, idx: Idx): Clip => {
  const r = selRect(s)!, cells: number[] = [];
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) cells.push(selHas(s, r.x + x, r.y + y) ? src[idx(r.x + x, r.y + y)] : 0);
  return { w: r.w, h: r.h, cells, mask: s.mask ? new Uint8Array(s.mask) : null };
};

/** Punches the copied holes with their box's corner at (ox, oy), wrapping round the edges, and returns the pasted selection. */
export const pasteClip = (raster: Uint8Array, clip: Clip, ox: number, oy: number, idx: Idx): Sel => {
  for (let y = 0; y < clip.h; y++) for (let x = 0; x < clip.w; x++) if (clip.cells[y * clip.w + x]) raster[idx(ox + x, oy + y)] = 1;
  return { x0: ox, y0: oy, x1: ox + clip.w, y1: oy + clip.h, mask: clip.mask ? new Uint8Array(clip.mask) : null };
};

/**
 * The outline of the selected cells as SVG path data, one closed loop per boundary (holes in the selection included),
 * in the selection's own coordinates. Each loop runs with the selection on its left, and only corners are written.
 */
export const selOutline = (s: Sel | null | undefined) => {
  const r = selRect(s);
  if (!r || !r.w || !r.h) return "";
  const has = (x: number, y: number) => selHas(s, r.x + x, r.y + y);
  const next = new Map<string, [number, number][]>(), key = (x: number, y: number) => x + "," + y;
  const edge = (ax: number, ay: number, bx: number, by: number) => { const k = key(ax, ay); if (!next.has(k)) next.set(k, []); next.get(k)!.push([bx, by]); };
  for (let y = 0; y < r.h; y++) for (let x = 0; x < r.w; x++) {
    if (!has(x, y)) continue;
    if (!has(x, y - 1)) edge(x, y, x + 1, y);
    if (!has(x + 1, y)) edge(x + 1, y, x + 1, y + 1);
    if (!has(x, y + 1)) edge(x + 1, y + 1, x, y + 1);
    if (!has(x - 1, y)) edge(x, y + 1, x, y);
  }
  const loops: string[] = [];
  for (const [k0, list] of next) {
    while (list.length) {
      const [sx, sy] = k0.split(",").map(Number), pts: [number, number][] = [[sx, sy]];
      let [cx, cy] = list.pop()!;
      while (cx !== sx || cy !== sy) { pts.push([cx, cy]); [cx, cy] = next.get(key(cx, cy))!.pop()!; }
      // keep only the corners: a point where the direction does not change is dropped
      const corners = pts.filter((p, i) => {
        const a = pts[(i + pts.length - 1) % pts.length], b = pts[(i + 1) % pts.length];
        return (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]) !== 0;
      });
      loops.push(corners.map((p, i) => (i ? "L" : "M") + (r.x + p[0]) + "," + (r.y + p[1])).join(" ") + "Z");
    }
  }
  return loops.join(" ");
};
