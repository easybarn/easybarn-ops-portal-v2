import "server-only";
import { shopifyGraphQL } from "@/lib/shopify";
import { quoteNumberOf } from "@/lib/quote-utils";

const money = (s) => Number(s?.shopMoney?.amount || 0);

// The quote as it was sent: the Invoice Desk draft order tagged with the quote number
export async function getQuoteForOrder(order) {
  const number = quoteNumberOf(order);
  if (!number) return null;
  const d = await shopifyGraphQL(
    `query Q($q: String!) { draftOrders(first: 5, query: $q, sortKey: UPDATED_AT, reverse: true) { nodes {
      id name status createdAt updatedAt note2 tags invoiceUrl email taxExempt
      customer { displayName }
      appliedDiscount { title value valueType amountSet { shopMoney { amount } } }
      shippingLine { title originalPriceSet { shopMoney { amount } } }
      subtotalPriceSet { shopMoney { amount } } totalDiscountsSet { shopMoney { amount } } totalTaxSet { shopMoney { amount } } totalPriceSet { shopMoney { amount } }
      order { name }
      lineItems(first: 100) { nodes { title variantTitle sku quantity originalUnitPriceSet { shopMoney { amount } } originalTotalSet { shopMoney { amount } } discountedTotalSet { shopMoney { amount } } appliedDiscount { title value valueType } } }
    } } }`,
    { q: `tag:"${number.replace(/"/g, "")}"` }
  );
  const nodes = d.draftOrders.nodes;
  // Prefer the draft that became this order
  const dr = nodes.find((n) => n.order?.name === order.name) || nodes.find((n) => n.tags.includes(number)) || null;
  if (!dr) return { number, missing: true };
  const notes = String(dr.note2 || "").split("\n").filter((ln, i) => !(i === 0 && /^\s*Quote\s+/i.test(ln))).join("\n").trim();
  return {
    number,
    draftId: dr.id,
    draftName: dr.name,
    status: dr.status,
    createdAt: dr.createdAt,
    updatedAt: dr.updatedAt,
    customer: dr.customer?.displayName || "",
    email: dr.email || "",
    taxExempt: dr.taxExempt,
    invoiceUrl: dr.invoiceUrl,
    convertedTo: dr.order?.name || null,
    notes,
    lines: dr.lineItems.nodes.map((l) => ({
      title: l.title + (l.variantTitle && l.variantTitle !== "Default Title" ? " · " + l.variantTitle : ""),
      sku: l.sku || "",
      qty: l.quantity,
      unit: money(l.originalUnitPriceSet),
      gross: money(l.originalTotalSet),
      total: money(l.discountedTotalSet),
      discount: l.appliedDiscount ? (l.appliedDiscount.valueType === "PERCENTAGE" ? `${Number(l.appliedDiscount.value)}%` : `R ${Number(l.appliedDiscount.value)}`) : "",
    })),
    orderDiscount: dr.appliedDiscount ? { title: dr.appliedDiscount.title || "Discount", amount: money(dr.appliedDiscount.amountSet) } : null,
    shipping: dr.shippingLine ? { title: dr.shippingLine.title || "Delivery", amount: money(dr.shippingLine.originalPriceSet) } : null,
    subtotal: money(dr.subtotalPriceSet),
    discounts: money(dr.totalDiscountsSet),
    tax: money(dr.totalTaxSet),
    total: money(dr.totalPriceSet),
  };
}
