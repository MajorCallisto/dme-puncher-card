# DME Puncher Card

Design Brother KH260 punch cards in the browser: paint or draw on a 24-stitch card of 36 to 200 rows, start from any of the 15 factory cards, watch the fabric update in fair isle, tuck, slip, weave or thread lace, export a laser-cutter SVG of the whole card, and share a story-sized PNG.

This is the same app as the live preview, packaged as a Next.js project with the server pieces the preview can't have: real email sending and a Sanity pattern library.

## Run it

```bash
cp .env.example .env.local
pnpm install
pnpm dev             # http://localhost:3000
```

The project uses pnpm (`pnpm-lock.yaml`); Vercel picks it up from the lockfile.

Everything in the editor works with no keys. Email and the library switch on when their keys are set.

| Feature | Needs |
| --- | --- |
| Editor, knit preview, laser SVG, share images, Save / Copy / native share | nothing |
| **Email it to me** | `RESEND_API_KEY`, `EMAIL_FROM` (a sender on a domain verified with [Resend](https://resend.com)) |
| **Save to library**, `/patterns`, `/studio` | Sanity project id, dataset, `SANITY_WRITE_TOKEN` (until both are set there is no Save to library button and `/patterns` says the library isn't set up) |

**Before switching these on in production:**

- **Email needs `EMAIL_ALLOWLIST`.** In production the email route stays off until `EMAIL_ALLOWLIST` names who may receive shares, so the form cannot be used to send mail to strangers.
- **Both routes accept requests only from the app itself** (same origin), limit how often one address can call them, and cap the size of what they accept (1 MB for a pattern, 8 MB for a share image).
- **The rate limit is per server instance.** It resets on restart, and on serverless hosting each instance counts separately. A busy public deployment should move it to a shared store.
- **Saving can only change patterns.** A save with an id is applied only when that id is an existing `pattern` document.

## Cards, presets and editing

- **Card rows** (Card panel): 36 to 200 rows. Brother cards need at least 36 rows to loop round the reader. Shortening drops rows from the top; undo restores them.
- **Factory cards**: the 15 cards that came with the KH260 (No 1 – No 15, 36–60 rows), read hole by hole from a scan of the Brother KH260 factory punch cards (kept locally in `reference/`, which is not in the repository). Loading one sets the row count and replaces the design; undo goes back. Exporting one reproduces the factory card: overlaid on the scan, every hole lines up.
- **Shapes**: Ctrl (⌘ on Mac) + C / X / V copy, cut and paste the selected shape (each paste steps one stitch over and one row down); Ctrl+D duplicates. The shape clipboard survives reloads. With the marquee or lasso, Ctrl+C / Ctrl+V copy and paste punched holes instead.
- **Marquee and lasso** (M; M again switches): share one rail button. The corner triangle, a long press or a right-click shows both. Drag inside a selection to move it (Esc cancels); arrow keys nudge. Selections wrap round the edges.
- **Inverted layers**: the half-filled circle on a layer's row (or Invert in its properties) makes the layer clear the holes it covers instead of punching them. Layers work from the bottom of the list up: hand-painted holes first, then each layer in turn, so an inverted layer clears pencil holes and holes from the layers below it, and a layer above it can punch them again. An inverted layer is shown in italics in the list and with a dotted outline on the card.
- **Anchor points and curves**: see Vector Tools and Shortcuts below.

### Vector Tools and Shortcuts

Three rail buttons hold two tools each, as in Illustrator. Each button shows the tool chosen last; the corner triangle, a long press or a right-click shows both.

| Tool | Key | What it does |
| --- | --- | --- |
| Select | V | Selects, moves, scales and rotates whole shapes. |
| Direct select | A | Shows a shape's anchor points. Drag a point to move it, Shift+click to add points to the selection, or drag a box round them. Selected points show their handles: drag a handle to reshape the curve (a smooth point keeps its two handles in line; Alt+drag, ⌥ on a Mac, moves one on its own). Arrow keys nudge the selected points (Shift moves five rows or stitches) and Delete removes them (a path keeps at least two points). |
| Pen | P | Click to place a corner point; drag while placing a point to pull out handles and make it smooth. Double-click or Enter closes the path, Shift+Enter leaves it open, Esc cancels. |
| Convert point | Shift+C | Click a smooth point to make it a corner. Drag from a corner point to pull out smooth handles. Drag a handle to move it on its own. |

**Convert to path** (a button in the properties of a rectangle, ellipse, polygon or star) turns the shape into a path with the same outline: corners for the rectangle, polygon and star, and four smooth points for the ellipse. The layer keeps its name, position, size, rotation, fill, outline, visibility and inverted setting. Editing a shape's points with Direct select or Convert point converts it the same way the first time a point changes, in the same undo step. Type and uploaded SVG layers have no anchor points.

Every edit to points and handles is one undo step per drag (or per run of arrow-key nudges). Curves are cut as true curves: the holes they cover are worked out from the curve itself, so the card, the knit preview, the laser file and the share images all agree. Patterns saved before curves and inverted layers existed open unchanged: their paths stay straight and their layers punch holes as before.

The editor draws the real card from the same spec as the laser file: true 4.5 × 5 mm pitch, round punched holes, feed track, loop holes, punched end rows, indented ends, guide lines through stitches 1, 9 and 17, the row-1 line, start marks, row numbers and a name tab.

**Design / Factory** (bottom of the card area, or press L): Design puts row 1 at the bottom of the pattern for editing. Factory shows the holes exactly where the cut file puts them: as on Brother cards, row 1 sits seven rows above the bottom punched rows and the last seven pattern rows wrap round below it. Pencil and eraser work in both; shapes, the marquee and the lasso need Design. The line tool's shortcut is now I.

## Saving your work

Your work is saved as files you download and open:

- **Save** (Output panel, or Ctrl+S, ⌘S on Mac) downloads the pattern as `<title>.punchcard.json`: the card, layers, repeat sides, preview settings and card spec.
- **Open** (Output panel, or Ctrl+O, ⌘O on Mac), or dropping a file on the card, loads one back. The file is checked in the browser with the same rules as the library; a damaged file, or one from a newer version, is refused and the card is left alone. Undo goes back.
- The browser also keeps your latest work between visits (this browser only).

Nothing is stored online unless the pattern library is set up (see the table above).

**Hide panels** (the button at the top right, or F): leaves only the card and that button; F, Escape or the button brings everything back. On a phone the same button opens the panels sheet.

## Phone and tablet

The same page reflows by breakpoint. There is no separate mobile build and no second set of controls.

| Width | Layout |
| --- | --- |
| Over 1100 px | Desktop: tool rail on the left, card in the middle, panels on the right. |
| 901 to 1100 px | The same three columns with a slimmer panel column and a pared-down header. |
| 900 px and under | The card takes the whole screen. The tool rail runs along the bottom, and the panels open as a bottom sheet from the panels button in the header (Fabric, Shape and layers, Card, Output). The laser and share dialogs go full screen. |
| 900 px and under, and 520 px tall or less | A phone on its side: the tools sit down the left edge, the stats are hidden and the zoom bar sits bottom right. |

Touch: one finger draws with the active tool; two fingers pinch to zoom and drag to pan, and whatever the first finger had started is undone. The pen tool shows a Close shape / Leave open / Cancel bar when its points are placed by touch. Escape, the close button or a tap outside closes the sheet.

The breakpoints are Tailwind screens (`tablet`, `phone`, `phone-landscape`, and `desk` for desktop-only states) defined in `tailwind.config.ts`, and the layout classes are in `src/components/Editor.tsx`.

## Sharing

The share sheet (header › Share) renders six 1080 × 1920 PNGs: Sticker, Sticker with dark type, Card and Swatch (all transparent), plus Dusk and Daylight (with backgrounds). Each one shows the app name, a crop of the live fabric, a miniature of the punch card with its holes actually cut out, and the pattern's stats.

- **Instagram Story** uses the Web Share API with the PNG as a file. On iOS Safari and Android Chrome this opens the system share sheet, where Instagram is listed. Where file sharing isn't supported (most desktop browsers), it saves the PNG and tells you how to add it to a Story. A transparent PNG drops into a Story as a sticker.
- **Copy to clipboard** writes the PNG to the clipboard (Safari and Chromium browsers).
- **Save image** downloads the PNG.
- **Email it to me** posts the PNG to `/api/share/email`, which sends it as an attachment through Resend. The address is remembered in the browser.
- **More** appears where the browser can share files, and opens the system share sheet.

Note: Strava's direct "post to Instagram Story" button uses Instagram's native iOS/Android API. A website can't call that, so the web version goes through the system share sheet instead. If you wrap this in a native app later, Instagram's Stories sharing API takes the same transparent PNG as a sticker.

## Laser output

Laser card › choose options › Download SVG. The file is in millimetres with two groups:

- `#cut` (red 0.1 mm hairlines): the card outline as one closed path, every pattern hole, the feed holes on every row, the four pairs of loop holes, and the two fully punched rows at each end.
- `#engrave` (black): guide lines through stitches 1, 9 and 17, a line under row 1, start marks, row numbers outside the right feed track and a label. "Engrave a full grid" adds a cell grid if you want one.

### The card geometry

Measured from 15 scanned Brother KH260 factory cards (the scan is kept locally in `reference/`, not in the repository), with the 4.5 mm column pitch as the scale. Every measurement agreed across the scans to within about ±0.1 mm.

| | mm |
| --- | --- |
| Width (body) | 140.9 |
| Length, 60-row pattern | 321.3 (64 rows) |
| Column pitch / row pitch | 4.5 / 5.0 |
| Pattern hole Ø / feed hole Ø / loop hole Ø | 3.4 / 2.9 / 3.4 |
| Edge → feed hole centre | 13.17 each side |
| Left feed hole → stitch 1 | 5.43 |
| End edge → first row | 3.15 |
| Loop holes | 7.26 outside each feed track, centred 0.5 and 2.5 rows in from each end |
| End indent | 1.0 in on each side for 20.25 from each end, then a 1.4 step out to full width |
| Corner radius | 2.5 |

A card is the pattern rows plus two fully punched rows at each end. To join it into a loop, overlap the ends by 4 rows so both pairs of loop holes line up, then snap. The punched rows let the other end's pattern read straight through, so the repeat is seamless.

**Check before the first real cut:** the row pitch. The feed holes have to mesh with the machine's sprocket wheel, and a small error adds up along the card. The scans read 4.95–4.98 mm; published figures and the overall card length point to 5.0, which is the default. Cut the **Blank test card**, measure from the first feed hole to the 61st (should be 300.0 mm), and feed it through the reader. Card spec (mm) in the laser dialog edits every value, and "Changing the width scales everything else with it" rescales the whole card from one measurement.

## Code map

| Path | What it is |
| --- | --- |
| `src/editor/engine.js` | The editor: card model, rasterizer, tools, marquee, knit renderer, laser SVG, share images. Plain DOM + Canvas, no framework. |
| `src/components/Editor.tsx` | The editor's shell as JSX, with its layout and breakpoints as Tailwind classes. Mounts the engine and sets `window.DME_SERVER` so server features switch on. |
| `src/editor/editor.css` | Component styles (buttons, chips, the card, dialogs), built on the Brand system tokens in `:root`. Held in a cascade layer so Tailwind classes always win. |
| `tailwind.config.ts` | Brand tokens and the editor's breakpoints. |
| `src/app/api/share/email/route.ts` | Email it to me (Resend). |
| `src/app/api/patterns/route.ts` | Save to library (Sanity). |
| `src/app/patterns/` | Library list, and `/patterns/[id]` to reopen a saved pattern in the editor. |
| `src/lib/api-guard.ts` | Shared checks for the two API routes: same origin, rate limit, capped body size. |
| `src/lib/pattern.ts` | The stored pattern's shape and limits, validated on save and on load. |
| `src/lib/pattern-file.ts` | Save and Open: the pattern file format, its checks (built on `pattern.ts`) and the file name. |
| `src/editor/laser.ts` | Pure helpers for the laser file, used by the engine: number formatting, the card outline and the stroke font for row numbers and the label. |
| `src/editor/vector.ts` | Pure geometry for vector layers: curved path segments, flattening, SVG path data, the layer transform and its inverse, anchor point edits, Convert to path and the way layers (including inverted ones) combine into holes. |
| `src/editor/keys.ts` | Shortcut labels for the platform and the single-key tool shortcuts. |
| `src/editor/selection.ts` | Pure helpers for the marquee and lasso: selection cells and masks, wrapping, moving, flipping, copy and paste, the lasso test and the outline. |
| `*.test.ts`, `*.test.tsx` | Jest tests, each beside the file it covers. Set up in `jest.config.mjs` and `jest.setup.ts`. |
| `sanity/` | Sanity client and the `pattern` schema; studio at `/studio` (the Vision query tool loads in development only). |
| `scripts/check-editor.mjs` | Browser checks: returning to the editor, dialogs and focus, keyboard focus rings, the not-found page and security headers. |

`engine.js` was generated from the live preview and still finds its elements by id and class name, so keep those when editing the shell. Over time, the natural refactor is to move pieces of the engine (knit renderer, laser export, share renderer) into typed modules; each is already a self-contained function.

Checks: `pnpm typecheck`, `pnpm lint` (ESLint with the Next.js rules; `eslint.config.mjs`) and `pnpm test` (see Tests below). For the browser checks, run `pnpm build`, start the app with `pnpm start -p 3320`, then run `pnpm check:editor http://localhost:3320` in a second terminal.

## Tests

```bash
pnpm test            # run every test once
pnpm test:watch      # re-run tests as files change
pnpm test:ci         # run once with a coverage report, as the CI workflow does
```

The tests use Jest with the Next.js preset. They need no keys and no `.env` file, and they never reach a real service: the Sanity clients and the mail service are replaced with stand-ins, and any other network call fails the test.

**What is covered**

| Area | What the tests check |
| --- | --- |
| `src/lib/pattern.ts` | Row counts (36 and 200 accepted, 35 and 201 refused), raster length and characters, title clean-up and length, layer shapes and limits (including inverted layers and curve handles), repeat settings, preview and card spec settings, library ids, and reading stored patterns, including damaged ones. |
| `src/lib/api-guard.ts` | The same-origin check (matching and foreign origins, a missing `Origin`, proxies, `ALLOWED_ORIGINS`), the rate limit (up to the limit, blocked after, reset after the window, behaviour when full), the size-capped body reader (under, at and over the cap, and a `Content-Length` that does not match the body) and the error replies. |
| `POST /api/patterns` | Every refusal (501, 403, 415, 400, 413, 429, 404, 502), that a new pattern is always created as a `pattern` with only the known fields, and that an update looks the id up first and changes nothing unless it is an existing pattern. |
| `POST /api/share/email` | Every refusal (501, 403, 400, 413, 429, 502), the production allowlist, the PNG check on the file's first bytes, and that the message sent to Resend carries the cleaned title, a file name built by the server and the image unchanged. |
| `/patterns/[id]` | An id that cannot be a library id never reaches Sanity; a missing or unreadable pattern, or Sanity not answering, gives the "not found" page; a readable pattern is handed to the editor. |
| `src/components/Editor.tsx` | The shell has every element the engine looks up by id, and React starts and stops the engine at the right times. |
| `src/editor/laser.ts` | Number formatting, the card outline path and the stroke font. |
| `src/lib/pattern-file.ts` | Save and Open round trip, refused files (not JSON, damaged, newer version, too large), defaults and file names. |
| `src/editor/keys.ts` | Shortcut labels: Ctrl, Alt, Shift off Apple platforms; ⌘, ⌥, ⇧ on them. The tool keys, including A for Direct select and Shift+C for Convert point. |
| `src/editor/vector.ts` | Curve segments and flattening, SVG path data, the transform and its inverse, moving points and handles, smooth and corner points, deleting points, Convert to path (including the ellipse's four curves) and combining layers with inverted ones. |
| `src/editor/selection.ts` | Marquee and lasso cells, hit testing across the edges, moves and flips that wrap round the card, the lasso's cell test, copy and paste with a mask, and the outline of a selection. |

**What is not covered**

- **The editor engine** (`src/editor/engine.js`): drawing, tools, the knit preview, the laser file as a whole and the share images. It depends on a real browser's canvas and layout, so it is checked in a browser by `pnpm check:editor` rather than in Jest.
- **Real devices**: iOS Safari, Android Chrome and real multi-touch still need checking by hand.
- **Real services**: no test sends an email or writes to Sanity. Check both once against the real accounts after setting the keys.
- **The library list** (`/patterns`) and the Sanity Studio.

The workflow in `.github/workflows/ci.yml` runs the typecheck, lint, tests and build on every pull request and on pushes to `main`.

## Deploy

Any Next.js host works (Vercel, Netlify, a Node server). Add the environment variables from `.env.example`, and add your site's URL to the Sanity project's CORS origins.
