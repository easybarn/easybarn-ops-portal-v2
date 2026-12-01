import { NextResponse } from "next/server";
import { apiUser, fail } from "@/lib/auth";
import { createClient } from "@/lib/supabase-server";
import { attachContacts, createClientRecord } from "@/lib/enquiries";
import { normEmail } from "@/lib/enquiry-utils";

// POST { address, action: "new"|"assign"|"ignore", clientId?, name? }
//  new    → create a client for this sender (all their unsorted mail moves in)
//  assign → link the sender to an existing client
//  ignore → never show this sender again (their unsorted mail is removed)
export async function POST(request) {
  const { res } = await apiUser();
  if (res) return res;
  const db = await createClient();
  try {
    const b = await request.json();
    const address = normEmail(b.address);
    if (!address) throw new Error("Missing email address");
    if (b.action === "new") {
      const c = await createClientRecord(db, { name: b.name || address, emails: [address] });
      return NextResponse.json({ clientId: c.id, name: c.name });
    }
    if (b.action === "assign") {
      if (!b.clientId) throw new Error("Pick a client");
      await attachContacts(db, b.clientId, [{ kind: "email", value: address }]);
      return NextResponse.json({ clientId: b.clientId });
    }
    if (b.action === "ignore") {
      const { error } = await db.from("enquiry_contacts").upsert({ kind: "email", value: address, client_id: null, ignored: true }, { onConflict: "kind,value" });
      if (error) throw error;
      await db.from("enquiry_messages").delete().is("client_id", null).eq("address", address);
      return NextResponse.json({ ok: true });
    }
    throw new Error("Unknown action");
  } catch (e) {
    return e.clientId ? NextResponse.json({ error: e.message, clientId: e.clientId }, { status: 409 }) : fail(e, 400);
  }
}
