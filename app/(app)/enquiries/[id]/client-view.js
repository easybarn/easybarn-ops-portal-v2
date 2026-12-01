"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Mail, Phone, Plus, X, Merge, Trash2, Paperclip, Reply, Save, Send, Smartphone, MailWarning } from "lucide-react";
import { PageHeader, Panel, Button, Badge, Notice, Empty, cx } from "@/components/ui";
import Modal from "@/components/modal";
import { STATUSES, prettyPhone } from "@/lib/enquiry-utils";
import { CHANNEL_ICON, CHANNEL_LABEL } from "../channels";
import { post, RefreshButton } from "../enquiry-actions";
import WhatsAppImport from "../whatsapp-import";

const dayLabel = (s) => new Date(s).toLocaleDateString("en-ZA", { weekday: "short", day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Johannesburg" });
const time = (s) => new Date(s).toLocaleTimeString("en-ZA", { hour: "2-digit", minute: "2-digit", timeZone: "Africa/Johannesburg" });
const FILTERS = { all: "All", email: "Email", whatsapp: "WhatsApp", note: "Notes & calls" };
const STATUS_TICKS = { sent: "✓ sent", delivered: "✓✓ delivered", read: "✓✓ read" };

// Photo / video / voice note / document from a live WhatsApp message
function WaMedia({ m }) {
  const [broken, setBroken] = useState(false);
  if (!m.meta?.media_id && !m.meta?.media?.path) return null;
  const src = `/api/enquiries/media/${m.id}`;
  const type = m.meta.type;
  if (broken || m.meta.media?.error && !m.meta.media?.path) {
    return <a href={src} target="_blank" rel="noreferrer" className="text-[12px] text-accent hover:underline">Open {type === "audio" ? "voice note" : type}</a>;
  }
  if (type === "image" || type === "sticker") {
    return (
      <a href={src} target="_blank" rel="noreferrer" className="block mb-1">
        <img src={src} alt={type === "sticker" ? "Sticker" : "Photo"} loading="lazy" onError={() => setBroken(true)}
          className={cx("rounded border border-line", type === "sticker" ? "max-w-[120px]" : "max-w-[280px] max-h-[320px] object-cover")} />
      </a>
    );
  }
  if (type === "video") return <video src={src} controls preload="metadata" className="max-w-[300px] rounded mb-1" onError={() => setBroken(true)} />;
  if (type === "audio") return <audio src={src} controls preload="none" className="w-[260px] mb-1" onError={() => setBroken(true)} />;
  return (
    <a href={src} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[12px] bg-sunk rounded px-1.5 py-0.5 mb-1 hover:text-accent">
      <Paperclip size={11} />{m.meta.media?.filename || m.meta.attachments?.[0] || "Document"}
    </a>
  );
}

function Message({ m, email, onDelete }) {
  const Icon = CHANNEL_ICON[m.channel];
  const [full, setFull] = useState(false);
  if (m.channel === "note" || m.channel === "call" || m.meta?.manual) {
    return (
      <div className="mx-auto w-full max-w-[640px] bg-warn-soft/60 border border-line rounded-md px-3 py-2">
        <div className="flex items-center gap-1.5 text-[11px] text-muted mb-1">
          <Icon size={12} /> {CHANNEL_LABEL[m.channel]}{m.channel !== "note" ? (m.direction === "out" ? " · to client" : " · from client") : ""} · {m.sender || ""} · {time(m.sent_at)}
          <button onClick={() => onDelete(m)} className="ml-auto text-faint hover:text-bad" title="Delete this entry"><X size={12} /></button>
        </div>
        <div className="whitespace-pre-wrap">{m.body}</div>
      </div>
    );
  }
  const out = m.direction === "out";
  const long = (m.body || "").length > 900;
  const reply = email && m.channel === "email"
    ? `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(/^re:/i.test(m.subject || "") ? m.subject : "Re: " + (m.subject || ""))}`
    : null;
  return (
    <div className={cx("flex", out ? "justify-end" : "justify-start")}>
      <div className={cx("max-w-[78%] min-w-[220px] rounded-md border px-3 py-2", out ? "bg-accent-soft border-accent/20" : "bg-panel border-line", m.channel === "whatsapp" && !out && "bg-ok-soft/50")}>
        <div className="flex items-center gap-1.5 text-[11px] text-muted mb-1">
          <Icon size={12} className={m.channel === "whatsapp" ? "text-ok" : "text-info"} />
          <span className="font-medium text-ink">{out ? "Easy Barn" : m.sender || m.address}</span>
          <span>· {time(m.sent_at)}</span>
          {reply && !out ? <a href={reply} className="ml-auto inline-flex items-center gap-1 text-accent hover:underline"><Reply size={11} /> Reply</a> : null}
        </div>
        {m.subject ? <div className="font-semibold mb-0.5">{m.subject}</div> : null}
        <WaMedia m={m} />
        {m.body || !(m.meta?.media_id) ? (
          <div className={cx("whitespace-pre-wrap break-words", !full && long && "max-h-[260px] overflow-hidden")}>{m.body || <span className="text-faint">(no text)</span>}</div>
        ) : null}
        {long ? <button onClick={() => setFull(!full)} className="text-[11px] text-accent hover:underline mt-1">{full ? "Show less" : "Show all"}</button> : null}
        {m.meta?.attachments?.length && !m.meta?.media_id ? (
          <div className="flex flex-wrap gap-1 mt-1.5">{m.meta.attachments.map((a) => <span key={a} className="inline-flex items-center gap-1 text-[11px] bg-sunk rounded px-1.5 py-0.5"><Paperclip size={10} />{a}</span>)}</div>
        ) : null}
        {m.meta?.trimmed ? <div className="text-[10.5px] text-faint mt-1">Earlier quoted text hidden</div> : null}
        {m.meta?.live && out ? (
          <div className={cx("text-[10.5px] mt-1 flex items-center gap-1", m.meta.status === "failed" ? "text-bad" : "text-faint")}>
            {m.meta.source === "phone_app" ? <><Smartphone size={10} /> from phone ·</> : null}
            {m.meta.status === "failed" ? `Not delivered${m.meta.error ? `: ${m.meta.error}` : ""}` : STATUS_TICKS[m.meta.status] || m.meta.status}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function Contacts({ client, onMsg }) {
  const router = useRouter();
  const [kind, setKind] = useState("email");
  const [value, setValue] = useState("");
  const [busy, setBusy] = useState(false);
  async function add() {
    setBusy(true);
    try { await post(`/api/enquiries/clients/${client.id}/contacts`, { kind, value }); setValue(""); router.refresh(); }
    catch (e) { onMsg({ tone: "bad", text: e.message }); }
    setBusy(false);
  }
  async function remove(c) {
    if (!window.confirm(`Unlink ${c.value} from ${client.name}? Messages already here stay.`)) return;
    await post(`/api/enquiries/clients/${client.id}/contacts?contact=${c.id}`, null, "DELETE").catch((e) => onMsg({ tone: "bad", text: e.message }));
    router.refresh();
  }
  return (
    <Panel title="Email & WhatsApp">
      <div className="grid gap-1 mb-2">
        {client.contacts.length ? client.contacts.map((c) => (
          <div key={c.id} className="flex items-center gap-2 group">
            {c.kind === "email" ? <Mail size={13} className="text-muted" /> : <Phone size={13} className="text-muted" />}
            {c.kind === "email"
              ? <a href={`mailto:${c.value}`} className="truncate hover:text-accent">{c.value}</a>
              : <a href={`https://wa.me/${c.value}`} target="_blank" rel="noreferrer" className="truncate hover:text-accent" title="Open in WhatsApp">{prettyPhone(c.value)}</a>}
            <button onClick={() => remove(c)} className="ml-auto opacity-0 group-hover:opacity-100 text-faint hover:text-bad" aria-label="Unlink"><X size={13} /></button>
          </div>
        )) : <div className="text-muted text-[12px]">No email or number linked. Add one so new mail files here automatically.</div>}
      </div>
      <div className="flex gap-1.5">
        <select className="input !w-[86px]" value={kind} onChange={(e) => setKind(e.target.value)} aria-label="Type">
          <option value="email">Email</option><option value="phone">Phone</option>
        </select>
        <input className="input" value={value} onChange={(e) => setValue(e.target.value)} onKeyDown={(e) => e.key === "Enter" && value && add()} placeholder={kind === "email" ? "name@example.com" : "082 123 4567"} />
        <Button onClick={add} disabled={busy || !value} aria-label="Add"><Plus size={14} /></Button>
      </div>
    </Panel>
  );
}

function Details({ client, onMsg }) {
  const router = useRouter();
  const [f, setF] = useState({ name: client.name, company: client.company || "", notes: client.notes || "" });
  const [busy, setBusy] = useState(false);
  const dirty = f.name !== client.name || f.company !== (client.company || "") || f.notes !== (client.notes || "");
  async function save() {
    setBusy(true);
    try { await post(`/api/enquiries/clients/${client.id}`, f, "PATCH"); onMsg({ tone: "ok", text: "Saved." }); router.refresh(); }
    catch (e) { onMsg({ tone: "bad", text: e.message }); }
    setBusy(false);
  }
  return (
    <Panel title="Details" actions={dirty ? <Button size="sm" variant="primary" onClick={save} disabled={busy}><Save size={12} /> Save</Button> : null}>
      <div className="grid gap-2">
        <input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} aria-label="Name" />
        <input className="input" value={f.company} onChange={(e) => setF({ ...f, company: e.target.value })} placeholder="Company" aria-label="Company" />
        <textarea className="input" rows={5} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} placeholder="What they want, sizes, finishes, quote numbers, delivery area…" aria-label="Notes" />
      </div>
    </Panel>
  );
}

// Live WhatsApp reply (only when WhatsApp is connected and the client has a number)
function WhatsAppReply({ client, whatsapp, onMsg }) {
  const router = useRouter();
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  async function send() {
    if (!body.trim() || busy) return;
    setBusy(true);
    try {
      const r = await post(`/api/enquiries/clients/${client.id}/whatsapp-send`, { body });
      if (r.warning) onMsg({ tone: "warn", text: r.warning });
      setBody(""); router.refresh();
    } catch (e) { onMsg({ tone: "bad", text: e.message }); }
    setBusy(false);
  }
  if (!whatsapp.open) {
    return (
      <div className="border-t border-line px-3 py-2 text-[12px] text-muted flex items-center gap-1.5">
        <CHANNEL_ICON.whatsapp size={13} className="text-ok" />
        WhatsApp replies open for 24 hours after the client last writes. Until then, reply from the phone.
      </div>
    );
  }
  const until = new Date(whatsapp.until).toLocaleString("en-ZA", { weekday: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Johannesburg" });
  return (
    <div className="border-t border-line p-3 grid gap-2 bg-ok-soft/30">
      <div className="flex items-center gap-1.5 text-[12px] text-muted">
        <CHANNEL_ICON.whatsapp size={13} className="text-ok" />
        <span className="font-semibold text-ink">Reply on WhatsApp</span>
        <span className="ml-auto">window open until {until}</span>
      </div>
      <textarea className="input" rows={2} value={body} onChange={(e) => setBody(e.target.value)}
        placeholder="Type your WhatsApp reply…"
        onKeyDown={(e) => (e.ctrlKey || e.metaKey) && e.key === "Enter" && send()} />
      <div className="flex justify-between items-center">
        <span className="text-[11px] text-faint">Ctrl+Enter to send · goes from the Easy Barn number and shows on the phone too</span>
        <Button variant="primary" size="sm" onClick={send} disabled={busy || !body.trim()}><Send size={12} /> {busy ? "Sending…" : "Send WhatsApp"}</Button>
      </div>
    </div>
  );
}

function Composer({ client, onMsg }) {
  const router = useRouter();
  const [channel, setChannel] = useState("note");
  const [direction, setDirection] = useState("in");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    try { await post(`/api/enquiries/clients/${client.id}/notes`, { channel, direction, body }); setBody(""); router.refresh(); }
    catch (e) { onMsg({ tone: "bad", text: e.message }); }
    setBusy(false);
  }
  return (
    <div className="border-t border-line p-3 grid gap-2">
      <div className="flex flex-wrap gap-1.5 items-center">
        {["note", "call", "whatsapp", "email"].map((c) => {
          const Icon = CHANNEL_ICON[c];
          return <button key={c} onClick={() => setChannel(c)} className={cx("inline-flex items-center gap-1 h-[26px] px-2 rounded-[5px] border text-[12px]", channel === c ? "border-accent text-accent bg-accent-soft font-semibold" : "border-line-strong text-muted")}><Icon size={12} />{c === "note" ? "Note" : c === "call" ? "Phone call" : CHANNEL_LABEL[c]}</button>;
        })}
        {channel !== "note" ? (
          <select className="input !w-auto !h-[26px] !text-[12px] ml-auto" value={direction} onChange={(e) => setDirection(e.target.value)} aria-label="Direction">
            <option value="in">From client</option><option value="out">From Easy Barn</option>
          </select>
        ) : null}
      </div>
      <textarea className="input" rows={2} value={body} onChange={(e) => setBody(e.target.value)} placeholder={channel === "note" ? "Internal note (only you see this)…" : channel === "call" ? "What was discussed on the call…" : "Paste or type the message…"} onKeyDown={(e) => (e.ctrlKey || e.metaKey) && e.key === "Enter" && body.trim() && save()} />
      <div className="flex justify-between items-center">
        <span className="text-[11px] text-faint">Ctrl+Enter to save</span>
        <Button variant="primary" size="sm" onClick={save} disabled={busy || !body.trim()}>{busy ? "Saving…" : "Add to timeline"}</Button>
      </div>
    </div>
  );
}

export default function ClientView({ client, others, isAdmin, whatsapp = { live: false, open: false } }) {
  const router = useRouter();
  const [msg, setMsg] = useState(null);
  const [filter, setFilter] = useState("all");
  const [merge, setMerge] = useState(false);
  const [into, setInto] = useState("");
  const scroller = useRef(null);
  useEffect(() => { if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight; }, [filter, client.messages.length]);
  // Pick up new WhatsApp messages without reloading (every 15s while the tab is visible)
  useEffect(() => {
    if (!whatsapp.live) return;
    const t = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, 15000);
    return () => clearInterval(t);
  }, [whatsapp.live, router]);
  const email = client.contacts.find((c) => c.kind === "email")?.value;
  const phone = client.contacts.find((c) => c.kind === "phone")?.value;

  const shown = useMemo(() => client.messages.filter((m) => filter === "all" || m.channel === filter || (filter === "note" && m.channel === "call")), [client.messages, filter]);
  const counts = useMemo(() => {
    const c = { all: client.messages.length, email: 0, whatsapp: 0, note: 0 };
    for (const m of client.messages) c[m.channel === "call" ? "note" : m.channel]++;
    return c;
  }, [client.messages]);
  const days = useMemo(() => {
    const out = [];
    for (const m of shown) {
      const d = dayLabel(m.sent_at);
      if (!out.length || out[out.length - 1].day !== d) out.push({ day: d, items: [] });
      out[out.length - 1].items.push(m);
    }
    return out;
  }, [shown]);

  async function setStatus(status) {
    try { await post(`/api/enquiries/clients/${client.id}`, { status }, "PATCH"); router.refresh(); }
    catch (e) { setMsg({ tone: "bad", text: e.message }); }
  }
  async function markUnread() {
    try { await post(`/api/enquiries/clients/${client.id}`, { unread: true }, "PATCH"); router.push("/enquiries?f=unread"); }
    catch (e) { setMsg({ tone: "bad", text: e.message }); }
  }
  async function doMerge() {
    try { const r = await post(`/api/enquiries/clients/${client.id}/merge`, { into }); router.push(`/enquiries/${r.id}`); }
    catch (e) { setMsg({ tone: "bad", text: e.message }); setMerge(false); }
  }
  async function del() {
    if (!window.confirm(`Delete ${client.name} and all ${client.messages.length} messages here? This can't be undone.\n\n(Emails stay in your mailbox.)`)) return;
    try { await post(`/api/enquiries/clients/${client.id}`, null, "DELETE"); router.push("/enquiries"); }
    catch (e) { setMsg({ tone: "bad", text: e.message }); }
  }
  async function delMessage(m) {
    if (!window.confirm("Delete this entry?")) return;
    try { await post(`/api/enquiries/clients/${client.id}/notes?message=${m.id}`, null, "DELETE"); router.refresh(); }
    catch (e) { setMsg({ tone: "bad", text: e.message }); }
  }

  return (
    <div>
      <PageHeader title={client.name} sub={client.company || null} crumbs={[{ label: "Enquiries", href: "/enquiries" }, { label: client.name }]}
        actions={<>
          <RefreshButton />
          <div className="flex gap-1 bg-sunk p-0.5 rounded-md">
            {Object.entries(STATUSES).map(([k, s]) => (
              <button key={k} onClick={() => k !== client.status && setStatus(k)} className={cx("h-[28px] px-3 rounded-[5px] text-[13px]", client.status === k ? "bg-panel shadow-sm font-semibold" : "text-muted hover:text-ink")}>{s.label}</button>
            ))}
          </div>
          {email ? <a href={`mailto:${email}`} className="inline-flex items-center gap-1.5 h-[30px] px-3 rounded-[5px] border border-line-strong bg-panel hover:bg-hover font-medium"><Mail size={14} /> Email</a> : null}
          {phone ? <a href={`https://wa.me/${phone}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 h-[30px] px-3 rounded-[5px] border border-line-strong bg-panel hover:bg-hover font-medium"><Phone size={14} /> WhatsApp</a> : null}
          <WhatsAppImport clientId={client.id} clientName={client.name} label="Import chat" />
        </>} />

      {msg ? <div className="mb-3"><Notice tone={msg.tone}>{msg.text}</Notice></div> : null}

      <div className="grid lg:grid-cols-[300px_1fr] gap-3 items-start">
        <div className="grid gap-3">
          <Details key={client.updated_at} client={client} onMsg={setMsg} />
          <Contacts client={client} onMsg={setMsg} />
          <Panel title="Tidy up">
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={markUnread} title="Show this client as unread again and go back to the list"><MailWarning size={12} /> Mark unread</Button>
              <Button size="sm" onClick={() => setMerge(true)} disabled={!others.length}><Merge size={12} /> Merge into…</Button>
              {isAdmin ? <Button size="sm" variant="danger" onClick={del}><Trash2 size={12} /> Delete client</Button> : null}
            </div>
          </Panel>
        </div>

        <section className="bg-panel border border-line rounded-md min-w-0">
          <div className="flex items-center gap-1 px-3 h-10 border-b border-line">
            {Object.entries(FILTERS).map(([k, label]) => (
              <button key={k} onClick={() => setFilter(k)} className={cx("h-[26px] px-2.5 rounded-[5px] text-[12px] inline-flex items-center gap-1.5", filter === k ? "bg-sunk font-semibold" : "text-muted hover:text-ink")}>
                {label}<span className="num text-[10.5px] text-faint">{counts[k]}</span>
              </button>
            ))}
          </div>
          <div ref={scroller} className="p-3 grid gap-2 max-h-[calc(100vh-290px)] overflow-y-auto">
            {days.length ? days.map((d) => (
              <div key={d.day} className="grid gap-2">
                <div className="text-center"><Badge>{d.day}</Badge></div>
                {d.items.map((m) => <Message key={m.id} m={m} email={email} onDelete={delMessage} />)}
              </div>
            )) : <Empty>No messages yet. Sync email, import a WhatsApp chat, or add a note below.</Empty>}
          </div>
          {whatsapp.live && phone ? <WhatsAppReply client={client} whatsapp={whatsapp} onMsg={setMsg} /> : null}
          <Composer client={client} onMsg={setMsg} />
        </section>
      </div>

      {merge ? (
        <Modal title={`Merge ${client.name}`} icon={Merge} onClose={() => setMerge(false)}
          footer={<><Button onClick={() => setMerge(false)}>Cancel</Button><Button variant="primary" onClick={doMerge} disabled={!into}>Merge</Button></>}>
          <p className="text-muted mb-3">Moves all of {client.name}&apos;s emails, WhatsApp messages, contacts and notes into the client you pick, then removes {client.name}.</p>
          <select className="input" value={into} onChange={(e) => setInto(e.target.value)}>
            <option value="">Pick a client…</option>
            {others.map((c) => <option key={c.id} value={c.id}>{c.name}{c.company ? ` · ${c.company}` : ""}</option>)}
          </select>
        </Modal>
      ) : null}
    </div>
  );
}
