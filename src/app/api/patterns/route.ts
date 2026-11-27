import { NextResponse } from "next/server";
import { writeClient } from "@sanity-root/client";

/** Saves a pattern to Sanity. The write token stays on the server. */
export async function POST(req: Request) {
  if (!process.env.SANITY_WRITE_TOKEN) {
    return NextResponse.json({ error: "Library isn’t set up yet (SANITY_WRITE_TOKEN)." }, { status: 501 });
  }
  const body = await req.json().catch(() => null);
  const rows = Number(body?.rows ?? 60);
  if (!body || !Number.isInteger(rows) || rows < 36 || rows > 200 || typeof body.raster !== "string" || body.raster.length !== 24 * rows || /[^01]/.test(body.raster)) {
    return NextResponse.json({ error: "That pattern couldn’t be read." }, { status: 400 });
  }
  const doc = {
    _type: "pattern",
    title: String(body.title || "Untitled pattern").slice(0, 120),
    rows,
    raster: body.raster,
    layers: JSON.stringify(body.layers ?? []),
    tiling: body.tiling ?? { left: true, right: true, top: true, bottom: true },
    knit: JSON.stringify(body.knit ?? {}),
    spec: JSON.stringify(body.spec ?? {}),
  };
  const saved = body.id ? await writeClient.patch(body.id).set(doc).commit() : await writeClient.create(doc);
  return NextResponse.json({ id: saved._id });
}
