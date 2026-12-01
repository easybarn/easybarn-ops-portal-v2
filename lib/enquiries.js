import "server-only";
import { createHash } from "node:crypto";
import { createClient } from "@/lib/supabase-server";
import { normContact } from "@/lib/enquiry-utils";
import { parseWhatsApp } from "@/lib/whatsapp-parse";

const chunks = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

export async function listClients({ status, q } = {}) {
  const db = await createClient();
  let query = db.from("enquiry_client_summary").select("*").order("last_message_at", { ascending: false, nullsFirst: false }).limit(500);
  if (status === "open") query = query.in("status", ["new", "quoted"]);
  else if (status && status !== "all") query = query.eq("status", status);
  const { data, error } = await query;
  if (error) throw error;
  const needle = (q || "").trim().toLowerCase();
  if (!needle) return data;
  const digits = needle.replace(/\D/g, "");
  return data.filter((c) =>
    [c.name, c.company, c.contacts, c.notes, c.last_snippet].some((v) => String(v || "").toLowerCase().includes(needle)) ||
    (digits.length >= 4 && String(c.contacts || "").includes(digits.replace(/^0/, "")))
  );
}

export async function statusCounts() {
  const db = await createClient();
  const { data, error } = await db.from("enquiry_clients").select("status");
  if (error) throw error;
  const out = { all: data.length, open: 0, new: 0, quoted: 0, won: 0, lost: 0 };
  for (const r of data) { out[r.status]++; if (r.status === "new" || r.status === "quoted") out.open++; }
  return out;
}

export async function getClient(id) {
  const db = await createClient();
  const [{ data: client, error }, { data: contacts }, { data: messages }] = await Promise.all([
    db.from("enquiry_clients").select("*").eq("id", id).maybeSingle(),
    db.from("enquiry_contacts").select("*").eq("client_id", id).order("kind").order("created_at"),
    db.from("enquiry_messages").select("*").eq("client_id", id).order("sent_at", { ascending: true }).limit(3000),
  ]);
  if (error) throw error;
  if (!client) return null;
  return { ...client, contacts: contacts || [], messages: messages || [] };
}

export async function clientOptions() {
  const db = await createClient();
  const { data } = await db.from("enquiry_clients").select("id, name, company").order("name").limit(2000);
  return data || [];
}

// Inbound email from senders not linked to a client yet, grouped by address
export async function listUnsorted() {
  const db = await createClient();
  const { data, error } = await db.from("enquiry_messages")
    .select("id, address, sender, subject, body, sent_at, direction")
    .is("client_id", null).eq("channel", "email").order("sent_at", { ascending: false }).limit(2000);
  if (error) throw error;
  const groups = new Map();
  for (const m of data) {
    const g = groups.get(m.address) || { address: m.address, sender: null, count: 0, latest: m, subjects: [] };
    g.count++;
    if (!g.sender && m.direction === "in" && m.sender) g.sender = m.sender;
    if (m.subject && g.subjects.length < 3 && !g.subjects.includes(m.subject)) g.subjects.push(m.subject);
    groups.set(m.address, g);
  }
  return [...groups.values()];
}

export async function unsortedCount(db) {
  const { data } = await (db || (await createClient())).from("enquiry_messages").select("address").is("client_id", null).eq("channel", "email").limit(5000);
  return new Set((data || []).map((r) => r.address)).size;
}

// Link contacts to a client and pull any unsorted messages from those addresses into it.
// Throws if a contact already belongs to a different client.
export async function attachContacts(db, clientId, contacts) {
  const rows = [];
  for (const { kind, value } of contacts) {
    const v = normContact(kind, value);
    if (v && !rows.some((r) => r.kind === kind && r.value === v)) rows.push({ kind, value: v });
  }
  if (!rows.length) return [];
  const { data: existing } = await db.from("enquiry_contacts").select("*").in("value", rows.map((r) => r.value));
  for (const r of rows) {
    const e = (existing || []).find((x) => x.kind === r.kind && x.value === r.value);
    if (e?.client_id && e.client_id !== clientId) {
      const { data: other } = await db.from("enquiry_clients").select("name").eq("id", e.client_id).maybeSingle();
      throw new Error(`${r.value} already belongs to ${other?.name || "another client"}. Merge the two clients instead.`);
    }
  }
  const { error } = await db.from("enquiry_contacts").upsert(rows.map((r) => ({ ...r, client_id: clientId, ignored: false })), { onConflict: "kind,value" });
  if (error) throw error;
  const values = rows.map((r) => r.value);
  await db.from("enquiry_messages").update({ client_id: clientId }).is("client_id", null).in("address", values);
  await touch(db, clientId);
  return values;
}

export async function touch(db, clientId) {
  await db.from("enquiry_clients").update({ updated_at: new Date().toISOString() }).eq("id", clientId);
}

export async function createClientRecord(db, { name, company, status, notes, emails = [], phones = [] }) {
  const contacts = [...emails.map((value) => ({ kind: "email", value })), ...phones.map((value) => ({ kind: "phone", value }))];
  const label = String(name || "").trim() || contacts[0]?.value;
  if (!label) throw new Error("Give the client a name, email or phone number");
  // Refuse up front if any contact is taken, so we don't leave an empty client behind
  const vals = contacts.map((c) => normContact(c.kind, c.value)).filter(Boolean);
  if (vals.length) {
    const { data: taken } = await db.from("enquiry_contacts").select("value, client_id").in("value", vals).not("client_id", "is", null);
    if (taken?.length) {
      const { data: other } = await db.from("enquiry_clients").select("id, name").eq("id", taken[0].client_id).maybeSingle();
      const err = new Error(`${taken[0].value} already belongs to ${other?.name || "another client"}`);
      err.clientId = other?.id;
      throw err;
    }
  }
  const { data, error } = await db.from("enquiry_clients").insert({ name: label, company: company || null, status: status || "new", notes: notes || null }).select().single();
  if (error) throw error;
  await attachContacts(db, data.id, contacts);
  return data;
}

// Move everything from one client into another, then delete the empty one
export async function mergeClients(db, fromId, intoId) {
  if (fromId === intoId) throw new Error("Pick a different client to merge into");
  const [{ data: from }, { data: into }] = await Promise.all([
    db.from("enquiry_clients").select("*").eq("id", fromId).maybeSingle(),
    db.from("enquiry_clients").select("*").eq("id", intoId).maybeSingle(),
  ]);
  if (!from || !into) throw new Error("Client not found");
  for (const t of ["enquiry_contacts", "enquiry_messages"]) {
    const { error } = await db.from(t).update({ client_id: intoId }).eq("client_id", fromId);
    if (error) throw error;
  }
  const notes = [into.notes, from.notes && `From ${from.name}: ${from.notes}`].filter(Boolean).join("\n\n");
  await db.from("enquiry_clients").update({ notes: notes || null, company: into.company || from.company, updated_at: new Date().toISOString() }).eq("id", intoId);
  const { error } = await db.from("enquiry_clients").delete().eq("id", fromId);
  if (error) throw error;
  return into;
}

// Import a WhatsApp export into a client. `me` = the sender name(s) that are Easy Barn.
export async function importWhatsApp(db, clientId, { text, me = [], phone, userId }) {
  const parsed = parseWhatsApp(text);
  if (!parsed.messages.length) throw new Error("No messages found. Make sure it's the .txt (or .zip) from WhatsApp → Export chat.");
  if (phone) await attachContacts(db, clientId, [{ kind: "phone", value: phone }]); // throws first if the number is someone else's
  const mine = new Set(me);
  const seen = {};
  const rows = parsed.messages.map((m) => {
    const key = `${clientId}|${m.at}|${m.sender}|${m.body}`;
    seen[key] = (seen[key] || 0) + 1;
    return {
      client_id: clientId,
      channel: "whatsapp",
      direction: mine.has(m.sender) ? "out" : "in",
      address: phone || null,
      sender: m.sender,
      body: m.body.slice(0, 20000),
      sent_at: m.at,
      external_id: "wa:" + createHash("sha1").update(key + "|" + seen[key]).digest("hex"),
      created_by: userId || null,
    };
  });
  let added = 0;
  for (const part of chunks(rows, 500)) {
    const { data, error } = await db.from("enquiry_messages").upsert(part, { onConflict: "external_id", ignoreDuplicates: true }).select("id");
    if (error) throw error;
    added += data?.length || 0;
  }
  await touch(db, clientId);
  return { total: rows.length, added, skipped: rows.length - added, from: parsed.from, to: parsed.to };
}
