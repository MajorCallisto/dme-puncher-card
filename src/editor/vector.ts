/**
 * Pure geometry for vector layers, used by the engine: path segments with cubic Bézier handles, flattening for hit tests
 * and bounds, SVG path data, the layer transform and its inverse, anchor point edits, turning shapes into paths, and the
 * way layers are composited into holes (inverted layers clear holes instead of punching them).
 *
 * Path points are anchors in the layer's own space. An anchor may carry an `in` handle (the control point of the segment
 * arriving at it) and an `out` handle (the control point of the segment leaving it), also in layer space. Old patterns
 * have plain {x, y} points: no handles, so every segment stays straight.
 */

export type Pt = { x: number; y: number };
export type Anchor = Pt & { in?: Pt; out?: Pt };
export type Transform = { x: number; y: number; scaleX: number; scaleY: number; rotation: number };
export type Segment = { a: Pt; c1: Pt; c2: Pt; b: Pt; curve: boolean };

/** The handle length, as a fraction of the radius, that makes four cubic segments the closest fit to a circle. */
export const KAPPA = (4 / 3) * (Math.SQRT2 - 1);

/** The shapes "Convert to path" accepts. Type and uploaded SVG layers have no anchors of their own. */
export const CONVERTIBLE = ["rect", "ellipse", "polygon", "star"];

/** Each segment of a path: straight unless either end has a handle on that side. A closed path ends back at its first point. */
export const segments = (pts: Anchor[], closed: boolean): Segment[] => {
  const n = pts.length, out: Segment[] = [];
  if (n < 2) return out;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    out.push({ a, c1: a.out ?? a, c2: b.in ?? b, b, curve: Boolean(a.out || b.in) });
  }
  return out;
};

const lerp = (p: Pt, q: Pt, t: number): Pt => ({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t });
/** Distance from p to the line segment a–b. */
const segDist = (p: Pt, a: Pt, b: Pt) => {
  const dx = b.x - a.x, dy = b.y - a.y, l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2)) : 0;
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
};

/** Splits a cubic segment in half (de Casteljau). */
export const splitSegment = (s: Segment): [Segment, Segment] => {
  const ab = lerp(s.a, s.c1, 0.5), bc = lerp(s.c1, s.c2, 0.5), cd = lerp(s.c2, s.b, 0.5);
  const abc = lerp(ab, bc, 0.5), bcd = lerp(bc, cd, 0.5), m = lerp(abc, bcd, 0.5);
  return [{ a: s.a, c1: ab, c2: abc, b: m, curve: true }, { a: m, c1: bcd, c2: cd, b: s.b, curve: true }];
};

/** A point on a cubic segment, t from 0 to 1. */
export const pointAt = (s: Segment, t: number): Pt => {
  const u = 1 - t;
  return {
    x: u * u * u * s.a.x + 3 * u * u * t * s.c1.x + 3 * u * t * t * s.c2.x + t * t * t * s.b.x,
    y: u * u * u * s.a.y + 3 * u * u * t * s.c1.y + 3 * u * t * t * s.c2.y + t * t * t * s.b.y,
  };
};

/* A segment is flat enough once both control points lie within `tol` of its chord. Splitting halves that distance about
   four times over, so a few levels are enough for anything on a card; the depth cap only guards against bad numbers. */
const flattenSegment = (s: Segment, tol: number, out: Pt[], depth: number) => {
  if (!s.curve || depth >= 12 || Math.max(segDist(s.c1, s.a, s.b), segDist(s.c2, s.a, s.b)) <= tol) {
    out.push({ x: s.b.x, y: s.b.y });
    return;
  }
  const [l, r] = splitSegment(s);
  flattenSegment(l, tol, out, depth + 1);
  flattenSegment(r, tol, out, depth + 1);
};

/**
 * The path as a polygon: anchors joined by straight lines, curves subdivided until they stray no more than `tol` (in layer
 * units: stitches and rows) from the true curve. A closed path does not repeat its first point at the end.
 */
export const flattenPath = (pts: Anchor[], closed: boolean, tol = 0.02): Pt[] => {
  if (!pts.length) return [];
  const out: Pt[] = [{ x: pts[0].x, y: pts[0].y }];
  for (const s of segments(pts, closed)) flattenSegment(s, tol, out, 0);
  if (closed && out.length > 1) out.pop();
  return out;
};

const num = (v: number) => String(+v.toFixed(4));
const xy = (p: Pt) => `${num(p.x)},${num(p.y)}`;
/** SVG path data with real curves (C) where there are handles. `map` places each point (for example the layer transform). */
export const pathD = (pts: Anchor[], closed: boolean, map: (p: Pt) => Pt = (p) => p): string => {
  if (!pts.length) return "";
  let d = "M" + xy(map(pts[0]));
  for (const s of segments(pts, closed)) d += s.curve ? ` C${xy(map(s.c1))} ${xy(map(s.c2))} ${xy(map(s.b))}` : ` L${xy(map(s.b))}`;
  return closed ? d + " Z" : d;
};

/** Layer space to card space: scale, then rotate (degrees), then move. The same as the engine's tf(). */
export const applyTf = (t: Transform, p: Pt): Pt => {
  const r = (t.rotation * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r), x = p.x * t.scaleX, y = p.y * t.scaleY;
  return { x: t.x + x * c - y * s, y: t.y + x * s + y * c };
};
const nonZero = (v: number) => (Math.abs(v) < 1e-9 ? (v < 0 ? -1e-9 : 1e-9) : v);
/** Card space back to layer space: the inverse of applyTf. */
export const untf = (t: Transform, q: Pt): Pt => {
  const r = (t.rotation * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r), dx = q.x - t.x, dy = q.y - t.y;
  return { x: (dx * c + dy * s) / nonZero(t.scaleX), y: (-dx * s + dy * c) / nonZero(t.scaleY) };
};

const copyPt = (p: Pt): Pt => ({ x: p.x, y: p.y });
/** A copy of an anchor (and its handles) that shares nothing with the original. */
export const cloneAnchor = (p: Anchor): Anchor => ({ x: p.x, y: p.y, ...(p.in && { in: copyPt(p.in) }), ...(p.out && { out: copyPt(p.out) }) });
export const clonePoints = (pts: Anchor[]): Anchor[] => pts.map(cloneAnchor);

/** The anchor moved by dx, dy, its handles with it. */
export const moveAnchor = (p: Anchor, dx: number, dy: number): Anchor => ({
  x: p.x + dx, y: p.y + dy,
  ...(p.in && { in: { x: p.in.x + dx, y: p.in.y + dy } }),
  ...(p.out && { out: { x: p.out.x + dx, y: p.out.y + dy } }),
});

/** A smooth anchor has both handles, pointing in opposite directions (within `tolDeg` degrees). */
export const isSmooth = (p: Anchor, tolDeg = 3): boolean => {
  if (!p.in || !p.out) return false;
  const ax = p.in.x - p.x, ay = p.in.y - p.y, bx = p.out.x - p.x, by = p.out.y - p.y, la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
  if (la < 1e-9 || lb < 1e-9) return false;
  const cos = (ax * bx + ay * by) / (la * lb);
  return cos <= -Math.cos((tolDeg * Math.PI) / 180);
};

/** Convert Anchor Point, click: a corner, with no handles. */
export const makeCorner = (p: Anchor): Anchor => ({ x: p.x, y: p.y });

/** Convert Anchor Point, drag: smooth, with the out handle at `to` and the in handle mirrored opposite it. */
export const makeSmooth = (p: Anchor, to: Pt): Anchor => {
  const dx = to.x - p.x, dy = to.y - p.y;
  if (Math.hypot(dx, dy) < 1e-9) return makeCorner(p);
  return { x: p.x, y: p.y, in: { x: p.x - dx, y: p.y - dy }, out: { x: p.x + dx, y: p.y + dy } };
};

/**
 * One handle moved to `to`. When `linked` (a smooth anchor dragged without Alt), the other handle turns to stay opposite,
 * keeping its own length; otherwise it stays put and the anchor becomes a corner with two independent handles.
 */
export const moveHandle = (p: Anchor, which: "in" | "out", to: Pt, linked: boolean): Anchor => {
  const q = cloneAnchor(p), other = which === "in" ? "out" : "in";
  q[which] = copyPt(to);
  const o = q[other];
  if (linked && o) {
    const len = Math.hypot(o.x - p.x, o.y - p.y), dx = to.x - p.x, dy = to.y - p.y, d = Math.hypot(dx, dy);
    if (d > 1e-9) q[other] = { x: p.x - (dx / d) * len, y: p.y - (dy / d) * len };
  }
  return q;
};

/** The path without the anchors at `idx`, or null when fewer than `min` points would be left. */
export const removeAnchors = (pts: Anchor[], idx: number[], min = 2): Anchor[] | null => {
  const keep = pts.filter((_, i) => !idx.includes(i));
  return keep.length >= min ? keep : null;
};

type ShapeLayer = {
  kind: string; w?: number; h?: number; rx?: number; ry?: number; sides?: number; radius?: number;
  points?: number | Anchor[]; outer?: number; inner?: number; closed?: boolean;
};

/** The corners of a regular polygon or star, first one straight up, the same as the engine has always drawn them. */
const ring = (n: number, r: (i: number) => number): Anchor[] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2 - Math.PI / 2;
    return { x: Math.cos(a) * r(i), y: Math.sin(a) * r(i) };
  });

/**
 * A shape's outline as path anchors in its own space, so it can become an editable path that looks the same. An ellipse
 * is four cubic segments with KAPPA handles. Returns null for layers that have no anchors (type, uploaded SVG).
 */
export const shapeAnchors = (l: ShapeLayer): { points: Anchor[]; closed: boolean } | null => {
  switch (l.kind) {
    case "path":
      return { points: clonePoints(Array.isArray(l.points) ? l.points : []), closed: Boolean(l.closed) };
    case "rect": {
      const w = l.w ?? 0, h = l.h ?? 0;
      return { points: [{ x: 0, y: 0 }, { x: w, y: 0 }, { x: w, y: h }, { x: 0, y: h }], closed: true };
    }
    case "ellipse": {
      const rx = l.rx ?? 0, ry = l.ry ?? 0;
      const points = [0, 1, 2, 3].map((i) => {
        const a = (i * Math.PI) / 2, c = Math.round(Math.cos(a)), s = Math.round(Math.sin(a));
        const x = c * rx + 0, y = s * ry + 0, tx = -s * rx * KAPPA, ty = c * ry * KAPPA; // tangent, counter-clockwise
        return { x, y, in: { x: x - tx, y: y - ty }, out: { x: x + tx, y: y + ty } };
      });
      return { points, closed: true };
    }
    case "polygon":
      return { points: ring(Math.max(3, Math.round(l.sides ?? 3)), () => l.radius ?? 0), closed: true };
    case "star": {
      const n = typeof l.points === "number" ? l.points : 5;
      return { points: ring(n * 2, (i) => (i % 2 ? l.inner ?? 0 : l.outer ?? 0)), closed: true };
    }
    default:
      return null;
  }
};

/** Consecutive visible layers that work the same way, bottom to top. Each run is rasterised in one pass. */
export const layerRuns = <T extends { visible: boolean; inverted?: boolean }>(layers: T[]): { inverted: boolean; layers: T[] }[] => {
  const runs: { inverted: boolean; layers: T[] }[] = [];
  for (const l of layers) {
    if (!l.visible) continue;
    const inv = Boolean(l.inverted), last = runs[runs.length - 1];
    if (last && last.inverted === inv) last.layers.push(l);
    else runs.push({ inverted: inv, layers: [l] });
  }
  return runs;
};

/**
 * The card's holes: the hand-painted raster first, then each run of layers in stack order. A normal run punches the cells
 * it covers; an inverted run clears them, whether they came from the raster or from layers below. Layers above an
 * inverted one can punch those cells again.
 */
export const composeGrid = (raster: ArrayLike<number>, passes: { grid: ArrayLike<number>; inverted: boolean }[]): Uint8Array => {
  const out = new Uint8Array(raster.length);
  for (let i = 0; i < out.length; i++) out[i] = raster[i] ? 1 : 0;
  for (const p of passes) {
    const v = p.inverted ? 0 : 1;
    for (let i = 0; i < out.length; i++) if (p.grid[i]) out[i] = v;
  }
  return out;
};
