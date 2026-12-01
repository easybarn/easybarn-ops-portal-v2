"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw, RotateCw, UserPlus } from "lucide-react";
import { Button, Field, Notice, cx } from "@/components/ui";
import Modal from "@/components/modal";
import { ago } from "@/lib/format";

export async function post(url, body, method = "POST") {
  const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(d.error || `Request failed (${r.status})`); e.data = d; throw e; }
  return d;
}

export function SyncButton({ last, ready }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  async function sync() {
    setBusy(true); setMsg(null);
    try {
      const s = await post("/api/enquiries/sync");
      setMsg({ tone: "ok", text: `${s.filed} filed to clients · ${s.unsorted} new in Unsorted${s.more ? " · more waiting, press Sync again" : ""}` });
      router.refresh();
    } catch (e) { setMsg({ tone: "bad", text: e.message }); }
    setBusy(false);
  }
  return (
    <div className="relative">
      <Button onClick={sync} disabled={busy || !ready} title={ready ? (last?.at ? `Last synced ${ago(last.at)}` : "Never synced") : "Add the IMAP settings first"}>
        <RefreshCw size={14} className={cx(busy && "animate-spin")} /> {busy ? "Syncing…" : "Sync email"}
      </Button>
      {msg ? <div className="absolute right-0 top-9 z-20 w-[320px]"><Notice tone={msg.tone}>{msg.text}</Notice></div> : null}
    </div>
  );
}

// Reloads the page data (new WhatsApp messages, status changes) without a full page reload
export function RefreshButton() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <Button onClick={() => start(() => router.refresh())} disabled={pending} title="Load the latest messages">
      <RotateCw size={14} className={cx(pending && "animate-spin")} /> {pending ? "Refreshing…" : "Refresh"}
    </Button>
  );
}

export function NewClientButton() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ name: "", company: "", email: "", phone: "", notes: "" });
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  async function save() {
    setBusy(true); setErr(null);
    try {
      const c = await post("/api/enquiries/clients", { name: f.name, company: f.company, notes: f.notes, emails: f.email ? [f.email] : [], phones: f.phone ? [f.phone] : [] });
      router.push(`/enquiries/${c.id}`);
    } catch (e) {
      setErr(e.data?.clientId ? <>{e.message}. <a className="underline" href={`/enquiries/${e.data.clientId}`}>Open them →</a></> : e.message);
      setBusy(false);
    }
  }
  return (
    <>
      <Button variant="primary" onClick={() => setOpen(true)}><UserPlus size={14} /> New client</Button>
      {open ? (
        <Modal title="New client" icon={UserPlus} onClose={() => setOpen(false)}
          footer={<><Button onClick={() => setOpen(false)}>Cancel</Button><Button variant="primary" onClick={save} disabled={busy}>{busy ? "Saving…" : "Create client"}</Button></>}>
          <div className="grid sm:grid-cols-2 gap-3">
            <Field label="Name"><input className="input" value={f.name} onChange={set("name")} autoFocus /></Field>
            <Field label="Company (optional)"><input className="input" value={f.company} onChange={set("company")} /></Field>
            <Field label="Email" hint="Their emails will file here automatically"><input className="input" type="email" value={f.email} onChange={set("email")} /></Field>
            <Field label="WhatsApp / phone"><input className="input" value={f.phone} onChange={set("phone")} placeholder="082 123 4567" /></Field>
            <Field label="Notes" className="sm:col-span-2"><textarea className="input" rows={3} value={f.notes} onChange={set("notes")} placeholder="What they're after, sizes, budget…" /></Field>
          </div>
          {err ? <div className="mt-3"><Notice tone="bad">{err}</Notice></div> : null}
        </Modal>
      ) : null}
    </>
  );
}
