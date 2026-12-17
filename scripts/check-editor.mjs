// Browser checks for the editor, run against a server that is already up:
//
//   pnpm build && pnpm start -p 3320        (in one terminal; any free port)
//   pnpm check:editor http://localhost:3320  (in another)
//
// What it covers:
//   1. Coming back to the editor by client-side navigation (library -> editor -> Back -> editor, three mounts):
//      the tools, card and hole count are there each time, drawing and keyboard punching work, and one key press
//      acts once (no listeners left over from an earlier visit).
//   2. The laser dialog, the share dialog and the phone's bottom sheet: focus moves in, Tab stays in, Escape closes,
//      focus goes back to the button that opened it. Desktop (1440 x 900) and a touch phone (390 x 844).
//   3. Fields show a focus ring when reached by keyboard.
//   4. An unknown pattern gives a friendly 404, and the security headers are sent.
//   5. Several shapes and Pathfinder: Ctrl+A and Escape, Shift+click, the combined box, each Pathfinder mode's hole count,
//      undo of a mode change and of a group move, Expand and Release, the marquee on the Select tool, and the phone's
//      Select multiple bar with taps.
//   6. With --patterns idA,idB (two patterns that exist in the library): each opens with its own title and saves to
//      its own id, including when going straight from one to the other.
//
// Options: --out <dir> saves screenshots; CHROME_PATH points at Chrome or Edge if it is not in the usual place.
import { existsSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import puppeteer from "puppeteer-core";

const args = process.argv.slice(2);
const option = (name) => {
  const i = args.indexOf(name);
  return i >= 0 ? args.splice(i, 2)[1] : undefined;
};
const outDir = option("--out");
const patternIds = (option("--patterns") ?? "").split(",").filter(Boolean);
const base = (args[0] ?? "http://localhost:3320").replace(/\/$/, "");

const chromePath = [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
  "/usr/bin/chromium",
].find((p) => p && existsSync(p));
if (!chromePath) {
  console.error("No Chrome found. Set CHROME_PATH to a Chrome or Edge executable.");
  process.exit(2);
}
if (outDir) mkdirSync(outDir, { recursive: true });

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const shot = async (page, name) => {
  if (outDir) await page.screenshot({ path: join(outDir, `${name}.png`) });
};

const DESKTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 };

const browser = await puppeteer.launch({ executablePath: chromePath, headless: true, args: ["--no-sandbox"] });

/** A page that records anything the browser complains about (script errors, blocked resources, policy violations). */
const openPage = async (viewport) => {
  const page = await browser.newPage();
  await page.setViewport(viewport);
  const problems = [];
  page.on("pageerror", (e) => problems.push(`error: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error" && !/404 \(Not Found\)/.test(m.text())) problems.push(`console: ${m.text()}`);
  });
  return { page, problems };
};

const editorState = (page) =>
  page.evaluate(() => ({
    tools: document.querySelectorAll("#rail .tool").length,
    presets: document.querySelectorAll("#presets .preset").length,
    swatches: document.querySelectorAll("#swatches .sw").length,
    cardNodes: document.querySelectorAll("#card *").length,
    holes: Number(document.getElementById("stHoles")?.textContent),
    title: document.getElementById("title")?.value,
    focusMode: document.getElementById("app")?.classList.contains("focus"),
    docId: window.DME_DOC_ID ?? null,
  }));
const editorReady = (page) => page.waitForFunction(() => document.querySelectorAll("#rail .tool").length >= 14 && Number(document.getElementById("stHoles")?.textContent) > 0, { timeout: 15000 });
// the card is an SVG element, which puppeteer's own focus() refuses
const focus = (page, id) => page.evaluate((i) => document.getElementById(i).focus(), id);
const clickLink = async (page, text) => {
  const done = await page.evaluate((t) => {
    const a = [...document.querySelectorAll("a")].find((x) => x.textContent.trim() === t);
    a?.click();
    return Boolean(a);
  }, text);
  if (!done) throw new Error(`No link "${text}"`);
};

/* ---------- 1. navigation remount ---------- */
const remount = async () => {
  const { page, problems } = await openPage(DESKTOP);
  await page.goto(`${base}/patterns`, { waitUntil: "networkidle0" });
  for (let visit = 1; visit <= 3; visit++) {
    await clickLink(page, "Back to the editor");
    const ready = await editorReady(page).then(() => true, () => false);
    const s = await editorState(page);
    check(`visit ${visit}: editor is complete after client-side navigation`, ready && s.tools === 14 && s.presets === 15 && s.swatches === 6 && s.cardNodes > 300 && s.holes > 0, JSON.stringify(s));
    if (visit < 3) {
      await page.goBack();
      await page.waitForFunction(() => document.querySelector("h1")?.textContent === "Pattern library");
    }
  }
  await sleep(600); // let the idle start-up work finish
  await shot(page, "remount-third-visit");

  // keyboard punching: one press of Space changes exactly one hole
  await focus(page, "card");
  const before = (await editorState(page)).holes;
  await page.keyboard.press("Space");
  const afterKey = (await editorState(page)).holes;
  check("third visit: Space punches exactly one hole", Math.abs(afterKey - before) === 1, `${before} -> ${afterKey}`);
  await page.keyboard.press("Space");
  check("third visit: Space again restores it", (await editorState(page)).holes === before);

  // drawing: a pencil stroke along an empty row adds holes
  await page.keyboard.press("b");
  const spot = await page.evaluate(() => {
    const cells = [...document.querySelectorAll("#card .editgrid line")];
    const r = cells[0].ownerSVGElement.getBoundingClientRect();
    const g = document.querySelector("#card .editgrid").getBoundingClientRect();
    return { x: g.left + g.width * 0.1, y: g.bottom - (g.height / 60) * 7.5, w: g.width, ok: r.width > 0 };
  });
  await page.mouse.move(spot.x, spot.y);
  await page.mouse.down();
  await page.mouse.move(spot.x + spot.w * 0.4, spot.y, { steps: 12 });
  await page.mouse.up();
  const afterDraw = (await editorState(page)).holes;
  check("third visit: drawing with the pencil adds holes", afterDraw > before, `${before} -> ${afterDraw}`);
  await page.keyboard.down("Control");
  await page.keyboard.press("z");
  await page.keyboard.up("Control");
  check("third visit: one undo removes the stroke", (await editorState(page)).holes === before);

  // one press of F toggles the panels once (twice would mean a listener from an earlier visit is still attached)
  await focus(page, "card");
  await page.keyboard.press("f");
  const hidden = (await editorState(page)).focusMode;
  await page.keyboard.press("f");
  check("third visit: F hides the panels once, and once more shows them", hidden === true && (await editorState(page)).focusMode === false);
  check("no pattern id is carried into a plain visit", (await editorState(page)).docId === null);
  check("navigation: nothing reported by the browser", problems.length === 0, problems.join(" | "));
  await page.close();
};

/* ---------- 2. dialogs ---------- */
const focusInside = (page, id) => page.evaluate((i) => document.getElementById(i).contains(document.activeElement), id);
const activeId = (page) => page.evaluate(() => document.activeElement?.id || document.activeElement?.tagName);
const isOpen = (page, id) => page.evaluate((i) => document.getElementById(i).classList.contains("open"), id);

const trapCheck = async (page, label, boxId) => {
  let stayed = await focusInside(page, boxId);
  check(`${label}: focus moves inside on open`, stayed, await activeId(page));
  const seen = new Set();
  for (let i = 0; i < 45 && stayed; i++) {
    await page.keyboard.press("Tab");
    stayed = await focusInside(page, boxId);
    seen.add(await page.evaluate(() => document.activeElement?.id || document.activeElement?.textContent?.trim().slice(0, 20)));
  }
  await page.keyboard.down("Shift");
  for (let i = 0; i < 6 && stayed; i++) {
    await page.keyboard.press("Tab");
    stayed = await focusInside(page, boxId);
  }
  await page.keyboard.up("Shift");
  check(`${label}: Tab and Shift+Tab stay inside`, stayed && seen.size > 1, `${seen.size} stops`);
};

const dialogs = async (viewport, name) => {
  const phone = Boolean(viewport.hasTouch);
  const { page, problems } = await openPage(viewport);
  await page.goto(`${base}/`, { waitUntil: "networkidle0" });
  await editorReady(page);
  await sleep(600);
  await shot(page, `${name}-editor`);

  if (phone) {
    // the bottom sheet
    await focus(page, "focusBtn");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.getElementById("side").classList.contains("open"));
    await sleep(500);
    await trapCheck(page, `${name} sheet`, "side");
    await page.keyboard.press("Escape");
    check(`${name} sheet: Escape closes and focus returns to the panels button`, !(await isOpen(page, "side")) && (await activeId(page)) === "focusBtn", await activeId(page));
    // laser dialog, reached through the sheet's Output group
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => document.getElementById("side").classList.contains("open"));
    await page.evaluate(() => document.querySelector('[data-sheet-tab="output"]').click());
    await sleep(500);
  }
  await focus(page, "laserBtn");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.getElementById("modal").classList.contains("open"));
  await sleep(500);
  check(`${name} laser: aria-modal is set`, await page.evaluate(() => document.getElementById("modal").getAttribute("aria-modal") === "true"));
  await trapCheck(page, `${name} laser`, "modal");
  await shot(page, `${name}-laser`);
  const tool = await page.evaluate(() => document.querySelector(".tool.on")?.dataset.tool);
  await page.keyboard.press("e"); // a shortcut for the card behind must not act through the dialog
  check(`${name} laser: card shortcuts are off while it is open`, (await page.evaluate(() => document.querySelector(".tool.on")?.dataset.tool)) === tool);
  await page.keyboard.press("Escape");
  const laserBack = phone ? "focusBtn" : "laserBtn";
  check(`${name} laser: Escape closes and focus returns to the opener`, !(await isOpen(page, "modal")) && (await activeId(page)) === laserBack, await activeId(page));

  // share dialog
  await focus(page, "shareBtn");
  await page.keyboard.press("Enter");
  await page.waitForFunction(() => document.getElementById("shareModal").classList.contains("open"), { timeout: 15000 });
  await sleep(600);
  check(`${name} share: aria-modal is set`, await page.evaluate(() => document.getElementById("shareModal").getAttribute("aria-modal") === "true"));
  await trapCheck(page, `${name} share`, "shareModal");
  await shot(page, `${name}-share`);
  // focus somewhere outside the dialog: Tab comes back in, and Escape still closes
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press("Tab");
  check(`${name} share: Tab from outside comes back in`, await focusInside(page, "shareModal"), await activeId(page));
  await page.evaluate(() => document.activeElement.blur());
  await page.keyboard.press("Escape");
  check(`${name} share: Escape closes with focus outside, and focus returns to Share`, !(await isOpen(page, "shareModal")) && (await activeId(page)) === "shareBtn", await activeId(page));
  check(`${name}: nothing reported by the browser`, problems.length === 0, problems.join(" | "));
  await page.close();
};

/* ---------- 3. focus rings ---------- */
const focusRings = async () => {
  const { page } = await openPage(DESKTOP);
  await page.goto(`${base}/`, { waitUntil: "networkidle0" });
  await editorReady(page);
  await page.keyboard.press("Tab"); // puts the browser in keyboard mode, so focus-visible applies
  const ids = ["title", "needles", "krows", "mainc", "contc", "sw", "cardRows"];
  const rings = await page.evaluate((list) => list.map((id) => {
    const el = document.getElementById(id);
    el.focus();
    const cs = getComputedStyle(el);
    return { id, style: cs.outlineStyle, width: parseFloat(cs.outlineWidth), visible: el.matches(":focus-visible") };
  }), ids);
  const bad = rings.filter((r) => !(r.visible && r.style === "solid" && r.width >= 2));
  check("fields show a focus ring with keyboard focus", bad.length === 0, bad.length ? JSON.stringify(bad) : ids.join(", "));
  await focus(page, "needles");
  await shot(page, "focus-ring-needles");
  await page.close();
};

/* ---------- 4. not found, headers ---------- */
const serverChecks = async () => {
  for (const path of ["/patterns/does-not-exist", "/patterns/%3Cnot%20an%20id%3E"]) {
    const res = await fetch(base + path);
    const html = await res.text();
    check(`${path} is a friendly 404`, res.status === 404 && html.includes("Pattern not found") && html.includes("Back to the editor"), `status ${res.status}`);
  }
  const res = await fetch(`${base}/`);
  const h = res.headers;
  const missing = ["x-content-type-options", "referrer-policy", "permissions-policy", "x-frame-options", "content-security-policy"].filter((k) => !h.get(k));
  check("security headers are sent on /", missing.length === 0 && !h.get("x-powered-by"), missing.length ? `missing ${missing.join(", ")}` : h.get("x-powered-by") ? "x-powered-by is still sent" : "");
};

/* ---------- 5. several shapes and Pathfinder ---------- */
const holes = (page) => page.evaluate(() => Number(document.getElementById("stHoles").textContent));
const selectedRows = (page) => page.evaluate(() => document.querySelectorAll("#layerList .layer.sel").length);
const rows = (page) => page.evaluate(() => [...document.querySelectorAll("#layerList .layer")].map((r) => r.className.replace("layer", "").trim() || "plain"));
const outlines = (page) => page.evaluate(() => [...document.querySelectorAll("#card .vecline")].map((p) => p.getAttribute("d")).join("|"));
/** Screen position of a point in card units (x stitches from the left, y rows from the bottom of the pattern). */
const at = (page, x, y) => page.evaluate((cx, cy) => {
  const g = document.querySelector("#card .editgrid").getBoundingClientRect(), rows = document.querySelectorAll("#card .editgrid line").length - 26;
  return { x: g.left + (cx / 24) * g.width, y: g.bottom - (cy / rows) * g.height };
}, x, y);
const press = async (page, key, mods = []) => {
  for (const m of mods) await page.keyboard.down(m);
  await page.keyboard.press(key);
  for (const m of [...mods].reverse()) await page.keyboard.up(m);
};
const dragOnCard = async (page, from, to) => {
  const a = await at(page, ...from), b = await at(page, ...to);
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.mouse.up();
};
const pf = (page, mode) => page.evaluate((m) => document.querySelector(`[data-pf="${m}"]`).click(), mode);

const pathfinderChecks = async () => {
  const { page, problems } = await openPage(DESKTOP);
  await page.goto(`${base}/`, { waitUntil: "networkidle0" });
  await page.evaluate(() => localStorage.clear());
  await page.reload({ waitUntil: "networkidle0" });
  await editorReady(page);
  await sleep(600);
  await focus(page, "card");
  await press(page, "v");
  await press(page, "a", ["Control"]);
  const all = await page.evaluate(() => document.querySelectorAll("#layerList .layer").length);
  check("Ctrl+A selects every shape, and the list shows it", (await selectedRows(page)) === all && all >= 2, `${await selectedRows(page)} of ${all}`);
  check("several selected: one box round each and the combined box", await page.evaluate(() => document.querySelectorAll("#card .selitem").length) === all);
  await press(page, "Escape");
  check("Escape deselects", (await selectedRows(page)) === 0);

  // a clean card with two overlapping squares: 6 x 6 cells each, overlapping by 3 x 3
  await page.evaluate(() => document.getElementById("clearBtn").click());
  await press(page, "r");
  await dragOnCard(page, [2, 40], [8, 46]);
  await press(page, "r");
  await dragOnCard(page, [5, 43], [11, 49]);
  check("two squares punch 63 holes", (await holes(page)) === 63, String(await holes(page)));
  const disabled = await page.evaluate(() => document.querySelector('[data-pf="unite"]').disabled);
  const shiftAt = await at(page, 3, 41);
  await page.keyboard.down("Shift");
  await page.mouse.click(shiftAt.x, shiftAt.y);
  await page.keyboard.up("Shift");
  check("Shift+click adds a shape; Pathfinder is off for one shape and on for two", disabled && (await selectedRows(page)) === 2 && !(await page.evaluate(() => document.querySelector('[data-pf="unite"]').disabled)));
  const want = { intersect: 9, minusFront: 27, exclude: 54, unite: 63, minusBack: 27 };
  const got = {};
  for (const mode of Object.keys(want)) {
    await pf(page, mode);
    got[mode] = await holes(page);
  }
  check("each Pathfinder mode punches the holes it should", Object.keys(want).every((m) => want[m] === got[m]), JSON.stringify(got));
  const listed = await rows(page);
  check("the list shows the compound with its two shapes indented", listed.length === 2 + 1 && listed[0].includes("cmp") && listed.filter((r) => r.includes("child")).length === 2, listed.join(", "));
  await press(page, "z", ["Control"]);
  check("undo puts back the previous mode (Unite)", (await holes(page)) === 63, String(await holes(page)));

  // group move by dragging, then one undo
  const before = await outlines(page);
  await dragOnCard(page, [6, 44], [9, 44]);
  const moved = await outlines(page);
  await press(page, "z", ["Control"]);
  check("dragging the compound moves its shapes, and one undo puts them back", moved !== before && (await outlines(page)) === before);
  // arrow keys: a run of nudges is one undo step
  await page.evaluate(() => document.querySelector('#layerList .layer.cmp .nm').click());
  await focus(page, "card");
  await press(page, "ArrowRight");
  await press(page, "ArrowRight", ["Shift"]);
  const nudged = await outlines(page);
  await press(page, "z", ["Control"]);
  check("arrow keys move the selection, and one undo takes back the run", nudged !== before && (await outlines(page)) === before);

  await page.evaluate(() => document.querySelector('#layerList .layer.cmp .nm').click());
  await page.evaluate(() => document.getElementById("pfExpand").click());
  const expanded = await rows(page);
  check("Expand bakes the compound into one path with the same holes", expanded.length === 1 && !expanded[0].includes("cmp") && (await holes(page)) === 63, expanded.join(", "));
  await press(page, "z", ["Control"]);
  await page.evaluate(() => document.querySelector('#layerList .layer.cmp .nm').click());
  await page.evaluate(() => document.getElementById("pfRelease").click());
  check("Release puts the two shapes back as layers", (await rows(page)).length === 2 && (await selectedRows(page)) === 2 && (await holes(page)) === 63);
  await press(page, "Escape");
  await press(page, "v");
  await dragOnCard(page, [13, 39], [6, 47]);
  check("a marquee on the Select tool selects every shape it touches", (await selectedRows(page)) === 2, String(await selectedRows(page)));
  await press(page, "Delete");
  check("Delete removes the selected shapes in one step, and undo brings them back", (await holes(page)) === 0 && (await press(page, "z", ["Control"]), await holes(page)) === 63);
  await shot(page, "pathfinder-desktop");
  check("pathfinder: nothing reported by the browser", problems.length === 0, problems.join(" | "));
  await page.close();

  // phone: Select multiple, then taps
  const phone = await openPage(PHONE);
  await phone.page.goto(`${base}/`, { waitUntil: "networkidle0" });
  await phone.page.evaluate(() => localStorage.clear());
  await phone.page.reload({ waitUntil: "networkidle0" });
  await editorReady(phone.page);
  await sleep(800);
  await phone.page.evaluate(() => document.querySelector('.tool[data-tool="select"]').click());
  const bar = await phone.page.evaluate(() => document.getElementById("selbar").classList.contains("on"));
  await phone.page.evaluate(() => document.querySelector('[data-selbar="multi"]').click());
  for (const [x, y] of [[12, 24.5], [1, 30]]) {
    const p = await at(phone.page, x, y);
    await phone.page.touchscreen.tap(p.x, p.y);
    await sleep(150);
  }
  const count = await phone.page.evaluate(() => document.getElementById("selbar").querySelector("[data-selcount]").textContent);
  check("phone: the Select multiple bar shows, and each tap adds a shape", bar && count === "2 selected", `bar ${bar}, ${count}`);
  await shot(phone.page, "pathfinder-phone");
  check("phone pathfinder: nothing reported by the browser", phone.problems.length === 0, phone.problems.join(" | "));
  await phone.page.close();
};

/* ---------- 6. library patterns (optional) ---------- */
const patterns = async ([a, b]) => {
  const { page, problems } = await openPage(DESKTOP);
  const saves = [];
  await page.setRequestInterception(true);
  page.on("request", (req) => {
    if (req.method() === "POST" && req.url().endsWith("/api/patterns")) saves.push(JSON.parse(req.postData() ?? "{}").id ?? null);
    req.continue();
  });
  const open = async (id, how) => {
    if (how === "load") await page.goto(`${base}/patterns/${id}`, { waitUntil: "networkidle0" });
    else await page.evaluate((p) => window.next.router.push(p), `/patterns/${id}`);
    await page.waitForFunction((want) => window.DME_DOC_ID === want && document.querySelectorAll("#rail .tool").length >= 14, { timeout: 15000 }, id);
    await sleep(400);
    return editorState(page);
  };
  const save = async () => {
    const n = saves.length;
    await page.evaluate(() => document.getElementById("libBtn").click());
    await page.waitForFunction(() => !document.getElementById("libBtn").disabled, { timeout: 15000 });
    return saves[n];
  };
  const first = await open(a, "load");
  check(`pattern ${a}: opens and saves to its own id`, first.tools === 14 && (await save()) === a, first.title);
  const second = await open(b, "push");
  check(`pattern ${b}: opened straight from ${a}, shows its own card and saves to its own id`, second.tools === 14 && second.title !== first.title && (await save()) === b, second.title);
  const again = await open(a, "push");
  check(`pattern ${a} again: its own card and id`, again.title === first.title && again.holes === first.holes && (await save()) === a, again.title);
  await page.evaluate(() => window.next.router.push("/"));
  await page.waitForFunction(() => window.DME_DOC_ID === undefined && document.querySelectorAll("#rail .tool").length >= 14, { timeout: 15000 });
  await sleep(400);
  check("back on the plain editor: saving creates a new pattern, not an update", (await save()) === null);
  check("patterns: nothing reported by the browser", problems.length === 0, problems.join(" | "));
  await page.close();
};

try {
  await remount();
  await dialogs(DESKTOP, "desktop");
  await dialogs(PHONE, "phone");
  await focusRings();
  await pathfinderChecks();
  await serverChecks();
  if (patternIds.length >= 2) await patterns(patternIds);
} catch (err) {
  check("checks ran to the end", false, err instanceof Error ? err.message : String(err));
} finally {
  await browser.close();
}
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed} of ${results.length} checks passed.`);
process.exit(failed ? 1 : 0);
