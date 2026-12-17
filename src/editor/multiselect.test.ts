import {
  boxFrom, canScaleFreely, pointInPoly, polyTouchesBox, rangeIds, reorder, rotateTransform, scaleTransform, toEdge, toggleId, unionBoxes, unionIds,
} from "./multiselect";
import { applyTf, type Transform } from "./vector";
import { leaves, shiftNode, type Node } from "./pathfinder";

const T = (x: number, y: number, extra: Partial<Transform> = {}): Transform => ({ x, y, scaleX: 1, scaleY: 1, rotation: 0, ...extra });
const close = (a: number, b: number) => Math.abs(a - b) < 1e-9;

describe("toggle and range selection", () => {
  it("toggleId adds a shape that is out and takes out one that is in", () => {
    expect(toggleId([], "a")).toEqual(["a"]);
    expect(toggleId(["a", "b"], "c")).toEqual(["a", "b", "c"]);
    expect(toggleId(["a", "b", "c"], "b")).toEqual(["a", "c"]);
  });

  it("rangeIds selects every row between the anchor and the clicked row, either way", () => {
    const order = ["e", "d", "c", "b", "a"];
    expect(rangeIds(order, "d", "b")).toEqual(["d", "c", "b"]);
    expect(rangeIds(order, "b", "d")).toEqual(["d", "c", "b"]);
    expect(rangeIds(order, "c", "c")).toEqual(["c"]);
  });

  it("rangeIds with no anchor, or a missing one, selects the clicked row; a missing row selects nothing", () => {
    expect(rangeIds(["a", "b"], null, "b")).toEqual(["b"]);
    expect(rangeIds(["a", "b"], "gone", "a")).toEqual(["a"]);
    expect(rangeIds(["a", "b"], "a", "gone")).toEqual([]);
  });

  it("unionIds adds without repeating", () => {
    expect(unionIds(["a", "b"], ["b", "c"])).toEqual(["a", "b", "c"]);
  });
});

describe("marquee hit testing", () => {
  const square = [[{ x: 2, y: 2 }, { x: 6, y: 2 }, { x: 6, y: 6 }, { x: 2, y: 6 }]];

  it("counts a box that holds a corner of the shape", () => {
    expect(polyTouchesBox(square, true, boxFrom({ x: 0, y: 0 }, { x: 3, y: 3 }))).toBe(true);
  });

  it("counts a box that only crosses an edge, with no corner inside it", () => {
    expect(polyTouchesBox(square, true, boxFrom({ x: 3, y: 0 }, { x: 4, y: 10 }))).toBe(true);
  });

  it("counts a box wholly inside a closed shape, but not inside an open one", () => {
    const inner = boxFrom({ x: 3, y: 3 }, { x: 4, y: 4 });
    expect(polyTouchesBox(square, true, inner)).toBe(true);
    expect(polyTouchesBox(square, false, inner)).toBe(false);
  });

  it("misses a box beside the shape", () => {
    expect(polyTouchesBox(square, true, boxFrom({ x: 7, y: 0 }, { x: 9, y: 9 }))).toBe(false);
    expect(polyTouchesBox([[]], true, boxFrom({ x: 0, y: 0 }, { x: 9, y: 9 }))).toBe(false);
  });

  it("an open line touched in the middle counts", () => {
    const line = [[{ x: 0, y: 0 }, { x: 10, y: 10 }]];
    expect(polyTouchesBox(line, false, boxFrom({ x: 4, y: 6 }, { x: 6, y: 4 }))).toBe(true);
    expect(polyTouchesBox(line, false, boxFrom({ x: 6, y: 0 }, { x: 9, y: 3 }))).toBe(false);
  });

  it("pointInPoly", () => {
    expect(pointInPoly({ x: 4, y: 4 }, square[0])).toBe(true);
    expect(pointInPoly({ x: 1, y: 4 }, square[0])).toBe(false);
  });
});

describe("the combined box and group transforms", () => {
  it("unionBoxes surrounds every box; none gives null", () => {
    expect(unionBoxes([{ x: 0, y: 1, w: 2, h: 2 }, { x: 5, y: -1, w: 1, h: 1 }])).toEqual({ x: 0, y: -1, w: 6, h: 4 });
    expect(unionBoxes([])).toBeNull();
  });

  it("scaling about the box corner scales positions and sizes alike", () => {
    const t = scaleTransform(T(4, 6), { x: 2, y: 2 }, 2, 3);
    expect(t).toEqual(T(6, 14, { scaleX: 2, scaleY: 3 }));
  });

  it("a shape a quarter turn round takes the other axis's factor", () => {
    const t = scaleTransform(T(2, 2, { rotation: 90 }), { x: 2, y: 2 }, 2, 3);
    expect(t.scaleX).toBe(3);
    expect(t.scaleY).toBe(2);
    // a point of the shape lands where scaling the card would put it
    const p = { x: 1, y: 1 }, before = applyTf(T(2, 2, { rotation: 90 }), p), after = applyTf(t, p);
    expect(close(after.x, 2 + (before.x - 2) * 2)).toBe(true);
    expect(close(after.y, 2 + (before.y - 2) * 3)).toBe(true);
  });

  it("only allows uneven scaling when every shape sits square", () => {
    expect(canScaleFreely([T(0, 0), T(0, 0, { rotation: 180 }), T(0, 0, { rotation: -90 })])).toBe(true);
    expect(canScaleFreely([T(0, 0), T(0, 0, { rotation: 30 })])).toBe(false);
  });

  it("rotating the group turns each shape about the box centre", () => {
    const t = rotateTransform(T(2, 0), { x: 0, y: 0 }, 90);
    expect(close(t.x, 0) && close(t.y, 2)).toBe(true);
    expect(t.rotation).toBe(90);
    const p = { x: 1, y: 0 }, q = applyTf(t, p);
    expect(close(q.x, 0) && close(q.y, 3)).toBe(true);
  });
});

describe("restacking several layers", () => {
  const list = ["a", "b", "c", "d", "e"].map((id) => ({ id }));
  const ids = (l: { id: string }[]) => l.map((x) => x.id).join("");

  it("moves each selected layer one step up, keeping their order", () => {
    expect(ids(reorder(list, ["a", "c"], 1))).toBe("badce");
  });

  it("stops at the top without the ones behind jumping over", () => {
    expect(ids(reorder(list, ["d", "e"], 1))).toBe("abcde");
    expect(ids(reorder(list, ["c", "e"], 1))).toBe("abdce");
  });

  it("moves down the same way", () => {
    expect(ids(reorder(list, ["b", "e"], -1))).toBe("baced");
    expect(ids(reorder(list, ["a", "b"], -1))).toBe("abcde");
  });

  it("toEdge brings to the front or sends to the back", () => {
    expect(ids(toEdge(list, ["b", "d"], 1))).toBe("acebd");
    expect(ids(toEdge(list, ["b", "d"], -1))).toBe("bdace");
  });
});

describe("undoing a group move", () => {
  it("a snapshot taken before the move (as pushHistory does) puts every moved shape back", () => {
    const layers: Node[] = [
      { id: "a", kind: "rect", visible: true, w: 2, h: 2, transform: T(0, 0) },
      { id: "k", kind: "compound", visible: true, mode: "unite", children: [{ id: "b", kind: "rect", visible: true, w: 2, h: 2, transform: T(5, 5) }] },
    ];
    const history = [JSON.parse(JSON.stringify(layers))];
    for (const n of layers) shiftNode(n, 1.5, -2);
    expect(leaves(layers).map((l) => l.transform)).toEqual([T(1.5, -2), T(6.5, 3)]);
    const restored = history.pop();
    expect(leaves(restored).map((l: Node) => l.transform)).toEqual([T(0, 0), T(5, 5)]);
  });
});
