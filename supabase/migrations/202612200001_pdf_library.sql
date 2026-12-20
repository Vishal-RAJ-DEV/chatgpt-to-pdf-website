-- Apply after 202612180001_private_pdfs.sql. Existing objects remain immutable.
create table if not exists public.pdf_library (
 owner uuid primary key references auth.users(id) on delete cascade,
 version integer not null check (version > 0),
 folders jsonb not null check (jsonb_typeof(folders) = 'array' and octet_length(folders::text) <= 262144),
 labels jsonb not null check (jsonb_typeof(labels) = 'object' and octet_length(labels::text) <= 2097152)
);
alter table public.pdf_library enable row level security;
revoke all on public.pdf_library from public, anon, authenticated;
grant select,insert,update on public.pdf_library to authenticated;
drop policy if exists library_owner on public.pdf_library;
create policy library_owner on public.pdf_library to authenticated
using (owner = (select auth.uid())) with check (owner = (select auth.uid()));

-- Reject new uploads once the account has 500 PDFs or 500 MiB in use.
-- The existing bucket also limits each incoming object to 50 MiB.
create or replace function public.cobalt_has_room()
returns boolean language sql stable security invoker set search_path = ''
as $$
 select count(*) < 500 and coalesce(sum((metadata->>'size')::bigint),0) < 524288000
 from storage.objects where bucket_id='cobalt-pdfs' and owner_id=(select auth.uid())::text
$$;
revoke execute on function public.cobalt_has_room() from public;
grant execute on function public.cobalt_has_room() to authenticated;
drop policy if exists cobalt_quota on storage.objects;
create policy cobalt_quota on storage.objects as restrictive for insert to authenticated
with check (bucket_id <> 'cobalt-pdfs' or (select public.cobalt_has_room()));
