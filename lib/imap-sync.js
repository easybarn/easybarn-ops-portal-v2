import "server-only";
import { ImapFlow } from "imapflow";
import { normEmail } from "@/lib/enquiry-utils";

// Pulls new mail from hello@easybarn.co.za (Inbox + Sent) into enquiry_messages.
// - Mail from/to an address linked to a client is filed under that client.
// - Mail from an unknown sender lands in "Unsorted" until you link or ignore the sender.
// - Sent mail to an unknown address is only kept if that address is already waiting in Unsorted.
// Env: IMAP_HOST, IMAP_PORT (993), IMAP_USER, IMAP_PASSWORD, IMAP_SINCE (first-sync start date),
//      IMAP_SENT_FOLDER (optional, auto-detected), ENQUIRY_OWN_EMAILS, ENQUIRY_IGNORE (comma lists)

const PER_RUN = 120;          // messages per folder per run (keeps within Vercel's time limit)
const MAX_BODY = 20000;

export function imapConfig() {
  const user = process.env.IMAP_USER || "";
  return {
    ready: !!(process.env.IMAP_HOST && user && process.env.IMAP_PASSWORD),
    host: process.env.IMAP_HOST,
    port: Number(process.env.IMAP_PORT || 993),
    user,
    since: process.env.IMAP_SINCE || new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10),
    own: new Set([user, ...(process.env.ENQUIRY_OWN_EMAILS || "").split(",")].map(normEmail).filter(Boolean)),
    ignore: [
      "noreply", "no-reply", "donotreply", "do-not-reply", "mailer-daemon", "postmaster", "notifications@", "bounce",
      "@shopify.com", "@takealot.com", "@mirakl", "@leroymerlin", "@resend.", "@google.com", "@facebookmail.com", "@vercel.com", "@supabase",
      ...(process.env.ENQUIRY_IGNORE || "").split(","),
    ].map((s) => s.trim().toLowerCase()).filter(Boolean),
  };
}

const isIgnored = (cfg, a) => cfg.ignore.some((p) => a.includes(p));

// Find the readable text part (prefer text/plain) and attachment names in a bodyStructure tree
function walk(node, out = { plain: null, html: null, files: [] }) {
  if (!node) return out;
  if (node.childNodes?.length) { node.childNodes.forEach((c) => walk(c, out)); return out; }
  const type = (node.type || "").toLowerCase();
  const name = node.dispositionParameters?.filename || node.parameters?.name;
  if (node.disposition === "attachment" || (name && !type.startsWith("text/"))) { if (name) out.files.push(name); return out; }
  const part = node.part || "1";
  if (type === "text/plain" && !out.plain) out.plain = part;
  else if (type === "text/html" && !out.html) out.html = part;
  return out;
}

const htmlToText = (h) => h
  .replace(/<(style|script|head)[\s\S]*?<\/\1>/gi, "")
  .replace(/<br\s*\/?>/gi, "\n").replace(/<\/(p|div|tr|li|h\d)>/gi, "\n")
  .replace(/<[^>]+>/g, "")
  .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
  .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();

// Drop the quoted thread below a reply so each message shows only what's new
function stripQuoted(t) {
  const lines = t.split(/\r?\n/);
  const stop = lines.findIndex((l, i) =>
    /^On .{6,200}wrote:\s*$/i.test(l) || (/^On .{6,120}$/i.test(l) && /wrote:\s*$/i.test(lines[i + 1] || "")) ||
    /^-{2,}\s*Original Message\s*-{2,}/i.test(l) || /^_{10,}\s*$/.test(l) ||
    (/^From:\s/i.test(l) && /^(Sent|Date):\s/i.test(lines[i + 1] || "")) || /^Op .+ schreef .+:$/i.test(l));
  const kept = (stop > 0 ? lines.slice(0, stop) : lines).filter((l) => !/^>/.test(l));
  return { text: kept.join("\n").replace(/\n{3,}/g, "\n\n").trim(), trimmed: stop > 0 };
}

async function readPart(client, uid, part) {
  const dl = await client.download(String(uid), part, { uid: true, maxBytes: 200000 });
  if (!dl?.content) return "";
  const bufs = [];
  for await (const c of dl.content) bufs.push(c);
  return Buffer.concat(bufs).toString("utf8");
}

export async function syncMailbox(db, { log = () => {} } = {}) {
  const cfg = imapConfig();
  if (!cfg.ready) throw new Error("Email sync isn't set up: add IMAP_HOST, IMAP_USER and IMAP_PASSWORD to the portal's environment variables.");

  const [{ data: contacts }, { data: unsorted }, { data: stateRow }] = await Promise.all([
    db.from("enquiry_contacts").select("value, client_id, ignored").eq("kind", "email").limit(10000),
    db.from("enquiry_messages").select("address").is("client_id", null).eq("channel", "email").limit(5000),
    db.from("enquiry_sync_state").select("value").eq("key", "imap").maybeSingle(),
  ]);
  const known = new Map((contacts || []).map((c) => [c.value, c]));
  const waiting = new Set((unsorted || []).map((r) => r.address));
  const state = stateRow?.value || {};

  const client = new ImapFlow({
    host: cfg.host, port: cfg.port, secure: cfg.port === 993,
    auth: { user: cfg.user, pass: process.env.IMAP_PASSWORD },
    logger: false, socketTimeout: 50000,
  });
  const stats = { checked: 0, filed: 0, unsorted: 0, skipped: 0, more: false, folders: [] };
  await client.connect();
  try {
    const boxes = await client.list();
    const sent = process.env.IMAP_SENT_FOLDER
      || boxes.find((b) => b.specialUse === "\\Sent")?.path
      || boxes.find((b) => /(^|[./])sent( items| mail)?$/i.test(b.path))?.path;
    const folders = [["INBOX", "in"], ...(sent ? [[sent, "out"]] : [])];

    for (const [path, folderDir] of folders) {
      const lock = await client.getMailboxLock(path);
      try {
        const uidValidity = String(client.mailbox.uidValidity);
        const st = state[path]?.uidValidity === uidValidity ? state[path] : { uidValidity, lastUid: 0 };
        let uids = st.lastUid
          ? await client.search({ uid: `${st.lastUid + 1}:*` }, { uid: true })
          : await client.search({ since: new Date(cfg.since) }, { uid: true });
        uids = (uids || []).filter((u) => u > st.lastUid).sort((a, b) => a - b);
        if (uids.length > PER_RUN) { stats.more = true; uids = uids.slice(0, PER_RUN); }
        stats.folders.push({ path, new: uids.length });
        if (!uids.length) { state[path] = st; continue; }

        const msgs = await client.fetchAll(uids.join(","), { uid: true, envelope: true, bodyStructure: true, internalDate: true }, { uid: true });
        const rows = [];
        for (const m of msgs) {
          stats.checked++;
          const env = m.envelope || {};
          const from = normEmail(env.from?.[0]?.address);
          const recips = [...(env.to || []), ...(env.cc || [])].map((a) => normEmail(a.address)).filter(Boolean);
          const fromUs = cfg.own.has(from) || folderDir === "out";
          const direction = fromUs ? "out" : "in";
          // The other party: sender for inbound, first outside recipient for outbound
          const others = fromUs ? recips.filter((a) => !cfg.own.has(a)) : [from];
          const address = others.find((a) => known.get(a)?.client_id) || others[0];
          if (!address || cfg.own.has(address)) { stats.skipped++; continue; }
          const k = known.get(address);
          if (k?.ignored) { stats.skipped++; continue; }
          if (!k?.client_id) {
            if (direction === "in" && isIgnored(cfg, address)) { stats.skipped++; continue; }
            if (direction === "out" && !waiting.has(address)) { stats.skipped++; continue; }
          }

          const parts = walk(m.bodyStructure);
          let body = "";
          try {
            if (parts.plain) body = await readPart(client, m.uid, parts.plain);
            else if (parts.html) body = htmlToText(await readPart(client, m.uid, parts.html));
          } catch (e) { log(`body ${path}#${m.uid}: ${e.message}`); }
          const { text, trimmed } = stripQuoted(body || "");
          const name = (direction === "in" ? env.from?.[0]?.name : env.to?.[0]?.name) || "";
          rows.push({
            client_id: k?.client_id || null,
            channel: "email",
            direction,
            address,
            sender: direction === "in" ? (env.from?.[0]?.name || from) : "Easy Barn",
            subject: (env.subject || "").slice(0, 500),
            body: text.slice(0, MAX_BODY),
            sent_at: new Date(env.date || m.internalDate || Date.now()).toISOString(),
            external_id: env.messageId ? "mid:" + env.messageId.replace(/^<|>$/g, "").toLowerCase() : `imap:${path}:${uidValidity}:${m.uid}`,
            meta: { folder: path, uid: m.uid, name, to: recips.slice(0, 10), attachments: parts.files.slice(0, 20), trimmed, inReplyTo: env.inReplyTo || null },
          });
          if (!k?.client_id) { stats.unsorted++; waiting.add(address); } else stats.filed++;
        }
        for (let i = 0; i < rows.length; i += 200) {
          const { error } = await db.from("enquiry_messages").upsert(rows.slice(i, i + 200), { onConflict: "external_id", ignoreDuplicates: true });
          if (error) throw error;
        }
        state[path] = { uidValidity, lastUid: uids[uids.length - 1] };
      } finally {
        lock.release();
      }
    }
  } finally {
    await client.logout().catch(() => {});
  }

  state.lastRun = new Date().toISOString();
  state.lastStats = stats;
  await db.from("enquiry_sync_state").upsert({ key: "imap", value: state, updated_at: state.lastRun });
  return stats;
}

export async function lastSync(db) {
  const { data } = await db.from("enquiry_sync_state").select("value").eq("key", "imap").maybeSingle();
  return data?.value ? { at: data.value.lastRun, stats: data.value.lastStats } : null;
}
