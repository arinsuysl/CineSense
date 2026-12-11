begin;

-- Extend the existing private cache allowlist for the fifth CineMood option.
-- The table remains private and all RPC/RLS/security-invoker behavior is unchanged.
alter table private.ai_cache
  drop constraint if exists ai_cache_cache_key_check;

alter table private.ai_cache
  add constraint ai_cache_cache_key_check
  check (cache_key in (
    'pool',
    'cinedna',
    'mood:Neşeli',
    'mood:Meraklı',
    'mood:Duygusal',
    'mood:Heyecanlı',
    'mood:Ürpertici'
  ));

commit;
