import { NextResponse } from "next/server";
import crypto from "node:crypto";
import { createAdminClient } from "@/lib/supabase-admin";
import { ingestWebhook } from "@/lib/whatsapp-live";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

// Public URL (no login — listed in proxy.js PUBLIC_API). Protected by a shared secret instead:
//   360dialog → webhook header  x-webhook-secret: <WHATSAPP_WEBHOOK_SECRET>
//   Meta direct → every POST is signed with META_APP_SECRET (x-hub-signature-256)

function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ""));
  const bb = Buffer.from(String(b || ""));
  return ba.length > 0 && ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

// Returns { ok, reason } — reason is safe to show (never contains the secret)
function checkAuth(request, raw) {
  const appSecret = process.env.META_APP_SECRET;
  const sig = request.headers.get("x-hub-signature-256");
  if (appSecret && sig) {
    const ok = safeEqual(sig, "sha256=" + crypto.createHmac("sha256", appSecret).update(raw).digest("hex"));
    return { ok, reason: ok ? "meta-signature" : "meta signature mismatch" };
  }
  const secret = (process.env.WHATSAPP_WEBHOOK_SECRET || "").trim();
  if (!secret) return { ok: false, reason: "WHATSAPP_WEBHOOK_SECRET is not set on this deployment (add it in Vercel, then Redeploy)" };
  const auth = request.headers.get("authorization") || "";
  const sent = [
    ["header x-webhook-secret", request.headers.get("x-webhook-secret")],
    ["Authorization Bearer", auth.startsWith("Bearer ") ? auth.slice(7) : null],
    ["?secret= in URL", new URL(request.url).searchParams.get("secret")],
  ].filter(([, v]) => v);
  if (!sent.length) return { ok: false, reason: "no secret was sent (no x-webhook-secret header and no ?secret= in the URL)" };
  const match = sent.find(([, v]) => safeEqual(v.trim(), secret));
  if (match) return { ok: true, reason: match[0] };
  return { ok: false, reason: `secret sent via ${sent.map((s) => s[0]).join(" + ")} but it does not match WHATSAPP_WEBHOOK_SECRET (lengths ${sent.map((s) => s[1].trim().length).join("/")} vs ${secret.length})` };
}

// GET — Meta's one-time verification handshake (not used by 360dialog)
export async function GET(request) {
  const p = new URL(request.url).searchParams;
  const token = process.env.META_WEBHOOK_VERIFY_TOKEN;
  if (p.get("hub.mode") === "subscribe" && token && safeEqual(p.get("hub.verify_token"), token)) {
    return new Response(p.get("hub.challenge") || "", { status: 200 });
  }
  // Setup check (shows only whether things are set, never the values)
  const secret = (process.env.WHATSAPP_WEBHOOK_SECRET || "").trim();
  const out = {
    ok: true,
    secretConfigured: Boolean(secret),
    secretLength: secret.length,
    provider: process.env.WHATSAPP_PROVIDER || "(not set)",
    apiKeyConfigured: Boolean(process.env.D360_API_KEY || process.env.META_WHATSAPP_TOKEN),
    databaseKeyConfigured: Boolean(process.env.SUPABASE_SECRET_KEY),
  };
  if (p.get("secret")) out.secretMatches = safeEqual(p.get("secret").trim(), secret);
  return NextResponse.json(out);
}

// POST — customer messages, phone-app echoes, delivery ticks
export async function POST(request) {
  const raw = await request.text();
  const auth = checkAuth(request, raw);
  if (!auth.ok) {
    console.warn("[whatsapp webhook] rejected:", auth.reason);
    return NextResponse.json({ error: "Unauthorized", reason: auth.reason }, { status: 401 });
  }
  let payload;
  try { payload = JSON.parse(raw); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  try {
    return NextResponse.json({ ok: true, ...(await ingestWebhook(createAdminClient(), payload)) });
  } catch (e) {
    console.error("[whatsapp webhook]", e);
    return NextResponse.json({ error: "Ingest failed" }, { status: 500 }); // provider retries; duplicates are skipped
  }
}
