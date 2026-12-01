-- Easy Barn Ops v2 · Enquiries read/unread
-- Run once in Supabase → SQL Editor. Safe to re-run.

alter table public.enquiry_clients add column if not exists last_read_at timestamptz;

-- Everything already in the system counts as read, so only new messages show as unread
update public.enquiry_clients set last_read_at = now() where last_read_at is null;

-- Rebuild the list view so it includes last_read_at
drop view if exists public.enquiry_client_summary;
create view public.enquiry_client_summary with (security_invoker = true) as
select c.*,
  (select string_agg(ct.value, ' ' order by ct.kind, ct.value) from public.enquiry_contacts ct where ct.client_id = c.id) as contacts,
  (select count(*) from public.enquiry_messages m where m.client_id = c.id) as message_count,
  lm.sent_at as last_message_at, lm.channel as last_channel, lm.direction as last_direction,
  left(coalesce(nullif(lm.subject, ''), lm.body), 160) as last_snippet
from public.enquiry_clients c
left join lateral (
  select m.sent_at, m.channel, m.direction, m.subject, m.body
  from public.enquiry_messages m
  where m.client_id = c.id and m.channel <> 'note'
  order by m.sent_at desc limit 1
) lm on true;
