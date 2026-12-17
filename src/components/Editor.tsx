"use client";

import { useEffect, type ReactNode } from "react";
import { mountEditor } from "@/editor/engine";
import type { PatternDoc } from "@/lib/pattern";
import "@/editor/editor.css";


declare global {
  interface Window {
    DME_SERVER?: boolean;
    DME_LIBRARY?: boolean;
    DME_INITIAL?: PatternDoc;
    DME_DOC_ID?: string;
  }
}

/*
 * Layout classes.
 *
 * The editor is one tree that reflows by breakpoint (see `screens` in tailwind.config.ts):
 * unprefixed classes are the desktop layout, `tablet:` slims the three columns, `phone:` turns the
 * tool rail into a bottom bar and the side panels into a bottom sheet, and `phone-landscape:` moves
 * the tools to the left edge. Component looks (buttons, chips, the card) stay in editor.css; ids and
 * the plain class names (`rail`, `stage`, `side`, `panel` and so on) are what engine.js looks up.
 */
const cx = (...parts: (string | false | undefined)[]) => parts.filter(Boolean).join(" ");

/** Controls the engine builds at runtime (layer rows, property fields, chips): 44px targets and 16px inputs on a phone. */
const PHONE_CONTROLS = cx(
  "phone:[&_label.f_input]:min-h-11 phone:[&_label.f_input]:text-[16px]",
  "phone:[&_label.f_select]:min-h-11 phone:[&_label.f_select]:text-[16px]",
  "phone:[&_label.c]:min-h-11 phone:[&_.chip]:min-h-11",
  "phone:[&_.layer_button]:min-h-11 phone:[&_.layer_button]:min-w-11 phone:[&_summary]:py-3",
);

const APP = cx(
  "group/app relative z-[1] grid h-full grid-cols-[76px_minmax(0,1fr)_450px] grid-rows-[76px_1fr]",
  // focus mode (hide panels): the card takes the whole window; editor.css hides the header's contents, the tips and the bars
  "desk:[&.focus]:grid-cols-[0_minmax(0,1fr)_0] desk:[&.focus]:grid-rows-[0_1fr]",
  "tablet:grid-cols-[76px_minmax(0,1fr)_360px]",
  "phone:block phone:h-dvh phone:overflow-hidden",
);

const HEADER = cx(
  "col-span-full flex items-center gap-[22px] px-7",
  "tablet:gap-3 tablet:px-[18px]",
  // phone: a fixed band over the card; only its controls take touches
  "phone:pointer-events-none phone:fixed phone:inset-x-0 phone:top-0 phone:z-[6] phone:grid",
  "phone:grid-cols-[auto_minmax(0,1fr)_auto_auto] phone:gap-x-2.5 phone:gap-y-0 phone:pb-[18px]",
  "phone:pl-[max(14px,env(safe-area-inset-left))] phone:pr-[max(14px,env(safe-area-inset-right))]",
  "phone:pt-[calc(10px+env(safe-area-inset-top))]",
  "phone:bg-[linear-gradient(var(--ground)_62%,rgba(255,253,246,0))] phone:[&>*]:pointer-events-auto",
  "phone-landscape:pb-2.5",
);
const MACHINE = cx(
  "machine tablet:hidden",
  // phone: a caption that sits inside the bottom of the (44px tall) name field and lets taps through to it
  "phone:!pointer-events-none phone:relative phone:z-[1] phone:col-start-2 phone:row-start-2 phone:block phone:truncate",
  "phone:bg-transparent phone:p-0 phone:text-xs phone:font-normal phone:text-muted",
);
const NAME = cx(
  "name tablet:min-w-0 tablet:flex-[1_1_120px]",
  "phone:col-start-2 phone:row-span-2 phone:row-start-1 phone:-ml-1.5 phone:h-11 phone:w-full phone:rounded-lg phone:bg-transparent",
  "phone:px-1.5 phone:pb-[18px] phone:pt-0 phone:text-[17px] phone:font-medium phone:leading-tight phone:shadow-none phone:focus:bg-white",
);
const SHARE_BTN = "sharebtn phone:col-start-3 phone:row-span-2 phone:row-start-1 phone:m-0 phone:h-11";
const FOCUS_BTN = "focusbtn phone:col-start-4 phone:row-span-2 phone:row-start-1 phone:m-0 phone:size-11";
const STATS = cx(
  "stats phone:col-span-full phone:row-start-3 phone:mt-3 phone:gap-2 phone:overflow-x-auto",
  "phone:[scrollbar-width:none] phone:[&::-webkit-scrollbar]:hidden phone-landscape:hidden",
);
const STAT = "stat phone:flex-none phone:px-3 phone:py-[5px]";

/** The tool rail: a column on the left, two rows along the bottom on a phone, three columns on the left in phone landscape. */
const RAIL = cx(
  "rail mb-6 ml-[18px] mt-2 flex max-h-[calc(100%-40px)] w-[52px] flex-col items-center gap-[3px] self-start",
  "justify-self-start overflow-auto rounded-[14px] bg-panel p-1.5 shadow-soft backdrop-blur-[10px]",
  "[scrollbar-width:none] [transition:transform_.45s_var(--ease),opacity_.35s] [&::-webkit-scrollbar]:hidden",
  "desk:group-[.focus]/app:pointer-events-none desk:group-[.focus]/app:-translate-x-[120%] desk:group-[.focus]/app:opacity-0",
  "phone:fixed phone:inset-x-3 phone:bottom-[calc(12px+env(safe-area-inset-bottom))] phone:z-[5] phone:m-0 phone:mx-auto",
  "phone:grid phone:max-h-none phone:w-auto phone:max-w-[720px] phone:grid-cols-7 phone:gap-0.5 phone:rounded-[18px]",
  "phone:sm:grid-cols-[repeat(14,minmax(0,1fr))]",
  // the engine fills the rail after the first paint: its final size (two rows of seven tools, or one of fourteen) is
  // reserved so it does not jump
  "phone:min-h-[102px] phone:min-w-[min(332px,calc(100vw-24px))] phone:sm:min-h-14 phone:sm:min-w-[min(654px,calc(100vw-24px))]",
  "phone-landscape:min-h-0 phone-landscape:min-w-0",
  "phone-landscape:inset-x-auto phone-landscape:bottom-auto phone-landscape:left-[max(12px,env(safe-area-inset-left))]",
  "phone-landscape:top-[calc(58px+env(safe-area-inset-top))] phone-landscape:mx-0 phone-landscape:grid-cols-3",
  "phone-landscape:max-h-[calc(100dvh-66px-env(safe-area-inset-top))] phone-landscape:overflow-y-auto",
);

const STAGE = "stage group/stage touch-none phone:fixed phone:inset-0 phone:z-[1] phone:overscroll-none";
// at least as tall as the stage, so the zoom bar is already at the bottom before the card is drawn
const BOARD = "board min-h-full phone:pt-[45vh]";

/** Where the tips, the selection bar and the pen bar sit on a phone: one slot under the header. */
const PHONE_SLOT = cx(
  "phone:fixed phone:left-3 phone:top-[calc(var(--slot-top)+env(safe-area-inset-top))] phone:m-0",
  "phone:[--slot-top:112px] phone-landscape:[--slot-top:60px]",
);
const HINT = cx(
  "hint sticky left-[112px] top-0 z-[2] mb-[18px] inline-flex w-fit max-w-[760px] items-center gap-2.5 rounded-pill",
  "bg-panel px-[18px] py-2 text-[13px] shadow-soft backdrop-blur-[8px] [&.off]:hidden",
  "desk:group-[.focus]/app:left-5",
  PHONE_SLOT,
  // two lines are reserved so the card never has to move when the tip changes
  "phone:min-h-12 phone:max-w-[calc(100vw-24px)] phone:rounded-2xl phone:py-0.5 phone:pl-3.5 phone:pr-0.5 phone:text-xs",
  "phone:leading-[1.4] phone:group-has-[.ctxbar.on]/stage:hidden phone-landscape:hidden",
);
const HINT_CLOSE = "x phone:size-11 phone:flex-none phone:text-lg";
/** Contextual bars over the card: the marquee's selection actions and the pen's finish actions. */
const CTX_BAR = cx(
  "ctxbar fixed left-[112px] top-[142px] z-[3] -mt-2 mb-4 hidden w-fit items-center gap-2 rounded-pill bg-panel py-2 pl-4",
  "pr-2.5 shadow-soft backdrop-blur-[6px] [&.on]:flex",
  "desk:group-[.focus]/app:left-5",
  PHONE_SLOT,
  "phone:right-3 phone:w-auto phone:overflow-x-auto phone:whitespace-nowrap phone:py-0.5 phone:[scrollbar-width:none]",
  "phone:[&::-webkit-scrollbar]:hidden phone:[&_.chip]:flex-none",
  "phone-landscape:left-[calc(176px+env(safe-area-inset-left))]",
);
const ZOOM = cx(
  "zoom sticky bottom-3 right-[470px] z-[3] float-right -mt-14",
  "desk:group-[.focus]/app:right-5",
  // tablet: pinned beside the tool rail, clear of the narrower stage's scrolling
  "tablet:fixed tablet:bottom-3 tablet:left-[92px] tablet:right-auto tablet:float-none tablet:m-0 tablet:group-[.focus]/app:left-5",
  "phone:fixed phone:bottom-[calc(122px+env(safe-area-inset-bottom))] phone:left-1/2 phone:right-auto phone:z-[4]",
  "phone:float-none phone:m-0 phone:-translate-x-1/2 phone:whitespace-nowrap",
  "phone:sm:bottom-[calc(76px+env(safe-area-inset-bottom))]",
  "phone:[&>button]:size-11 phone:[&_.seg_button]:h-11",
  "phone-landscape:bottom-[calc(10px+env(safe-area-inset-bottom))] phone-landscape:left-auto",
  "phone-landscape:right-[max(12px,env(safe-area-inset-right))] phone-landscape:translate-x-0",
);
const ZOOM_INPUT = "phone:h-11 phone:w-[52px] phone:text-[16px]";

const SCRIM = cx(
  "pointer-events-none fixed inset-0 z-[19] hidden bg-[rgba(255,253,246,.5)] opacity-0 backdrop-blur-[10px]",
  "transition-opacity duration-300 phone:block [&.on]:pointer-events-auto [&.on]:opacity-100",
);
/** The panels: a column on the right; on a phone the same element is the bottom sheet (closed until `.open`). */
const SIDE = cx(
  "side group/side flex flex-col gap-3.5 overflow-auto pb-7 pl-2.5 pr-5 pt-1",
  "[scrollbar-width:none] [transition:transform_.45s_var(--ease),opacity_.35s] [&::-webkit-scrollbar]:hidden",
  "desk:group-[.focus]/app:pointer-events-none desk:group-[.focus]/app:translate-x-[110%] desk:group-[.focus]/app:opacity-0",
  "phone:invisible phone:fixed phone:inset-x-0 phone:bottom-0 phone:z-20 phone:mx-auto phone:block phone:max-h-[86dvh]",
  "phone:w-full phone:max-w-[640px] phone:translate-y-[105%] phone:overscroll-contain phone:rounded-t-[26px] phone:bg-ground",
  "phone:px-4 phone:pb-[calc(20px+env(safe-area-inset-bottom))] phone:pt-0 phone:shadow-sheet",
  // closing hides the sheet only after it has slid away; opening shows it at once so focus can move in
  "phone:[transition:transform_.42s_var(--ease),visibility_0s_.42s] phone:[&.open]:visible phone:[&.open]:translate-y-0",
  "phone:[&.open]:[transition:transform_.42s_var(--ease)]",
  "phone-landscape:max-h-[92dvh]",
);
const SHEET_HEAD = cx(
  "sticky top-0 z-[4] hidden items-center gap-2 pb-3 pt-[22px] phone:flex",
  "bg-[linear-gradient(var(--ground)_80%,rgba(255,253,246,0))]",
);
const SHEET_CLOSE = "flex size-11 flex-none items-center justify-center rounded-full bg-white text-[22px] leading-none text-brand-blue shadow-soft";
const SHEET_TABS = [
  { id: "fabric", label: "Fabric", name: "Fabric" },
  { id: "shape", label: "Shape", name: "Shape and layers" },
  { id: "card", label: "Card", name: "Card" },
  { id: "output", label: "Output", name: "Output" },
] as const;
type SheetId = (typeof SHEET_TABS)[number]["id"];
/** In the sheet a panel loses its own card and shows only when its group is the open one (`data-sheet` on the sheet). */
const PANEL_IN_SHEET = "phone:hidden phone:animate-none phone:rounded-none phone:bg-transparent phone:p-0 phone:pb-2 phone:shadow-none phone:[backdrop-filter:none]";
const PANEL_SHOWN: Record<SheetId, string> = {
  fabric: "phone:group-data-[sheet=fabric]/side:block",
  shape: "phone:group-data-[sheet=shape]/side:block",
  card: "phone:group-data-[sheet=card]/side:block",
  output: "phone:group-data-[sheet=output]/side:block",
};
const panel = (group: SheetId, extra?: string) => cx("panel", PANEL_IN_SHEET, PANEL_SHOWN[group], extra);
const PANEL_TITLE = "phone:hidden";

/** Dialogs: centred cards on a desktop, full screen on a phone. */
const DIALOG_FULL = "phone:h-dvh phone:w-full phone:max-w-[640px] phone:rounded-none";
const LASER_HEAD = cx(
  "flex items-center gap-[22px] border-b border-line px-6 py-4",
  "phone:gap-2.5 phone:px-4 phone:pb-3 phone:pt-[calc(12px+env(safe-area-inset-top))]",
);
const LASER_BODY = cx(
  "body phone:grid-cols-1 phone:grid-rows-[40dvh_minmax(0,1fr)]",
  "phone-landscape:grid-cols-2 phone-landscape:grid-rows-[minmax(0,1fr)]",
);
const LASER_ASIDE = "phone:border-l-0 phone:border-t phone:border-line phone:px-4 phone:pb-[calc(20px+env(safe-area-inset-bottom))] phone:pt-4";
const SHARE_HEAD = cx(
  "flex items-center justify-between gap-[22px] bg-[#232325] px-[18px] py-4",
  "phone:px-3.5 phone:pb-3 phone:pt-[calc(12px+env(safe-area-inset-top))]",
);
const TARGET_ICON = "ic phone:size-[52px]";
const TOAST = cx(
  "toast phone:bottom-[calc(180px+env(safe-area-inset-bottom))] phone:whitespace-nowrap",
  "phone:sm:bottom-[calc(134px+env(safe-area-inset-bottom))] phone-landscape:bottom-[calc(66px+env(safe-area-inset-bottom))]",
);

const iconProps = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor" } as const;

/**
 * Pathfinder shape modes, Illustrator style: a back square (top left) and a front square (bottom right); the filled area is
 * what punches. Labels and tooltips come from src/editor/pathfinder.ts (the engine sets them); these are the fallbacks.
 */
const BACK = "M3.5 3.5h11v11h-11z", FRONT = "M9.5 9.5h11v11h-11z";
const PF_MODES: { id: string; label: string; icon: ReactNode }[] = [
  { id: "unite", label: "Unite", icon: <path d="M3.5 3.5h11v6h6v11h-11v-6h-6z" fill="currentColor" /> },
  { id: "minusFront", label: "Minus front", icon: <><path d="M3.5 3.5h11v6h-5v5h-6z" fill="currentColor" /><path d={FRONT} strokeDasharray="2 1.6" /></> },
  { id: "intersect", label: "Intersect", icon: <><path d={BACK} /><path d={FRONT} /><path d="M9.5 9.5h5v5h-5z" fill="currentColor" /></> },
  { id: "exclude", label: "Exclude", icon: <path d={`${BACK} ${FRONT}`} fill="currentColor" fillRule="evenodd" /> },
  { id: "minusBack", label: "Minus back", icon: <><path d="M14.5 9.5h6v11h-11v-6h5z" fill="currentColor" /><path d={BACK} strokeDasharray="2 1.6" /></> },
];

/**
 * Mounts the editor. The engine is framework-free DOM + Canvas code; React renders the shell once,
 * hands in an initial pattern when one is loaded from Sanity, and then leaves the DOM to the engine.
 */
/** `library`: the server found the pattern library set up (project id and write token), so "Save to library" is offered. */
const Editor = ({ initial, library = false }: { initial?: PatternDoc; library?: boolean }) => {
  // The effect depends on the pattern's content, not the object: a server re-render that sends the same pattern again
  // must not restart the editor and lose what has been drawn since.
  const initialJson = initial ? JSON.stringify(initial) : "";
  useEffect(() => {
    let teardown: (() => void) | undefined;
    // The engine is imported with the page rather than on demand, so it is ready as soon as React is. Starting it from a
    // timer gives hydration and the engine's start-up a task each instead of one long one that would hold up input.
    const timer = window.setTimeout(() => {
      window.DME_SERVER = true; // turns on email sending and plain downloads
      window.DME_LIBRARY = library; // and "Save to library", when the library is set up
      if (initialJson) window.DME_INITIAL = JSON.parse(initialJson) as PatternDoc;
      else delete window.DME_INITIAL;
      delete window.DME_DOC_ID;
      // mountEditor() returns its teardown: it removes every listener and timer, resets the shell and clears the globals above
      teardown = mountEditor();
    }, 0);
    // Unmounting before the timer fires cancels the start; after it, the teardown runs. Either way strict mode's
    // mount, unmount, mount and every later visit to the editor start clean.
    return () => {
      window.clearTimeout(timer);
      teardown?.();
    };
  }, [initialJson, library]);

  return (
    <div className={cx("dme-root touch-manipulation", PHONE_CONTROLS)}>
      <canvas id="bg" aria-hidden="true" />
      <div id="app" className={APP}>
        <header className={HEADER}>
          <div className="mark phone:row-span-2">
            {/* DME wayfinding mark: a gold ring (#ffdc00) with a blue disc (#004c9b); the disc radius is the ring's ÷ φ² (0.382) */}
            <svg className="size-[26px] flex-none animate-[grow_.8s_var(--ease)_both]" viewBox="0 0 200 200" aria-hidden="true">
              <circle cx="100" cy="100" r="100" fill="#ffdc00" />
              <circle cx="100" cy="100" r="38.2" fill="#004c9b" />
            </svg>
            <h1 className="phone:hidden">DME Puncher Card</h1>
          </div>
          <span className={MACHINE}>Brother KH260 · 24 stitch</span>
          <input className={NAME} id="title" defaultValue="Untitled pattern" aria-label="Pattern name" />
          <button className={SHARE_BTN} id="shareBtn" title="Share a picture of this pattern">
            <svg {...iconProps} width="17" height="17" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 15V4m0 0L8 8m4-4l4 4" />
              <path d="M5 12v6a2 2 0 002 2h10a2 2 0 002-2v-6" />
            </svg>
            Share
          </button>
          <button className={FOCUS_BTN} id="focusBtn" title="Hide panels (F)" aria-label="Hide panels">
            <svg {...iconProps} width="18" height="18" strokeWidth="1.7" strokeLinecap="round">
              <rect x="3" y="5" width="18" height="14" rx="3" />
              <path d="M8 5v14M16 5v14" />
            </svg>
          </button>
          <div className={STATS}>
            <div className={STAT}>
              {/* room for three digits, so the header does not move when the count arrives */}
              <b id="stHoles" className="inline-block min-w-[3ch] text-right">0</b>
              <span className="tablet:hidden phone:inline">holes</span>
            </div>
            <div className={STAT}>
              <b id="stRows">24 × 60</b>
              <span className="tablet:hidden">stitches × rows</span>
            </div>
            <div className={STAT}>
              <b id="stLayers">0</b>
              <span className="tablet:hidden phone:inline">layers</span>
            </div>
          </div>
        </header>

        <nav className={RAIL} id="rail" aria-label="Tools" />

        <main className={STAGE}>
          <div className={HINT} id="hint">
            {/* the tip for the starting tool, the same words the engine writes (TOOLS in engine.js), so the bar is its final size from the first paint */}
            <span id="hintText" className="phone:line-clamp-2">
              <b className="font-medium text-brand-blue">Pencil</b> &nbsp; Paint holes by hand. Drag to draw.
            </span>
            <button className={HINT_CLOSE} id="hintClose" title="Hide tips">
              ×
            </button>
          </div>
          <div className={cx("marqbar", CTX_BAR)} id="marqbar">
            <span className="eyebrow">Selection</span>
            <button className="chip" data-m="fill">Fill</button>
            <button className="chip" data-m="clear">Clear</button>
            <button className="chip" data-m="invert">Invert</button>
            <button className="chip" data-m="fliph">Flip H</button>
            <button className="chip" data-m="flipv">Flip V</button>
            <button className="chip" data-m="copy">Copy</button>
            <button className="chip" data-m="paste">Paste</button>
            <button className="chip" data-m="none">Deselect</button>
          </div>
          {/* Touch has no double-click or Enter, so the pen's finish actions get a bar (shown by the engine for touch and on phones). */}
          <div className={CTX_BAR} id="penbar">
            <span className="eyebrow">Pen</span>
            <button className="chip" data-pen="close">Close shape</button>
            <button className="chip" data-pen="open">Leave open</button>
            <button className="chip" data-pen="cancel">Cancel</button>
          </div>
          {/* Touch has no Shift or Ctrl: Select multiple makes each tap add or take away a shape (shown by the engine with the Select tool on phones and for touch). */}
          <div className={CTX_BAR} id="selbar">
            <span className="eyebrow" data-selcount>Shapes</span>
            <button className="chip" data-selbar="multi" aria-pressed="false">Select multiple</button>
            <button className="chip" data-selbar="all">Select all</button>
            <button className="chip" data-selbar="none">Deselect</button>
          </div>
          <div className={BOARD} id="board">
            <div className="cardwrap">
              <svg className="card" id="card" role="application" aria-roledescription="punch card" tabIndex={0} aria-label="Punch card editor" aria-describedby="cardHelp" />
            </div>
            <p id="cardHelp" className="sr-only">
              Use the arrow keys to move between holes; hold Shift to move four at a time. Home and End jump to the first and last stitch; Page Up and Page Down move ten rows. Press Space or Enter to punch or clear the hole.
            </p>
            <div id="a11yLive" className="sr-only" aria-live="polite" />
          </div>
          <div className={ZOOM} id="zoom">
            <div className="seg">
              <button id="layoutDesign" className="on" title="Row 1 at the bottom of the pattern (L)">Design</button>
              <button id="layoutFactory" title="Holes exactly where the cut file puts them: row 1 seven rows up (L)">Factory</button>
            </div>
            <button id="zOut" title="Zoom out (−)">−</button>
            <button id="zFit" title="Fit to window">Fit</button>
            <input id="zPct" className={ZOOM_INPUT} defaultValue="100%" aria-label="Zoom percent" />
            <button id="zIn" title="Zoom in (+)">+</button>
          </div>
        </main>

        {/* Phone only: the backdrop behind the bottom sheet. */}
        <div className={SCRIM} id="scrim" />
        <section className={SIDE} id="side" aria-label="Panels" data-sheet="fabric">
          {/* Phone only: the sheet's handle, the panel switcher and its close button. */}
          <div className={SHEET_HEAD} id="sheetHead">
            <i aria-hidden="true" className="absolute left-1/2 top-[9px] -ml-[19px] h-1 w-[38px] rounded-sm bg-grey-light" />
            <div role="group" aria-label="Panels" className="flex min-w-0 flex-1 gap-1 overflow-x-auto py-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
              {SHEET_TABS.map((t) => (
                <button key={t.id} className="chip flex-none px-3" data-sheet-tab={t.id} aria-label={t.name} aria-pressed="false">
                  {t.label}
                </button>
              ))}
            </div>
            <button className={SHEET_CLOSE} id="sheetClose" aria-label="Close panels">
              ×
            </button>
          </div>

          <div className={panel("fabric")}>
            <h2 className={PANEL_TITLE}>Fabric</h2>
            <div className="tabs tablet:[&_button]:whitespace-nowrap tablet:[&_button]:px-1 phone:[&_button]:min-h-11" id="tech" role="tablist">
              <button role="tab" data-t="fairisle" className="on">Fair isle</button>
              <button role="tab" data-t="tuck">Tuck</button>
              <button role="tab" data-t="slip">Slip</button>
              <button role="tab" data-t="weave">Weave</button>
              <button role="tab" data-t="lace">Lace</button>
            </div>
            <div className="fabric" id="fabric">
              <div className="fscroll phone:h-[230px]" id="fscroll">
                <canvas id="knit" role="img" aria-label="Knit preview" />
              </div>
              <div className="sweep" />
              <div className="zoom fz phone:[&>button]:size-11">
                <button id="fzOut" title="Zoom out">−</button>
                <button id="fzFit" title="Fit width">Fit</button>
                <input id="fzPct" className={ZOOM_INPUT} defaultValue="100%" aria-label="Preview zoom percent" />
                <button id="fzIn" title="Zoom in">+</button>
              </div>
            </div>
            <p className="note mt-2" id="techNote" />
            <div className="row mt-3">
              <label className="f">
                Needles
                <input type="number" id="needles" defaultValue="114" min="24" max="200" />
              </label>
              <label className="f">
                Rows
                <input type="number" id="krows" defaultValue="90" min="10" max="400" />
              </label>
              <label className="f">
                Main
                <input type="color" id="mainc" defaultValue="#fdfbf5" />
              </label>
              <button className="chip swapc phone:min-w-11" id="swapc" type="button" title="Swap main and contrast" aria-label="Swap main and contrast colours">
                ⇄
              </button>
              <label className="f">
                Contrast
                <input type="color" id="contc" defaultValue="#00a9ef" />
              </label>
              <label className="c self-end">
                <input type="checkbox" id="repeats" />
                Show repeats
              </label>
            </div>
            <div className="row">
              <span className="eyebrow">Yarns</span>
              <div className="swatches phone:gap-1 phone:[&_.sw]:size-11" id="swatches" />
            </div>
          </div>

          <div className={panel("shape", "[animation-delay:.1s]")}>
            <h2 className={PANEL_TITLE}>Shape</h2>
            <div className="row">
              <button className="chip on" id="fillChip">Fill</button>
              <button className="chip" id="strokeChip">Outline</button>
              <label className="f">
                Width
                <input type="number" id="sw" defaultValue="1" min="0.5" step="0.5" max="6" />
              </label>
            </div>
            <div className="row mt-3">
              <span className="eyebrow">Repeat</span>
              <button className="chip on" data-side="left">Left</button>
              <button className="chip on" data-side="right">Right</button>
              <button className="chip on" data-side="top">Top</button>
              <button className="chip on" data-side="bottom">Bottom</button>
            </div>
            <p className="note">With a side on, anything drawn past that edge comes back in on the other side, so the knit repeat is seamless.</p>
          </div>

          <div className={panel("card", "[animation-delay:.2s]")}>
            <h2 className={PANEL_TITLE}>Card</h2>
            <div className="row">
              <label className="f" htmlFor="cardRows">
                Card rows
                <input type="number" id="cardRows" min="36" max="200" step="1" defaultValue="60" />
              </label>
              <p className="note m-0 min-w-[160px] flex-1" id="rowsNote">
                36 to 200 rows. Shortening the card drops rows from the top.
              </p>
            </div>
            <h3 className="sub">Brother KH260 factory cards</h3>
            <div className="presets tablet:grid-cols-4 phone:grid-cols-5" id="presets" />
          </div>

          <div className={panel("shape", "[animation-delay:.3s] phone:mt-[18px]")}>
            <h2 className="phone:mb-2.5 phone:text-sm">Layers</h2>
            {/* Pathfinder: combines the selected shapes into a live compound (the engine enables the buttons and sets their tooltips) */}
            <h3 className="sub mt-0" id="pfHead">Pathfinder</h3>
            <div className="pf mb-1" id="pathfinder" role="toolbar" aria-labelledby="pfHead">
              {PF_MODES.map((m) => (
                <button key={m.id} className="pfb phone:h-11 phone:w-12" data-pf={m.id} aria-label={m.label} aria-pressed="false" disabled>
                  <svg {...iconProps} strokeWidth="1.3" aria-hidden="true">{m.icon}</svg>
                </button>
              ))}
              <span className="sep" aria-hidden="true" />
              <button className="chip" id="pfRelease" disabled title="Put the shapes back as separate layers">Release</button>
              <button className="chip" id="pfExpand" disabled>Expand</button>
            </div>
            <p className="note mb-3 mt-1" id="pfNote" />
            <div className="layers" id="layerList" />
            <div id="props" />
          </div>

          <div className={panel("output")}>
            <h2 className={PANEL_TITLE}>Output</h2>
            <div className="row">
              <button className="btn primary" id="laserBtn">
                <svg width="18" height="18" {...iconProps} strokeWidth="2">
                  <path d="M12 3v12m0 0l-4-4m4 4l4-4M4 17v3h16v-3" />
                </svg>
                Laser card
              </button>
              {/* Save downloads the pattern as a file and Open reads one back; nothing is stored online (titles set by the engine) */}
              <button className="btn" id="saveBtn">Save</button>
              <button className="btn" id="openBtn">Open</button>
              <button className="btn" id="undoBtn">Undo</button>
              <button className="btn" id="flattenBtn" title="Bake vector layers into hand-drawn holes">Flatten</button>
              <button className="btn" id="clearBtn">Clear</button>
              <button className="btn" id="libBtn" hidden>Save to library</button>
            </div>
            <p className="note" id="cardNote" />
            <input type="file" id="svgfile" accept=".svg,image/svg+xml" hidden />
            <input type="file" id="patternfile" accept=".json,application/json" hidden />
          </div>
        </section>
      </div>

      <div className="modal" id="modal" role="dialog" aria-modal="true" aria-label="Laser output">
        <div className={cx("sheet", DIALOG_FULL)}>
          <header className={LASER_HEAD}>
            <span className="eyebrow">Laser output</span>
            <h2 className="text-[20px]" id="modalTitle">Card</h2>
            <button className="btn ml-auto" id="closeModal">Close</button>
          </header>
          <div className={LASER_BODY}>
            <div className="view phone:p-3.5" id="laserView" />
            <aside className={LASER_ASIDE}>
              <div className="legend">
                <i />
                Cut: outline, pattern holes, sprocket holes
              </div>
              <div className="legend">
                <i className="e" />
                Engrave: guide lines, row numbers, start marks, label
              </div>
              <details className="spec">
                <summary>Card spec (mm)</summary>
                <div className="specgrid" id="specgrid" />
                <label className="c">
                  <input type="checkbox" id="specScale" />
                  Changing the width scales everything else with it
                </label>
                <p className="note">
                  Measured from 15 scanned Brother KH260 factory cards, scaled from the 4.5 mm column pitch. Rows are 5 mm apart; the feed holes must match the machine’s sprocket wheel, so check that one first.
                </p>
                <button className="chip" id="specReset">Reset to defaults</button>
              </details>
              <label className="c">
                <input type="checkbox" id="optMark" defaultChecked />
                Engrave markings
              </label>
              <label className="c">
                <input type="checkbox" id="optSprock" defaultChecked />
                Cut feed holes
              </label>
              <label className="c">
                <input type="checkbox" id="optBlank" />
                Blank test card (no pattern) — cut this first and check it feeds
              </label>
              <div className="note" id="cutSheet" />
              <button className="btn primary hidden" id="dlBtn">Download SVG</button>
              <button className="btn" id="copyBtn">Copy SVG</button>
              <p className="note">
                Red 0.1 mm hairlines cut (LightBurn layer 02); black lines and the row numbers and label, exported as single-line strokes, engrave in Line mode (layer 00); the blue start marks engrave in Fill mode (layer 01). The two fully punched rows at each end are the overlap: when the ends are snapped together the pattern reads straight through them.
              </p>
              <p className="note">Hole pitch 4.5 × 5 mm, 3.4 mm holes. Adjust in the spec if a real card measures differently.</p>
            </aside>
          </div>
        </div>
      </div>

      <div className="modal" id="shareModal" role="dialog" aria-modal="true" aria-label="Share pattern">
        <div className={cx("share", DIALOG_FULL)}>
          <header className={SHARE_HEAD}>
            <button className="btn ghost phone:min-h-11" id="shareClose">Close</button>
            <h2>Share pattern</h2>
            <span className="w-[72px]" />
          </header>
          <div className="shots phone:px-[16%] phone:py-4" id="shots" />
          <div className="dots" id="shotDots" />
          <div className="shareto phone:pb-[calc(20px+env(safe-area-inset-bottom))]">
            <h3>Share to</h3>
            <div className="targets phone:gap-1.5">
              <button className="target" id="tgInsta">
                <span className={cx(TARGET_ICON, "insta")}>
                  <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="#fff" strokeWidth="1.9">
                    <rect x="3.5" y="3.5" width="17" height="17" rx="5" />
                    <circle cx="12" cy="12" r="4" />
                    <circle cx="17.2" cy="6.8" r="1" fill="#fff" stroke="none" />
                  </svg>
                </span>
                Instagram
                <br />
                Story
              </button>
              <button className="target" id="tgCopy">
                <span className={TARGET_ICON}>
                  <svg {...iconProps} width="22" height="22" strokeWidth="1.8">
                    <rect x="8" y="8" width="12" height="12" rx="2.5" />
                    <path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2" />
                  </svg>
                </span>
                Copy to
                <br />
                clipboard
              </button>
              <button className="target" id="tgSave">
                <span className={TARGET_ICON}>
                  <svg {...iconProps} width="22" height="22" strokeWidth="1.8" strokeLinecap="round">
                    <circle cx="12" cy="12" r="8.5" />
                    <path d="M12 7.5v8m0 0l-3.2-3.2M12 15.5l3.2-3.2" />
                  </svg>
                </span>
                Save
                <br />
                image
              </button>
              <button className="target" id="tgEmail">
                <span className={TARGET_ICON}>
                  <svg {...iconProps} width="22" height="22" strokeWidth="1.8" strokeLinejoin="round">
                    <rect x="3.5" y="5.5" width="17" height="13" rx="2.5" />
                    <path d="M4.5 7l7.5 6 7.5-6" />
                  </svg>
                </span>
                Email
                <br />
                it to me
              </button>
              <button className="target" id="tgMore" hidden>
                <span className={TARGET_ICON}>
                  <svg {...iconProps} width="22" height="22" strokeWidth="1.8" strokeLinecap="round">
                    <path d="M12 15V4m0 0L8 8m4-4l4 4" />
                    <path d="M5 12v6a2 2 0 002 2h10a2 2 0 002-2v-6" />
                  </svg>
                </span>
                More
              </button>
            </div>
            <form className="emailbox" id="emailBox" hidden>
              <label className="f" htmlFor="emailTo">
                Send to
                <input type="email" id="emailTo" placeholder="you@example.com" required autoComplete="email" />
              </label>
              <button className="btn primary" type="submit" id="emailSend">Send</button>
              <p className="note" id="emailNote" />
            </form>
            <p className="note" id="shareNote" />
          </div>
        </div>
      </div>
      <div className={TOAST} id="toast" />
    </div>
  );
};

export default Editor;
