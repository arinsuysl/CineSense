-- CineSense combined user and global AI daily quota preparation.
-- This migration is local preparation only. Do not run automatically in production.

begin;

create schema if not exists private;

create table if not exists private.ai_global_daily_usage (
  quota_date date primary key,
  request_count integer not null default 0,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint ai_global_daily_usage_request_count_nonnegative
    check (request_count >= 0)
);

alter table private.ai_global_daily_usage enable row level security;
alter table private.ai_global_daily_usage force row level security;

revoke all on schema private from public, anon, authenticated;
revoke all on table private.ai_global_daily_usage from public, anon, authenticated;

grant usage on schema private to service_role;
grant select, insert, update
on table private.ai_global_daily_usage
to service_role;

drop function if exists public.reserve_ai_daily_quota(uuid);

create function public.reserve_ai_daily_quota(
  p_user_id uuid
)
returns table (
  allowed boolean,
  user_used_count integer,
  user_remaining_count integer,
  global_used_count integer,
  global_remaining_count integer,
  reason_code text
)
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
declare
  v_quota_date date;
  v_user_count integer;
  v_global_count integer;
  v_rows integer;
begin
  v_quota_date :=
    pg_catalog.timezone(
      'America/Los_Angeles',
      pg_catalog.statement_timestamp()
    )::date;

  if p_user_id is null then
    return query
    select false, 0, 0, 0, 0, 'invalid_user'::text;
    return;
  end if;

  if not exists (
    select 1
    from private.ai_allowlist as allowlist
    where allowlist.user_id = p_user_id
      and allowlist.is_active = true
      and (
        allowlist.expires_at is null
        or allowlist.expires_at > pg_catalog.statement_timestamp()
      )
  ) then
    return query
    select false, 0, 0, 0, 0, 'not_allowlisted'::text;
    return;
  end if;

  -- Always lock the global row before the user row. The same order must be
  -- preserved when minute and concurrency limits are added later.
  insert into private.ai_global_daily_usage (
    quota_date,
    request_count
  )
  values (v_quota_date, 0)
  on conflict (quota_date) do nothing;

  select usage.request_count
    into v_global_count
  from private.ai_global_daily_usage as usage
  where usage.quota_date = v_quota_date
  for update;

  if v_global_count >= 100 then
    return query
    select false,
      0,
      10,
      v_global_count,
      0,
      'global_daily_limit_reached'::text;
    return;
  end if;

  insert into private.ai_user_daily_usage (
    user_id,
    quota_date,
    request_count
  )
  values (p_user_id, v_quota_date, 0)
  on conflict (user_id, quota_date) do nothing;

  select usage.request_count
    into v_user_count
  from private.ai_user_daily_usage as usage
  where usage.user_id = p_user_id
    and usage.quota_date = v_quota_date
  for update;

  if v_user_count >= 10 then
    return query
    select false,
      v_user_count,
      0,
      v_global_count,
      100 - v_global_count,
      'user_daily_limit_reached'::text;
    return;
  end if;

  update private.ai_global_daily_usage
  set request_count = request_count + 1,
      updated_at = pg_catalog.statement_timestamp()
  where quota_date = v_quota_date;

  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception using message = 'Global quota update failed';
  end if;

  update private.ai_user_daily_usage
  set request_count = request_count + 1,
      updated_at = pg_catalog.statement_timestamp()
  where user_id = p_user_id
    and quota_date = v_quota_date;

  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception using message = 'User quota update failed';
  end if;

  return query
  select true,
    v_user_count + 1,
    10 - (v_user_count + 1),
    v_global_count + 1,
    100 - (v_global_count + 1),
    'reserved'::text;
exception
  when others then
    return query
    select false, 0, 0, 0, 0, 'quota_unavailable'::text;
end;
$$;

revoke all on function public.reserve_ai_daily_quota(uuid)
from public, anon, authenticated;

grant execute on function public.reserve_ai_daily_quota(uuid)
to service_role;

commit;
