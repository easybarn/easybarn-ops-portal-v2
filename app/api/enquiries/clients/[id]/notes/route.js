import { NextResponse } from "next/server";
import { apiUser, fail } from "@/lib/auth";
import { createClient } from "@/lib/supabase-server";
import { touch } from "@/lib/enquiries";

// POST { channel: "note"|"call"|"whatsapp"|"email", direction?, body, sent_at? } — log something by hand
export async function POST(request, { params }) {
  const { res, ctx } = await apiUser();
  if (res) return res;
  const { id } = await params;
  const b = await request.json().catch(() => ({}));
  const body = String(b.body || "").trim();
  if (!body) return fail(new Error("Write something first"), 400);
  const channel = ["note", "call", "whatsapp", "email"].includes(b.channel) ? b.channel : "note";
  const direction = channel === "note" ? "internal" : b.direction === "out" ? "out" : "in";
  const at = b.sent_at && !isNaN(new Date(b.sent_at)) ? new Date(b.sent_at).toISOString() : new Date().toISOString();
  const db = await createClient();
  const { data, error } = await db.from("enquiry_messages").insert({
    client_id: id, channel, direction, body: body.slice(0, 20000), sent_at: at,
    sender: direction === "in" ? null : ctx.profile.full_name || ctx.profile.email,
    created_by: ctx.user.id, meta: { manual: true },
  }).select().single();
  if (error) return fail(error);
  await touch(db, id);
  return NextResponse.json(data);
}

// DELETE ?message=<id> — remove a hand-logged entry (synced email/WhatsApp can't be deleted here)
export async function DELETE(request, { params }) {
  const { res } = await apiUser();
  if (res) return res;
  const { id } = await params;
  const message = new URL(request.url).searchParams.get("message");
  const { error } = await (await createClient()).from("enquiry_messages").delete().eq("id", message).eq("client_id", id).is("external_id", null);
  if (error) return fail(error);
  return NextResponse.json({ ok: true });
}
