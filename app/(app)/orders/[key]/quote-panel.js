import Link from "next/link";
import { FileText } from "lucide-react";
import { Panel, Badge, Notice, btnClass, cx } from "@/components/ui";
import { compareQuote, CMP_LABEL } from "@/lib/quote-utils";
import { zar, shortDate } from "@/lib/format";

// The customer's quote next to what they actually ordered
export default function QuotePanel({ order, quote, error }) {
  if (!order.quoteNo) return null;
  const head = `Quote ${order.quoteNo}`;
  if (error) return <Panel title={head}><Notice tone="warn">Couldn&apos;t load the quote from Shopify: {error}</Notice></Panel>;
  if (!quote || quote.missing) return <Panel title={head}><Notice tone="warn">This order came from quote {order.quoteNo}, but its draft order wasn&apos;t found in Shopify.</Notice></Panel>;
  const c = compareQuote(quote, order);
  return (
    <Panel title={head} pad={false} actions={<Link href={`/print/quote/${order.key}`} target="_blank" className={btnClass("default", "sm")}><FileText size={12} /> Open quote</Link>}>
      <div className="px-3 pt-3">
        {c.ok
          ? <Notice tone="ok">Order matches the quote: same items, quantities and total.</Notice>
          : <Notice tone="warn">{c.issues ? `${c.issues} line${c.issues > 1 ? "s differ" : " differs"} from the quote. ` : ""}{Math.abs(c.totalDiff) > 1 ? `Order total is ${zar(Math.abs(c.totalDiff))} ${c.totalDiff > 0 ? "more" : "less"} than quoted.` : ""} Check before raising the PO.</Notice>}
        <div className="text-[12px] text-muted mt-2">Quoted {shortDate(quote.createdAt)} to {quote.customer || quote.email || "the customer"} · Shopify draft {quote.draftName}{quote.taxExempt ? " · prices as quoted (no VAT added)" : ""}</div>
      </div>
      <table className="tbl mt-2">
        <thead><tr><th>Item</th><th className="r">Quoted qty</th><th className="r">Order qty</th><th className="r">Quoted</th><th className="r">Order</th><th>Check</th></tr></thead>
        <tbody>
          {c.rows.map((r) => {
            const [tone, label] = CMP_LABEL[r.status];
            return (
              <tr key={r.key} className={cx(r.status !== "match" && "[&>td]:!bg-warn-soft")}>
                <td>{r.title}{r.sku ? <div className="text-[11px] text-faint num">{r.sku}</div> : null}</td>
                <td className={cx("r num", r.status === "qty" && "font-semibold")}>{r.qQty || "—"}</td>
                <td className={cx("r num", r.status === "qty" && "font-semibold")}>{r.oQty || "—"}</td>
                <td className="r num whitespace-nowrap">{r.qQty ? zar(r.qTotal) : "—"}</td>
                <td className="r num whitespace-nowrap">{r.oQty ? zar(r.oTotal) : "—"}</td>
                <td><Badge tone={tone}>{label}</Badge></td>
              </tr>
            );
          })}
        </tbody>
        <tfoot>
          {quote.shipping ? <tr><td className="text-muted">Delivery ({quote.shipping.title})</td><td colSpan={2}></td><td className="r num">{zar(quote.shipping.amount)}</td><td className="r num">{zar(order.shippingCharged)}</td><td>{Math.abs(quote.shipping.amount - order.shippingCharged) > 1 ? <Badge tone="warn">differs</Badge> : null}</td></tr> : null}
          <tr><td className="font-semibold">Total</td><td colSpan={2}></td><td className="r num font-semibold">{zar(quote.total)}</td><td className="r num font-semibold">{zar(order.total)}</td><td>{Math.abs(c.totalDiff) > 1 ? <Badge tone="warn">differs</Badge> : <Badge tone="ok">matches</Badge>}</td></tr>
        </tfoot>
      </table>
      {quote.notes ? <div className="px-3 py-2 border-t border-line text-[12px]"><b>Quote notes:</b> <span className="whitespace-pre-line">{quote.notes}</span></div> : null}
    </Panel>
  );
}
