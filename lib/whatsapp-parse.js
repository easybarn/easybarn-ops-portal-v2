// Parses a WhatsApp "Export chat" text file (Android or iPhone format).
// Shared by the browser (preview) and the server (import). No dependencies.
//
// Android: 12/11/2026, 09:30 - John Smith: Hi, do you have the barn door in oak?
// iPhone:  [12/11/2026, 09:30:15] John Smith: Hi, do you have the barn door in oak?
// Lines that don't start with a date belong to the message above (multi-line messages).

const TZ = "+02:00"; // times in the export are the phone's local time (SAST)

const DATE = String.raw`(\d{1,4})[\/.\-](\d{1,2})[\/.\-](\d{1,4})`;
const TIME = String.raw`(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([AaPp])\.?\s*[Mm]\.?)?`;
const ANDROID = new RegExp(String.raw`^${DATE},?\s+${TIME}\s+[-–]\s+(.*)$`);
const IOS = new RegExp(String.raw`^\[${DATE},?\s+${TIME}\]\s+(.*)$`);

const clean = (s) => s.replace(/[  ]/g, " ").replace(/\r/g, "");

const ATTACH = [
  [/^<attached:\s*(.+?)>$/i, (m) => `[Attachment: ${m[1]}]`],
  [/^(.+?\.\w{2,5}) \(file attached\)$/i, (m) => `[Attachment: ${m[1]}]`],
  [/^<Media omitted>$/i, () => "[Media]"],
  [/^(image|video|audio|sticker|GIF|document) omitted$/i, (m) => `[${m[1][0].toUpperCase()}${m[1].slice(1).toLowerCase()}]`],
  [/^This message was deleted\.?$|^You deleted this message\.?$/i, () => "[Deleted message]"],
];

export function parseWhatsApp(text) {
  const lines = clean(String(text || "")).split("\n");
  const raw = [];
  for (const line of lines) {
    const m = line.replace(/^‎/, "").match(IOS) || line.match(ANDROID);
    if (m) {
      raw.push({ d: [m[1], m[2], m[3]], t: [m[4], m[5], m[6], m[7]], rest: m[8] });
    } else if (raw.length) {
      raw[raw.length - 1].rest += "\n" + line;
    }
  }

  // Work out day/month order from the whole file (SA phones: day first)
  let order = "dmy";
  for (const { d } of raw) {
    if (d[0].length === 4) { order = "ymd"; break; }
    if (Number(d[0]) > 12) { order = "dmy"; break; }
    if (Number(d[1]) > 12) { order = "mdy"; break; }
  }

  const messages = [];
  for (const r of raw) {
    const cut = r.rest.indexOf(": ");
    if (cut < 1) continue; // system line ("You created group…")
    const sender = r.rest.slice(0, cut).replace(/‎/g, "").trim();
    let body = r.rest.slice(cut + 2).trim();
    const lrm = body.startsWith("‎");
    body = body.replace(/‎/g, "").trim();
    let attached = false;
    for (const [re, fn] of ATTACH) {
      const am = body.match(re);
      if (am) { body = fn(am); attached = true; break; }
    }
    if (lrm && !attached) continue; // iPhone system notice ("Messages and calls are end-to-end encrypted")
    if (!body) continue;
    const at = toIso(r.d, r.t, order);
    if (!at) continue;
    messages.push({ at, sender, body });
  }

  const counts = {};
  for (const m of messages) counts[m.sender] = (counts[m.sender] || 0) + 1;
  const senders = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count }));
  return {
    messages,
    senders,
    from: messages[0]?.at || null,
    to: messages[messages.length - 1]?.at || null,
  };
}

function toIso([a, b, c], [hh, mm, ss, ap], order) {
  let y, mo, d;
  if (order === "ymd") [y, mo, d] = [a, b, c];
  else if (order === "mdy") [mo, d, y] = [a, b, c];
  else [d, mo, y] = [a, b, c];
  y = Number(y); mo = Number(mo); d = Number(d);
  if (y < 100) y += 2000;
  let h = Number(hh);
  if (ap) {
    const pm = ap.toLowerCase() === "p";
    if (pm && h < 12) h += 12;
    if (!pm && h === 12) h = 0;
  }
  if (!(mo >= 1 && mo <= 12 && d >= 1 && d <= 31 && h <= 23)) return null;
  const p = (n) => String(n).padStart(2, "0");
  const iso = `${y}-${p(mo)}-${p(d)}T${p(h)}:${p(mm)}:${p(ss || 0)}${TZ}`;
  return isNaN(new Date(iso)) ? null : new Date(iso).toISOString();
}

// "WhatsApp Chat with John Smith.txt" → "John Smith"
export function nameFromFilename(name) {
  const m = String(name || "").replace(/\.(txt|zip)$/i, "").match(/WhatsApp Chat (?:with|-)\s*(.+)$/i);
  return m ? m[1].trim() : "";
}
