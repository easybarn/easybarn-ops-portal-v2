import Link from "next/link";
import { StickyNote, Inbox } from "lucide-react";
import { CHANNEL_ICON } from "./channels";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase-server";
import { listClients, statusCounts, unsortedCount, clientOptions } from "@/lib/enquiries";
import { imapConfig, lastSync } from "@/lib/imap-sync";
import { STATUSES, prettyPhone } from "@/lib/enquiry-utils";
import { PageHeader, Notice, Empty, Badge, cx } from "@/components/ui";
import { ago } from "@/lib/format";
import { SyncButton, NewClientButton, RefreshButton } from "./enquiry-actions";
import WhatsAppImport from "./whatsapp-import";
import EnquiriesProcess from "./process-help";

export const metadata = { title: "Enquiries" };
const FILTERS = { open: "Open", new: "New", quoted: "Quoted", won: "Won", lost: "Lost", all: "All" };

export default async function EnquiriesPage({ searchParams }) {
  await requireUser();
  const sp = await searchParams;
  const f = FILTERS[sp.f] ? sp.f : "open";
  const q = (sp.q || "").trim();
  const db = await createClient();
  const cfg = imapConfig();

  let rows = [], counts = {}, unsorted = 0, last = null, options = [], error = null;
  try {
    [rows, counts, unsorted, last, options] = await Promise.all([listClients({ status: q ? "all" : f, q }), statusCounts(), unsortedCount(db), lastSync(db), clientOptions()]);
  } catch (e) {
    error = /enquiry_/.test(e.message) && /exist|schema cache/i.test(e.message)
      ? "The enquiries tables aren't in Supabase yet. Run supabase/enquiries.sql in the Supabase SQL Editor once."
      : e.message;
  }
  const qs = (o) => "/enquiries?" + new URLSearchParams(Object.fromEntries(Object.entries({ f, q, ...o }).filter(([, v]) => v))).toString();

  return (
    <div>
      <PageHeader title="Enquiries" sub="Every email and WhatsApp from a client, together in one place."
        actions={<>
          <RefreshButton />
          <EnquiriesProcess />
          <WhatsAppImport clients={options} />
          <SyncButton last={last} ready={cfg.ready} />
          <NewClientButton />
        </>} />

      {error ? <div className="mb-3"><Notice tone="bad">{error}</Notice></div> : null}
      {!cfg.ready && !error ? <div className="mb-3"><Notice tone="warn">Email sync is off until IMAP_HOST, IMAP_USER and IMAP_PASSWORD are set for hello@easybarn.co.za (see .env.example).</Notice></div> : null}

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <div className="flex flex-wrap gap-1 bg-sunk p-0.5 rounded-md">
          {Object.entries(FILTERS).map(([k, label]) => (
            <Link key={k} href={qs({ f: k, q: null })} className={cx("h-[28px] px-3 rounded-[5px] flex items-center gap-1.5 text-[13px]", !q && f === k ? "bg-panel shadow-sm font-semibold" : "text-muted hover:text-ink")}>
              {label}<span className={cx("num text-[11px] px-1.5 rounded", k === "new" && counts.new ? "bg-accent text-accent-ink" : "bg-line text-muted")}>{counts[k] ?? 0}</span>
            </Link>
          ))}
        </div>
        <Link href="/enquiries/unsorted" className={cx("h-[30px] px-3 rounded-[5px] border flex items-center gap-1.5 text-[13px]", unsorted ? "border-warn text-warn bg-warn-soft font-semibold" : "border-line-strong text-muted bg-panel")}>
          <Inbox size={14} /> Unsorted email <span className="num">{unsorted}</span>
        </Link>
        <form action="/enquiries" className="flex gap-1.5 ml-auto">
          <input type="hidden" name="f" value={f} />
          <input name="q" defaultValue={q} placeholder="Search name, email, phone, message" className="input !w-[260px]" />
          <button className="h-[30px] px-3 rounded-[5px] border border-line-strong bg-panel hover:bg-hover">Go</button>
        </form>
      </div>
      {q ? <div className="mb-2 text-[12px] text-muted">{rows.length} match{rows.length === 1 ? "" : "es"} for “{q}” · <Link href={qs({ q: null })} className="text-accent hover:underline">clear</Link></div> : null}

      <div className="bg-panel border border-line rounded-md">
        {rows.length ? (
          <div className="overflow-auto max-h-[calc(100vh-230px)]">
            <table className="tbl">
              <thead><tr><th>Client</th><th>Email · phone</th><th>Latest</th><th className="r">Msgs</th><th>Status</th><th className="r">Last activity</th></tr></thead>
              <tbody>
                {rows.map((c) => {
                  const Icon = CHANNEL_ICON[c.last_channel] || StickyNote;
                  const contacts = String(c.contacts || "").split(" ").filter(Boolean);
                  return (
                    <tr key={c.id}>
                      <td className="max-w-[220px]">
                        <Link href={`/enquiries/${c.id}`} className="font-semibold hover:text-accent">{c.name}</Link>
                        {c.company ? <div className="text-[11px] text-muted truncate">{c.company}</div> : null}
                      </td>
                      <td className="text-[12px] text-muted max-w-[220px] truncate">{contacts.map((v) => (v.includes("@") ? v : prettyPhone(v))).join(" · ") || "—"}</td>
                      <td className="max-w-[420px]">
                        {c.last_message_at ? (
                          <Link href={`/enquiries/${c.id}`} className="flex items-center gap-1.5 min-w-0">
                            <Icon size={13} className="shrink-0 text-muted" />
                            {c.last_direction === "in" ? <Badge tone="warn">Reply</Badge> : null}
                            <span className="truncate text-muted">{c.last_snippet}</span>
                          </Link>
                        ) : <span className="text-faint">No messages yet</span>}
                      </td>
                      <td className="r num">{c.message_count}</td>
                      <td><Badge tone={STATUSES[c.status]?.tone}>{STATUSES[c.status]?.label || c.status}</Badge></td>
                      <td className="r text-muted whitespace-nowrap">{ago(c.last_message_at || c.updated_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : <Empty>{q ? "No clients match that search." : f === "open" ? "No open enquiries. Sync email, import a WhatsApp chat or add a client." : "Nothing here."}</Empty>}
      </div>
    </div>
  );
}
