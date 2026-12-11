-- CineSense Prompt 2.5
-- Bu migration yalnızca şema hazırlığıdır. Canlı Supabase üzerinde otomatik çalıştırılmamalıdır.
-- Mevcut profile satırlarının onboarding durumunu değiştirmez.

alter table public.profiles
  add column if not exists onboarding_step text;

alter table public.profiles
  add column if not exists onboarding_completed_at timestamptz;

alter table public.profiles
  drop constraint if exists profiles_onboarding_step_check;

alter table public.profiles
  add constraint profiles_onboarding_step_check
  check (
    onboarding_step is null
    or onboarding_step in ('welcome', 'rating', 'ready')
  );
