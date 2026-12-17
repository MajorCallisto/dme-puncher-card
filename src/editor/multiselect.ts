/**
 * Pure helpers for selecting several shapes at once: toggling and ranges (the canvas and the layers list), the marquee's
 * hit test, the combined box, group scaling and rotation, and moving a set of layers up or down the stack. The engine owns
 * the state; everything here takes plain values and returns new ones.
 */
import type { Pt, Transform } from "./vector";

export type Box = { x: number; y: number; w: number; h: number };

/** Ctrl or ⌘+click, and Shift+click on the card: the id goes in if it was out, and out if it was in. */
export const toggleId = (ids: readonly string[], id: string): string[] => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);

/**
 * Shift+click in the layers list: every row from the anchor (the row clicked last) to this one, inclusive, in list order.
 * With no anchor, or one that is no longer listed, just this row.
 */
export const rangeIds = (order: readonly string[], anchor: string | null | undefined, id: string): string[] => {
  const b = order.indexOf(id);
  if (b < 0) return [];
  const a = anchor ? order.indexOf(anchor) : -1;
  if (a < 0) return [id];
  const [lo, hi] = a < b ? [a, b] : [b, a];
  return order.slice(lo, hi + 1);
};

/** Ids from `add` joined onto `ids`, each once, keeping the order they were first selected in. */
export const unionIds = (ids: readonly string[], add: readonly string[]): string[] => [...new Set([...ids, ...add])];

/** The box round several boxes; null for none. */
export const unionBoxes = (boxes: readonly Box[]): Box | null => {
  if (!boxes.length) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const b of boxes) { x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
};

/** A box from two corners in any order. */
export const boxFrom = (a: Pt, b: Pt): Box => ({ x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) });

const inBox = (p: Pt, r: Box) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
/** Whether segments p–q and r–s touch (including at an end or overlapping on a line). */
const segsTouch = (p: Pt, q: Pt, r: Pt, s: Pt) => {
  const d1 = cross(r, s, p), d2 = cross(r, s, q), d3 = cross(p, q, r), d4 = cross(p, q, s);
  if (((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))) return true;
  const on = (a: Pt, b: Pt, c: Pt) => Math.min(a.x, b.x) <= c.x && c.x <= Math.max(a.x, b.x) && Math.min(a.y, b.y) <= c.y && c.y <= Math.max(a.y, b.y);
  return (d1 === 0 && on(r, s, p)) || (d2 === 0 && on(r, s, q)) || (d3 === 0 && on(p, q, r)) || (d4 === 0 && on(p, q, s));
};
/** Even-odd point in polygon. */
export const pointInPoly = (p: Pt, poly: readonly Pt[]): boolean => {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
};

/**
 * The marquee's test: whether a shape touches the box. `polys` is the shape's outline in card space; a closed outline also
 * counts when the box sits wholly inside it. Touching is enough, as in Illustrator: the box need not surround the shape.
 */
export const polyTouchesBox = (polys: readonly (readonly Pt[])[], closed: boolean, r: Box): boolean => {
  const corners = [{ x: r.x, y: r.y }, { x: r.x + r.w, y: r.y }, { x: r.x + r.w, y: r.y + r.h }, { x: r.x, y: r.y + r.h }];
  for (const poly of polys) {
    if (!poly.length) continue;
    if (poly.some((p) => inBox(p, r))) return true;
    const n = poly.length, segs = closed ? n : n - 1;
    for (let i = 0; i < segs; i++) {
      const a = poly[i], b = poly[(i + 1) % n];
      for (let k = 0; k < 4; k++) if (segsTouch(a, b, corners[k], corners[(k + 1) % 4])) return true;
    }
    if (closed && n >= 3 && pointInPoly(corners[0], poly)) return true;
  }
  return false;
};

/** Whether a rotation keeps a shape's axes on the card's axes: "same", "swap" (a quarter turn) or null. */
const axisFit = (deg: number): "same" | "swap" | null => {
  const r = ((deg % 180) + 180) % 180;
  if (r < 1e-6 || 180 - r < 1e-6) return "same";
  if (Math.abs(r - 90) < 1e-6) return "swap";
  return null;
};

/** Whether scaling a group by different amounts across and up keeps every shape a true scaled copy (no shear). */
export const canScaleFreely = (ts: readonly Transform[]) => ts.every((t) => axisFit(t.rotation) !== null);

/**
 * One layer's transform after scaling the group by fx, fy about `origin` (card space). A shape turned by a quarter turn
 * scales its own axes the other way round. Shapes at other angles can only be scaled evenly; the caller passes fx === fy.
 */
export const scaleTransform = (t: Transform, origin: Pt, fx: number, fy: number): Transform => {
  const swap = axisFit(t.rotation) === "swap";
  return {
    ...t,
    x: origin.x + (t.x - origin.x) * fx,
    y: origin.y + (t.y - origin.y) * fy,
    scaleX: t.scaleX * (swap ? fy : fx),
    scaleY: t.scaleY * (swap ? fx : fy),
  };
};

/** One layer's transform after turning the group `deg` degrees about `c`: its position goes round, and it turns with it. */
export const rotateTransform = (t: Transform, c: Pt, deg: number): Transform => {
  const r = (deg * Math.PI) / 180, cs = Math.cos(r), sn = Math.sin(r), dx = t.x - c.x, dy = t.y - c.y;
  return { ...t, x: c.x + dx * cs - dy * sn, y: c.y + dx * sn + dy * cs, rotation: t.rotation + deg };
};

/**
 * The list with the selected items moved one step up (dir 1, towards the front) or down (dir -1). Items already at the
 * end stay, and the ones behind them close up without jumping over them, so the selection keeps its own order.
 */
export const reorder = <T extends { id: string }>(list: readonly T[], ids: readonly string[], dir: 1 | -1): T[] => {
  const out = [...list], want = new Set(ids);
  const idx = out.map((_, i) => i).filter((i) => want.has(out[i].id));
  if (dir === 1) idx.reverse();
  let limit = dir === 1 ? out.length - 1 : 0;
  for (const i of idx) {
    const j = i + dir;
    if (i === limit || (dir === 1 ? j > limit : j < limit)) { limit = i - dir; continue; }
    [out[i], out[j]] = [out[j], out[i]];
    limit = j - dir;
  }
  return out;
};

/** The list with the selected items brought to the front (dir 1) or sent to the back (dir -1), in their own order. */
export const toEdge = <T extends { id: string }>(list: readonly T[], ids: readonly string[], dir: 1 | -1): T[] => {
  const want = new Set(ids), sel = list.filter((l) => want.has(l.id)), rest = list.filter((l) => !want.has(l.id));
  return dir === 1 ? [...rest, ...sel] : [...sel, ...rest];
};
