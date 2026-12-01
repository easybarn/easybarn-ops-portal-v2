import ProcessDialog from "@/components/process-dialog";

export default function EnquiriesProcess() {
  return (
    <ProcessDialog
      title="Enquiries"
      flow="Email / WhatsApp → client → quoted → won or lost"
      intro="Each client has one page with all their emails, WhatsApp messages and your notes in date order."
      steps={[
        ["Email", "Sync email pulls new mail from hello@easybarn.co.za (inbox and sent). It also runs once a day by itself. Mail from an address linked to a client files straight onto that client.", "Sync email"],
        ["Unsorted", "Mail from someone new waits in Unsorted. Create a client from it, add it to an existing client, or ignore the sender for good. Notifications (Shopify, Takealot, no-reply) are skipped automatically.", "Unsorted email"],
        ["WhatsApp", "WhatsApp Business has no link to the portal, so export the chat on your phone (Export chat → Without media) and import the file. Re-importing the same chat later only adds the new messages.", "Import WhatsApp"],
        ["Notes & calls", "Log a phone call, a site visit or a WhatsApp you typed out by hand on the client page.", "Client page"],
        ["Status", "New → Quoted → Won or Lost. Open = New + Quoted. A yellow Reply tag means the last message came from the client.", "Client page"],
        ["Duplicates", "If the same person turns up twice (e.g. email and WhatsApp), use Merge on one of them.", "Client page"],
      ]}
    />
  );
}
