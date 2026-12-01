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

function authorised(request, raw) {
  const appSecret = process.env.META_APP_SECRET;
  const sig = request.headers.get("x-hub-signature-256");
  if (appSecret && sig) {
    return safeEqual(sig, "sha256=" + crypto.createHmac("sha256", appSecret).update(raw).digest("hex"));
  }
  const secret = process.env.WHATSAPP_WEBHOOK_SECRET;
  if (!secret) return false;
  const auth = request.headers.get("authorization") || "";
  return [
    request.headers.get("x-webhook-secret"),
    auth.startsWith("Bearer ") ? auth.slice(7) : null,
    new URL(request.url).searchParams.get("secret"),
  ].some((c) => c && safeEqual(c, secret));
}

// GET — Meta's one-time verification handshake (not used by 360dialog)
export async function GET(request) {
  const p = new URL(request.url).searchParams;
  const token = process.env.META_WEBHOOK_VERIFY_TOKEN;
  if (p.get("hub.mode") === "subscribe" && token && safeEqual(p.get("hub.verify_token"), token)) {
    return new Response(p.get("hub.challenge") || "", { status: 200 });
  }
  return NextResponse.json({ ok: true });
}

// POST — customer messages, phone-app echoes, delivery ticks
export async function POST(request) {
  const raw = await request.text();
  if (!authorised(request, raw)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  let payload;
  try { payload = JSON.parse(raw); } catch { return NextResponse.json({ error: "Invalid JSON" }, { status: 400 }); }
  try {
    return NextResponse.json({ ok: true, ...(await ingestWebhook(createAdminClient(), payload)) });
  } catch (e) {
    console.error("[whatsapp webhook]", e);
    return NextResponse.json({ error: "Ingest failed" }, { status: 500 }); // provider retries; duplicates are skipped
  }
}
