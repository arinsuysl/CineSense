-- CineSense Prompt 2.7 rollback hazırlığıdır.
-- Otomatik çalıştırılmamalıdır. Yalnızca yeni migration uygulandıktan sonra
-- kontrollü geri dönüş kararı verilirse SQL Editor'da incelenmelidir.
-- Bu rollback, uygulamanın önceki authenticated tablo yazma modelini geri getirir.
-- Güvensiz PUBLIC/anon kişisel veri erişim grant'lerini bilerek geri getirmez.

begin;

-- Önceki RPC davranışı: SECURITY INVOKER.
create or replace function public.save_rating_and_mark_watched(
  p_movie_id bigint,
  p_rating numeric
)
returns table (
  saved_movie_id bigint,
  saved_rating numeric,
  saved_status text,
  saved_watched_at timestamptz
)
language plpgsql
security invoker
set search_path = pg_catalog, pg_temp
as $$
declare
  v_user_id uuid := auth.uid();
  v_watched_at timestamptz;
begin
  if v_user_id is null then
    raise insufficient_privilege using message = 'Authenticated session required';
  end if;

  if p_movie_id is null then
    raise invalid_parameter_value using message = 'Movie id is required';
  end if;

  if p_rating is null then
    raise invalid_parameter_value using message = 'Rating is required';
  end if;

  if lower(p_rating::text) in ('nan', 'infinity', '-infinity') then
    raise invalid_parameter_value using message = 'Rating must be finite';
  end if;

  if not exists (select 1 from public.movies where id = p_movie_id) then
    raise foreign_key_violation using message = 'Movie does not exist';
  end if;

  if p_rating < 0.5 or p_rating > 5.0 then
    raise check_violation using message = 'Rating must be between 0.5 and 5.0';
  end if;

  if p_rating * 2 <> trunc(p_rating * 2) then
    raise check_violation using message = 'Rating must use 0.5 increments';
  end if;

  insert into public.ratings (user_id, movie_id, rating)
  values (v_user_id, p_movie_id, p_rating)
  on conflict (user_id, movie_id)
  do update set rating = excluded.rating, updated_at = now();

  select um.watched_at into v_watched_at
  from public.user_movies as um
  where um.user_id = v_user_id and um.movie_id = p_movie_id;

  v_watched_at := coalesce(v_watched_at, now());

  insert into public.user_movies (user_id, movie_id, status, watched_at)
  values (v_user_id, p_movie_id, 'watched', v_watched_at)
  on conflict (user_id, movie_id)
  do update set
    status = 'watched',
    watched_at = coalesce(public.user_movies.watched_at, excluded.watched_at),
    updated_at = now();

  return query
  select p_movie_id, p_rating, 'watched'::text,
         coalesce(public.user_movies.watched_at, v_watched_at)
  from public.user_movies
  where user_id = v_user_id and movie_id = p_movie_id;
end;
$$;

-- Önceki uygulama uyumluluğu için authenticated doğrudan puan yazabilir.
revoke all privileges on table public.ratings from public, anon, authenticated;
grant select, insert, update, delete on table public.ratings to authenticated;

revoke all privileges on table public.movies from public, anon, authenticated;
grant select on table public.movies to anon, authenticated;

revoke all privileges on table public.user_movies from public, anon, authenticated;
grant select, insert, update, delete on table public.user_movies to authenticated;

revoke all privileges on table public.profiles from public, anon, authenticated;
grant select, insert, update on table public.profiles to authenticated;

revoke all privileges on function public.save_rating_and_mark_watched(bigint, numeric) from public, anon, authenticated;
grant execute on function public.save_rating_and_mark_watched(bigint, numeric) to authenticated;

commit;
