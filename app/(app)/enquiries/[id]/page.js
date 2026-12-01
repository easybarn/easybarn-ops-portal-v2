import { notFound } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase-server";
import { getClient, clientOptions } from "@/lib/enquiries";
import { isWhatsAppConfigured } from "@/lib/whatsapp-api";
import { replyWindow } from "@/lib/whatsapp-live";
import ClientView from "./client-view";

export async function generateMetadata({ params }) {
  const c = await getClient((await params).id).catch(() => null);
  return { title: c?.name || "Client" };
}

export default async function ClientPage({ params }) {
  const { isAdmin } = await requireUser();
  const { id } = await params;
  const [client, clients] = await Promise.all([getClient(id), clientOptions()]);
  if (!client) notFound();
  // Opening a client marks their messages as read (ignored if the last_read_at column isn't there yet)
  await (await createClient()).from("enquiry_clients").update({ last_read_at: new Date().toISOString() }).eq("id", id).then(() => null, () => null);
  const live = isWhatsAppConfigured();
  const win = live ? await replyWindow(await createClient(), id) : { open: false, until: null };
  return <ClientView client={client} others={clients.filter((c) => c.id !== id)} isAdmin={isAdmin} whatsapp={{ live, ...win }} />;
}
