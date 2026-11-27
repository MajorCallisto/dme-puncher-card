"use client";

import { useEffect, useRef } from "react";
import { MARKUP } from "@/editor/markup";
import "@/editor/editor.css";

type PatternDoc = {
  id?: string;
  title: string;
  rows?: number;
  raster: string;
  layers: unknown[];
  tiling?: Record<string, boolean>;
  knit?: Record<string, unknown>;
};

declare global {
  interface Window {
    DME_SERVER?: boolean;
    DME_INITIAL?: PatternDoc;
    DME_DOC_ID?: string;
  }
}

/**
 * Mounts the editor. The engine is framework-free DOM + Canvas code; React only
 * provides the page and hands in an initial pattern when one is loaded from Sanity.
 */
export default function Editor({ initial }: { initial?: PatternDoc }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    window.DME_SERVER = true; // turns on email sending, plain downloads and "Save to library"
    if (initial) window.DME_INITIAL = initial;
    import("@/editor/engine").then((m) => m.mountEditor());
  }, [initial]);
  return <div ref={ref} className="dme-root" dangerouslySetInnerHTML={{ __html: MARKUP }} />;
}
