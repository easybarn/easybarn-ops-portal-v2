import "server-only";
import { createClient } from "@/lib/supabase-server";
import { createAdminClient } from "@/lib/supabase-admin";
import { shopifyGraphQL } from "@/lib/shopify";
import { TABS } from "@/lib/orders";
import { listSales } from "@/lib/takealot";
import { listLmOrders, LM_TABS } from "@/lib/leroymerlin";

// Marketplace badges hit outside APIs, so keep them for a couple of minutes
const cache = new Map();
async function cached(key, ms, fn) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ms) return hit.value;
  const value = await fn();
  cache.set(key, { at: Date.now(), value });
  return value;
}

// Takealot sales still to deal with: new lead-time orders and ones sitting in a draft shipment
export async function takealotCount() {
  try {
    return await cached("tal", 120000, async () => (await listSales(30)).filter((s) => /new|draft/i.test(s.status)).length);
  } catch { return null; }
}

// Leroy Merlin orders to accept or ship
export async function lmCount() {
  try {
    const open = [...LM_TABS.action.states, ...LM_TABS.accepted.states];
    return await cached("lm", 120000, async () => (await listLmOrders(60)).filter((o) => open.includes(o.state)).length);
  } catch { return null; }
}

// Sidebar badges. Failures just hide the badge.
export async function toShipCount() {
  try {
    const d = await shopifyGraphQL(`query C($q: String!) { orders(first: 100, query: $q) { nodes { id } pageInfo { hasNextPage } } }`, { q: TABS.toship.query });
    return d.orders.pageInfo.hasNextPage ? "100+" : d.orders.nodes.length;
  } catch { return null; }
}

export async function navCounts(isAdmin) {
  const [toShip, takealot, lm] = await Promise.all([toShipCount(), takealotCount(), lmCount()]);
  const out = { toShip, takealot, lm };
  // POs raised but not yet emailed (same rule as the send-queue banner)
  try {
    const supabase = await createClient();
    const { count } = await supabase.from("purchase_orders").select("id", { count: "exact", head: true }).eq("status", "draft").gte("created_at", new Date(Date.now() - 14 * 864e5).toISOString());
    out.poQueue = count || 0;
  } catch {}
  // Enquiries: new clients + senders waiting in Unsorted (hidden until the tables exist)
  try {
    const supabase = await createClient();
    const [{ count, error }, { data: uns }] = await Promise.all([
      supabase.from("enquiry_clients").select("id", { count: "exact", head: true }).eq("status", "new"),
      supabase.from("enquiry_messages").select("address").is("client_id", null).eq("channel", "email").limit(2000),
    ]);
    if (!error) out.enquiries = (count || 0) + new Set((uns || []).map((r) => r.address)).size;
  } catch {}
  if (!isAdmin) return out;
  try {
    const supabase = await createClient();
    const { count } = await supabase.from("unknown_skus").select("id", { count: "exact", head: true }).eq("resolved", false);
    out.unmapped = count || 0;
  } catch {}
  try {
    const { count } = await createAdminClient().from("profiles").select("id", { count: "exact", head: true }).eq("role", "pending");
    out.pendingUsers = count || 0;
  } catch {}
  return out;
}
