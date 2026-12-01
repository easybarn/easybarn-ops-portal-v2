import { NextResponse } from "next/server";
import { apiUser, fail } from "@/lib/auth";
import { createClient } from "@/lib/supabase-server";
import { createAdminClient } from "@/lib/supabase-admin";
import { saveMedia, readMedia } from "@/lib/whatsapp-media";

export const runtime = "nodejs";
export const maxDuration = 30;

// GET /api/enquiries/media/<message id> — the photo / voice note / document of a WhatsApp message.
// Signed-in staff only. If the file wasn't saved when it arrived, try fetching it from WhatsApp now.
export async function GET(request, { params }) {
  const { res } = await apiUser();
  if (res) return res;
  const { id } = await params;

  // Reading through the user's own client enforces the staff-only rules on enquiry_messages
  const { data: msg, error } = await (await createClient())
    .from("enquiry_messages").select("id, client_id, meta").eq("id", id).maybeSingle();
  if (error) return fail(error);
  if (!msg) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const admin = createAdminClient();
  let media = msg.meta?.media;
  try {
    if (!media?.path) {
      if (!msg.meta?.media_id) return NextResponse.json({ error: "No media on this message" }, { status: 404 });
      media = await saveMedia(admin, {
        messageId: msg.id, clientId: msg.client_id, mediaId: msg.meta.media_id,
        filename: msg.meta.attachments?.[0],
      });
      await admin.from("enquiry_messages").update({ meta: { ...msg.meta, media } }).eq("id", msg.id);
    }
    const bytes = await readMedia(admin, media.path);
    const name = media.filename ? encodeURIComponent(media.filename) : null;
    return new Response(bytes, {
      headers: {
        "Content-Type": media.mime || "application/octet-stream",
        "Cache-Control": "private, max-age=86400",
        ...(name ? { "Content-Disposition": `inline; filename*=UTF-8''${name}` } : {}),
      },
    });
  } catch (e) {
    return NextResponse.json({ error: "Media not available: " + (e.message || e) }, { status: 502 });
  }
}
