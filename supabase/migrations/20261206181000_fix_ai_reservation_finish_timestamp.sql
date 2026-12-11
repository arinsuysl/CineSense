-- Fix reservation completion timestamps when reservation and finish calls
-- use different PostgreSQL clock functions.
-- Local migration preparation only. Do not run automatically in production.

begin;

create or replace function public.finish_ai_request(
  p_request_id bigint
)
returns boolean
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
begin
  if p_request_id is null then
    return false;
  end if;

  update private.ai_request_reservations
  set finished_at = greatest(
    reserved_at,
    pg_catalog.clock_timestamp()
  )
  where request_id = p_request_id
    and finished_at is null;

  if found then
    return true;
  end if;

  return exists (
    select 1
    from private.ai_request_reservations
    where request_id = p_request_id
  );
end;
$$;

revoke all on function public.finish_ai_request(bigint)
from public, anon, authenticated;

grant execute on function public.finish_ai_request(bigint)
to service_role;

commit;
