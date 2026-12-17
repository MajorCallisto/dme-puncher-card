# Changes Since the Claude Design Export

What has changed in this project since it was exported from the Claude Design live preview (the original export is kept locally in `reference/design/`). Use this list to bring the live preview up to date, so the next export does not undo these fixes. Sections 1 to 3 belong in the preview; section 4 is specific to the Next.js packaging; section 5 describes the phone and tablet layout, which replaces the preview's own.

## 1. Editor engine (`src/editor/engine.js`)

1. **Keyboard punching on the card.** The card is focusable. Arrow keys move a cell cursor (Shift moves four), Home and End jump to the first and last stitch, Page Up and Page Down move ten rows, and Space or Enter punches or clears the hole. The cursor outline shows only for keyboard focus, not mouse clicks.
2. **Screen-reader descriptions.** A polite live region announces each move ("Stitch 5, row 12: punched"). The card's label states the title, size and holes punched; the knit preview's label states the technique, needles, rows and holes.
3. **Tab is no longer captured.** Tab moves focus normally; "hide panels" moved to the **F** key. Space starts panning only when focus is not on a button, link, input, summary or tab.
4. **Text field keeps focus while typing.** The layer properties panel is not rebuilt while one of its fields has focus (typing in a text layer used to drop focus on every key).
5. **Swap main and contrast colours** (a ⇄ button between the two colour inputs).
6. **Thread lace preview.** Thread-only cells now render as see-through: a dark backdrop, a thin open V-stitch in the contrast colour (the fine thread), and the main yarn floating faintly behind. The technique note explains main as the thick yarn and contrast as the fine thread, and asks for the polarity to be checked against the KH260 manual.
7. **Laser export, text as strokes.** Row numbers and the vertical label are exported as single-line vector strokes (a built-in stroke font: digits, A to Z, common punctuation; uppercase only) instead of SVG `<text>`, which LightBurn does not import reliably.
8. **Laser export, colour layers.** Filled marks (start arrows, the block under stitch 1) moved to a blue `#0000ff` group, LightBurn layer 01 for Fill mode. Cuts stay red (layer 02); lines, row numbers and the label stay black (layer 00, Line mode).
9. **Faster first paint.** The knit preview draws in a task after the card appears, rather than during start-up.

## 2. Markup (`src/editor/markup.ts`)

1. **Sidebar order:** Fabric, Shape, Card, Layers, Output (Shape moved up from below Card).
2. **Card:** `role="application"`, `aria-roledescription="punch card"`, `tabindex="0"`, `aria-describedby` pointing to new keyboard help text; a visually hidden live region (`#a11yLive`).
3. **Canvases:** the background canvas is `aria-hidden`; the knit canvas has `role="img"` and a label.
4. **Swap button** (`#swapc`) between Main and Contrast.
5. **Focus button tooltip:** "Hide panels (F)".
6. **Output note:** explains the LightBurn layers (02 red cut, 00 black lines and text, 01 blue fill) and corrects the hole size to 3.4 mm.

## 3. Styles (`src/editor/editor.css`)

1. `.sr-only` utility, card focus ring, keyboard cursor style (`.kcursor`).
2. Reduced motion: animations off under `prefers-reduced-motion`.
3. Tap targets: tool buttons no longer shrink (`flex: 0 0 auto`); layer visibility checkboxes are 24 px.
4. Preset labels are 12 px (were under Sa11y's 10 px small-text limit).
5. Swap button style.

## 4. Next.js packaging only (not needed in the preview)

- Fonts self-hosted through `@fontsource` (Inter, Barlow Condensed, Latin subset) instead of Google Fonts links.
- Favicon (`src/app/icon.svg`).
- pnpm as the package manager (`package-lock.json` removed); README install commands updated.
- `.gitignore` extended; `reference/` kept out of the repository.

## 5. Phone and tablet layout

The editor now reflows for tablets and phones. It follows the behaviour of the preview's phone layout but is built differently: the existing elements are restyled at each breakpoint instead of adding phone-only copies.

**Breakpoints** (Tailwind screens in `tailwind.config.ts`)

| Width | Layout |
| --- | --- |
| Over 1100 px | Desktop, unchanged. |
| 901 to 1100 px | The same three columns with a 360 px panel column; the header drops the machine label and the stat captions; the zoom bar sits beside the tool rail. |
| 900 px and under | Card full screen; tool rail along the bottom; panels as a bottom sheet; laser and share dialogs full screen. |
| 900 px and under, and 520 px tall or less | Phone on its side: tools down the left edge, stats and tips hidden, zoom bar bottom right. |

**What is reused**

1. The side panel column is the bottom sheet. One group shows at a time: Fabric, Shape and layers, Card, Output.
2. The tool rail is the bottom bar, with every tool in it (two rows of seven on a phone, one row on a tablet in portrait).
3. The header's "hide panels" button opens the sheet on a phone. The F key does the same there.
4. The knit preview is the one in the Fabric panel. There is no thumbnail on the stage.

**New elements** (three, each shared and minimal)

1. A backdrop behind the sheet (`#scrim`).
2. A sheet header (`#sheetHead`): a handle, four buttons to switch panel group and a close button.
3. A pen bar (`#penbar`): Close shape, Leave open, Cancel. Touch has no double-click or Enter. It appears on phones, and on any screen when the pen's points are placed by touch or stylus.

**Structure**

1. The shell moved from an HTML string (`src/editor/markup.ts`, now removed) to JSX in `src/components/Editor.tsx`, with the same ids, class names and element order.
2. Layout and all responsive behaviour are Tailwind classes. The matching layout rules were removed from `editor.css`, which keeps the component looks. `editor.css` sits in a cascade layer so a Tailwind class on an element always takes precedence.
3. Inline styles in the shell became classes.

**Engine** (`src/editor/engine.js`)

1. Fit and centre measure the space left by the header, tips, zoom bar and tool rail, so none of them covers the card. Minimum zoom is 5% so a long card fits a phone on its side.
2. Two fingers pinch to zoom and pan; what the first finger started is undone.
3. Sheet focus handling: focus moves into the sheet, Tab stays inside it, Escape closes it and returns focus to the button that opened it.
4. A cancelled touch ends the current stroke.

**Fixes found along the way** (these also belong in the preview)

1. **Hole count changed between loads** (169 or 176 on the starting pattern). Text layers were rasterised before the web font had loaded. The card is now composed again when fonts finish loading, so the count is always 176.
2. **Share dialog Close button did not respond.** A style meant for the pencil's hover marker (`.ghost`) also matched the button and switched off its pointer events. The style is now scoped to the card.
3. **Reduced motion left the card off centre at start.** The reduced-motion rule gave every property a 0.01 ms transition, which delayed the card's resize by a frame. The transition duration is now zero.
4. Escape closes the laser dialog.

**Accessibility on phones:** tap targets are at least 44 px, text inputs are 16 px so iOS does not zoom on focus, safe-area insets are respected, and reduced motion still applies.

**Not yet checked on a real device:** iOS Safari's toolbar and safe areas, and real multi-touch. Testing so far is headless Chrome with touch emulation at 390 × 844, 360 × 740, 844 × 390, 820 × 1100, 1000 × 760 and 1440 × 900.

Results after the changes in sections 1 to 4 (not re-run since section 5): Lighthouse desktop 100 in every category; mobile 100 for accessibility, best practices and SEO (performance 71 to 80 on a throttled phone); Sa11y 0 errors and 0 warnings.

## 6. Pre-launch audit fixes (December 2, 2026)

Items 1 to 4 belong in the preview as well; the rest are specific to the Next.js packaging.

1. **The editor can be opened more than once in a visit.** Returning to the editor from the pattern library used to show an empty editor. The engine now tears itself down when the page is left (listeners, timers and saved globals) and starts cleanly each time, so each pattern opens with its own title and saves to its own record.
2. **Dialogs hold keyboard focus.** The laser and share dialogs move focus inside when they open, keep Tab inside, close on Escape and return focus to the button that opened them, the same way the phone's bottom sheet does.
3. **Fields show a focus ring.** Number, colour and name fields now show the same ring as buttons when reached by keyboard.
4. **The wayfinding mark.** The dot beside "DME Puncher Card" is now the DME wayfinding mark, a TMU Gold ring with a TMU Blue disc, in the header and on share images.
5. **Saving to the library is protected.** A save can only create a pattern or update an existing pattern; it can no longer touch other records. Requests must come from the app itself, are rate limited and have size limits.
6. **Email sharing is protected.** In production it stays off until `EMAIL_ALLOWLIST` is set. Requests must come from the app itself, are rate limited, and the attachment is checked to be a PNG.
7. **A missing or damaged pattern shows a "not found" page** instead of a server error.
8. **Security headers** are sent on every page (content security policy, no framing, referrer and permissions policies).
9. **Start-up on phones is lighter.** The knit preview, preset thumbnails and background animation wait until the card is on screen.
10. **Housekeeping.** Two unused packages and the unused card spec schema were removed; the Sanity Vision tool loads in development only; linting runs through the ESLint command line; `pnpm check:editor` runs the browser checks.
11. **Automated tests.** `pnpm test` runs 358 Jest tests of the pattern checks, the request guards, the two API routes, the saved pattern page, the editor shell and the laser file's text and outline helpers. No keys are needed and no real service is called. To make the laser helpers testable they moved, unchanged, from the engine into `src/editor/laser.ts`, which the engine imports; the preview can keep its own copy. A GitHub Actions workflow runs the typecheck, lint, tests and build on every pull request and on pushes to `main`. The engine itself and real-device behaviour are still checked in a browser and by hand.

Results after section 6, against a production build: 39 of 39 browser checks pass; Sa11y reports no errors or warnings; Lighthouse desktop is 100 in every category; Lighthouse mobile is 100 for accessibility, best practices and SEO, with performance 76 and 84 across two runs (71 and 79 before).

## 7. Vector Editing (December 16, 2026)

All of these belong in the preview as well.

1. **Layer rows keep their shape on hover and focus.** The name button in a layer row took the round style of the small row buttons, so its hover fill and keyboard focus ring were wide ellipses. Row controls are now rounded rectangles, and the name sits on the row's own hover.
2. **Panel buttons respond after using the card.** Pressing a button in the layers list or the layer properties moved focus off the card, and the card redrew every panel as it lost focus, so the first click after drawing landed on a button that had just been replaced. Leaving the card now only hides the keyboard cursor. Keyboard focus also stays on a layer row's control when the list redraws.
3. **Inverted layers.** Each layer row has an Invert button (and the layer properties an Invert chip) that makes the layer clear the holes it covers instead of punching them. Holes are worked out bottom to top: hand-painted holes first, then each layer in turn, so an inverted layer clears pencil holes and holes from the layers below, and layers above it can punch again. The card view, knit preview, laser file and share images all read the same result. Inverted layers are shown in italics in the list and with a dotted outline on the card. The setting is saved with the pattern (browser, file and library), copied with a layer and undone like any other change; older patterns open with every layer punching as before.
4. **Direct select (A).** Shows a shape's anchor points. Points can be dragged, added to the selection with Shift+click or a dragged box, nudged with the arrow keys and deleted (a path keeps at least two points). Each drag is one undo step.
5. **Curves.** Path points can carry Bézier handles. Direct select shows the handles of the selected points; dragging one reshapes the curve, keeping a smooth point's handles in line unless Alt is held. The pen makes a smooth point when dragged while placing it. Curves are drawn as true curves on the card and in the hole calculation. Paths saved before curves existed stay straight.
6. **Convert point (Shift+C).** Click a smooth point to make it a corner; drag from a corner to pull out smooth handles; drag a handle to move it on its own.
7. **Convert to path.** Rectangles, ellipses, polygons and stars have a Convert to path button that turns them into an editable path with the same outline (an ellipse becomes four smooth points), keeping the layer's name, transform, fill, outline, visibility and inverted setting. Editing a shape's points with Direct select or Convert point converts it automatically, in the same undo step.
8. **Shared rail buttons.** Select and Direct select, Marquee and Lasso, and Pen and Convert point each share a rail button with a flyout, as in Illustrator, so the rail keeps 14 buttons and its phone layout. The Select icon is now a filled arrow; Direct select is the outline arrow.
9. **New code.** The geometry (curves, flattening, the inverse transform, point edits, Convert to path and how layers combine) is in `src/editor/vector.ts`, and the tool keys moved to `src/editor/keys.ts`, both with Jest tests. The pattern checks in `src/lib/pattern.ts` accept the optional `inverted` flag and the optional `in` and `out` handles on path points.

**Not yet checked:** touch and stylus use of the new tools on a real device. Direct select's box selection and handle dragging were tested with a mouse in headless Edge.
