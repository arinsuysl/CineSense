-- CineSense AI daily quota preparation.
-- This migration is local preparation only. Do not run automatically in production.

begin;

create schema if not exists private;

create table if not exists private.ai_user_daily_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  quota_date date not null,
  request_count integer not null default 0,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  primary key (user_id, quota_date),
  constraint ai_user_daily_usage_request_count_nonnegative check (request_count >= 0)
);

alter table private.ai_user_daily_usage enable row level security;
alter table private.ai_user_daily_usage force row level security;

revoke all on schema private from public, anon, authenticated;
revoke all on table private.ai_user_daily_usage from public, anon, authenticated;
grant usage on schema private to service_role;
grant select, insert, update on table private.ai_user_daily_usage to service_role;

create or replace function public.reserve_ai_daily_quota(p_user_id uuid)
returns table (
  allowed boolean,
  used_count integer,
  remaining_count integer,
  reason_code text
)
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
declare
  v_quota_date date;
  v_request_count integer;
begin
  v_quota_date := pg_catalog.timezone('America/Los_Angeles', pg_catalog.statement_timestamp())::date;

  if p_user_id is null then
    return query select false, 0, 0, 'invalid_user'::text;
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
    return query select false, 0, 0, 'not_allowlisted'::text;
    return;
  end if;

  insert into private.ai_user_daily_usage (user_id, quota_date, request_count)
  values (p_user_id, v_quota_date, 1)
  on conflict (user_id, quota_date)
  do update set
    request_count = private.ai_user_daily_usage.request_count + 1,
    updated_at = pg_catalog.statement_timestamp()
  where private.ai_user_daily_usage.request_count < 10
  returning private.ai_user_daily_usage.request_count into v_request_count;

  if not found then
    select usage.request_count
      into v_request_count
    from private.ai_user_daily_usage as usage
    where usage.user_id = p_user_id
      and usage.quota_date = v_quota_date;

    if v_request_count is null then
      return query select false, 0, 0, 'quota_unavailable'::text;
    end if;

    return query select false, v_request_count, 0, 'daily_limit_reached'::text;
    return;
  end if;

  return query select true, v_request_count, 10 - v_request_count, 'reserved'::text;
exception
  when others then
    return query select false, 0, 0, 'quota_unavailable'::text;
end;
$$;

revoke all on function public.reserve_ai_daily_quota(uuid) from public, anon, authenticated;
grant execute on function public.reserve_ai_daily_quota(uuid) to service_role;

commit;
