import {
  KAPPA, applyTf, clonePoints, composeGrid, flattenPath, isSmooth, layerRuns, makeCorner, makeSmooth, moveAnchor, moveHandle,
  pathD, pointAt, removeAnchors, segments, shapeAnchors, untf, type Anchor,
} from "./vector";

const close = (a: number, b: number, eps = 1e-9) => Math.abs(a - b) < eps;

describe("segments", () => {
  it("joins plain points with straight segments, and closes back to the start", () => {
    const pts = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }];
    expect(segments(pts, false).map((s) => s.curve)).toEqual([false, false]);
    expect(segments(pts, true)).toHaveLength(3);
    expect(segments(pts, true)[2].b).toBe(pts[0]);
  });

  it("is a curve when either end has a handle on that side", () => {
    const pts: Anchor[] = [{ x: 0, y: 0, out: { x: 0, y: 1 } }, { x: 2, y: 0 }, { x: 4, y: 0, in: { x: 4, y: 1 } }];
    const s = segments(pts, false);
    expect(s[0].curve).toBe(true);
    expect(s[0].c1).toEqual({ x: 0, y: 1 });
    expect(s[0].c2).toBe(pts[1]); // no in handle: the anchor itself
    expect(s[1].curve).toBe(true);
  });

  it("has nothing to draw for fewer than two points", () => {
    expect(segments([], true)).toEqual([]);
    expect(segments([{ x: 1, y: 1 }], true)).toEqual([]);
  });
});

describe("flattenPath", () => {
  it("returns straight paths unchanged", () => {
    const pts = [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 2 }];
    expect(flattenPath(pts, false)).toEqual(pts);
    expect(flattenPath(pts, true)).toEqual(pts); // the closing point is not repeated
  });

  it("follows a curve to within the tolerance", () => {
    const { points } = shapeAnchors({ kind: "ellipse", rx: 10, ry: 10 })!;
    const poly = flattenPath(points, true, 0.01);
    expect(poly.length).toBeGreaterThan(16);
    // every point is on (a four-segment approximation of) the circle; that approximation is within 0.03% of the radius
    for (const p of poly) expect(Math.abs(Math.hypot(p.x, p.y) - 10)).toBeLessThan(0.01 + 10 * 3e-4);
    // and every chord stays close to the curve: check the midpoint of each chord against the circle
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i], b = poly[(i + 1) % poly.length];
      expect(10 - Math.hypot((a.x + b.x) / 2, (a.y + b.y) / 2)).toBeLessThan(0.02);
    }
  });

  it("uses more points for a tighter tolerance, and only as many as the curve needs", () => {
    const pts: Anchor[] = [{ x: 0, y: 0, out: { x: 0, y: 5 } }, { x: 10, y: 0, in: { x: 10, y: 5 } }];
    const coarse = flattenPath(pts, false, 0.5), fine = flattenPath(pts, false, 0.005);
    expect(fine.length).toBeGreaterThan(coarse.length);
    expect(fine.length).toBeLessThan(200);
    expect(fine[fine.length - 1]).toEqual({ x: 10, y: 0 });
  });

  it("catches a curve whose handles overshoot along the chord", () => {
    // control points on the chord's line but beyond its ends: the curve leaves the chord, so it must be split
    const pts: Anchor[] = [{ x: 0, y: 0, out: { x: 8, y: 0 } }, { x: 2, y: 0, in: { x: -6, y: 0 } }];
    expect(flattenPath(pts, false, 0.01).length).toBeGreaterThan(2);
  });
});

describe("pointAt", () => {
  it("gives the ends at 0 and 1", () => {
    const s = segments([{ x: 0, y: 0, out: { x: 1, y: 2 } }, { x: 4, y: 0, in: { x: 3, y: 2 } }], false)[0];
    expect(pointAt(s, 0)).toEqual({ x: 0, y: 0 });
    expect(pointAt(s, 1)).toEqual({ x: 4, y: 0 });
    expect(pointAt(s, 0.5)).toEqual({ x: 2, y: 1.5 });
  });
});

describe("pathD", () => {
  it("writes C for curves, L for straight segments and Z for closed paths", () => {
    const pts: Anchor[] = [{ x: 0, y: 0, out: { x: 0, y: 1 } }, { x: 2, y: 0, in: { x: 2, y: 1 } }, { x: 2, y: -2 }];
    expect(pathD(pts, true)).toBe("M0,0 C0,1 2,1 2,0 L2,-2 L0,0 Z");
    expect(pathD(pts, false)).toBe("M0,0 C0,1 2,1 2,0 L2,-2");
  });

  it("maps every point, handles included", () => {
    const pts: Anchor[] = [{ x: 0, y: 0, out: { x: 1, y: 1 } }, { x: 2, y: 0 }];
    expect(pathD(pts, false, (p) => ({ x: p.x + 10, y: p.y * 2 }))).toBe("M10,0 C11,2 12,0 12,0");
  });

  it("is empty for no points and rounds long decimals", () => {
    expect(pathD([], false)).toBe("");
    expect(pathD([{ x: 1 / 3, y: 0 }, { x: 1, y: 2 / 3 }], false)).toBe("M0.3333,0 L1,0.6667");
  });
});

describe("applyTf and untf", () => {
  const t = { x: 5, y: -2, scaleX: 2, scaleY: -0.5, rotation: 30 };

  it("untf undoes applyTf", () => {
    for (const p of [{ x: 0, y: 0 }, { x: 3, y: 4 }, { x: -1.5, y: 7.25 }]) {
      const q = untf(t, applyTf(t, p));
      expect(close(q.x, p.x)).toBe(true);
      expect(close(q.y, p.y)).toBe(true);
    }
  });

  it("scales, then rotates, then moves", () => {
    const q = applyTf({ x: 1, y: 1, scaleX: 2, scaleY: 1, rotation: 90 }, { x: 1, y: 0 });
    expect(close(q.x, 1)).toBe(true);
    expect(close(q.y, 3)).toBe(true);
  });

  it("survives a zero scale without dividing by zero", () => {
    const q = untf({ x: 0, y: 0, scaleX: 0, scaleY: 1, rotation: 0 }, { x: 1, y: 1 });
    expect(Number.isFinite(q.x)).toBe(true);
  });
});

describe("anchor edits", () => {
  const smooth: Anchor = { x: 1, y: 1, in: { x: 0, y: 1 }, out: { x: 3, y: 1 } };

  it("moves an anchor with its handles", () => {
    expect(moveAnchor(smooth, 1, -1)).toEqual({ x: 2, y: 0, in: { x: 1, y: 0 }, out: { x: 4, y: 0 } });
    expect(moveAnchor({ x: 0, y: 0 }, 1, 1)).toEqual({ x: 1, y: 1 });
  });

  it("knows smooth anchors from corners", () => {
    expect(isSmooth(smooth)).toBe(true);
    expect(isSmooth({ x: 1, y: 1, in: { x: 0, y: 1 }, out: { x: 1, y: 3 } })).toBe(false); // a right angle
    expect(isSmooth({ x: 1, y: 1, out: { x: 3, y: 1 } })).toBe(false); // one handle
    expect(isSmooth({ x: 1, y: 1 })).toBe(false);
    expect(isSmooth({ x: 1, y: 1, in: { x: 1, y: 1 }, out: { x: 3, y: 1 } })).toBe(false); // a handle on the anchor
  });

  it("makeCorner drops the handles", () => {
    expect(makeCorner(smooth)).toEqual({ x: 1, y: 1 });
  });

  it("makeSmooth pulls out symmetric handles, the out handle under the pointer", () => {
    expect(makeSmooth({ x: 1, y: 1 }, { x: 2, y: 3 })).toEqual({ x: 1, y: 1, in: { x: 0, y: -1 }, out: { x: 2, y: 3 } });
    expect(makeSmooth({ x: 1, y: 1 }, { x: 1, y: 1 })).toEqual({ x: 1, y: 1 });
  });

  it("a linked handle drag turns the other handle, keeping its length", () => {
    const q = moveHandle(smooth, "out", { x: 1, y: 4 }, true);
    expect(q.out).toEqual({ x: 1, y: 4 });
    expect(close(q.in!.x, 1)).toBe(true);
    expect(close(q.in!.y, 0)).toBe(true); // length 1, pointing down
    expect(isSmooth(q)).toBe(true);
  });

  it("an unlinked (Alt) drag moves one handle only and leaves a corner", () => {
    const q = moveHandle(smooth, "in", { x: 1, y: 3 }, false);
    expect(q.in).toEqual({ x: 1, y: 3 });
    expect(q.out).toEqual({ x: 3, y: 1 });
    expect(isSmooth(q)).toBe(false);
  });

  it("does not change the anchor it was given", () => {
    const before = JSON.stringify(smooth);
    moveHandle(smooth, "out", { x: 9, y: 9 }, true);
    moveAnchor(smooth, 5, 5);
    expect(JSON.stringify(smooth)).toBe(before);
  });

  it("removes anchors but keeps at least two", () => {
    const pts = [{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 0 }, { x: 3, y: 0 }];
    expect(removeAnchors(pts, [1, 2])).toEqual([{ x: 0, y: 0 }, { x: 3, y: 0 }]);
    expect(removeAnchors(pts, [0, 1, 2])).toBeNull();
  });

  it("clonePoints shares nothing", () => {
    const pts: Anchor[] = [smooth];
    const c = clonePoints(pts);
    c[0].in!.x = 99;
    expect(smooth.in!.x).toBe(0);
  });
});

describe("shapeAnchors (Convert to path)", () => {
  it("turns a rectangle into its four corners", () => {
    expect(shapeAnchors({ kind: "rect", w: 4, h: 2 })).toEqual({
      points: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 2 }, { x: 0, y: 2 }], closed: true,
    });
  });

  it("turns an ellipse into four smooth anchors with KAPPA handles", () => {
    const { points, closed } = shapeAnchors({ kind: "ellipse", rx: 4, ry: 2 })!;
    expect(closed).toBe(true);
    expect(points.map((p) => [p.x, p.y])).toEqual([[4, 0], [0, 2], [-4, 0], [0, -2]]);
    expect(points[0].out).toEqual({ x: 4, y: 2 * KAPPA });
    expect(points[1].in!.x).toBeCloseTo(4 * KAPPA);
    expect(points[1].in!.y).toBeCloseTo(2);
    for (const p of points) expect(isSmooth(p)).toBe(true);
    // the curve passes through the ellipse at 45 degrees, as near as four cubics can
    const mid = pointAt(segments(points, true)[0], 0.5);
    expect(Math.hypot(mid.x / 4, mid.y / 2)).toBeCloseTo(1, 3);
  });

  it("matches the engine's polygon and star corners, first point straight up", () => {
    const hex = shapeAnchors({ kind: "polygon", sides: 6, radius: 2 })!.points;
    expect(hex).toHaveLength(6);
    expect(hex[0].x).toBeCloseTo(0);
    expect(hex[0].y).toBeCloseTo(-2);
    const star = shapeAnchors({ kind: "star", points: 5, outer: 4, inner: 1 })!.points;
    expect(star).toHaveLength(10);
    expect(Math.hypot(star[0].x, star[0].y)).toBeCloseTo(4);
    expect(Math.hypot(star[1].x, star[1].y)).toBeCloseTo(1);
  });

  it("copies a path, and has nothing for type or SVG", () => {
    const pts = [{ x: 0, y: 0 }, { x: 1, y: 1 }];
    const r = shapeAnchors({ kind: "path", points: pts, closed: false })!;
    expect(r).toEqual({ points: pts, closed: false });
    expect(r.points[0]).not.toBe(pts[0]);
    expect(shapeAnchors({ kind: "text" })).toBeNull();
    expect(shapeAnchors({ kind: "svg" })).toBeNull();
  });
});

describe("compositing with inverted layers", () => {
  const grid = (s: string) => Uint8Array.from(s, Number);

  it("groups visible layers into runs of the same mode, bottom to top", () => {
    const runs = layerRuns([
      { id: "a", visible: true }, { id: "b", visible: true }, { id: "c", visible: true, inverted: true },
      { id: "h", visible: false, inverted: false }, { id: "d", visible: true, inverted: true }, { id: "e", visible: true },
    ]);
    expect(runs.map((r) => [r.inverted, r.layers.map((l) => l.id).join("")])).toEqual([[false, "ab"], [true, "cd"], [false, "e"]]);
  });

  it("a normal layer adds to the raster", () => {
    expect(composeGrid(grid("1100"), [{ grid: grid("0110"), inverted: false }])).toEqual(grid("1110"));
  });

  it("an inverted layer clears holes from the raster and from layers below it", () => {
    expect(composeGrid(grid("1100"), [{ grid: grid("0011"), inverted: false }, { grid: grid("0110"), inverted: true }])).toEqual(grid("1001"));
  });

  it("a layer above an inverted one punches again", () => {
    expect(composeGrid(grid("1111"), [{ grid: grid("1111"), inverted: true }, { grid: grid("0100"), inverted: false }])).toEqual(grid("0100"));
  });

  it("does not change the raster it was given", () => {
    const r = grid("1111");
    composeGrid(r, [{ grid: grid("1111"), inverted: true }]);
    expect(r).toEqual(grid("1111"));
  });
});
