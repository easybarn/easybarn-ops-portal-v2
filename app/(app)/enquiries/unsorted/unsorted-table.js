"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { UserPlus, Link2, EyeOff, ChevronDown, ChevronRight } from "lucide-react";
import { Button, Empty, Notice } from "@/components/ui";
import { ago } from "@/lib/format";
import { post } from "../enquiry-actions";

function Row({ g, clients, onDone }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [pick, setPick] = useState("");
  const [open, setOpen] = useState(false);
  async function act(action, extra = {}) {
    if (action === "ignore" && !window.confirm(`Ignore ${g.address}?\n\nTheir ${g.count} unsorted email(s) are removed and future mail from them is skipped.`)) return;
    setBusy(true);
    try {
      const r = await post("/api/enquiries/unsorted", { address: g.address, action, ...extra });
      if (action === "new") return router.push(`/enquiries/${r.clientId}`);
      onDone({ tone: "ok", text: action === "ignore" ? `${g.address} ignored.` : `${g.address} added to ${clients.find((c) => c.id === extra.clientId)?.name}.` });
    } catch (e) { onDone({ tone: "bad", text: e.message }); }
    setBusy(false);
  }
  return (
    <>
      <tr>
        <td className="w-6"><button onClick={() => setOpen(!open)} className="text-muted hover:text-ink" aria-label="Show emails">{open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</button></td>
        <td className="max-w-[260px]">
          <div className="font-semibold truncate">{g.sender || g.address}</div>
          <div className="text-[11px] text-muted truncate">{g.address}</div>
        </td>
        <td className="max-w-[380px]"><div className="truncate">{g.latest.subject || "(no subject)"}</div><div className="text-[11px] text-muted truncate">{(g.latest.body || "").slice(0, 140)}</div></td>
        <td className="r num">{g.count}</td>
        <td className="r text-muted whitespace-nowrap">{ago(g.latest.sent_at)}</td>
        <td>
          <div className="flex flex-wrap gap-1.5 justify-end">
            <Button size="sm" variant="primary" disabled={busy} onClick={() => act("new", { name: g.sender || g.address })}><UserPlus size={12} /> New client</Button>
            <select className="input !w-[170px] !h-[26px] !text-[12px]" value={pick} onChange={(e) => setPick(e.target.value)} aria-label="Existing client">
              <option value="">Add to client…</option>
              {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <Button size="sm" disabled={busy || !pick} onClick={() => act("assign", { clientId: pick })}><Link2 size={12} /> Add</Button>
            <Button size="sm" variant="ghost" disabled={busy} onClick={() => act("ignore")} title="Never show this sender"><EyeOff size={12} /> Ignore</Button>
          </div>
        </td>
      </tr>
      {open ? (
        <tr><td /><td colSpan={5} className="!bg-sunk">
          <div className="text-[12px] whitespace-pre-wrap max-h-[260px] overflow-auto">{g.latest.body || "(empty)"}</div>
          {g.subjects.length > 1 ? <div className="text-[11px] text-muted mt-2">Other subjects: {g.subjects.slice(1).join(" · ")}</div> : null}
        </td></tr>
      ) : null}
    </>
  );
}

export default function UnsortedTable({ groups, clients }) {
  const router = useRouter();
  const [msg, setMsg] = useState(null);
  const done = (m) => { setMsg(m); router.refresh(); };
  return (
    <>
      {msg ? <div className="mb-2"><Notice tone={msg.tone}>{msg.text}</Notice></div> : null}
      <div className="bg-panel border border-line rounded-md">
        {groups.length ? (
          <div className="overflow-auto max-h-[calc(100vh-200px)]">
            <table className="tbl">
              <thead><tr><th /><th>Sender</th><th>Latest email</th><th className="r">Emails</th><th className="r">When</th><th className="r">File it</th></tr></thead>
              <tbody>{groups.map((g) => <Row key={g.address} g={g} clients={clients} onDone={done} />)}</tbody>
            </table>
          </div>
        ) : <Empty>All sorted. New senders appear here after Sync email.</Empty>}
      </div>
    </>
  );
}
