begin;

-- Provider permissions are private server configuration. No client role may
-- read or change this table; an absent row means provider access is denied.
create table if not exists private.provider_access_allowlist (
  user_id uuid primary key references auth.users(id) on delete cascade,
  gemini_enabled boolean not null default false,
  tmdb_enabled boolean not null default false,
  created_at timestamptz not null default pg_catalog.clock_timestamp(),
  updated_at timestamptz not null default pg_catalog.clock_timestamp()
);

alter table private.provider_access_allowlist enable row level security;
alter table private.provider_access_allowlist force row level security;
revoke all on private.provider_access_allowlist from public, anon, authenticated;
grant select on private.provider_access_allowlist to service_role;

create or replace function public.check_provider_access(p_user_id uuid, p_provider text)
returns boolean
language sql
security invoker
set search_path = pg_catalog, private, pg_temp
as $$
  select case p_provider
    when 'gemini' then exists (
      select 1 from private.provider_access_allowlist
      where user_id = p_user_id and gemini_enabled
    )
    when 'tmdb' then exists (
      select 1 from private.provider_access_allowlist
      where user_id = p_user_id and tmdb_enabled
    )
    else false
  end;
$$;

revoke all on function public.check_provider_access(uuid, text) from public, anon, authenticated;
grant execute on function public.check_provider_access(uuid, text) to service_role;

commit;
