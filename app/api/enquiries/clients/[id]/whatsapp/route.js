import { NextResponse } from "next/server";
import { apiUser, fail } from "@/lib/auth";
import { createClient } from "@/lib/supabase-server";
import { importWhatsApp } from "@/lib/enquiries";
import { normPhone } from "@/lib/enquiry-utils";

export const maxDuration = 60;

// POST { text, me: [sender names that are Easy Barn], phone? } — import a WhatsApp "Export chat" file
export async function POST(request, { params }) {
  const { res, ctx } = await apiUser();
  if (res) return res;
  const { id } = await params;
  try {
    const b = await request.json();
    if (!b.text) throw new Error("No chat text received");
    const out = await importWhatsApp(await createClient(), id, {
      text: b.text, me: [].concat(b.me || []), phone: normPhone(b.phone) || null, userId: ctx.user.id,
    });
    return NextResponse.json(out);
  } catch (e) {
    return fail(e, 400);
  }
}
