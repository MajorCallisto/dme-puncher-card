import { sanityClient } from "@sanity-root/client";
import Editor from "@/components/Editor";

export const revalidate = 0;

export default async function PatternPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const doc = await sanityClient.fetch<{ title: string; rows?: number; raster: string; layers: string; tiling: Record<string, boolean>; knit: string } | null>(
    `*[_type == "pattern" && _id == $id][0]{title, rows, raster, layers, tiling, knit}`,
    { id },
  );
  if (!doc) return <main style={{ padding: 32 }}>Pattern not found.</main>;
  return <Editor initial={{ id, title: doc.title, rows: doc.rows ?? 60, raster: doc.raster, layers: JSON.parse(doc.layers || "[]"), tiling: doc.tiling, knit: JSON.parse(doc.knit || "{}") }} />;
}
