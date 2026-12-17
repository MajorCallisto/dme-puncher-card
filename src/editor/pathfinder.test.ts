import {
  MODES, MAX_DEPTH, combineGrids, cloneNode, depth, expandBlocker, expandCompound, findNode, geometry, isCompound, isMode, leafRing,
  leaves, makeCompound, normaliseSelection, releaseCompound, shiftNode, type Compound, type Mode, type Node,
} from "./pathfinder";
import { pointInPoly } from "./multiselect";
import { holeCircles } from "./laser";
import { composeGrid, flattenPath, applyTf } from "./vector";
import { isLayer, parseLayers } from "../lib/pattern";

/* A stand-in for the engine's canvas rasteriser, for filled shapes: a cell is covered when its centre is inside the shape.
   Card space has x in stitches and y in rows, so cell (c, r) has its centre at (c + 0.5, r + 0.5). */
const COLS = 24, ROWS = 36, SIZE = COLS * ROWS;
const cellsOfRing = (ring: [number, number][]) => {
  const poly = ring.map(([x, y]) => ({ x, y })), g = new Uint8Array(SIZE);
  for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) if (pointInPoly({ x: c + 0.5, y: r + 0.5 }, poly)) g[r * COLS + c] = 1;
  return g;
};
const leafCells = (l: Node) => cellsOfRing(leafRing(l)!);
/** The engine's compound evaluation (nodeCells), with the stand-in rasteriser. */
const nodeCells = (n: Node): Uint8Array =>
  isCompound(n) ? combineGrids(n.mode, n.children.filter((k) => k.visible).map(nodeCells), SIZE) : leafCells(n);
const cellList = (g: ArrayLike<number>) => {
  const out: string[] = [];
  for (let i = 0; i < g.length; i++) if (g[i]) out.push(`${i % COLS},${Math.floor(i / COLS)}`);
  return out;
};
const count = (g: ArrayLike<number>) => Array.from(g).reduce((a, b) => a + b, 0);

let n = 0;
const uid = () => `T${n++}`;
const T = (x: number, y: number, extra: Partial<{ scaleX: number; scaleY: number; rotation: number }> = {}) => ({ x, y, scaleX: 1, scaleY: 1, rotation: 0, ...extra });
const base = (name: string) => ({ id: uid(), name, visible: true, fill: true, stroke: false, strokeWidth: 1 });
const rect = (x: number, y: number, w: number, h: number, name = "Rectangle"): Node => ({ ...base(name), kind: "rect", w, h, transform: T(x, y) });
const ellipse = (cx: number, cy: number, rx: number, ry: number): Node => ({ ...base("Ellipse"), kind: "ellipse", rx, ry, transform: T(cx, cy) });
const compound = (mode: Mode, children: Node[], extra: Partial<Compound> = {}): Compound => ({ id: uid(), name: "Compound shape", kind: "compound", visible: true, mode, children, ...extra });

/* Two 4 × 4 squares overlapping by 2 × 2: A (back) covers stitches 1–4 and rows 1–4, B (front) stitches 3–6 and rows 3–6. */
const A = () => rect(0, 0, 4, 4, "A");
const B = () => rect(2, 2, 4, 4, "B");

describe("combineGrids", () => {
  const a = [1, 1, 0, 0, 1], b = [0, 1, 1, 0, 1], c = [0, 0, 1, 0, 1];
  it.each<[Mode, number[]]>([
    ["unite", [1, 1, 1, 0, 1]],
    ["intersect", [0, 0, 1 & 0, 0, 1]],
    ["exclude", [1, 0, 0, 0, 1]],
    ["minusFront", [1, 0, 0, 0, 0]],
    ["minusBack", [0, 0, 0, 0, 0]],
  ])("%s combines three grids bottom to top", (mode, want) => {
    expect(Array.from(combineGrids(mode, [a, b, c], 5))).toEqual(want);
  });

  it("minus back keeps what only the front shape covers", () => {
    expect(Array.from(combineGrids("minusBack", [a, b], 5))).toEqual([0, 0, 1, 0, 0]);
  });

  it("gives nothing for no grids, and one grid unchanged for every mode", () => {
    expect(Array.from(combineGrids("unite", [], 3))).toEqual([0, 0, 0]);
    for (const m of MODES) expect(Array.from(combineGrids(m, [a], 5))).toEqual(a);
  });
});

describe("pathfinder modes on real shapes, through composeGrid", () => {
  const raster = new Uint8Array(SIZE);
  const holes = (mode: Mode) => composeGrid(raster, [{ grid: nodeCells(compound(mode, [A(), B()])), inverted: false }]);

  it("the two squares alone punch 16 holes each", () => {
    expect(count(leafCells(A()))).toBe(16);
    expect(count(leafCells(B()))).toBe(16);
  });

  it("Unite punches everything either covers", () => {
    expect(count(holes("unite"))).toBe(28);
  });

  it("Minus front punches the back square less the overlap", () => {
    const g = holes("minusFront");
    expect(count(g)).toBe(12);
    expect(cellList(g)).toContain("0,0");
    expect(cellList(g)).not.toContain("2,2");
    expect(cellList(g)).not.toContain("5,5");
  });

  it("Intersect punches only the overlap", () => {
    expect(cellList(holes("intersect"))).toEqual(["2,2", "3,2", "2,3", "3,3"]);
  });

  it("Exclude punches both squares but not the overlap", () => {
    const g = holes("exclude");
    expect(count(g)).toBe(24);
    expect(cellList(g)).not.toContain("3,3");
  });

  it("Minus back punches the front square less the overlap", () => {
    const g = holes("minusBack");
    expect(count(g)).toBe(12);
    expect(cellList(g)).toContain("5,5");
    expect(cellList(g)).not.toContain("0,0");
  });

  it("an ellipse intersected with a rectangle keeps the half of the circle inside the band", () => {
    const circle = ellipse(12, 10, 4, 4), band = rect(0, 10, 24, 6);
    const g = nodeCells(compound("intersect", [circle, band]));
    const top = cellList(leafCells(circle)).filter((k) => Number(k.split(",")[1]) >= 10);
    expect(cellList(g)).toEqual(top);
    expect(count(g)).toBeGreaterThan(0);
  });

  it("leaves hidden shapes out", () => {
    const b = B();
    b.visible = false;
    expect(count(nodeCells(compound("intersect", [A(), b])))).toBe(16);
  });

  it("an inverted compound clears holes from the card below it, and only where its result is", () => {
    const full = new Uint8Array(SIZE).fill(1);
    const g = composeGrid(full, [{ grid: nodeCells(compound("intersect", [A(), B()])), inverted: true }]);
    expect(count(g)).toBe(SIZE - 4);
    expect(g[2 * COLS + 2]).toBe(0);
    expect(g[0]).toBe(1); // inside A only: the intersection does not reach it
  });

  it("nested compounds combine inside out", () => {
    const inner = compound("unite", [A(), B()]);
    const g = nodeCells(compound("minusFront", [inner, rect(0, 0, 6, 1)]));
    expect(count(g)).toBe(28 - 4); // the bottom row of A (stitches 1–4) is cut away
  });
});

describe("compound structure", () => {
  const stack = () => {
    const layers: Node[] = [A(), B(), rect(10, 10, 2, 2, "C")];
    return { layers, ids: layers.map((l) => l.id) };
  };

  it("makeCompound puts the selection, in stack order, where the topmost of it was", () => {
    const { layers, ids } = stack();
    const res = makeCompound(layers, [ids[1], ids[0]], "unite", "K1");
    expect(res.ok).toBe(true);
    expect(layers.map((l) => l.id)).toEqual(["K1", ids[2]]);
    const k = layers[0] as Compound;
    expect(k.children.map((c) => c.id)).toEqual([ids[0], ids[1]]);
    expect(k.mode).toBe("unite");
  });

  it("keeps a compound above layers that were between the selected ones", () => {
    const { layers, ids } = stack();
    makeCompound(layers, [ids[0], ids[2]], "exclude", "K2");
    expect(layers.map((l) => l.id)).toEqual([ids[1], "K2"]);
  });

  it("refuses fewer than two shapes, and shapes at different levels", () => {
    const { layers, ids } = stack();
    expect(makeCompound(layers, [ids[0]], "unite", "K")).toEqual({ ok: false, error: "Select two or more shapes" });
    makeCompound(layers, [ids[0], ids[1]], "unite", "K3");
    expect(makeCompound(layers, [ids[0], ids[2]], "unite", "K4")).toEqual({ ok: false, error: "Select shapes at the same level" });
  });

  it("moves invert from the shapes to the compound: inverted when every shape was", () => {
    const { layers, ids } = stack();
    layers[0].inverted = true;
    layers[1].inverted = true;
    const res = makeCompound(layers, ids.slice(0, 2), "unite", "K5");
    expect(res.ok && res.compound.inverted).toBe(true);
    expect(leaves(layers).some((l) => l.inverted)).toBe(false);
    const { layers: l2, ids: i2 } = stack();
    l2[0].inverted = true;
    const mixed = makeCompound(l2, i2.slice(0, 2), "unite", "K6");
    expect(mixed.ok && mixed.compound.inverted).toBeUndefined();
  });

  it("limits nesting", () => {
    let layers: Node[] = [A(), B()];
    for (let i = 0; i < MAX_DEPTH; i++) {
      layers.push(rect(0, 0, 1, 1));
      const res = makeCompound(layers, layers.map((l) => l.id), "unite", `D${i}`);
      expect(res.ok).toBe(true);
      layers = [...layers];
    }
    expect(depth(layers[0])).toBe(MAX_DEPTH);
    layers.push(rect(0, 0, 1, 1));
    expect(makeCompound(layers, layers.map((l) => l.id), "unite", "Dx").ok).toBe(false);
  });

  it("releaseCompound puts the shapes back where the compound was, carrying its invert", () => {
    const { layers, ids } = stack();
    makeCompound(layers, ids.slice(0, 2), "unite", "K7");
    (layers[0] as Compound).inverted = true;
    const kids = releaseCompound(layers, "K7")!;
    expect(layers.map((l) => l.id)).toEqual(ids);
    expect(kids.every((k) => k.inverted)).toBe(true);
    expect(releaseCompound(layers, ids[0])).toBeNull();
  });

  it("findNode and normaliseSelection see inside compounds, and drop shapes whose compound is selected", () => {
    const { layers, ids } = stack();
    makeCompound(layers, ids.slice(0, 2), "unite", "K8");
    expect(findNode(layers, ids[1])?.parent?.id).toBe("K8");
    expect(findNode(layers, "nope")).toBeNull();
    expect(normaliseSelection(layers, [ids[2], ids[0], "K8", "gone"])).toEqual(["K8", ids[2]]);
    expect(normaliseSelection(layers, [ids[2], ids[1], ids[0]])).toEqual([ids[0], ids[1], ids[2]]);
  });

  it("cloneNode gives every layer inside a fresh id; shiftNode moves every shape inside", () => {
    const k = compound("unite", [A(), B()]);
    const c = cloneNode(k, uid) as Compound;
    expect(c.id).not.toBe(k.id);
    expect(c.children.map((x) => x.id)).not.toEqual(k.children.map((x) => x.id));
    shiftNode(c, 1, -2);
    expect(c.children.map((x) => [x.transform!.x, x.transform!.y])).toEqual([[1, -2], [3, 0]]);
    expect(k.children[0].transform!.x).toBe(0); // the original is untouched
  });

  it("isMode knows the five modes", () => {
    for (const m of MODES) expect(isMode(m)).toBe(true);
    expect(isMode("divide")).toBe(false);
  });
});

describe("Expand", () => {
  const expanded = (k: Compound) => expandCompound(k, uid)!;

  it.each<Mode>(["unite", "minusFront", "intersect", "exclude", "minusBack"])("%s: the expanded paths punch the same holes as the live compound", (mode) => {
    const k = compound(mode, [A(), B()]);
    const out = expanded(k);
    expect(cellList(nodeCells(out))).toEqual(cellList(nodeCells(k)));
  });

  it("one piece becomes one closed path, placed at its top-left corner", () => {
    const out = expanded(compound("unite", [A(), B()]));
    expect(out.kind).toBe("path");
    expect(out.closed).toBe(true);
    expect(out.transform).toEqual(T(0, 0));
    expect((out.points as unknown[]).length).toBe(8);
    expect(isLayer(out)).toBe(true);
  });

  it("a shape with a hole becomes a compound of paths in Exclude mode", () => {
    const k = compound("minusFront", [rect(0, 0, 8, 8), rect(2, 2, 4, 4)]);
    const out = expanded(k) as Compound;
    expect(out.kind).toBe("compound");
    expect(out.mode).toBe("exclude");
    expect(out.children).toHaveLength(2);
    expect(count(nodeCells(out))).toBe(64 - 16);
    expect(parseLayers([out])).not.toBeNull();
  });

  it("follows curves: an ellipse minus a square matches the live holes", () => {
    const k = compound("minusFront", [ellipse(12, 12, 6, 5), rect(12, 12, 8, 8)]);
    expect(cellList(nodeCells(expanded(k)))).toEqual(cellList(nodeCells(k)));
  });

  it("keeps the compound's name, invert and visibility", () => {
    const out = expanded(compound("unite", [A(), B()], { name: "Motif", inverted: true }));
    expect(out.name).toBe("Motif");
    expect(out.inverted).toBe(true);
  });

  it("gives null when nothing is left", () => {
    expect(expandCompound(compound("intersect", [rect(0, 0, 2, 2), rect(10, 10, 2, 2)]), uid)).toBeNull();
  });

  it("says why type, open paths and outlined shapes cannot be expanded", () => {
    const text: Node = { ...base("Type"), kind: "text", text: "K", size: 7, font: "Inter", transform: T(0, 0) };
    expect(expandBlocker(compound("unite", [A(), text]))).toMatch(/Type/);
    const open: Node = { ...base("Line"), kind: "path", points: [{ x: 0, y: 0 }, { x: 4, y: 4 }], closed: false, transform: T(0, 0) };
    expect(expandBlocker(compound("unite", [A(), open]))).toMatch(/Open paths/);
    const outlined = { ...A(), stroke: true };
    expect(expandBlocker(compound("unite", [outlined, B()]))).toMatch(/outline/);
    expect(expandBlocker(compound("unite", [A(), B()]))).toBeNull();
  });

  it("works on rotated and scaled shapes", () => {
    const r = rect(6, 6, 6, 6);
    r.transform = T(12, 8, { rotation: 45, scaleX: 1.5 });
    const k = compound("unite", [r, ellipse(10, 20, 3, 6)]);
    expect(cellList(nodeCells(expanded(k)))).toEqual(cellList(nodeCells(k)));
  });

  it("geometry of a single shape is its outline", () => {
    const g = geometry(A());
    expect(g).toHaveLength(1);
    const ring = g[0][0].map(([x, y]) => applyTf(T(0, 0), { x, y }));
    expect(flattenPath(ring, true).length).toBeGreaterThanOrEqual(4);
  });
});

describe("laser output for a combined shape", () => {
  it("cuts one hole per cell of the compound's result, at the hole positions", () => {
    const k = compound("intersect", [A(), B()]);
    const grid = composeGrid(new Uint8Array(SIZE), [{ grid: nodeCells(k), inverted: false }]);
    const circles = holeCircles(grid, COLS, ROWS, (c, row) => [10 + c * 4.5, 200 - row * 5], 1.7);
    expect(circles).toEqual([
      '<circle cx="19" cy="190" r="1.7"/>', '<circle cx="23.5" cy="190" r="1.7"/>',
      '<circle cx="19" cy="185" r="1.7"/>', '<circle cx="23.5" cy="185" r="1.7"/>',
    ]);
  });

  it("an inverted compound removes those holes from the cut", () => {
    const k = compound("intersect", [A(), B()], { inverted: true });
    const full = new Uint8Array(SIZE).fill(1);
    const grid = composeGrid(full, [{ grid: nodeCells(k), inverted: true }]);
    const circles = holeCircles(grid, COLS, ROWS, (c, row) => [c, row], 1);
    expect(circles).toHaveLength(SIZE - 4);
    expect(circles).not.toContain('<circle cx="2" cy="2" r="1"/>');
  });
});
