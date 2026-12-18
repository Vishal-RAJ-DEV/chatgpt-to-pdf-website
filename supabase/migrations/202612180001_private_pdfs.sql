-- Run once as the project administrator. Safe to repeat for this app's bucket.
-- Refuse to repurpose an existing public bucket.
do $$
begin
  if exists (select 1 from storage.buckets where id = 'cobalt-pdfs' and public) then
    raise exception 'cobalt-pdfs already exists as a public bucket';
  end if;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('cobalt-pdfs', 'cobalt-pdfs', false, 52428800, array['application/pdf'])
on conflict (id) do update set
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types
where storage.buckets.public = false;

-- Guard against unrelated permissive policies granting access to this bucket.
-- The only supported path is <authenticated user UUID>/<random UUID>--<encoded title>.pdf.
drop policy if exists cobalt_private on storage.objects;
create policy cobalt_private on storage.objects as restrictive for all to public
using (
  bucket_id <> 'cobalt-pdfs' or (
    owner_id = (select auth.uid())::text
    and split_part(name, '/', 1) = (select auth.uid())::text
  )
)
with check (
  bucket_id <> 'cobalt-pdfs' or (
    owner_id = (select auth.uid())::text
    and split_part(name, '/', 1) = (select auth.uid())::text
    and length(name) <= 591 and name ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}--[a-zA-Z0-9_-]+[.]pdf$'
  )
);

drop policy if exists cobalt_immutable on storage.objects;
create policy cobalt_immutable on storage.objects as restrictive for update to public
using (bucket_id <> 'cobalt-pdfs') with check (bucket_id <> 'cobalt-pdfs');

drop policy if exists cobalt_read on storage.objects;
create policy cobalt_read on storage.objects for select to authenticated
using (bucket_id = 'cobalt-pdfs' and owner_id = (select auth.uid())::text);
drop policy if exists cobalt_save on storage.objects;
create policy cobalt_save on storage.objects for insert to authenticated
with check (bucket_id = 'cobalt-pdfs' and owner_id = (select auth.uid())::text);
drop policy if exists cobalt_remove on storage.objects;
create policy cobalt_remove on storage.objects for delete to authenticated
using (bucket_id = 'cobalt-pdfs' and owner_id = (select auth.uid())::text);
