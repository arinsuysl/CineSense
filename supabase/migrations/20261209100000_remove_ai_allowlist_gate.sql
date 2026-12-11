-- Remove manual AI allowlist gating for authenticated anonymous users.
-- Quota, concurrency, reservation, security and synthetic-test controls remain unchanged.
-- Local preparation only; do not run automatically in production.

begin;

create or replace function public.reserve_ai_daily_quota(
  p_user_id uuid
)
returns table (
  allowed boolean,
  request_id bigint,
  reservation_expires_at timestamptz,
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
  v_now timestamptz;
  v_quota_date date;
  v_user_count integer;
  v_global_count integer;
  v_user_rate_count integer;
  v_global_rate_count integer;
  v_user_active_count integer;
  v_global_active_count integer;
  v_request_id bigint;
  v_expires_at timestamptz;
  v_rows integer;
begin
  -- One consistent lock order for all quota reservations.
  perform pg_catalog.pg_advisory_xact_lock(74123650123456789);

  v_now := pg_catalog.clock_timestamp();
  v_quota_date :=
    pg_catalog.timezone('America/Los_Angeles', v_now)::date;

  if p_user_id is null then
    return query
    select false, null::bigint, null::timestamptz,
      0, 0, 0, 0, 'invalid_user'::text;
    return;
  end if;


  insert into private.ai_global_daily_usage (quota_date, request_count)
  values (v_quota_date, 0)
  on conflict (quota_date) do nothing;

  select usage.request_count
    into v_global_count
  from private.ai_global_daily_usage as usage
  where usage.quota_date = v_quota_date
  for update;

  insert into private.ai_user_daily_usage (
    user_id, quota_date, request_count
  )
  values (p_user_id, v_quota_date, 0)
  on conflict (user_id, quota_date) do nothing;

  select usage.request_count
    into v_user_count
  from private.ai_user_daily_usage as usage
  where usage.user_id = p_user_id
    and usage.quota_date = v_quota_date
  for update;

  select count(*)::integer
    into v_user_rate_count
  from private.ai_request_reservations as reservations
  where reservations.user_id = p_user_id
    and reservations.reserved_at > v_now - interval '60 seconds';

  select count(*)::integer
    into v_global_rate_count
  from private.ai_request_reservations as reservations
  where reservations.reserved_at > v_now - interval '60 seconds';

  select count(*)::integer
    into v_user_active_count
  from private.ai_request_reservations as reservations
  where reservations.user_id = p_user_id
    and reservations.finished_at is null
    and reservations.expires_at > v_now;

  select count(*)::integer
    into v_global_active_count
  from private.ai_request_reservations as reservations
  where reservations.finished_at is null
    and reservations.expires_at > v_now;

  if v_user_count >= 10 then
    return query
    select false, null::bigint, null::timestamptz,
      v_user_count, 0,
      v_global_count, 100 - v_global_count,
      'user_daily_limit_reached'::text;
    return;
  end if;

  if v_global_count >= 100 then
    return query
    select false, null::bigint, null::timestamptz,
      null::integer, null::integer,
      v_global_count, 0,
      'global_daily_limit_reached'::text;
    return;
  end if;

  if v_user_rate_count >= 3 then
    return query
    select false, null::bigint, null::timestamptz,
      v_user_count, 10 - v_user_count,
      v_global_count, 100 - v_global_count,
      'user_rate_limit_reached'::text;
    return;
  end if;

  if v_global_rate_count >= 10 then
    return query
    select false, null::bigint, null::timestamptz,
      v_user_count, 10 - v_user_count,
      v_global_count, 100 - v_global_count,
      'global_rate_limit_reached'::text;
    return;
  end if;

  if v_user_active_count >= 1 then
    return query
    select false, null::bigint, null::timestamptz,
      v_user_count, 10 - v_user_count,
      v_global_count, 100 - v_global_count,
      'user_concurrency_limit_reached'::text;
    return;
  end if;

  if v_global_active_count >= 3 then
    return query
    select false, null::bigint, null::timestamptz,
      v_user_count, 10 - v_user_count,
      v_global_count, 100 - v_global_count,
      'global_concurrency_limit_reached'::text;
    return;
  end if;

  v_expires_at := v_now + interval '60 seconds';

  insert into private.ai_request_reservations (
    user_id,
    reserved_at,
    expires_at
  )
  values (
    p_user_id,
    v_now,
    v_expires_at
  )
  returning private.ai_request_reservations.request_id
    into v_request_id;

  update private.ai_global_daily_usage
  set request_count = request_count + 1,
      updated_at = v_now
  where quota_date = v_quota_date;

  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception using message = 'Global quota update failed';
  end if;

  update private.ai_user_daily_usage
  set request_count = request_count + 1,
      updated_at = v_now
  where user_id = p_user_id
    and quota_date = v_quota_date;

  get diagnostics v_rows = row_count;
  if v_rows <> 1 then
    raise exception using message = 'User quota update failed';
  end if;

  return query
  select true,
    v_request_id,
    v_expires_at,
    v_user_count + 1,
    10 - (v_user_count + 1),
    v_global_count + 1,
    100 - (v_global_count + 1),
    'reserved'::text;
exception
  when others then
    return query
    select false, null::bigint, null::timestamptz,
      0, 0, 0, 0, 'quota_unavailable'::text;
end;
$$;


revoke all on function public.reserve_ai_daily_quota(uuid) from public, anon, authenticated;
grant execute on function public.reserve_ai_daily_quota(uuid) to service_role;

commit;
