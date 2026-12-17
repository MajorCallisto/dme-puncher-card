/**
 * Pathfinder: compound shapes, Illustrator style. A compound is a layer of kind "compound" that holds other layers (its
 * children, bottom to top like the layer list) and a combine mode. It is live: the children stay editable shapes, and the
 * mode is applied every time the card's holes are worked out. Expand bakes a compound into plain path layers.
 *
 * How a compound becomes holes (see the engine's compoundCells): each child is rasterised the way any layer is (a cell is
 * covered when its centre is), then the children's cells are combined by the mode. Sampling at cell centres commutes with
 * the boolean operations (a centre is inside A ∩ B exactly when it is inside A and inside B), so the holes are exactly
 * those of the true vector result. The compound then takes part in the layer stack as one layer: it punches, or clears
 * when the compound itself is inverted. Children do not carry their own invert setting.
 *
 * Nothing here touches the DOM or the editor's state, so it is all tested in Jest.
 */
import polygonClipping, { type MultiPolygon, type Polygon, type Ring } from "polygon-clipping";
import { applyTf, flattenPath, shapeAnchors, type Anchor, type Transform } from "./vector";

export type Mode = "unite" | "minusFront" | "intersect" | "exclude" | "minusBack";
export const MODES: readonly Mode[] = ["unite", "minusFront", "intersect", "exclude", "minusBack"];
export const MODE_LABELS: Readonly<Record<Mode, string>> = {
  unite: "Unite", minusFront: "Minus front", intersect: "Intersect", exclude: "Exclude", minusBack: "Minus back",
};
/** What each mode does, for tooltips and the screen reader. */
export const MODE_HINTS: Readonly<Record<Mode, string>> = {
  unite: "Punch everywhere any of the shapes covers.",
  minusFront: "Punch the back shape, less everything in front of it.",
  intersect: "Punch only where all the shapes overlap.",
  exclude: "Punch where an odd number of shapes overlap; where two overlap, no hole.",
  minusBack: "Punch the front shape, less everything behind it.",
};
export const isMode = (v: unknown): v is Mode => typeof v === "string" && (MODES as readonly string[]).includes(v);

/** Compounds can hold compounds, to this depth (a compound of plain shapes is depth 1). */
export const MAX_DEPTH = 4;

/** A layer as far as the compound helpers care. Leaves have a transform; compounds have children and a mode. */
export type Node = {
  id: string; name?: string; kind: string; visible: boolean; inverted?: boolean;
  transform?: Transform; children?: Node[]; mode?: Mode; [k: string]: unknown;
};
export type Compound = Node & { kind: "compound"; children: Node[]; mode: Mode };

export const isCompound = (l: Node | null | undefined): l is Compound => Boolean(l) && l!.kind === "compound" && Array.isArray(l!.children);

/** Every plain layer at or under these nodes, bottom to top. */
export const leaves = (nodes: Node[]): Node[] => nodes.flatMap((n) => (isCompound(n) ? leaves(n.children) : [n]));

/** How deep a node nests: 0 for a plain layer, 1 for a compound of plain layers. */
export const depth = (n: Node): number => (isCompound(n) ? 1 + Math.max(0, ...n.children.map(depth)) : 0);

/** Where a layer is: the node, the list holding it, its index there and the compound that list belongs to (null at the top). */
export type Found = { node: Node; list: Node[]; index: number; parent: Compound | null };
export const findNode = (nodes: Node[], id: string | null | undefined, parent: Compound | null = null): Found | null => {
  if (!id) return null;
  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i];
    if (n.id === id) return { node: n, list: nodes, index: i, parent };
    if (isCompound(n)) {
      const f = findNode(n.children, id, n);
      if (f) return f;
    }
  }
  return null;
};

/**
 * A selection made fit for group operations: ids that exist, no duplicates, and nothing inside a compound that is itself
 * selected (moving both would move it twice). Sorted bottom to top in stack order.
 */
export const normaliseSelection = (nodes: Node[], ids: string[]): string[] => {
  const want = new Set(ids), out: string[] = [];
  const walk = (list: Node[]) => {
    for (const n of list) {
      if (want.has(n.id)) out.push(n.id);
      else if (isCompound(n)) walk(n.children);
    }
  };
  walk(nodes);
  return out;
};

/**
 * The 0/1 cell grids of a compound's visible children (bottom to top) combined by its mode. Hidden children are left out;
 * "back" and "front" are the bottom and top of what is left.
 */
export const combineGrids = (mode: Mode, grids: ArrayLike<number>[], size: number): Uint8Array => {
  const out = new Uint8Array(size);
  if (!grids.length) return out;
  const last = grids.length - 1;
  for (let i = 0; i < size; i++) {
    let n = 0;
    for (const g of grids) if (g[i]) n++;
    switch (mode) {
      case "unite": out[i] = n > 0 ? 1 : 0; break;
      case "intersect": out[i] = n === grids.length ? 1 : 0; break;
      case "exclude": out[i] = n % 2; break;
      case "minusFront": out[i] = grids[0][i] && n === 1 ? 1 : 0; break;
      case "minusBack": out[i] = grids[last][i] && n === 1 ? 1 : 0; break;
    }
  }
  return out;
};

/** A copy of a layer (and anything in it) with fresh ids. */
export const cloneNode = (n: Node, uid: () => string): Node => {
  const c = JSON.parse(JSON.stringify(n)) as Node;
  const renew = (x: Node) => {
    x.id = uid();
    if (isCompound(x)) x.children.forEach(renew);
  };
  renew(c);
  return c;
};

/** Moves a layer by dx, dy: a plain layer's own transform, or every layer inside a compound. */
export const shiftNode = (n: Node, dx: number, dy: number) => {
  for (const l of leaves([n])) if (l.transform) { l.transform.x += dx; l.transform.y += dy; }
};

export type CompoundResult = { ok: true; compound: Compound } | { ok: false; error: string };

/**
 * Puts the selected layers into a new compound. They must sit in the same list (all at the top, or all in one compound).
 * The compound goes where the topmost of them was. Children lose their own invert setting: inverting belongs to the
 * compound, which is inverted when every one of them was.
 */
export const makeCompound = (nodes: Node[], ids: string[], mode: Mode, id: string, name = "Compound shape"): CompoundResult => {
  const sel = normaliseSelection(nodes, ids);
  if (sel.length < 2) return { ok: false, error: "Select two or more shapes" };
  const found = sel.map((s) => findNode(nodes, s)!);
  const list = found[0].list;
  if (found.some((f) => f.list !== list)) return { ok: false, error: "Select shapes at the same level" };
  const idx = found.map((f) => f.index).sort((a, b) => a - b);
  const children = idx.map((i) => list[i]);
  const inverted = children.every((c) => c.inverted);
  const compound: Compound = { id, name, kind: "compound", visible: true, mode, children };
  if (inverted) compound.inverted = true;
  const outerDepth = (() => {
    let d = 0;
    for (let f = findNode(nodes, sel[0]); f?.parent; f = findNode(nodes, f.parent.id)) d++;
    return d;
  })();
  if (outerDepth + depth(compound) > MAX_DEPTH) return { ok: false, error: `Compounds nest at most ${MAX_DEPTH} deep` };
  for (const c of children) delete c.inverted;
  for (let k = idx.length - 1; k >= 0; k--) list.splice(idx[k], 1);
  list.splice(idx[idx.length - 1] - (idx.length - 1), 0, compound);
  return { ok: true, compound };
};

/** Release: the compound's children go back into its place in the list. Inverting a compound carries over to each child. */
export const releaseCompound = (nodes: Node[], id: string): Node[] | null => {
  const f = findNode(nodes, id);
  if (!f || !isCompound(f.node)) return null;
  const kids = f.node.children;
  if (f.node.inverted) for (const k of kids) k.inverted = true;
  if (!f.node.visible) for (const k of kids) k.visible = false;
  f.list.splice(f.index, 1, ...kids);
  return kids;
};

/* ---------- Expand: the true vector result, through polygon-clipping ---------- */

/** The shapes Expand can turn into outlines: filled, closed, with no outline stroke (a stroke would widen the holes). */
const OUTLINE_KINDS = ["rect", "ellipse", "polygon", "star", "path"];

/** Why a compound cannot be expanded, or null when it can. */
export const expandBlocker = (n: Node): string | null => {
  for (const l of leaves([n])) {
    if (!l.visible) continue;
    if (!OUTLINE_KINDS.includes(l.kind)) return "Type and SVG layers cannot be expanded; convert or remove them first";
    if (l.kind === "path" && !l.closed) return "Open paths cannot be expanded";
    if (!l.fill || l.stroke) return "Only filled shapes without an outline can be expanded";
  }
  return null;
};

/** A plain shape's outline in card space, as a polygon ring (curves flattened to within `tol` cells). */
export const leafRing = (l: Node, tol = 0.01): Ring | null => {
  const sa = shapeAnchors(l as Parameters<typeof shapeAnchors>[0]);
  if (!sa || !l.transform) return null;
  const pts = flattenPath(sa.points, true, tol);
  if (pts.length < 3) return null;
  const t = l.transform;
  return pts.map((p) => {
    const q = applyTf(t, p);
    return [q.x, q.y] as [number, number];
  });
};

/** The region a layer covers, as a multipolygon in card space; null when it has none Expand can use. */
export const geometry = (n: Node): MultiPolygon => {
  if (!isCompound(n)) {
    const r = leafRing(n);
    // a ring through polygon-clipping's union settles its winding and any self-crossings, as the nonzero fill does
    return r ? polygonClipping.union([r]) : [];
  }
  const parts = n.children.filter((c) => c.visible).map(geometry);
  if (!parts.length) return [];
  const [first, ...rest] = parts;
  const lastPart = parts[parts.length - 1];
  switch (n.mode) {
    case "unite": return polygonClipping.union(first, ...rest);
    case "intersect": return polygonClipping.intersection(first, ...rest);
    case "exclude": return polygonClipping.xor(first, ...rest);
    case "minusFront": return rest.length ? polygonClipping.difference(first, ...rest) : first;
    case "minusBack": return parts.length > 1 ? polygonClipping.difference(lastPart, ...parts.slice(0, -1)) : lastPart;
    default: return [];
  }
};

/** The rings of a multipolygon (outer rings and holes alike), as path anchors relative to `origin`. */
const ringsOf = (mp: MultiPolygon, origin: { x: number; y: number }): Anchor[][] =>
  mp.flatMap((poly: Polygon) => poly.map((ring) => {
    const pts = ring.map(([x, y]) => ({ x: +(x - origin.x).toFixed(4), y: +(y - origin.y).toFixed(4) }));
    const a = pts[0], b = pts[pts.length - 1];
    if (pts.length > 1 && a.x === b.x && a.y === b.y) pts.pop(); // polygon-clipping repeats the first point at the end
    return pts;
  }));

/**
 * Expand: the compound as plain path layers that punch the same holes. One ring gives one closed path. Several rings (pieces
 * apart, or a shape with a hole in it) give a compound of paths in Exclude mode, which is the even-odd rule: a hole ring
 * inside an outer ring clears it. Returns null when the result is empty. `base` supplies the new layers' common fields.
 */
export const expandCompound = (c: Compound, uid: () => string, base: Record<string, unknown> = {}): Node | null => {
  const mp = geometry(c);
  let x0 = Infinity, y0 = Infinity;
  for (const poly of mp) for (const ring of poly) for (const [x, y] of ring) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); }
  if (!Number.isFinite(x0)) return null;
  const origin = { x: +x0.toFixed(4), y: +y0.toFixed(4) };
  const rings = ringsOf(mp, origin).filter((r) => r.length >= 3);
  if (!rings.length) return null;
  const path = (points: Anchor[], name: string): Node => ({
    fill: true, stroke: false, strokeWidth: 1, ...base, id: uid(), name, visible: true, kind: "path", points, closed: true,
    transform: { x: origin.x, y: origin.y, scaleX: 1, scaleY: 1, rotation: 0 },
  });
  const name = c.name ?? "Expanded shape";
  const out: Node = rings.length === 1
    ? path(rings[0], name)
    : { id: uid(), name, kind: "compound", visible: true, mode: "exclude", children: rings.map((r, i) => path(r, `${name} ${i + 1}`)) };
  if (c.inverted) out.inverted = true;
  if (!c.visible) out.visible = false;
  return out;
};
