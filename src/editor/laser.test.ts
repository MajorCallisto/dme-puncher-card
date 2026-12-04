import { SF, SF_ADV, SF_SPACE, esc, fmt, outlinePath, sfChar, sfPath, sfWidth } from "./laser";

/** Every coordinate pair in a piece of path data. */
const pointsOf = (d: string) => [...d.matchAll(/[ML](-?[\d.]+),(-?[\d.]+)/g)].map((m) => [Number(m[1]), Number(m[2])]);
const strokeCount = (d: string) => (d.match(/M/g) ?? []).length;

describe("fmt", () => {
  it("writes at most three decimals with no trailing zeros", () => {
    expect(fmt(4.5)).toBe("4.5");
    expect(fmt(140.9)).toBe("140.9");
    expect(fmt(5)).toBe("5");
    expect(fmt(1.23456)).toBe("1.235");
    expect(fmt(2.0004)).toBe("2");
  });

  it("removes floating point noise", () => {
    expect(fmt(0.1 + 0.2)).toBe("0.3");
    expect(fmt(13.17 + 5.43)).toBe("18.6");
  });

  it("never writes a negative zero or an exponent for a tiny value", () => {
    expect(fmt(-0.0001)).toBe("0");
    expect(fmt(1e-9)).toBe("0");
    expect(fmt(-2.5)).toBe("-2.5");
  });
});

describe("esc", () => {
  it("escapes the five characters that matter in SVG markup", () => {
    expect(esc(`<a href="x" title='y'>Tom & Jerry</a>`)).toBe("&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;Tom &amp; Jerry&lt;/a&gt;");
  });

  it("leaves ordinary text alone", () => {
    expect(esc("Étoile · 60 rows")).toBe("Étoile · 60 rows");
    expect(esc("")).toBe("");
  });

  it("closes a title that tries to break out of its element", () => {
    expect(esc("</title><script>alert(1)</script>")).not.toMatch(/[<>]/);
  });
});

describe("outlinePath", () => {
  // the Brother KH260 card: 140.9 mm wide, 60 pattern rows plus four punched rows
  const spec = { indentDepth: 1, indentLength: 20.25, indentTaper: 1.4, cornerRadius: 2.5 };
  const W = 140.9;
  const H = 321.3;
  const d = outlinePath(spec, W, H);

  it("draws the factory card outline", () => {
    expect(d).toBe(
      "M3.5,0 L137.4,0 A2.5,2.5 0 0 1 139.9,2.5 L139.9,20.25 L140.9,21.65 L140.9,299.65 L139.9,301.05 L139.9,318.8 " +
        "A2.5,2.5 0 0 1 137.4,321.3 L3.5,321.3 A2.5,2.5 0 0 1 1,318.8 L1,301.05 L0,299.65 L0,21.65 L1,20.25 L1,2.5 A2.5,2.5 0 0 1 3.5,0 Z",
    );
  });

  it("is one closed path, so the laser cuts the card in a single pass", () => {
    expect(strokeCount(d)).toBe(1);
    expect(d.endsWith(" Z")).toBe(true);
    expect((d.match(/A/g) ?? []).length).toBe(4);
  });

  it("stays inside the card and reaches its full width and length", () => {
    const pts = pointsOf(d.replace(/A[^ ]+ 0 0 1 /g, "L"));
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    expect(Math.min(...xs)).toBe(0);
    expect(Math.max(...xs)).toBe(W);
    expect(Math.min(...ys)).toBe(0);
    expect(Math.max(...ys)).toBe(H);
  });

  it("is the same left to right and top to bottom", () => {
    const pts = pointsOf(d.replace(/A[^ ]+ 0 0 1 /g, "L"));
    const key = ([x, y]: number[]) => `${fmt(x)},${fmt(y)}`;
    const all = new Set(pts.map(key));
    for (const [x, y] of pts) {
      expect(all.has(key([W - x, y]))).toBe(true);
      expect(all.has(key([x, H - y]))).toBe(true);
    }
  });

  it("limits the corner radius to the indented length", () => {
    const short = outlinePath({ ...spec, indentLength: 2, cornerRadius: 10 }, W, H);
    expect(short).toContain("A1.6,1.6 0 0 1");
    expect(short).not.toContain("A10,10");
  });

  it("gives a plain rounded rectangle when there is no indent", () => {
    expect(outlinePath({ indentDepth: 0, indentLength: 10, indentTaper: 0, cornerRadius: 2 }, 100, 200)).toBe(
      "M2,0 L98,0 A2,2 0 0 1 100,2 L100,10 L100,10 L100,190 L100,190 L100,198 A2,2 0 0 1 98,200 L2,200 A2,2 0 0 1 0,198 L0,190 L0,190 L0,10 L0,10 L0,2 A2,2 0 0 1 2,0 Z",
    );
  });
});

describe("the stroke font", () => {
  it("has every digit, every capital letter and the punctuation a label needs", () => {
    for (const ch of "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ.,-·/()+':!?#&×") expect(SF[ch]).toBeDefined();
  });

  it("keeps every glyph on its 4 x 6 grid as whole x,y pairs", () => {
    for (const [ch, glyph] of Object.entries(SF)) {
      expect(glyph.length).toBeGreaterThan(0);
      for (const stroke of glyph) {
        expect(stroke.length % 2).toBe(0);
        expect(stroke.length).toBeGreaterThanOrEqual(4);
        for (let i = 0; i < stroke.length; i += 2) {
          const where = `${ch} (${stroke[i]},${stroke[i + 1]})`;
          expect([where, stroke[i] >= 0 && stroke[i] <= 4]).toEqual([where, true]);
          // only the comma's tail goes below the baseline
          expect([where, stroke[i + 1] >= (ch === "," ? -1 : 0) && stroke[i + 1] <= 6]).toEqual([where, true]);
        }
      }
    }
  });

  describe("sfChar", () => {
    it("draws nothing for a space", () => {
      expect(sfChar(" ")).toBeNull();
    });

    it("uses the capital for a lowercase letter", () => {
      expect(sfChar("a")).toBe(SF.A);
      expect(sfChar("z")).toBe(SF.Z);
    });

    it("maps long dashes and curly apostrophes to the plain ones", () => {
      expect(sfChar("—")).toBe(SF["-"]);
      expect(sfChar("–")).toBe(SF["-"]);
      expect(sfChar("’")).toBe(SF["'"]);
      expect(sfChar("‘")).toBe(SF["'"]);
    });

    it("draws a question mark for a character it does not have", () => {
      expect(sfChar("é")).toBe(SF["?"]);
      expect(sfChar("日")).toBe(SF["?"]);
      expect(sfChar("@")).toBe(SF["?"]);
    });
  });

  describe("sfWidth", () => {
    it("is zero for an empty string", () => {
      expect(sfWidth("", 1)).toBe(0);
    });

    it("is the glyph width for one character: the advance less the gap after it", () => {
      expect(sfWidth("A", 1)).toBe(SF_ADV - 1.5);
      expect(sfWidth("A", 1)).toBe(4);
    });

    it("adds one advance per character and a narrower one per space", () => {
      expect(sfWidth("AB", 1)).toBe(2 * SF_ADV - 1.5);
      expect(sfWidth("A B", 1)).toBe(2 * SF_ADV + SF_SPACE - 1.5);
    });

    it("scales with the unit size", () => {
      expect(sfWidth("ROWS 60", 0.5)).toBeCloseTo(sfWidth("ROWS 60", 1) / 2, 10);
    });

    it("matches the extent of the path that sfPath draws", () => {
      const cap = 3;
      const xs = pointsOf(sfPath("HM", 0, 0, cap)).map((p) => p[0]);
      expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(sfWidth("HM", cap / 6), 6);
    });
  });

  describe("sfPath", () => {
    it("is empty for an empty string or spaces", () => {
      expect(sfPath("", 10, 10, 3)).toBe("");
      expect(sfPath("   ", 10, 10, 3)).toBe("");
    });

    it("draws the digit 1 from its baseline start, with y running down the page", () => {
      // cap height 6 mm makes one grid unit 1 mm
      expect(sfPath("1", 0, 0, 6)).toBe("M1,-5L2,-6L2,0M1,0L3,0");
      expect(sfPath("1", 10, 20, 6)).toBe("M11,15L12,14L12,20M11,20L13,20");
    });

    it("scales the glyph with the cap height", () => {
      expect(sfPath("L", 0, 0, 3)).toBe("M0,-3L0,0L2,0");
      expect(sfPath("L", 0, 0, 1.2)).toBe("M0,-1.2L0,0L0.8,0");
    });

    it("starts one stroke per pen lift, and never uses anything but straight lines", () => {
      const d = sfPath("H1", 0, 0, 6);
      expect(strokeCount(d)).toBe(SF.H.length + SF["1"].length);
      expect(d).toMatch(/^[ML\d.,-]+$/);
    });

    it("steps each character along by the advance, and a space by the space width", () => {
      const first = pointsOf(sfPath("L", 0, 0, 6));
      const second = pointsOf(sfPath("LL", 0, 0, 6)).slice(first.length);
      expect(second).toEqual(first.map(([x, y]) => [x + SF_ADV, y]));
      const afterSpace = pointsOf(sfPath("L L", 0, 0, 6)).slice(first.length);
      expect(afterSpace).toEqual(first.map(([x, y]) => [x + SF_ADV + SF_SPACE, y]));
    });

    it("writes lowercase as capitals and unknown characters as question marks", () => {
      expect(sfPath("knit", 0, 0, 3)).toBe(sfPath("KNIT", 0, 0, 3));
      expect(sfPath("é", 0, 0, 3)).toBe(sfPath("?", 0, 0, 3));
    });

    it("writes row numbers the way the laser file does", () => {
      const d = sfPath("200", 134, 50, 2.2);
      expect(strokeCount(d)).toBe(3);
      const xs = pointsOf(d).map((p) => p[0]);
      const ys = pointsOf(d).map((p) => p[1]);
      expect(Math.min(...xs)).toBeCloseTo(134, 6);
      expect(Math.max(...ys)).toBeCloseTo(50, 6);
      expect(Math.min(...ys)).toBeCloseTo(50 - 2.2, 6);
    });

    it("runs bottom to top when rotated by -90, for the label up the side of the card", () => {
      // the same letter, turned a quarter turn anticlockwise about its start: (px, py) becomes (py, -px)
      expect(sfPath("L", 10, 100, 6, -90)).toBe("M4,100L10,100L10,96");
      const flat = pointsOf(sfPath("ROW 1", 0, 0, 3));
      const turned = pointsOf(sfPath("ROW 1", 10, 100, 3, -90));
      expect(turned).toHaveLength(flat.length);
      turned.forEach(([x, y], i) => {
        expect(x).toBeCloseTo(10 + flat[i][1], 3);
        expect(y).toBeCloseTo(100 - flat[i][0], 3);
      });
    });

    it("keeps a rotated label within its cap height across and its width up the card", () => {
      const cap = 3;
      const label = "DIAMONDS · BROTHER KH260 · 60 ROWS";
      const pts = pointsOf(sfPath(label, 10, 200, cap, -90));
      const xs = pts.map((p) => p[0]);
      const ys = pts.map((p) => p[1]);
      expect(Math.min(...xs)).toBeGreaterThanOrEqual(10 - cap - 1e-6);
      expect(Math.max(...xs)).toBeLessThanOrEqual(10 + 1e-6);
      expect(Math.max(...ys)).toBeLessThanOrEqual(200 + 1e-6);
      expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(sfWidth(label, cap / 6), 3);
    });
  });
});
