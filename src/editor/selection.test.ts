import { copySel, flipCells, inPolygon, lassoSel, moveCells, pasteClip, selCells, selHas, selHit, selOutline, selRect, shiftSel, wrap, type Sel } from "./selection";

const COLS = 24, ROWS = 40;
const idx = (x: number, y: number) => wrap(y, ROWS) * COLS + wrap(x, COLS);
const grid = (...cells: [number, number][]) => { const g = new Uint8Array(COLS * ROWS); for (const [x, y] of cells) g[idx(x, y)] = 1; return g; };
const holes = (g: Uint8Array) => { const out: [number, number][] = []; for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) if (g[idx(x, y)]) out.push([x, y]); return out; };
/** An L-shaped lasso selection: (2,2), (2,3), (3,2) in a 2 x 2 box. */
const ell = (): Sel => ({ x0: 2, y0: 2, x1: 4, y1: 4, mask: Uint8Array.from([1, 1, 1, 0]) });

describe("selRect and selCells", () => {
  it("boxes a marquee whichever way it was dragged and lists every cell", () => {
    expect(selRect({ x0: 5, y0: 4, x1: 2, y1: 1 })).toEqual({ x: 2, y: 1, w: 3, h: 3 });
    expect(selCells({ x0: 0, y0: 0, x1: 2, y1: 1 })).toEqual([[0, 0], [1, 0]]);
    expect(selRect(null)).toBeNull();
    expect(selCells(null)).toEqual([]);
  });

  it("lists only the masked cells of a lasso", () => {
    expect(selCells(ell())).toEqual([[2, 2], [3, 2], [2, 3]]);
    expect(selHas(ell(), 3, 3)).toBe(false);
    expect(selHas(ell(), 3, 2)).toBe(true);
    expect(selHas(ell(), 4, 2)).toBe(false);
  });
});

describe("selHit", () => {
  it("finds the part of a selection that has wrapped round the right and top edges", () => {
    const s: Sel = { x0: 22, y0: 38, x1: 26, y1: 42 };
    expect(selHit(s, 23, 39, COLS, ROWS)).toBe(true);
    expect(selHit(s, 1, 1, COLS, ROWS)).toBe(true); // wrapped corner
    expect(selHit(s, 2, 1, COLS, ROWS)).toBe(false);
    expect(selHit(s, 10, 10, COLS, ROWS)).toBe(false);
  });
});

describe("shiftSel", () => {
  it("moves the box and keeps its corner on the card", () => {
    expect(shiftSel({ x0: 0, y0: 0, x1: 3, y1: 2 }, -1, -1, COLS, ROWS)).toEqual({ x0: 23, y0: 39, x1: 26, y1: 41, mask: null });
    expect(shiftSel({ x0: 22, y0: 0, x1: 24, y1: 1 }, 3, 0, COLS, ROWS)).toMatchObject({ x0: 1, x1: 3 });
  });

  it("carries the lasso mask along", () => {
    const s = ell(), t = shiftSel(s, 1, 0, COLS, ROWS);
    expect(t.mask).toBe(s.mask);
    expect(selCells(t)).toEqual([[3, 2], [4, 2], [3, 3]]);
  });
});

describe("moveCells", () => {
  it("moves a marquee's holes and leaves the rest alone", () => {
    const g = grid([1, 1], [2, 1], [10, 10]);
    moveCells(g, { x0: 1, y0: 1, x1: 3, y1: 2 }, 2, 3, idx);
    expect(holes(g)).toEqual([[3, 4], [4, 4], [10, 10]]);
  });

  it("wraps holes round the edges", () => {
    const g = grid([23, 39]);
    moveCells(g, { x0: 23, y0: 39, x1: 24, y1: 40 }, 1, 1, idx);
    expect(holes(g)).toEqual([[0, 0]]);
  });

  it("moves only the lasso's cells, not the unselected corner of its box", () => {
    const g = grid([2, 2], [3, 3]);
    moveCells(g, ell(), 5, 0, idx);
    expect(holes(g)).toEqual([[7, 2], [3, 3]]);
  });

  it("does not punch out holes already under the destination", () => {
    const g = grid([0, 0], [1, 0]);
    moveCells(g, { x0: 0, y0: 0, x1: 1, y1: 1 }, 1, 0, idx);
    expect(holes(g)).toEqual([[1, 0]]);
  });
});

describe("flipCells", () => {
  it("swaps a marquee's holes left to right and top to bottom", () => {
    const s: Sel = { x0: 0, y0: 0, x1: 3, y1: 2 };
    const g = grid([0, 0], [1, 1]);
    expect(flipCells(g, s, "h", idx).mask).toBeNull();
    expect(holes(g)).toEqual([[2, 0], [1, 1]]);
    flipCells(g, s, "v", idx);
    expect(holes(g)).toEqual([[1, 0], [2, 1]]);
  });

  it("flips a lasso within its box, shape and holes together", () => {
    const g = grid([2, 3], [9, 9]); // the L's top-left cell is punched
    const t = flipCells(g, ell(), "h", idx);
    expect(selCells(t)).toEqual([[2, 2], [3, 2], [3, 3]]);
    expect(holes(g)).toEqual([[3, 3], [9, 9]]);
    const v = flipCells(g, t, "v", idx);
    expect(selCells(v)).toEqual([[3, 2], [2, 3], [3, 3]]);
    expect(holes(g)).toEqual([[3, 2], [9, 9]]);
  });

  it("flips a selection that straddles an edge", () => {
    const g = grid([23, 5]);
    flipCells(g, { x0: 23, y0: 5, x1: 25, y1: 6 }, "h", idx);
    expect(holes(g)).toEqual([[0, 5]]);
  });
});

describe("lassoSel", () => {
  it("selects the cells whose centres are inside the polygon", () => {
    // a right triangle with corners at (0,0), (4,0), (0,4): centres with x + y < 4 are inside
    const s = lassoSel([{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 0, y: 4 }], COLS, ROWS)!;
    expect(selRect(s)).toEqual({ x: 0, y: 0, w: 3, h: 3 });
    expect(selCells(s)).toEqual([[0, 0], [1, 0], [2, 0], [0, 1], [1, 1], [0, 2]]);
  });

  it("returns a plain box when every cell in it is caught, and nothing for a lasso that misses every centre", () => {
    expect(lassoSel([{ x: 1, y: 1 }, { x: 3, y: 1 }, { x: 3, y: 3 }, { x: 1, y: 3 }], COLS, ROWS)).toEqual({ x0: 1, y0: 1, x1: 3, y1: 3, mask: null });
    expect(lassoSel([{ x: 1.1, y: 1.1 }, { x: 1.4, y: 1.1 }, { x: 1.2, y: 1.3 }], COLS, ROWS)).toBeNull();
    expect(lassoSel([{ x: 0, y: 0 }, { x: 5, y: 5 }], COLS, ROWS)).toBeNull();
  });

  it("keeps to the card when the lasso strays off it", () => {
    const s = lassoSel([{ x: -5, y: -5 }, { x: 2, y: -5 }, { x: 2, y: 1 }, { x: -5, y: 1 }], COLS, ROWS)!;
    expect(selCells(s)).toEqual([[0, 0], [1, 0]]);
  });

  it("uses the even-odd rule", () => {
    expect(inPolygon({ x: 1, y: 1 }, [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }])).toBe(true);
    expect(inPolygon({ x: 3, y: 1 }, [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }])).toBe(false);
  });
});

describe("copySel and pasteClip", () => {
  it("copies a lasso's cells and pastes them, mask included, with wrapping", () => {
    const g = grid([2, 2], [3, 2], [3, 3]);
    const clip = copySel(g, ell(), idx);
    expect(clip).toMatchObject({ w: 2, h: 2, cells: [1, 1, 0, 0] }); // (3,3) is outside the L
    const out = new Uint8Array(COLS * ROWS);
    const s = pasteClip(out, clip, 23, 0, idx);
    expect(holes(out)).toEqual([[0, 0], [23, 0]]);
    expect(selCells(s)).toEqual([[23, 0], [24, 0], [23, 1]]);
  });
});

describe("selOutline", () => {
  it("draws a box as one loop of four corners", () => {
    expect(selOutline({ x0: 1, y0: 2, x1: 4, y1: 3 })).toBe("M1,2 L4,2 L4,3 L1,3Z");
  });

  it("draws an L as one loop of six corners", () => {
    const d = selOutline(ell());
    expect((d.match(/M/g) ?? []).length).toBe(1);
    expect((d.match(/[ML]/g) ?? []).length).toBe(6);
  });

  it("draws a ring with a loop for its hole", () => {
    const mask = Uint8Array.from([1, 1, 1, 1, 0, 1, 1, 1, 1]);
    expect((selOutline({ x0: 0, y0: 0, x1: 3, y1: 3, mask }).match(/M/g) ?? []).length).toBe(2);
  });

  it("draws nothing for no selection", () => {
    expect(selOutline(null)).toBe("");
  });
});
