import { TOOL_KEYS, isApple, keyLabel, toolForKey, toolKeyLabel } from "./keys";

describe("isApple", () => {
  it("knows Apple platforms from either navigator field", () => {
    for (const p of ["macOS", "MacIntel", "iPhone", "iPad"]) expect(isApple(p)).toBe(true);
  });

  it("treats everything else, and no answer, as Ctrl", () => {
    for (const p of ["Windows", "Win32", "Linux x86_64", "Chrome OS", "Android", "", undefined, null]) expect(isApple(p)).toBe(false);
  });
});

describe("keyLabel", () => {
  const text = "Ctrl+C / Ctrl+V copy and paste; Shift+Enter leaves it open; Alt+drag";

  it("leaves the text alone off Apple platforms", () => {
    expect(keyLabel(text, false)).toBe(text);
  });

  it("uses the Mac symbols on Apple platforms", () => {
    expect(keyLabel(text, true)).toBe("⌘C / ⌘V copy and paste; ⇧Enter leaves it open; ⌥drag");
  });

  it("does not touch words that only contain a modifier's name", () => {
    expect(keyLabel("hold Shift for uniform", true)).toBe("hold Shift for uniform");
  });
});

describe("tool shortcuts", () => {
  it("keeps the Illustrator keys for the arrows and the pen group", () => {
    expect(toolForKey("v")).toBe("select");
    expect(toolForKey("a")).toBe("direct");
    expect(toolForKey("p")).toBe("pen");
    expect(toolForKey("C")).toBe("convert"); // Shift+C reports an uppercase key
  });

  it("does not treat Shift+letter as the plain letter, or the other way round", () => {
    expect(toolForKey("c")).toBeUndefined();
    expect(toolForKey("V")).toBeUndefined();
    expect(toolForKey("A")).toBeUndefined();
  });

  it("ignores keys that are not shortcuts, including the object's own properties", () => {
    for (const k of ["m", "x", "Enter", "constructor", "toString", "", " "]) expect(toolForKey(k)).toBeUndefined();
  });

  it("gives one key per tool", () => {
    const tools = Object.values(TOOL_KEYS);
    expect(new Set(tools).size).toBe(tools.length);
  });

  it("labels each tool's key the way the UI writes it", () => {
    expect(toolKeyLabel("select")).toBe("V");
    expect(toolKeyLabel("direct")).toBe("A");
    expect(toolKeyLabel("convert")).toBe("Shift+C");
    expect(keyLabel(toolKeyLabel("convert")!, true)).toBe("⇧C");
    expect(toolKeyLabel("lasso")).toBeUndefined();
  });

  it("labels every tool that has a key, and the label leads back to the tool", () => {
    for (const [k, tool] of Object.entries(TOOL_KEYS)) {
      const label = toolKeyLabel(tool)!;
      const key = label.startsWith("Shift+") ? label.slice(6) : label.toLowerCase();
      expect(key).toBe(k);
      expect(toolForKey(key)).toBe(tool);
    }
  });
});
