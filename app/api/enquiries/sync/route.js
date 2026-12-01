import { NextResponse } from "next/server";
import { apiUser, fail } from "@/lib/auth";
import { createClient } from "@/lib/supabase-server";
import { syncMailbox } from "@/lib/imap-sync";

export const maxDuration = 60;

// POST — "Sync email" button: pull new mail from hello@easybarn.co.za now
export async function POST() {
  const { res } = await apiUser();
  if (res) return res;
  try {
    return NextResponse.json(await syncMailbox(await createClient()));
  } catch (e) {
    return fail(e);
  }
}
