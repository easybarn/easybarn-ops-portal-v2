import { requireUser } from "@/lib/auth";
import { listUnsorted, clientOptions } from "@/lib/enquiries";
import { PageHeader, Notice } from "@/components/ui";
import UnsortedTable from "./unsorted-table";

export const metadata = { title: "Unsorted email" };

export default async function UnsortedPage() {
  await requireUser();
  let groups = [], clients = [], error = null;
  try { [groups, clients] = await Promise.all([listUnsorted(), clientOptions()]); } catch (e) { error = e.message; }
  return (
    <div>
      <PageHeader title="Unsorted email" crumbs={[{ label: "Enquiries", href: "/enquiries" }, { label: "Unsorted" }]}
        sub="Mail from people who aren't linked to a client yet. Once you link a sender, their future mail files itself." />
      {error ? <Notice tone="bad">{error}</Notice> : <UnsortedTable groups={groups} clients={clients} />}
    </div>
  );
}
