"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { MessageCircle, Upload } from "lucide-react";
import { unzipSync, strFromU8 } from "fflate";
import { Button, Field, Notice } from "@/components/ui";
import Modal from "@/components/modal";
import { parseWhatsApp, nameFromFilename } from "@/lib/whatsapp-parse";
import { shortDate } from "@/lib/format";
import { post } from "./enquiry-actions";

const looksLikeUs = (n) => /easy\s*barn|panel\s*&?\s*pane/i.test(n);

// Import a WhatsApp "Export chat" file. With clientId it goes to that client;
// otherwise you pick an existing client or create a new one.
export default function WhatsAppImport({ clientId, clientName, clients = [], label = "Import WhatsApp", variant }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [file, setFile] = useState(null);
  const [text, setText] = useState("");
  const [me, setMe] = useState([]);
  const [target, setTarget] = useState(clientId || "new");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [done, setDone] = useState(null);
  const parsed = useMemo(() => (text ? parseWhatsApp(text) : null), [text]);

  function reset() { setFile(null); setText(""); setMe([]); setErr(null); setDone(null); setName(""); setPhone(""); setTarget(clientId || "new"); }

  async function pick(e) {
    const f = e.target.files?.[0];
    if (!f) return;
    setErr(null); setDone(null); setFile(f);
    try {
      let t;
      if (/\.zip$/i.test(f.name)) {
        const files = unzipSync(new Uint8Array(await f.arrayBuffer()), { filter: (x) => /\.txt$/i.test(x.name) });
        const key = Object.keys(files)[0];
        if (!key) throw new Error("No chat .txt inside that zip");
        t = strFromU8(files[key]);
      } else t = await f.text();
      const p = parseWhatsApp(t);
      if (!p.messages.length) throw new Error("No WhatsApp messages found in that file");
      const other = nameFromFilename(f.name);
      setText(t);
      setName(other);
      if (/^\+?[\d\s()-]{9,}$/.test(other)) setPhone(other);
      const us = p.senders.filter((s) => looksLikeUs(s.name)).map((s) => s.name);
      setMe(us.length ? us : other ? p.senders.filter((s) => s.name !== other).map((s) => s.name) : []);
    } catch (e2) { setErr(e2.message); setText(""); }
  }

  async function save() {
    setBusy(true); setErr(null);
    try {
      let id = target;
      if (target === "new") {
        const c = await post("/api/enquiries/clients", { name: name || "WhatsApp contact", phones: phone ? [phone] : [] });
        id = c.id;
      }
      const r = await post(`/api/enquiries/clients/${id}/whatsapp`, { text, me, phone: target === "new" ? null : phone });
      setDone({ ...r, id });
      if (clientId) router.refresh();
    } catch (e) {
      setErr(e.data?.clientId ? <>{e.message}. Pick them from the list instead.</> : e.message);
    }
    setBusy(false);
  }

  const toggle = (n) => setMe(me.includes(n) ? me.filter((x) => x !== n) : [...me, n]);

  return (
    <>
      <Button variant={variant} onClick={() => { reset(); setOpen(true); }}><MessageCircle size={14} /> {label}</Button>
      {open ? (
        <Modal title={clientName ? `Import WhatsApp chat · ${clientName}` : "Import WhatsApp chat"} icon={MessageCircle} width={620} onClose={() => setOpen(false)}
          footer={done ? (
            <Button variant="primary" onClick={() => { setOpen(false); if (!clientId) router.push(`/enquiries/${done.id}`); }}>{clientId ? "Done" : "Open client →"}</Button>
          ) : (
            <><Button onClick={() => setOpen(false)}>Cancel</Button>
              <Button variant="primary" onClick={save} disabled={busy || !parsed || (target === "new" && !name.trim())}>{busy ? "Importing…" : `Import ${parsed?.messages.length || ""} messages`}</Button></>
          )}>
          {done ? (
            <Notice tone="ok">Imported {done.added} new message{done.added === 1 ? "" : "s"}{done.skipped ? ` (${done.skipped} already there, skipped)` : ""}.</Notice>
          ) : (
            <div className="grid gap-3">
              <ol className="text-[12px] text-muted list-decimal pl-4 leading-relaxed">
                <li>On your phone, open the chat in WhatsApp Business → tap the name (or ⋮) → <b>Export chat</b> → <b>Without media</b>.</li>
                <li>Save or email the file to this computer, then choose it below (.txt or .zip both work).</li>
                <li>Importing the same chat again later only adds the new messages.</li>
              </ol>
              <label className="flex items-center gap-2 border border-dashed border-line-strong rounded-md px-3 py-3 cursor-pointer hover:bg-hover">
                <Upload size={15} className="text-muted" />
                <span className="flex-1 truncate">{file ? file.name : "Choose the exported chat file…"}</span>
                <input type="file" accept=".txt,.zip,text/plain,application/zip" className="hidden" onChange={pick} />
              </label>
              {parsed ? (
                <>
                  <div className="text-[12px] text-muted">{parsed.messages.length} messages · {shortDate(parsed.from)} – {shortDate(parsed.to)}</div>
                  <Field label="Which of these is Easy Barn (you)? Ticked names show as sent by you.">
                    <div className="flex flex-wrap gap-2">
                      {parsed.senders.map((s) => (
                        <label key={s.name} className="inline-flex items-center gap-1.5 border border-line rounded px-2 h-[28px] cursor-pointer">
                          <input type="checkbox" checked={me.includes(s.name)} onChange={() => toggle(s.name)} /> {s.name} <span className="text-faint num">{s.count}</span>
                        </label>
                      ))}
                    </div>
                  </Field>
                  {!clientId ? (
                    <Field label="File under">
                      <select className="input" value={target} onChange={(e) => setTarget(e.target.value)}>
                        <option value="new">+ New client</option>
                        {clients.map((c) => <option key={c.id} value={c.id}>{c.name}{c.company ? ` · ${c.company}` : ""}</option>)}
                      </select>
                    </Field>
                  ) : null}
                  <div className="grid sm:grid-cols-2 gap-3">
                    {target === "new" ? <Field label="Client name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field> : null}
                    <Field label="Their WhatsApp number (optional)" hint="Links the number to this client"><input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="082 123 4567" /></Field>
                  </div>
                  <div className="border border-line rounded-md bg-sunk max-h-[160px] overflow-auto p-2 text-[12px] grid gap-1">
                    {parsed.messages.slice(-6).map((m, i) => (
                      <div key={i}><b className={me.includes(m.sender) ? "text-accent" : ""}>{m.sender}</b> <span className="text-faint">{shortDate(m.at)}</span> · {m.body.slice(0, 140)}</div>
                    ))}
                  </div>
                </>
              ) : null}
              {err ? <Notice tone="bad">{err}</Notice> : null}
            </div>
          )}
        </Modal>
      ) : null}
    </>
  );
}
