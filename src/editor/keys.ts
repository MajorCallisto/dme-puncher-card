/**
 * Shortcut labels for the platform. UI text is written the Windows way ("Ctrl+C", "Shift+Enter"); on Apple platforms it is
 * shown with the Mac symbols (⌘C, ⇧Enter). The key handlers accept Ctrl and ⌘ alike, so only the labels differ.
 */

/** Whether a platform string (navigator.userAgentData.platform or navigator.platform) is an Apple one. Unknown means no. */
export const isApple = (platform: string | undefined | null) => /mac|iphone|ipad|ipod/i.test(platform ?? "");

/** Text with its Ctrl+, Alt+ and Shift+ written as ⌘, ⌥ and ⇧ when `apple` is true; unchanged otherwise. */
export const keyLabel = (text: string, apple: boolean) =>
  apple ? text.replace(/\bCtrl\+/g, "⌘").replace(/\bAlt\+/g, "⌥").replace(/\bShift\+/g, "⇧") : text;

/**
 * Single-key tool shortcuts, Illustrator style. Lowercase keys are pressed on their own; an uppercase key means Shift and
 * that key (Shift+C for Convert Anchor Point), since that is what the browser reports as the key. M is not listed: it picks
 * whichever of the marquee and lasso was used last, and pressing it again switches between them (see the engine).
 */
export const TOOL_KEYS: Readonly<Record<string, string>> = {
  h: "hand", v: "select", a: "direct", b: "pencil", e: "eraser", p: "pen", C: "convert",
  i: "line", r: "rect", o: "ellipse", g: "polygon", s: "star", t: "text",
};

/** The tool a key press picks (KeyboardEvent.key, with no Ctrl, ⌘ or Alt held), or undefined. */
export const toolForKey = (key: string): string | undefined => (Object.hasOwn(TOOL_KEYS, key) ? TOOL_KEYS[key] : undefined);

/** The shortcut for a tool as UI text ("V", "Shift+C"), for keyLabel to turn into the platform's symbols; undefined if none. */
export const toolKeyLabel = (tool: string): string | undefined => {
  const k = Object.keys(TOOL_KEYS).find((key) => TOOL_KEYS[key] === tool);
  if (!k) return undefined;
  return k !== k.toLowerCase() ? `Shift+${k}` : k.toUpperCase();
};

/**
 * Commands on shapes, Illustrator style. `mod` is Ctrl, or ⌘ on a Mac; the key handlers accept either. Arrow keys,
 * Delete, Escape and the Ctrl+C / X / V / D clipboard keys are handled where they always were (see the engine).
 */
export type Command = "selectAll" | "deselect" | "forward" | "backward" | "front" | "back";
export const COMMAND_KEYS: Readonly<Record<Command, string>> = {
  selectAll: "Ctrl+A", deselect: "Ctrl+Shift+A", forward: "Ctrl+]", backward: "Ctrl+[", front: "Ctrl+Shift+]", back: "Ctrl+Shift+[",
};

/**
 * The command a key press asks for, or undefined. `code` (KeyboardEvent.code) is used for the brackets, because Shift turns
 * "]" into "}" on most layouts; `key` covers the letters.
 */
export const commandForKey = (e: { key: string; code?: string; mod: boolean; shift: boolean; alt: boolean }): Command | undefined => {
  if (!e.mod || e.alt) return undefined;
  const k = e.key.toLowerCase();
  if (k === "a") return e.shift ? "deselect" : "selectAll";
  const right = e.code === "BracketRight" || e.key === "]" || e.key === "}", left = e.code === "BracketLeft" || e.key === "[" || e.key === "{";
  if (right) return e.shift ? "front" : "forward";
  if (left) return e.shift ? "back" : "backward";
  return undefined;
};
