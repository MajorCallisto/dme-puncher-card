/**
 * Pure helpers for the laser file: number and text formatting, the card outline and the stroke font.
 * They were lifted out of engine.js unchanged so they can be tested without a browser; the engine
 * imports them back. Nothing here touches the DOM or the editor's state.
 */

/** A number for SVG output: at most three decimals, no trailing zeros. */
export const fmt = (n: number) => Number(n.toFixed(3)).toString();

const ENTITIES: Record<string, string> = { "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" };
/** Text made safe to place inside SVG or HTML markup. */
export const esc = (s: string) => s.replace(/[<>&"']/g, (c) => ENTITIES[c]);

/** The parts of the card spec (mm) that shape the outline. */
export type OutlineSpec = { indentDepth: number; indentLength: number; indentTaper: number; cornerRadius: number };

/**
 * The card outline as ONE closed path: full width through the body, stepped in by indentDepth on both sides
 * for indentLength at each end (with a short angled step), and small radii at the four corners. mm, y down.
 */
export const outlinePath = (sp: OutlineSpec, W: number, H: number) => {
  const d = sp.indentDepth, L = sp.indentLength, T = sp.indentTaper, r = Math.min(sp.cornerRadius, L * 0.8);
  return [
    `M${fmt(d + r)},0`, `L${fmt(W - d - r)},0`, `A${fmt(r)},${fmt(r)} 0 0 1 ${fmt(W - d)},${fmt(r)}`, `L${fmt(W - d)},${fmt(L)}`, `L${fmt(W)},${fmt(L + T)}`,
    `L${fmt(W)},${fmt(H - L - T)}`, `L${fmt(W - d)},${fmt(H - L)}`, `L${fmt(W - d)},${fmt(H - r)}`, `A${fmt(r)},${fmt(r)} 0 0 1 ${fmt(W - d - r)},${fmt(H)}`,
    `L${fmt(d + r)},${fmt(H)}`, `A${fmt(r)},${fmt(r)} 0 0 1 ${fmt(d)},${fmt(H - r)}`, `L${fmt(d)},${fmt(H - L)}`, `L0,${fmt(H - L - T)}`,
    `L0,${fmt(L + T)}`, `L${fmt(d)},${fmt(L)}`, `L${fmt(d)},${fmt(r)}`, `A${fmt(r)},${fmt(r)} 0 0 1 ${fmt(d + r)},0`, "Z",
  ].join(" ");
};

/* Single-line vector font for the laser file. LightBurn does not reliably import SVG <text>, so row numbers and the label
   are exported as engraved strokes. Glyphs sit on a 4 × 6 grid (x right, y up, baseline 0); each stroke is a flat list of x,y pairs. */
type Glyph = number[][];
export const SF: Record<string, Glyph> = {
"0":[[1,0,3,0,4,1,4,5,3,6,1,6,0,5,0,1,1,0]],"1":[[1,5,2,6,2,0],[1,0,3,0]],"2":[[0,5,1,6,3,6,4,5,4,4,0,0,4,0]],
"3":[[0,5,1,6,3,6,4,5,4,4,3,3,4,2,4,1,3,0,1,0,0,1],[1,3,3,3]],"4":[[3,0,3,6,0,2,4,2]],"5":[[4,6,0,6,0,3,3,3,4,2,4,1,3,0,0,0]],
"6":[[4,5,3,6,1,6,0,5,0,1,1,0,3,0,4,1,4,2,3,3,0,3]],"7":[[0,6,4,6,1,0]],
"8":[[1,3,0,4,0,5,1,6,3,6,4,5,4,4,3,3,1,3,0,2,0,1,1,0,3,0,4,1,4,2,3,3]],"9":[[0,1,1,0,3,0,4,1,4,5,3,6,1,6,0,5,0,4,1,3,4,3]],
A:[[0,0,0,4,2,6,4,4,4,0],[0,3,4,3]],B:[[0,0,0,6,3,6,4,5,4,4,3,3,0,3],[3,3,4,2,4,1,3,0,0,0]],C:[[4,5,3,6,1,6,0,5,0,1,1,0,3,0,4,1]],
D:[[0,0,0,6,2,6,4,4,4,2,2,0,0,0]],E:[[4,6,0,6,0,0,4,0],[0,3,3,3]],F:[[4,6,0,6,0,0],[0,3,3,3]],
G:[[4,5,3,6,1,6,0,5,0,1,1,0,3,0,4,1,4,3,2,3]],H:[[0,0,0,6],[4,0,4,6],[0,3,4,3]],I:[[1,6,3,6],[2,6,2,0],[1,0,3,0]],
J:[[4,6,4,1,3,0,1,0,0,1]],K:[[0,0,0,6],[4,6,0,2],[1,3,4,0]],L:[[0,6,0,0,4,0]],M:[[0,0,0,6,2,3,4,6,4,0]],N:[[0,0,0,6,4,0,4,6]],
O:[[1,0,3,0,4,1,4,5,3,6,1,6,0,5,0,1,1,0]],P:[[0,0,0,6,3,6,4,5,4,4,3,3,0,3]],Q:[[1,0,3,0,4,1,4,5,3,6,1,6,0,5,0,1,1,0],[2,2,4,0]],
R:[[0,0,0,6,3,6,4,5,4,4,3,3,0,3],[2,3,4,0]],S:[[4,5,3,6,1,6,0,5,0,4,1,3,3,3,4,2,4,1,3,0,1,0,0,1]],T:[[0,6,4,6],[2,6,2,0]],
U:[[0,6,0,1,1,0,3,0,4,1,4,6]],V:[[0,6,2,0,4,6]],W:[[0,6,1,0,2,4,3,0,4,6]],X:[[0,0,4,6],[0,6,4,0]],Y:[[0,6,2,3,4,6],[2,3,2,0]],
Z:[[0,6,4,6,0,0,4,0]],".":[[2,0,2,.5]],",":[[2,.5,2,0,1.4,-1]],"-":[[1,3,3,3]],"·":[[2,2.8,2,3.4]],"/":[[0,0,4,6]],
"(":[[3,6,2,5,2,1,3,0]],")":[[1,6,2,5,2,1,1,0]],"+":[[2,1,2,5],[0,3,4,3]],"'":[[2,6,2,5]],":":[[2,1,2,1.5],[2,4,2,4.5]],
"!":[[2,6,2,2],[2,.5,2,0]],"?":[[0,5,1,6,3,6,4,5,4,4,2,3,2,2],[2,.5,2,0]],"#":[[1.2,0,1.8,6],[2.4,0,3,6],[0,2,4,2],[0,4,4,4]],
"&":[[4,0,1,4,1,5,2,6,3,5,3,4,0,2,0,1,1,0,2,0,4,2]],"×":[[1,2,3,4],[1,4,3,2]]};
/** Advance per character and per space, in grid units. */
export const SF_ADV = 5.5, SF_SPACE = 4;

/** The strokes for one character: null for a space, the "?" glyph for anything the font does not have. Uppercase only. */
export const sfChar = (ch: string): Glyph | null => {
  if (ch === " ") return null;
  const u = ch.toUpperCase();
  if (SF[u]) return SF[u];
  if (ch === "—" || ch === "–") return SF["-"];
  if (ch === "’" || ch === "‘") return SF["'"];
  return SF["?"];
};

/** The width of a string where `u` is the size of one grid unit (cap height ÷ 6). */
export const sfWidth = (s: string, u: number) => {
  let w = 0;
  for (const ch of s) w += (ch === " " ? SF_SPACE : SF_ADV) * u;
  return Math.max(0, w - 1.5 * u);
};

/** Path data for a string. (x,y) is the baseline start in mm; cap is the cap height in mm; rot=-90 runs the text bottom to top. */
export const sfPath = (s: string, x: number, y: number, cap: number, rot = 0) => {
  const u = cap / 6;
  let cx = 0, d = "";
  const pt = (gx: number, gy: number) => {
    const px = cx + gx * u, py = -gy * u;
    return rot === -90 ? [x + py, y - px] : [x + px, y + py];
  };
  for (const ch of s) {
    const g = sfChar(ch);
    if (g) for (const st of g) {
      for (let i = 0; i < st.length; i += 2) {
        const [px, py] = pt(st[i], st[i + 1]);
        d += (i ? "L" : "M") + fmt(px) + "," + fmt(py);
      }
    }
    cx += (ch === " " ? SF_SPACE : SF_ADV) * u;
  }
  return d;
};

/**
 * The cut circles for the pattern's holes: one per punched cell of `grid` (row by row from row 1, `cols` cells a row).
 * `place` gives a cell's centre in mm on the card; `r` is the hole radius in mm. The grid is the composed card (hand-painted
 * holes, then the layers, inverted layers and Pathfinder compounds), so the file cuts exactly the holes the editor shows.
 */
export const holeCircles = (grid: ArrayLike<number>, cols: number, rows: number, place: (c: number, row: number) => [number, number], r: number): string[] => {
  const out: string[] = [];
  for (let row = 0; row < rows; row++)
    for (let c = 0; c < cols; c++) {
      if (!grid[row * cols + c]) continue;
      const [x, y] = place(c, row);
      out.push(`<circle cx="${fmt(x)}" cy="${fmt(y)}" r="${fmt(r)}"/>`);
    }
  return out;
};
