-- Applied manually through Supabase Dashboard SQL Editor.
-- Keep this file aligned with the manually applied SQL for migration-history documentation.

begin;

create extension if not exists pg_trgm
with schema extensions;

set local search_path = public, extensions;

create index if not exists movies_title_trgm_idx
  on public.movies using gin (title gin_trgm_ops);

commit;
