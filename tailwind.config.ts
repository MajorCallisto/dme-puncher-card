import type { Config } from "tailwindcss";

/**
 * Brand system tokens. Type is only ever ink (black) or ink-inverse (white);
 * every other colour is a surface, a rule or a data colour.
 */
const config: Config = {
  // engine.js builds the tool rail and layer rows at runtime, so its class names are scanned too
  content: ["./src/**/*.{ts,tsx,js}", "./sanity/**/*.{ts,tsx}"],
  theme: {
    extend: {
      /**
       * Editor breakpoints, desktop first: unprefixed classes are the desktop layout (over 1100px).
       * Order matters: later screens win, so each narrower layout overrides the one before it.
       *   desk             over 900px: tool rail on the left, panels on the right (used for desktop-only states)
       *   tablet           1100px and under: the same three columns, slimmer
       *   phone            900px and under: card full screen, tools along the bottom, panels as bottom sheets
       *   phone-landscape  a phone on its side: tools down the left, no stats, zoom bar bottom right
       */
      screens: {
        desk: { min: "901px" },
        tablet: { max: "1100px" },
        phone: { max: "900px" },
        "phone-landscape": { raw: "(max-width: 900px) and (max-height: 520px)" },
      },
      colors: {
        ink: "#000000",
        "ink-inverse": "#ffffff",
        "brand-blue": "#004c9b",
        "brand-yellow": "#ffdc00",
        navy: "#002d72",
        "blue-mid": "#0077c8",
        sky: "#00a9ef",
        "sky-light": "#5bc2f4",
        orange: "#ffa300",
        gold: "#ffc609",
        lemon: "#ffee00",
        grey: "#999999",
        "grey-light": "#d9d9d9",
        // editor surfaces and rules (the same values as the custom properties in editor.css)
        ground: "#fffdf6",
        panel: "rgba(255,255,255,.78)",
        line: "rgba(0,76,155,.10)",
        "line-strong": "rgba(0,76,155,.22)",
        muted: "#555555",
      },
      fontFamily: {
        replica: ['"Replica Std"', "Inter", "Arial", "sans-serif"],
        polaris: ['"Polaris Condensed"', '"Barlow Condensed"', '"Arial Narrow"', "sans-serif"],
        lyon: ['"Lyon Text"', "Georgia", "serif"],
      },
      borderRadius: { none: "0px", sm: "2px", panel: "18px", pill: "999px" },
      boxShadow: {
        soft: "0 10px 30px rgba(0,76,155,.08),0 2px 6px rgba(0,76,155,.05)",
        sheet: "0 -20px 60px rgba(0,45,114,.16)",
        dialog: "0 40px 90px rgba(0,45,114,.2)",
      },
      transitionTimingFunction: { soft: "cubic-bezier(.22,.61,.36,1)" },
      backgroundImage: {
        dusk: "linear-gradient(170deg,#002d72 0%,#004c9b 55%,#0077c8 100%)",
        sunset: "linear-gradient(160deg,#ffee00 0%,#ffdc00 40%,#ffc609 70%,#ffa300 100%)",
      },
    },
  },
  plugins: [],
};
export default config;
