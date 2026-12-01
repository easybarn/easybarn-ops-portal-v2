-- Easy Barn Ops v2 · Enquiries module
-- Run once in Supabase → SQL Editor (project easybarn-ops). Safe to re-run.

create extension if not exists pgcrypto;

-- Approved portal users (staff/admin) may read and write enquiries
create or replace function public.eb_is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role in ('staff', 'admin'));
$$;

-- One row per client (person or business)
create table if not exists public.enquiry_clients (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  company text,
  status text not null default 'new' check (status in ('new', 'quoted', 'won', 'lost')),
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Email addresses and phone numbers that belong to a client.
-- client_id null + ignored = a sender we never want to see (newsletters, notifications).
create table if not exists public.enquiry_contacts (
  id uuid primary key default gen_random_uuid(),
  client_id uuid references public.enquiry_clients(id) on delete cascade,
  kind text not null check (kind in ('email', 'phone')),
  value text not null,               -- email lower-cased; phone digits only, 27… for SA
  ignored boolean not null default false,
  created_at timestamptz not null default now(),
  unique (kind, value)
);
create index if not exists enquiry_contacts_client on public.enquiry_contacts (client_id);

-- Every email, WhatsApp message and note. client_id null = "Unsorted" (sender not linked yet).
create table if not exists public.enquiry_messages (
  id uuid primary key default gen_random_uuid(),
  client_id uuid references public.enquiry_clients(id) on delete cascade,
  channel text not null check (channel in ('email', 'whatsapp', 'note', 'call')),
  direction text not null check (direction in ('in', 'out', 'internal')),
  address text,                      -- the other party's email/phone (used to file unsorted mail)
  sender text,                       -- display name as it appeared
  subject text,
  body text,
  sent_at timestamptz not null,
  external_id text unique,           -- Message-ID / WhatsApp hash, stops duplicates on re-sync
  meta jsonb not null default '{}'::jsonb,
  created_by uuid,
  created_at timestamptz not null default now()
);
create index if not exists enquiry_messages_client on public.enquiry_messages (client_id, sent_at desc);
create index if not exists enquiry_messages_unsorted on public.enquiry_messages (address) where client_id is null;

-- IMAP sync bookmarks (last UID per folder)
create table if not exists public.enquiry_sync_state (
  key text primary key,
  value jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Client list with last activity, counts and searchable contacts
create or replace view public.enquiry_client_summary with (security_invoker = true) as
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

alter table public.enquiry_clients enable row level security;
alter table public.enquiry_contacts enable row level security;
alter table public.enquiry_messages enable row level security;
alter table public.enquiry_sync_state enable row level security;

do $$
declare t text;
begin
  foreach t in array array['enquiry_clients', 'enquiry_contacts', 'enquiry_messages', 'enquiry_sync_state'] loop
    execute format('drop policy if exists "staff all" on public.%I', t);
    execute format('create policy "staff all" on public.%I for all to authenticated using (public.eb_is_staff()) with check (public.eb_is_staff())', t);
  end loop;
end $$;
