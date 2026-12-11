-- CineSense Prompt 2.9
-- Hazirlik migration'idir. Canli Supabase uzerinde otomatik calistirilmaz.

begin;

create schema if not exists private;

create table if not exists private.ai_allowlist (
  user_id uuid primary key references auth.users(id) on delete cascade,
  is_active boolean not null default false,
  created_at timestamptz not null default now(),
  expires_at timestamptz null
);

create index if not exists ai_allowlist_active_expiry_idx
  on private.ai_allowlist (is_active, expires_at);

alter table private.ai_allowlist enable row level security;
alter table private.ai_allowlist force row level security;

revoke all on schema private from public, anon, authenticated;
revoke all on table private.ai_allowlist from public, anon, authenticated;

grant usage on schema private to service_role;
grant select on table private.ai_allowlist to service_role;

create or replace function public.check_ai_access(p_user_id uuid)
returns boolean
language sql
security invoker
set search_path = pg_catalog, pg_temp
as $$
  select exists (
    select 1
    from private.ai_allowlist as allowlist
    where allowlist.user_id = p_user_id
      and allowlist.is_active = true
      and (
        allowlist.expires_at is null
        or allowlist.expires_at > pg_catalog.statement_timestamp()
      )
  );
$$;

revoke execute on function public.check_ai_access(uuid) from public, anon, authenticated;
grant execute on function public.check_ai_access(uuid) to service_role;

commit;
