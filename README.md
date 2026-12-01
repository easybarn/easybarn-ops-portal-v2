# Easy Barn Ops v2

Clean rebuild of the Easy Barn operations portal. Same Supabase database as the old portal.

## Run it locally

```
npm install
npm run dev        # http://localhost:3001
```

Settings live in `.env.local` (see `.env.example` for the full list).

## Deploy (Vercel)

1. Push this folder to GitHub (repo `easybarn/ops-portal-v2`).
2. Vercel → Add New → Project → import the repo. Framework: Next.js, no build settings to change.
3. Add every variable from `.env.example` under Settings → Environment Variables, then Deploy.
4. Point the live domain at this project; give the old project a fallback address and set `NEXT_PUBLIC_LEGACY_URL` to it.
5. Supabase → Authentication → URL Configuration: set Site URL to the live domain.

## Process

Shopify orders: New (auto PO) → PO raised → picking slip → ready to ship → shipped.
POs are emailed to Panel & Pane from Purchase orders → Send queue.

Enquiries (/enquiries): one page per client with all their email and WhatsApp.
- One-off setup: run `supabase/enquiries.sql` in the Supabase SQL Editor, add the IMAP_* and CRON_SECRET variables, `npm install`.
- Email syncs on the "Sync email" button and daily via `vercel.json` cron. Unknown senders wait in Enquiries → Unsorted.
- WhatsApp, live (once connected): customer messages land on the client's page automatically (new numbers become New clients),
  replies typed on the phone appear too, and staff can reply from the client page within 24h of the customer's last message.
  Setup: connect the Easy Barn number to 360dialog using "existing WhatsApp Business app" (Coexistence), add the WHATSAPP_* /
  D360_API_KEY variables (see .env.example), redeploy, then set the 360dialog webhook to `/api/whatsapp/webhook` with the
  `x-webhook-secret` header. No database changes needed.
- Older chats (or before WhatsApp is connected): export the chat on the phone (Without media) and use "Import WhatsApp".
