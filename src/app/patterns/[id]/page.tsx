import type { Viewport } from "next";
import { notFound } from "next/navigation";
import { libraryConfigured, sanityClient, sanityConfigured } from "@sanity-root/client";
import Editor from "@/components/Editor";
import { isPatternId, parseStoredPattern, type PatternDoc } from "@/lib/pattern";

export const revalidate = 0;
// The editor draws edge to edge on a phone and pads itself with the safe-area insets.
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

/**
 * Loads one library pattern, checked and ready for the editor. Every way this can fail gives null,
 * and so the "Pattern not found" page: an id that cannot be a library id (Sanity is not asked),
 * Sanity not configured or not answering, no such pattern, or a stored card that cannot be read.
 */
const loadPattern = async (id: string): Promise<PatternDoc | null> => {
  if (!sanityConfigured || !isPatternId(id)) return null;
  try {
    const doc = await sanityClient.fetch<unknown>(`*[_type == "pattern" && _id == $id][0]{title, rows, raster, layers, tiling, knit}`, { id });
    return parseStoredPattern(id, doc);
  } catch {
    return null;
  }
};

const PatternPage = async ({ params }: { params: Promise<{ id: string }> }) => {
  const { id } = await params;
  const initial = await loadPattern(id);
  if (!initial) notFound();
  // keyed by id: moving from one pattern to another builds a fresh editor rather than reusing the last one's
  return <Editor key={id} initial={initial} library={libraryConfigured} />;
};

export default PatternPage;
