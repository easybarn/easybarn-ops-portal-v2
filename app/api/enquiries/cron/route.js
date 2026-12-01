import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase-admin";
import { syncMailbox } from "@/lib/imap-sync";
import { fail } from "@/lib/auth";

export const maxDuration = 60;

// Daily email sync, called by Vercel Cron (vercel.json). Vercel sends "Authorization: Bearer <CRON_SECRET>".
export async function GET(request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    return NextResponse.json(await syncMailbox(createAdminClient()));
  } catch (e) {
    return fail(e);
  }
}
