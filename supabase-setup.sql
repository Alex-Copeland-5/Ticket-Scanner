create extension if not exists pgcrypto;

create table if not exists public.tickets (
  id uuid primary key default gen_random_uuid(),
  barcode_value text not null,
  truck_name text not null,
  item_type text not null check (item_type in ('hanger', 'leaner')),
  diameter text not null,
  scanned_at timestamptz not null,
  source text not null default 'cc-service-intake',
  image_path text,
  image_filename text,
  image_mime_type text,
  image_size_bytes bigint,
  updated_at timestamptz,
  created_at timestamptz not null default timezone('utc', now())
);

alter table public.tickets add column if not exists truck_name text;
alter table public.tickets add column if not exists image_path text;
alter table public.tickets add column if not exists image_filename text;
alter table public.tickets add column if not exists image_mime_type text;
alter table public.tickets add column if not exists image_size_bytes bigint;
alter table public.tickets add column if not exists updated_at timestamptz;

create unique index if not exists tickets_barcode_value_unique on public.tickets (barcode_value);

alter table public.tickets enable row level security;

drop policy if exists "Allow anonymous ticket inserts" on public.tickets;
create policy "Allow anonymous ticket inserts"
on public.tickets
for insert
to anon
with check (true);

drop policy if exists "Allow authenticated ticket reads" on public.tickets;
create policy "Allow authenticated ticket reads"
on public.tickets
for select
to authenticated
using (true);

drop policy if exists "Allow anonymous ticket updates" on public.tickets;
create policy "Allow anonymous ticket updates"
on public.tickets
for update
to anon
using (true)
with check (true);

comment on table public.tickets is 'Ticket intake records submitted from the C&C Service web intake form.';

drop policy if exists "Allow anonymous uploads to ticket-images bucket" on storage.objects;
create policy "Allow anonymous uploads to ticket-images bucket"
on storage.objects
for insert
to anon
with check (bucket_id = 'ticket-images');

drop policy if exists "Allow authenticated reads from ticket-images bucket" on storage.objects;
create policy "Allow authenticated reads from ticket-images bucket"
on storage.objects
for select
to authenticated
using (bucket_id = 'ticket-images');
