import { NextResponse } from "next/server";
import { apiUser, fail } from "@/lib/auth";
import { createClient } from "@/lib/supabase-server";
import { attachContacts } from "@/lib/enquiries";

// POST { kind: "email"|"phone", value } — link an address/number; earlier unsorted mail from it moves in too
export async function POST(request, { params }) {
  const { res } = await apiUser();
  if (res) return res;
  const { id } = await params;
  try {
    const { kind, value } = await request.json();
    if (!["email", "phone"].includes(kind)) throw new Error("kind must be email or phone");
    const added = await attachContacts(await createClient(), id, [{ kind, value }]);
    if (!added.length) throw new Error(kind === "email" ? "That doesn't look like an email address" : "That doesn't look like a phone number");
    return NextResponse.json({ added });
  } catch (e) {
    return fail(e, 400);
  }
}

// DELETE ?contact=<id> — unlink (messages already filed stay with the client)
export async function DELETE(request, { params }) {
  const { res } = await apiUser();
  if (res) return res;
  const { id } = await params;
  const contact = new URL(request.url).searchParams.get("contact");
  const { error } = await (await createClient()).from("enquiry_contacts").delete().eq("id", contact).eq("client_id", id);
  if (error) return fail(error);
  return NextResponse.json({ ok: true });
}
