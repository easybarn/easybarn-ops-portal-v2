import { NextResponse } from "next/server";
import { apiUser, fail } from "@/lib/auth";
import { createClient } from "@/lib/supabase-server";
import { STATUSES } from "@/lib/enquiry-utils";

// PATCH { name?, company?, status?, notes?, unread? }  (unread: true = show as unread again)
export async function PATCH(request, { params }) {
  const { res } = await apiUser();
  if (res) return res;
  const { id } = await params;
  const b = await request.json().catch(() => ({}));
  if (b.unread === true && Object.keys(b).length === 1) {
    const { error } = await (await createClient()).from("enquiry_clients").update({ last_read_at: null }).eq("id", id);
    if (error) return fail(error);
    return NextResponse.json({ ok: true });
  }
  const patch = { updated_at: new Date().toISOString() };
  if (b.name !== undefined) { if (!String(b.name).trim()) return fail(new Error("Name can't be empty"), 400); patch.name = String(b.name).trim(); }
  if (b.company !== undefined) patch.company = String(b.company || "").trim() || null;
  if (b.notes !== undefined) patch.notes = String(b.notes || "").trim() || null;
  if (b.status !== undefined) { if (!STATUSES[b.status]) return fail(new Error("Unknown status"), 400); patch.status = b.status; }
  const { data, error } = await (await createClient()).from("enquiry_clients").update(patch).eq("id", id).select().single();
  if (error) return fail(error);
  return NextResponse.json(data);
}

// DELETE — admins only. Removes the client, its contacts and all its messages.
export async function DELETE(request, { params }) {
  const { res } = await apiUser({ admin: true });
  if (res) return res;
  const { id } = await params;
  const { error } = await (await createClient()).from("enquiry_clients").delete().eq("id", id);
  if (error) return fail(error);
  return NextResponse.json({ ok: true });
}
