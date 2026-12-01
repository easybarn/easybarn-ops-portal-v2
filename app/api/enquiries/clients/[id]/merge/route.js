import { NextResponse } from "next/server";
import { apiUser, fail } from "@/lib/auth";
import { createClient } from "@/lib/supabase-server";
import { mergeClients } from "@/lib/enquiries";

// POST { into } — move this client's contacts and messages into another client, then remove this one
export async function POST(request, { params }) {
  const { res } = await apiUser();
  if (res) return res;
  const { id } = await params;
  try {
    const { into } = await request.json();
    const target = await mergeClients(await createClient(), id, into);
    return NextResponse.json({ id: target.id, name: target.name });
  } catch (e) {
    return fail(e, 400);
  }
}
