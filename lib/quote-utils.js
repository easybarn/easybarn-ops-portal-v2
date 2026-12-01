// Quotes from the Invoice Desk: it creates a Shopify draft order tagged "quote" + the quote number,
// with the note "Quote <number>". When the customer pays, the draft becomes the order.
// Client-safe helpers (no server imports).

export function quoteNumberOf(o) {
  const tag = (o.tags || []).find((t) => /QUO\d+|^EB-Q-/i.test(t));
  if (tag) return tag;
  const m = String(o.note || "").match(/^\s*Quote\s+(\S+)/i);
  return m ? m[1] : null;
}

const norm = (s) => String(s || "").toLowerCase().replace(/\s+/g, " ").trim();
const keyOf = (l) => (l.sku ? "sku:" + String(l.sku).toUpperCase() : "t:" + norm(l.title));

// Line-by-line: what was quoted vs what is on the order
export function compareQuote(quote, order) {
  const rows = new Map();
  const add = (side, l) => {
    const k = keyOf(l);
    const r = rows.get(k) || { key: k, title: l.title, sku: l.sku || "", qQty: 0, oQty: 0, qTotal: 0, oTotal: 0 };
    if (side === "q") { r.qQty += l.qty; r.qTotal += l.total; } else { r.oQty += l.qty; r.oTotal += l.total; }
    if (!r.title) r.title = l.title;
    rows.set(k, r);
  };
  for (const l of quote.lines) add("q", l);
  for (const i of order.items) add("o", { title: i.title + (i.variant ? " · " + i.variant : ""), sku: i.sku, qty: i.qty, total: i.price * i.qty });
  const out = [...rows.values()].map((r) => {
    let status = "match";
    if (!r.qQty) status = "extra";
    else if (!r.oQty) status = "missing";
    else if (r.qQty !== r.oQty) status = "qty";
    else if (Math.abs(r.qTotal - r.oTotal) > 1) status = "price";
    return { ...r, status };
  });
  const issues = out.filter((r) => r.status !== "match").length;
  const totalDiff = Math.round((order.total - quote.total) * 100) / 100;
  return { rows: out, issues, totalDiff, ok: issues === 0 && Math.abs(totalDiff) <= 1 };
}

export const CMP_LABEL = {
  match: ["ok", "matches"],
  qty: ["bad", "qty differs"],
  price: ["warn", "price differs"],
  missing: ["bad", "not on order"],
  extra: ["bad", "not on quote"],
};
