/**
 * @jest-environment jsdom
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, cleanup, render } from "@testing-library/react";
import type { PatternDoc } from "@/lib/pattern";

const mockTeardown = jest.fn();
const mockMount = jest.fn(() => mockTeardown);

// The engine itself (canvas drawing, pointer handling) is not run here: jsdom has no canvas or layout.
// These tests cover the shell React renders for it and when React starts and stops it.
jest.mock("@/editor/engine", () => ({ mountEditor: mockMount }));

type EditorModule = typeof import("./Editor");

const pattern = (title = "Diamonds"): PatternDoc => ({ id: "abc123", title, rows: 36, raster: "0".repeat(24 * 36), layers: [] });
const startTimers = () => act(() => jest.runOnlyPendingTimers());

describe("Editor", () => {
  let Editor: EditorModule["default"];

  beforeAll(async () => {
    ({ default: Editor } = await import("./Editor"));
  });
  beforeEach(() => {
    jest.useFakeTimers();
  });
  afterEach(() => {
    cleanup();
    jest.useRealTimers();
    delete window.DME_SERVER;
    delete window.DME_LIBRARY;
    delete window.DME_INITIAL;
    delete window.DME_DOC_ID;
  });

  describe("the shell", () => {
    it("has every element the engine looks up by id", () => {
      const { container } = render(<Editor />);
      const engine = readFileSync(join(process.cwd(), "src/editor/engine.js"), "utf8");
      const wanted = [...new Set([...engine.matchAll(/getElementById\("([^"]+)"\)/g)].map((m) => m[1]))];
      // the engine draws these itself, inside the card
      const builtByEngine = ["tabText"];
      const missing = wanted.filter((id) => !builtByEngine.includes(id) && !container.querySelector(`[id="${id}"]`));
      expect(wanted.length).toBeGreaterThan(50);
      expect(missing).toEqual([]);
    });

    it("uses each id once", () => {
      const { container } = render(<Editor />);
      const ids = [...container.querySelectorAll("[id]")].map((el) => el.id);
      expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
    });

    it("labels the card, the dialogs and the icon-only controls for assistive technology", () => {
      const { container } = render(<Editor />);
      const card = container.querySelector("#card");
      expect(card?.getAttribute("role")).toBe("application");
      expect(card?.getAttribute("tabindex")).toBe("0");
      expect(container.querySelector(`[id="${card?.getAttribute("aria-describedby")}"]`)?.textContent).toContain("arrow keys");
      expect(container.querySelector("#a11yLive")?.getAttribute("aria-live")).toBe("polite");
      for (const id of ["modal", "shareModal"]) {
        const dialog = container.querySelector(`#${id}`);
        expect([id, dialog?.getAttribute("role"), dialog?.getAttribute("aria-modal"), Boolean(dialog?.getAttribute("aria-label"))]).toEqual([id, "dialog", "true", true]);
      }
      const unnamed = [...container.querySelectorAll("button, input:not([hidden])")]
        .filter((el) => !(el.textContent?.trim() || el.getAttribute("aria-label") || el.getAttribute("title") || el.closest("label") || container.querySelector(`label[for="${el.id}"]`)))
        .map((el) => el.id || el.outerHTML.slice(0, 60));
      expect(unnamed).toEqual([]);
    });

    it("keeps the library button hidden until the engine is told the library is set up", () => {
      const { container } = render(<Editor />);
      expect(container.querySelector("#libBtn")?.hasAttribute("hidden")).toBe(true);
    });

    it("offers the card rows the library accepts: 36 to 200", () => {
      const { container } = render(<Editor />);
      const rows = container.querySelector<HTMLInputElement>("#cardRows");
      expect([rows?.min, rows?.max]).toEqual(["36", "200"]);
    });
  });

  describe("starting and stopping the engine", () => {
    it("starts the engine in a task of its own, not during render", () => {
      render(<Editor />);
      expect(mockMount).not.toHaveBeenCalled();
      startTimers();
      expect(mockMount).toHaveBeenCalledTimes(1);
    });

    it("switches the server features on and passes no pattern for a plain visit", () => {
      window.DME_INITIAL = pattern("left over from an earlier visit");
      window.DME_DOC_ID = "left-over";
      mockMount.mockImplementationOnce(() => {
        expect(window.DME_SERVER).toBe(true);
        expect(window.DME_INITIAL).toBeUndefined();
        expect(window.DME_DOC_ID).toBeUndefined();
        return mockTeardown;
      });
      render(<Editor />);
      startTimers();
      expect(mockMount).toHaveBeenCalledTimes(1);
    });

    it("tells the engine the library is off unless the server says it is set up", () => {
      let seen: boolean | undefined;
      mockMount.mockImplementationOnce(() => {
        seen = window.DME_LIBRARY;
        return mockTeardown;
      });
      render(<Editor />);
      startTimers();
      expect(seen).toBe(false);
    });

    it("tells the engine the library is on when the server says it is set up", () => {
      let seen: boolean | undefined;
      mockMount.mockImplementationOnce(() => {
        seen = window.DME_LIBRARY;
        return mockTeardown;
      });
      render(<Editor library />);
      startTimers();
      expect(seen).toBe(true);
    });

    it("hands a loaded pattern to the engine as a copy", () => {
      const initial = pattern();
      let seen: PatternDoc | undefined;
      mockMount.mockImplementationOnce(() => {
        seen = window.DME_INITIAL;
        return mockTeardown;
      });
      render(<Editor initial={initial} />);
      startTimers();
      expect(seen).toEqual(initial);
      expect(seen).not.toBe(initial);
    });

    it("runs the engine's teardown when the editor is left", () => {
      const { unmount } = render(<Editor />);
      startTimers();
      expect(mockTeardown).not.toHaveBeenCalled();
      unmount();
      expect(mockTeardown).toHaveBeenCalledTimes(1);
    });

    it("never starts the engine when the editor is left before its first task", () => {
      const { unmount } = render(<Editor />);
      unmount();
      startTimers();
      expect(mockMount).not.toHaveBeenCalled();
      expect(mockTeardown).not.toHaveBeenCalled();
    });

    it("does not restart when the server sends the same pattern again", () => {
      const { rerender } = render(<Editor initial={pattern()} />);
      startTimers();
      rerender(<Editor initial={pattern()} />);
      startTimers();
      expect(mockMount).toHaveBeenCalledTimes(1);
      expect(mockTeardown).not.toHaveBeenCalled();
    });

    it("tears down and starts again when the pattern's content changes", () => {
      const { rerender } = render(<Editor initial={pattern("Diamonds")} />);
      startTimers();
      rerender(<Editor initial={pattern("Stripes")} />);
      expect(mockTeardown).toHaveBeenCalledTimes(1);
      startTimers();
      expect(mockMount).toHaveBeenCalledTimes(2);
      expect(window.DME_INITIAL?.title).toBe("Stripes");
    });
  });
});
