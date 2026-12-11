-- Preparation only: do not apply automatically. Existing quota RPCs remain unchanged.
begin;
create table private.ai_cache (
  user_id uuid not null references auth.users(id) on delete cascade,
  cache_key text not null check (cache_key in ('pool','cinedna','mood:Neşeli','mood:Meraklı','mood:Duygusal','mood:Heyecanlı')),
  profile_fingerprint text,
  profile jsonb,
  schema_version integer,
  prompt_version integer,
  created_at timestamptz,
  expires_at timestamptz,
  result jsonb,
  generation_version integer not null default 0,
  lock_until timestamptz,
  primary key (user_id, cache_key)
);
alter table private.ai_cache enable row level security;
alter table private.ai_cache force row level security;
revoke all on private.ai_cache from public, anon, authenticated;
grant select, insert, update on private.ai_cache to service_role;

create function public.read_ai_cache(p_user_id uuid)
returns setof private.ai_cache language sql security invoker
set search_path = pg_catalog, pg_temp as $$
  select * from private.ai_cache where user_id = p_user_id;
$$;

create function public.claim_ai_cache(p_user_id uuid, p_cache_key text, p_expected_version integer)
returns integer language plpgsql security invoker
set search_path = pg_catalog, pg_temp as $$
declare v_generation integer;
begin
  -- The cache FK is the user-existence check. No auth.users read privilege is
  -- required for service_role or for this SECURITY INVOKER function.
  if p_user_id is null then return null; end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 2));
  if exists (select 1 from private.ai_cache where user_id = p_user_id and lock_until > pg_catalog.clock_timestamp()) then return null; end if;
  begin
    insert into private.ai_cache(user_id, cache_key) values(p_user_id, p_cache_key) on conflict do nothing;
  exception when foreign_key_violation then
    -- A deleted or concurrently removed auth user cannot acquire a cache lease.
    return null;
  end;
  update private.ai_cache set generation_version = generation_version + 1,
    lock_until = pg_catalog.clock_timestamp() + interval '60 seconds'
    where user_id = p_user_id and cache_key = p_cache_key and generation_version = p_expected_version
    returning generation_version into v_generation;
  return v_generation;
end;
$$;

create function public.publish_ai_cache(p_user_id uuid, p_cache_key text, p_generation integer,
  p_fingerprint text, p_profile jsonb, p_result jsonb, p_schema integer, p_prompt integer)
returns boolean language plpgsql security invoker
set search_path = pg_catalog, pg_temp as $$
begin
  if p_result is null or pg_catalog.jsonb_typeof(p_result) <> 'object' then return false; end if;
  update private.ai_cache set result = p_result, profile = p_profile, profile_fingerprint = p_fingerprint,
    schema_version = p_schema, prompt_version = p_prompt,
    created_at = pg_catalog.clock_timestamp(), expires_at = pg_catalog.clock_timestamp() + interval '7 days', lock_until = null
    where user_id = p_user_id and cache_key = p_cache_key and generation_version = p_generation
      and lock_until > pg_catalog.clock_timestamp();
  return found;
end;
$$;

create function public.release_ai_cache(p_user_id uuid, p_cache_key text, p_generation integer)
returns void language sql security invoker
set search_path = pg_catalog, pg_temp as $$
  update private.ai_cache set lock_until = null
    where user_id = p_user_id and cache_key = p_cache_key and generation_version = p_generation;
$$;
revoke all on function public.read_ai_cache(uuid) from public, anon, authenticated;
revoke all on function public.claim_ai_cache(uuid,text,integer) from public, anon, authenticated;
revoke all on function public.publish_ai_cache(uuid,text,integer,text,jsonb,jsonb,integer,integer) from public, anon, authenticated;
revoke all on function public.release_ai_cache(uuid,text,integer) from public, anon, authenticated;
grant execute on function public.read_ai_cache(uuid) to service_role;
grant execute on function public.claim_ai_cache(uuid,text,integer) to service_role;
grant execute on function public.publish_ai_cache(uuid,text,integer,text,jsonb,jsonb,integer,integer) to service_role;
grant execute on function public.release_ai_cache(uuid,text,integer) to service_role;
commit;
