import { NextResponse } from "next/server";
import { writeClient } from "@sanity-root/client";
import { clientIp, jsonError, rateLimit, readBody, sameOrigin, tooManyRequests } from "@/lib/api-guard";
import { cleanKnit, cleanSpec, cleanTitle, isPatternId, isRaster, isRows, parseLayers, parseTiling } from "@/lib/pattern";

/**
 * Saves a pattern to the Sanity library. The write token stays on the server.
 *
 * The endpoint is public, so everything about a request is checked before the token is used:
 * it must come from this site, stay under the rate limit and the size caps, and carry a well-formed
 * pattern. An `id` updates an existing document only when that document is a pattern; the caller can
 * never choose a document's type or id.
 */
const MAX_BODY = 1024 * 1024; // the whole request
const MAX_LAYERS_JSON = 768 * 1024; // vector layers, as stored
const MAX_SMALL_JSON = 4 * 1024; // preview settings and card spec, each
const RATE = { limit: 20, windowMs: 60_000 }; // saves per address per minute, per server instance

export const POST = async (req: Request) => {
  if (!process.env.SANITY_WRITE_TOKEN) return jsonError("Library isn’t set up yet (SANITY_WRITE_TOKEN).", 501);
  if (!sameOrigin(req)) return jsonError("This endpoint only accepts requests from the app itself.", 403);
  const rate = rateLimit(`patterns:${clientIp(req)}`, RATE.limit, RATE.windowMs);
  if (!rate.ok) return tooManyRequests(rate.retryAfter);
  if (!/^application\/json\b/i.test(req.headers.get("content-type") ?? "")) return jsonError("Send the pattern as JSON.", 415);

  const raw = await readBody(req, MAX_BODY).catch(() => new Uint8Array());
  if (!raw) return jsonError("That pattern is too large to save.", 413);
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return jsonError("That pattern couldn’t be read.", 400);
  }
  if (typeof body !== "object" || body === null || Array.isArray(body)) return jsonError("That pattern couldn’t be read.", 400);
  const input = body as Record<string, unknown>;

  const rows = input.rows ?? 60;
  if (!isRows(rows) || !isRaster(input.raster, rows)) return jsonError("That pattern couldn’t be read.", 400);
  const title = cleanTitle(input.title);
  if (title === null) return jsonError("The pattern name must be text.", 400);
  const tiling = parseTiling(input.tiling);
  if (!tiling) return jsonError("The repeat settings must be four true or false values: left, right, top and bottom.", 400);
  const layerList = parseLayers(input.layers);
  if (!layerList) return jsonError("The pattern’s layers couldn’t be read.", 400);
  const knitSettings = cleanKnit(input.knit);
  const cardSpec = cleanSpec(input.spec);
  if (!knitSettings || !cardSpec) return jsonError("The pattern’s settings couldn’t be read.", 400);
  const layers = JSON.stringify(layerList);
  const knit = JSON.stringify(knitSettings);
  const spec = JSON.stringify(cardSpec);
  if (layers.length > MAX_LAYERS_JSON || knit.length > MAX_SMALL_JSON || spec.length > MAX_SMALL_JSON) {
    return jsonError("That pattern is too large to save.", 413);
  }

  // Only these fields are ever written. `_type` and `_id` are set here, never taken from the request.
  const fields = { title, rows, raster: input.raster, layers, tiling, knit, spec };
  const id = input.id;
  if (id !== undefined && id !== null && !isPatternId(id)) return jsonError("That isn’t a library pattern.", 400);

  try {
    if (isPatternId(id)) {
      const existing = await writeClient.fetch<{ _type?: string } | null>(`*[_id == $id][0]{_type}`, { id });
      if (existing?._type !== "pattern") return jsonError("That pattern is no longer in the library.", 404);
      const saved = await writeClient.patch(id).set(fields).commit();
      return NextResponse.json({ id: saved._id });
    }
    const saved = await writeClient.create({ _type: "pattern", ...fields });
    return NextResponse.json({ id: saved._id });
  } catch (err) {
    console.error("Sanity save failed", err instanceof Error ? err.message : err);
    return jsonError("The library couldn’t be reached. Try again shortly.", 502);
  }
};
