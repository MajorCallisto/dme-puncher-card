import type { NextConfig } from "next";

const dev = process.env.NODE_ENV !== "production";

/** Sent with every response. */
const baseHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // the app uses none of these device features, so no page or embedded frame may ask for them
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()" },
];

/**
 * Content Security Policy for the app's own pages (everything except /studio).
 * - script-src: Next.js puts its page data in inline scripts, so 'unsafe-inline' stays; scripts can still only load from this site.
 * - style-src: the editor sizes the card and preview with inline styles.
 * - img-src / font-src: this site, plus blob: and data: for the share images and downloads the editor builds in the browser.
 * - connect-src: this site only (the two API routes). Development adds what hot reloading needs.
 * - frame-ancestors 'none': the app cannot be framed by another site (X-Frame-Options says the same to older browsers).
 */
const appCsp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self'${dev ? " ws: wss:" : ""}`,
  "worker-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  headers: async () => [
    { source: "/:path*", headers: baseHeaders },
    // The app itself: a strict policy, and no framing at all.
    {
      source: "/((?!studio(?:/|$)).*)",
      headers: [
        { key: "Content-Security-Policy", value: appCsp },
        { key: "X-Frame-Options", value: "DENY" },
      ],
    },
    // Sanity Studio loads its own scripts, styles and API hosts, so it is left out of the app's policy.
    // It may only be framed by this site.
    {
      source: "/studio/:path*",
      headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors 'self'" },
        { key: "X-Frame-Options", value: "SAMEORIGIN" },
      ],
    },
  ],
};

export default nextConfig;
