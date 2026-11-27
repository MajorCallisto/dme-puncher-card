import type { Config } from "tailwindcss";

/**
 * Brand system tokens. Type is only ever ink (black) or ink-inverse (white);
 * every other colour is a surface, a rule or a data colour.
 */
const config: Config = {
  content: ["./src/**/*.{ts,tsx}", "./sanity/**/*.{ts,tsx}"],
  theme: {
    extend: {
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
      },
      fontFamily: {
        replica: ['"Replica Std"', "Inter", "Arial", "sans-serif"],
        polaris: ['"Polaris Condensed"', '"Barlow Condensed"', '"Arial Narrow"', "sans-serif"],
        lyon: ['"Lyon Text"', "Georgia", "serif"],
      },
      borderRadius: { none: "0px", sm: "2px" },
      backgroundImage: {
        dusk: "linear-gradient(170deg,#002d72 0%,#004c9b 55%,#0077c8 100%)",
        sunset: "linear-gradient(160deg,#ffee00 0%,#ffdc00 40%,#ffc609 70%,#ffa300 100%)",
      },
    },
  },
  plugins: [],
};
export default config;
