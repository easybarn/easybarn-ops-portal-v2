import "server-only";
// WhatsApp Cloud API sender.
// Works with either:
//   WHATSAPP_PROVIDER=360dialog  → needs D360_API_KEY
//   WHATSAPP_PROVIDER=meta       → needs META_WHATSAPP_TOKEN + META_PHONE_NUMBER_ID
// Both use the same Cloud API message format, only the URL + auth header differ.

const META_API_VERSION = "v21.0";

export function whatsappProvider() {
  return (process.env.WHATSAPP_PROVIDER || "360dialog").toLowerCase();
}

export function isWhatsAppConfigured() {
  if (whatsappProvider() === "meta") {
    return Boolean(process.env.META_WHATSAPP_TOKEN && process.env.META_PHONE_NUMBER_ID);
  }
  return Boolean(process.env.D360_API_KEY);
}

function endpoint() {
  if (whatsappProvider() === "meta") {
    const id = process.env.META_PHONE_NUMBER_ID;
    return {
      url: `https://graph.facebook.com/${META_API_VERSION}/${id}/messages`,
      headers: { Authorization: `Bearer ${process.env.META_WHATSAPP_TOKEN}` },
    };
  }
  return {
    url: "https://waba-v2.360dialog.io/messages",
    headers: { "D360-API-KEY": process.env.D360_API_KEY },
  };
}

// Cloud API wants the number without "+"
function toWaId(phone) {
  return String(phone || "").replace(/[^\d]/g, "");
}

async function post(payload) {
  if (!isWhatsAppConfigured()) {
    throw new Error("WhatsApp API is not configured (missing API key in Vercel)");
  }
  const { url, headers } = endpoint();
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ messaging_product: "whatsapp", ...payload }),
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) {
    const msg = data?.error?.message || data?.meta?.developer_message || `HTTP ${res.status}`;
    const err = new Error(`WhatsApp send failed: ${msg}`);
    err.details = data;
    throw err;
  }
  return { waMessageId: data?.messages?.[0]?.id || null, raw: data };
}

// Free-form text — only allowed inside the 24h customer service window.
export async function sendText(toPhone, body) {
  return post({
    recipient_type: "individual",
    to: toWaId(toPhone),
    type: "text",
    text: { preview_url: true, body },
  });
}

// Approved template — needed outside the 24h window (Wave 5C).
export async function sendTemplate(toPhone, name, languageCode = "en", components = []) {
  return post({
    to: toWaId(toPhone),
    type: "template",
    template: { name, language: { code: languageCode }, components },
  });
}

// Download a media file (photo, voice note, document…) sent in a WhatsApp message.
// Step 1: ask for a short-lived URL (valid ~5 minutes). Step 2: fetch the bytes.
// 360dialog: the URL points at lookaside.fbsbx.com and must be fetched via waba-v2.360dialog.io.
export async function downloadMedia(mediaId) {
  if (!isWhatsAppConfigured()) throw new Error("WhatsApp API is not configured");
  const meta = whatsappProvider() === "meta";
  const headers = meta
    ? { Authorization: `Bearer ${process.env.META_WHATSAPP_TOKEN}` }
    : { "D360-API-KEY": process.env.D360_API_KEY };
  const infoUrl = meta
    ? `https://graph.facebook.com/${META_API_VERSION}/${mediaId}`
    : `https://waba-v2.360dialog.io/${mediaId}`;

  const infoRes = await fetch(infoUrl, { headers });
  const info = await infoRes.json().catch(() => ({}));
  if (!infoRes.ok || !info.url) throw new Error(`Media lookup failed: ${info?.error?.message || infoRes.status}`);

  let fileUrl = info.url;
  if (!meta) fileUrl = fileUrl.replace(/^https:\/\/lookaside\.fbsbx\.com/, "https://waba-v2.360dialog.io");
  const fileRes = await fetch(fileUrl, { headers });
  if (!fileRes.ok) throw new Error(`Media download failed: HTTP ${fileRes.status}`);
  const buffer = Buffer.from(await fileRes.arrayBuffer());
  return { buffer, mimeType: info.mime_type || fileRes.headers.get("content-type") || "application/octet-stream", size: buffer.length };
}
