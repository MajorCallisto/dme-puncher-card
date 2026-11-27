import { NextResponse } from "next/server";

/**
 * "Email it to me": receives the share PNG from the share sheet and sends it as an attachment.
 * Uses Resend's HTTP API (no SDK needed). Set RESEND_API_KEY and EMAIL_FROM (a sender on a domain
 * you've verified with Resend). Swap the fetch for Postmark, SES or SMTP if you prefer.
 */
const MAX_BYTES = 8 * 1024 * 1024;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export async function POST(req: Request) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!key || !from) {
    return NextResponse.json({ error: "Email isn’t set up on this server yet (RESEND_API_KEY / EMAIL_FROM)." }, { status: 501 });
  }

  const form = await req.formData();
  const to = String(form.get("to") || "").trim();
  const title = String(form.get("title") || "Untitled pattern").slice(0, 120);
  const image = form.get("image");

  if (!EMAIL_RE.test(to)) return NextResponse.json({ error: "That email address doesn’t look right." }, { status: 400 });
  if (!(image instanceof Blob) || image.type !== "image/png") return NextResponse.json({ error: "No image was attached." }, { status: 400 });
  if (image.size > MAX_BYTES) return NextResponse.json({ error: "The image is too large to email." }, { status: 413 });

  // Optional: restrict who can receive mail (e.g. only your own address) to stop the form being used to send spam.
  const allow = process.env.EMAIL_ALLOWLIST?.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (allow?.length && !allow.includes(to.toLowerCase())) {
    return NextResponse.json({ error: "This address isn’t allowed to receive shares." }, { status: 403 });
  }

  const filename = (image as File).name || "dme-puncher-card.png";
  const content = Buffer.from(await image.arrayBuffer()).toString("base64");
  const safeTitle = title.replace(/[<>&"']/g, "");

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from,
      to: [to],
      subject: `${safeTitle} · DME Puncher Card`,
      html: `<p>Here’s your pattern <b>${safeTitle}</b>, ready for your Story.</p><p>The PNG is attached at 1080 × 1920.</p>`,
      text: `Here’s your pattern "${safeTitle}". The PNG is attached at 1080 × 1920.`,
      attachments: [{ filename, content }],
    }),
  });

  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    console.error("Resend error", res.status, detail);
    return NextResponse.json({ error: "The mail service refused the message. Try again shortly." }, { status: 502 });
  }
  return NextResponse.json({ ok: true });
}
