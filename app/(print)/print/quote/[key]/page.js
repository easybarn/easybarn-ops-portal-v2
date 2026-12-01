import { notFound } from "next/navigation";
import Link from "next/link";
import { getOrderByName } from "@/lib/orders";
import { getQuoteForOrder } from "@/lib/quotes";
import { compareQuote, CMP_LABEL } from "@/lib/quote-utils";
import { BUYER } from "@/lib/purchase-orders";
import { zar, shortDate } from "@/lib/format";
import PrintButton from "../../picking/print-button";

export const metadata = { title: "Quote" };

// Printable copy of the customer's quote, with the order compared underneath
export default async function PrintQuote({ params }) {
  const { key } = await params;
  const order = await getOrderByName(key);
  if (!order || !order.quoteNo) notFound();
  const quote = await getQuoteForOrder(order);
  if (!quote || quote.missing) return <p>Quote {order.quoteNo} for {order.name} wasn&apos;t found in Shopify.</p>;
  const c = compareQuote(quote, order);
  const th = { textAlign: "right" };

  return (
    <div className="max-w-[900px] mx-auto">
      <div className="no-print flex items-center gap-3 mb-4 text-[13px]">
        <Link href={`/orders/${order.key}`} className="underline">← {order.name}</Link>
        <span className="ml-auto" /><PrintButton />
      </div>

      <header className="flex items-start justify-between border-b-2 border-black pb-3 mb-4">
        <div>
          <div className="text-[18px] font-bold">{BUYER.name}</div>
          <div className="text-[12px] text-[#444]">{BUYER.tradingAs} · {BUYER.email} · {BUYER.web}</div>
        </div>
        <div className="text-right">
          <div className="text-[24px] font-bold tracking-wide">QUOTE</div>
          <div className="num text-[14px] font-semibold">{quote.number}</div>
          <div className="text-[12px] text-[#444]">Date {shortDate(quote.createdAt)}</div>
        </div>
      </header>

      <div className="grid grid-cols-2 gap-6 mb-4 text-[13px]">
        <div><div className="text-[11px] uppercase tracking-wide text-[#666]">Quoted to</div><div className="font-semibold">{quote.customer || order.customer.name}</div><div>{quote.email}</div></div>
        <div><div className="text-[11px] uppercase tracking-wide text-[#666]">Became order</div><div className="font-semibold num">{order.name}</div><div>Placed {shortDate(order.createdAt)}</div></div>
      </div>

      <table className="ptbl mb-3">
        <thead><tr><th>Description</th><th>SKU</th><th style={th}>Qty</th><th style={th}>Unit price</th><th style={th}>Discount</th><th style={th}>Total</th></tr></thead>
        <tbody>
          {quote.lines.map((l, i) => (
            <tr key={i}>
              <td>{l.title}</td><td className="num">{l.sku}</td><td className="num" style={th}>{l.qty}</td>
              <td className="num" style={th}>{zar(l.unit)}</td><td style={th}>{l.discount}</td><td className="num" style={th}>{zar(l.total)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <table className="ml-auto text-[13px] mb-4" style={{ minWidth: 280 }}>
        <tbody>
          {quote.orderDiscount ? <tr><td className="pr-6">{quote.orderDiscount.title}</td><td className="num text-right">− {zar(quote.orderDiscount.amount)}</td></tr> : null}
          {quote.shipping ? <tr><td className="pr-6">{quote.shipping.title}</td><td className="num text-right">{zar(quote.shipping.amount)}</td></tr> : null}
          <tr className="font-bold border-t border-black"><td className="pr-6 pt-1">Total</td><td className="num text-right pt-1">{zar(quote.total)}</td></tr>
        </tbody>
      </table>
      {quote.notes ? <div className="text-[13px] mb-4"><b>Notes:</b> <span className="whitespace-pre-line">{quote.notes}</span></div> : null}
      <p className="text-[11px] text-[#666] mb-6">Copy of quote {quote.number} as sent through Shopify (draft order {quote.draftName}).</p>

      <h2 className="text-[13px] font-bold uppercase tracking-wide mb-1 border-t-2 border-black pt-3">Order {order.name} against the quote · {c.ok ? "matches" : `${c.issues} difference${c.issues === 1 ? "" : "s"}${Math.abs(c.totalDiff) > 1 ? `, total ${c.totalDiff > 0 ? "+" : "−"}${zar(Math.abs(c.totalDiff))}` : ""}`}</h2>
      <table className="ptbl">
        <thead><tr><th>Item</th><th style={th}>Quoted qty</th><th style={th}>Order qty</th><th style={th}>Quoted</th><th style={th}>Order</th><th>Check</th><th style={{ width: 22 }}>✓</th></tr></thead>
        <tbody>
          {c.rows.map((r) => (
            <tr key={r.key} style={r.status !== "match" ? { background: "#fdf1dc" } : null}>
              <td>{r.title}{r.sku ? <span className="num text-[#666]"> · {r.sku}</span> : null}</td>
              <td className="num" style={th}>{r.qQty || "—"}</td><td className="num" style={th}>{r.oQty || "—"}</td>
              <td className="num" style={th}>{r.qQty ? zar(r.qTotal) : "—"}</td><td className="num" style={th}>{r.oQty ? zar(r.oTotal) : "—"}</td>
              <td style={{ fontWeight: r.status === "match" ? 400 : 700 }}>{CMP_LABEL[r.status][1]}</td><td><span className="box" /></td>
            </tr>
          ))}
          <tr style={{ fontWeight: 700 }}><td>Total</td><td></td><td></td><td className="num" style={th}>{zar(quote.total)}</td><td className="num" style={th}>{zar(order.total)}</td><td>{Math.abs(c.totalDiff) > 1 ? "differs" : "matches"}</td><td><span className="box" /></td></tr>
        </tbody>
      </table>
      <div className="mt-6 text-[12px]">Checked by {"_".repeat(28)} &nbsp; Date {"_".repeat(16)}</div>
    </div>
  );
}
