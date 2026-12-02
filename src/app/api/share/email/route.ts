import { NextResponse } from "next/server";
import { clientIp, jsonError, rateLimit, readBody, sameOrigin, tooManyRequests } from "@/lib/api-guard";
import { cleanTitle } from "@/lib/pattern";

/**
 * "Email it to me": receives the share PNG from the share sheet and sends it as an attachment.
 * Uses Resend's HTTP API (no SDK needed). Set RESEND_API_KEY and EMAIL_FROM (a sender on a domain
 * you've verified with Resend). Swap the fetch for Postmark, SES or SMTP if you prefer.
 *
 * In production EMAIL_ALLOWLIST is required: without a list of permitted recipients the endpoint
 * would send mail from your domain to any address a caller names, so it stays switched off (501).
 */
const MAX_BYTES = 8 * 1024 * 1024; // the image
const MAX_BODY = MAX_BYTES + 64 * 1024; // the image plus the form's other fields and boundaries
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const RATE = { limit: 5, windowMs: 10 * 60_000 }; // emails per address per ten minutes, per server instance

const allowlist = () => (process.env.EMAIL_ALLOWLIST ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

export const POST = async (req: Request) => {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!key || !from) return jsonError("Email isn’t set up on this server yet (RESEND_API_KEY / EMAIL_FROM).", 501);
  const allow = allowlist();
  if (process.env.NODE_ENV === "production" && !allow.length) {
    return jsonError("Email is switched off on this server until EMAIL_ALLOWLIST names who may receive shares.", 501);
  }
  if (!sameOrigin(req)) return jsonError("This endpoint only accepts requests from the app itself.", 403);
  const rate = rateLimit(`email:${clientIp(req)}`, RATE.limit, RATE.windowMs);
  if (!rate.ok) return tooManyRequests(rate.retryAfter);

  const contentType = req.headers.get("content-type") ?? "";
  if (!/^multipart\/form-data\b/i.test(contentType)) return jsonError("The share couldn’t be read.", 400);
  // Content-Length is checked before the body is read, and the read stops as soon as it runs over
  const raw = await readBody(req, MAX_BODY).catch(() => new Uint8Array());
  if (!raw) return jsonError("The image is too large to email.", 413);
  let form: FormData;
  try {
    form = await new Response(raw, { headers: { "content-type": contentType } }).formData();
  } catch {
    return jsonError("The share couldn’t be read.", 400);
  }

  const toField = form.get("to");
  const to = typeof toField === "string" ? toField.trim() : "";
  const titleField = form.get("title");
  const title = (cleanTitle(typeof titleField === "string" ? titleField : undefined) ?? "Untitled pattern").replace(/[<>&"']/g, "");
  const image = form.get("image");

  if (to.length > 254 || !EMAIL_RE.test(to)) return jsonError("That email address doesn’t look right.", 400);
  if (!(image instanceof Blob) || image.size === 0) return jsonError("No image was attached.", 400);
  if (image.size > MAX_BYTES) return jsonError("The image is too large to email.", 413);
  // The type the browser declared is not trusted: the file has to start with the PNG signature
  const bytes = new Uint8Array(await image.arrayBuffer());
  if (!PNG_MAGIC.every((b, i) => bytes[i] === b)) return jsonError("The attachment must be a PNG image.", 400);

  // Restricts who can receive mail (for example only your own address), so the form cannot be used to send spam.
  if (allow.length && !allow.includes(to.toLowerCase())) return jsonError("This address isn’t allowed to receive shares.", 403);

  // The attachment's name is built here from the title; the name the client sent is ignored
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "").slice(0, 60);
  const filename = `${slug || "pattern"}-dme-puncher-card.png`;
  const content = Buffer.from(bytes).toString("base64");

  let res: Response;
  try {
    res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from,
        to: [to],
        subject: `${title} · DME Puncher Card`,
        html: `<p>Here’s your pattern <b>${title}</b>, ready for your Story.</p><p>The PNG is attached at 1080 × 1920.</p>`,
        text: `Here’s your pattern "${title}". The PNG is attached at 1080 × 1920.`,
        attachments: [{ filename, content, content_type: "image/png" }],
      }),
    });
  } catch {
    return jsonError("The mail service couldn’t be reached. Try again shortly.", 502);
  }

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    console.error("Resend error", res.status, detail.slice(0, 500));
    return jsonError("The mail service refused the message. Try again shortly.", 502);
  }
  return NextResponse.json({ ok: true });
};
