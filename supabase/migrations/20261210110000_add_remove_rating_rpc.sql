-- Remove only the authenticated user's own rating. List status is preserved.
create or replace function public.remove_my_rating(p_movie_id bigint)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if auth.uid() is null then
    raise insufficient_privilege using message = 'Authenticated session required';
  end if;
  if p_movie_id is null or p_movie_id <= 0 then
    raise invalid_parameter_value using message = 'Movie id is required';
  end if;
  delete from public.ratings
  where user_id = auth.uid()
    and movie_id = p_movie_id;
end;
$$;

revoke all on function public.remove_my_rating(bigint) from public, anon;
grant execute on function public.remove_my_rating(bigint) to authenticated;
