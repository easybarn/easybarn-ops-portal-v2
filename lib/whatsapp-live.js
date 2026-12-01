import "server-only";
import { normPhone } from "@/lib/enquiry-utils";
import { saveMedia } from "@/lib/whatsapp-media";

// Live WhatsApp (Cloud API via 360dialog or Meta, number on Coexistence) → Enquiries.
//
// Every message lands in enquiry_messages with channel "whatsapp":
//   customer → us           direction "in",  meta.source "customer"
//   us, typed on the phone  direction "out", meta.source "phone_app"  (Coexistence echo)
//   us, sent from portal    direction "out", meta.source "portal"     (written by the send route)
// external_id "wamid:<id>" stops duplicates when the provider retries a webhook.
// A number we've never seen gets its own new client so it shows up under Enquiries → New.

const WINDOW_MS = 24 * 60 * 60 * 1000;
const STATUS_RANK = { sent: 1, delivered: 2, read: 3, failed: 4 };

const tsToIso = (ts) => {
  const n = Number(ts);
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000).toISOString() : new Date().toISOString();
};

// Readable text for any WhatsApp message type
export function describeMessage(m) {
  const type = m?.type || "unknown";
  switch (type) {
    case "text": return { type, body: m.text?.body || "" };
    case "image": return { type, body: m.image?.caption || "", media: { id: m.image?.id } };
    case "video": return { type, body: m.video?.caption || "", media: { id: m.video?.id } };
    case "audio": return { type, body: "", media: { id: m.audio?.id } };
    case "sticker": return { type, body: "", media: { id: m.sticker?.id } };
    case "document": return {
      type, body: m.document?.caption || "",
      media: { id: m.document?.id, filename: m.document?.filename || "Document" },
      attachments: [m.document?.filename || "Document"],
    };
    case "location": {
      const l = m.location || {};
      return { type, body: `[Location] ${[l.name, l.address].filter(Boolean).join(", ") || `${l.latitude}, ${l.longitude}`}` };
    }
    case "contacts": return { type, body: "[Shared a contact]" };
    case "button": return { type, body: m.button?.text || "" };
    case "interactive": return { type, body: m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || "" };
    case "reaction": return { type, body: `[Reacted ${m.reaction?.emoji || ""}]` };
    default: return { type, body: `[${type} message]` };
  }
}

// Find the client for a phone number, or create one. Returns null if the number is marked "ignored".
async function clientForPhone(db, phone, name) {
  const { data: contact, error } = await db.from("enquiry_contacts")
    .select("client_id, ignored").eq("kind", "phone").eq("value", phone).maybeSingle();
  if (error) throw error;
  if (contact?.ignored) return null;
  if (contact?.client_id) return contact.client_id;

  const { data: client, error: cErr } = await db.from("enquiry_clients")
    .insert({ name: name || `WhatsApp ${phone}`, status: "new" }).select("id").single();
  if (cErr) throw cErr;
  const { error: kErr } = await db.from("enquiry_contacts")
    .upsert({ kind: "phone", value: phone, client_id: client.id, ignored: false }, { onConflict: "kind,value" });
  if (kErr) throw kErr;
  return client.id;
}

async function exists(db, externalId) {
  const { data } = await db.from("enquiry_messages").select("id").eq("external_id", externalId).maybeSingle();
  return Boolean(data);
}

async function store(db, { m, phone, name, direction, source }) {
  const externalId = "wamid:" + m.id;
  if (await exists(db, externalId)) return false;
  const clientId = await clientForPhone(db, phone, direction === "in" ? name : null);
  if (!clientId) return false;
  const d = describeMessage(m);
  const { data: row, error } = await db.from("enquiry_messages").insert({
    client_id: clientId,
    channel: "whatsapp",
    direction,
    address: phone,
    sender: direction === "in" ? name || null : "Easy Barn",
    body: (d.body || "").slice(0, 20000),
    sent_at: tsToIso(m.timestamp),
    external_id: externalId,
    meta: {
      live: true, source, type: d.type,
      ...(direction === "out" ? { status: "sent" } : {}),
      ...(d.attachments ? { attachments: d.attachments } : {}),
      ...(d.media?.id ? { media_id: d.media.id } : {}),
    },
  }).select("id, meta").single();
  if (error) {
    if (error.code === "23505") return false; // duplicate arrived at the same moment
    throw error;
  }

  // Copy photos / voice notes / documents into our storage while WhatsApp's link is still valid.
  // A failure here never loses the message itself — the media route retries on first view.
  if (d.media?.id) {
    let media;
    try {
      media = await saveMedia(db, { messageId: row.id, clientId, mediaId: d.media.id, filename: d.media.filename });
    } catch (e) {
      media = { error: String(e.message || e).slice(0, 300) };
    }
    await db.from("enquiry_messages").update({ meta: { ...row.meta, media } }).eq("id", row.id);
  }
  await db.from("enquiry_clients").update({ updated_at: new Date().toISOString() }).eq("id", clientId);
  return true;
}

async function updateStatus(db, s) {
  const { data: msg } = await db.from("enquiry_messages").select("id, meta").eq("external_id", "wamid:" + s.id).maybeSingle();
  if (!msg) return false;
  const cur = msg.meta?.status;
  if (s.status !== "failed" && (STATUS_RANK[cur] || 0) >= (STATUS_RANK[s.status] || 0)) return false; // out-of-order webhook
  const meta = { ...(msg.meta || {}), status: s.status };
  if (s.status === "failed") meta.error = s.errors?.[0]?.message || s.errors?.[0]?.title || "Not delivered";
  await db.from("enquiry_messages").update({ meta }).eq("id", msg.id);
  return true;
}

// Entry point for the webhook. `db` must be the service (admin) client.
export async function ingestWebhook(db, payload) {
  const out = { received: 0, echoes: 0, statuses: 0 };
  for (const entry of payload?.entry || []) {
    for (const change of entry.changes || []) {
      const v = change.value || {};
      const names = Object.fromEntries((v.contacts || []).map((c) => [c.wa_id, c.profile?.name]));
      for (const m of v.messages || []) {
        const phone = normPhone(m.from);
        if (phone && await store(db, { m, phone, name: names[m.from], direction: "in", source: "customer" })) out.received++;
      }
      for (const m of v.message_echoes || []) { // Coexistence: replies typed on the phone
        const phone = normPhone(m.to);
        if (phone && await store(db, { m, phone, direction: "out", source: "phone_app" })) out.echoes++;
      }
      for (const s of v.statuses || []) {
        if (s.id && s.status && await updateStatus(db, s)) out.statuses++;
      }
    }
  }
  return out;
}

// When the customer last wrote on WhatsApp → whether free-form replies are allowed
export async function replyWindow(db, clientId) {
  const { data } = await db.from("enquiry_messages").select("sent_at")
    .eq("client_id", clientId).eq("channel", "whatsapp").eq("direction", "in")
    .eq("meta->>live", "true") // only real-time messages count, not imported chats or hand-logged ones
    .order("sent_at", { ascending: false }).limit(1).maybeSingle();
  const until = data ? new Date(new Date(data.sent_at).getTime() + WINDOW_MS) : null;
  return { open: Boolean(until && until > new Date()), until: until ? until.toISOString() : null };
}
