import { NextResponse } from "next/server";
import { apiUser, fail } from "@/lib/auth";
import { createClient } from "@/lib/supabase-server";
import { createClientRecord } from "@/lib/enquiries";

// POST { name, company?, status?, notes?, emails?: [], phones?: [] } → new client
export async function POST(request) {
  const { res } = await apiUser();
  if (res) return res;
  try {
    const b = await request.json();
    const client = await createClientRecord(await createClient(), {
      name: b.name, company: b.company, status: b.status, notes: b.notes,
      emails: [].concat(b.emails || []), phones: [].concat(b.phones || []),
    });
    return NextResponse.json(client);
  } catch (e) {
    return e.clientId ? NextResponse.json({ error: e.message, clientId: e.clientId }, { status: 409 }) : fail(e, 400);
  }
}
