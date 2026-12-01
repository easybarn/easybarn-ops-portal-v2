import { NextResponse } from "next/server";
import { apiUser, fail } from "@/lib/auth";
import { createClient } from "@/lib/supabase-server";
import { touch } from "@/lib/enquiries";
import { sendText, isWhatsAppConfigured } from "@/lib/whatsapp-api";
import { replyWindow } from "@/lib/whatsapp-live";

export const runtime = "nodejs";

// POST { body } — send a WhatsApp reply to this client's number from the Easy Barn number
export async function POST(request, { params }) {
  const { res, ctx } = await apiUser();
  if (res) return res;
  const { id } = await params;
  const b = await request.json().catch(() => ({}));
  const text = String(b.body || "").trim();
  if (!text) return fail(new Error("Write a message first"), 400);
  if (text.length > 4096) return fail(new Error("Too long for WhatsApp (max 4096 characters)"), 400);
  if (!isWhatsAppConfigured()) return fail(new Error("WhatsApp isn't connected yet"), 503);

  const db = await createClient();
  const { data: phones } = await db.from("enquiry_contacts").select("value").eq("client_id", id).eq("kind", "phone").eq("ignored", false);
  // Reply to the number that last messaged us on WhatsApp, else the first number on file
  const { data: last } = await db.from("enquiry_messages").select("address")
    .eq("client_id", id).eq("channel", "whatsapp").eq("direction", "in").not("address", "is", null)
    .order("sent_at", { ascending: false }).limit(1).maybeSingle();
  const to = (last?.address && phones?.some((p) => p.value === last.address)) ? last.address : phones?.[0]?.value;
  if (!to) return fail(new Error("No phone number linked to this client"), 400);

  const win = await replyWindow(db, id);
  if (!win.open) {
    return fail(new Error("WhatsApp only allows free replies within 24 hours of the customer's last message. Wait for them to write, or send from the phone."), 409);
  }

  let sent;
  try { sent = await sendText(to, text); } catch (e) { return fail(e, 502); }

  const { data, error } = await db.from("enquiry_messages").insert({
    client_id: id, channel: "whatsapp", direction: "out", address: to,
    sender: ctx.profile.full_name || ctx.profile.email || "Easy Barn",
    body: text, sent_at: new Date().toISOString(),
    external_id: sent.waMessageId ? "wamid:" + sent.waMessageId : null,
    created_by: ctx.user.id,
    meta: { live: true, source: "portal", type: "text", status: "sent" },
  }).select().single();
  if (error) return NextResponse.json({ warning: "Sent, but not saved here: " + error.message });
  await touch(db, id);
  return NextResponse.json(data);
}
