import { supabase } from '../lib/supabase';
import { getSessionEpoch, isSessionTransitioning } from './session';

export type Movie = { id: number; tmdb_id?: number | null; title: string; genres: string[] | null; release_year: number | null; metadata?: Record<string, unknown> | null };
export type MovieSearchResult = Movie & { tmdb_id: number; in_catalog: boolean; original_title?: string; overview?: string; overview_tr?: string; overview_language?: string; poster_path?: string | null };
export function movieStableKey(movie: Pick<Movie, 'id' | 'tmdb_id' | 'title' | 'release_year' | 'metadata'>) {
  if (Number.isSafeInteger(movie.id) && movie.id > 0) return `catalog:${movie.id}`;
  if (typeof movie.tmdb_id === 'number' && Number.isSafeInteger(movie.tmdb_id) && movie.tmdb_id > 0) return `tmdb:${movie.tmdb_id}`;
  const title = normalizeMovieSearchText(movie.title);
  const poster = typeof movie.metadata?.poster_path === 'string' ? movie.metadata.poster_path : '';
  return `external:${title}:${movie.release_year ?? 'unknown'}:${poster}`;
}

export function dedupeMovieSearchResults(items: MovieSearchResult[]) {
  const seen = new Set<string>();
  return items.filter((item) => {
    const key = item.tmdb_id > 0 ? `tmdb:${item.tmdb_id}` : movieStableKey(item);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
export function normalizeMovieSearchText(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's').replace(/ö/g, 'o').replace(/ç/g, 'c')
    .replace(/[^a-z0-9]/g, '');
}
function editDistance(a: string, b: string) {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let previous = row[0]; row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const current = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = current;
    }
  }
  return row[b.length];
}
export function movieSearchRelevance(query: string, title: string, originalTitle = '') {
  const q = normalizeMovieSearchText(query);
  const values = [title, originalTitle].map(normalizeMovieSearchText).filter(Boolean);
  if (!q || !values.length) return 0;
  return Math.max(...values.map((value) => {
    if (value === q) return 1000;
    if (value.startsWith(q)) return 850;
    if (value.includes(q)) return 700;
    const windows = Array.from({ length: Math.max(1, value.length - q.length + 3) }, (_, index) => value.slice(index, index + q.length + 1));
    const distance = Math.min(...windows.map((window) => editDistance(q, window)));
    return distance <= Math.max(1, Math.floor(q.length / 4)) ? 500 - distance * 20 : 0;
  }));
}
export type Rating = { movie_id: number; rating: number };
export type MovieListStatus = 'watchlist' | 'watched';
export type Recommendation = Movie & { rank: number; reason_tr: string; method: 'gemini' | 'fallback' };
function metadataHasTurkishOverview(movie: Movie) {
  const metadata = movie.metadata ?? {};
  return typeof metadata.overview_tr === 'string' && metadata.overview_tr.trim().length > 0
    || metadata.overview_language === 'tr-TR' && typeof metadata.overview === 'string' && metadata.overview.trim().length > 0;
}

export type LocalRecommendationState = {
  candidates: Movie[];
  currentIndex: number;
  poolOffset: number;
  poolHasMore: boolean;
  poolLoading: boolean;
  excludedIds: number[];
  recentIds: number[];
  loading: boolean;
  error: string | null;
  dailyMovieId: number | null;
  recommendationSource: 'gemini' | 'cache' | 'fallback';
};

export type MovieListSnapshot = { watchlist: number[]; watched: number[] };
let listEpoch = -1;
let listSnapshot: MovieListSnapshot = { watchlist: [], watched: [] };
const listDataCache = new Map<MovieListStatus, { epoch: number; data: Movie[]; error: string | null; expiresAt: number }>();
const listDataInFlight = new Map<string, Promise<{ data: Movie[]; error: string | null }>>();
const listListeners = new Set<() => void>();
function ensureListSnapshot() {
  const epoch = getSessionEpoch();
  if (listEpoch !== epoch) { listEpoch = epoch; listSnapshot = { watchlist: [], watched: [] }; }
  return listSnapshot;
}
export function getMovieListSnapshot() { return ensureListSnapshot(); }
export function subscribeMovieList(listener: () => void) { listListeners.add(listener); return () => listListeners.delete(listener); }
function publishMovieList(status: MovieListStatus, ids: number[]) {
  ensureListSnapshot();
  listSnapshot = { ...listSnapshot, [status]: [...new Set(ids)] };
  listListeners.forEach((listener) => listener());
}

const emptyLocalRecommendationState = (): LocalRecommendationState => ({
  candidates: [], currentIndex: 0, poolOffset: 0, poolHasMore: false, poolLoading: false,
  excludedIds: [], recentIds: [], loading: true, error: null,
  dailyMovieId: null, recommendationSource: 'fallback',
});
let localRecommendationEpoch = -1;
let localRecommendationState = emptyLocalRecommendationState();
const localRecommendationListeners = new Set<() => void>();

function ensureLocalRecommendationState() {
  const epoch = getSessionEpoch();
  if (localRecommendationEpoch !== epoch) {
    localRecommendationEpoch = epoch;
    localRecommendationState = emptyLocalRecommendationState();
  }
  return localRecommendationState;
}

export function getLocalRecommendationState() {
  return ensureLocalRecommendationState();
}
export function subscribeLocalRecommendationState(listener: () => void) {
  localRecommendationListeners.add(listener);
  return () => localRecommendationListeners.delete(listener);
}
export function updateLocalRecommendationState(updater: (current: LocalRecommendationState) => LocalRecommendationState) {
  ensureLocalRecommendationState();
  localRecommendationState = updater(localRecommendationState);
  localRecommendationListeners.forEach((listener) => listener());
}

export function isValidHalfStepRating(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0.5 && value <= 5 && Number.isInteger(value * 2);
}

const movieQueryCache = new Map<string, { data: Movie[]; error: string | null; expiresAt: number }>();
const movieQueryInFlight = new Map<string, Promise<{ data: Movie[]; error: string | null }>>();
export async function getMovies(options: { search?: string; limit?: number; offset?: number } = {}) {
  const limit = options.limit ?? 40;
  const search = options.search?.trim() ?? '';
  const offset = options.offset ?? 0;
  if (search.length > 0 && search.length < 3) return { data: [] as Movie[], error: null };
  const cacheKey = `${search.toLocaleLowerCase('tr-TR')}:${limit}:${offset}`;
  const cached = movieQueryCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) return { data: cached.data, error: cached.error };
  const pending = movieQueryInFlight.get(cacheKey);
  if (pending) return pending;
  let query = supabase.from('movies').select('id,tmdb_id,title,genres,release_year,metadata').order('title');
  if (search) query = query.ilike('title', `%${search}%`);
  query = options.offset === undefined ? query.limit(limit) : query.range(offset, offset + limit - 1);
  const request = Promise.resolve(query).then(({ data, error }) => { const result = { data: (data ?? []) as Movie[], error: error?.message ?? null }; if (!result.error) movieQueryCache.set(cacheKey, { ...result, expiresAt: Date.now() + 15_000 }); return result; }).finally(() => movieQueryInFlight.delete(cacheKey));
  movieQueryInFlight.set(cacheKey, request);
  return request;
}
export async function getPopularOnboardingMovies(limit = 20) {
  const page = await getMovies({ limit: 500, offset: 0 });
  if (page.error) return { data: [] as Movie[], error: page.error };
  return { data: rankOnboardingMovies(page.data, new Set(), limit), error: null };
}
export async function getTopRatedMovies(page = 1, limit = 24) {
  const requestEpoch = getSessionEpoch();
  if (isSessionTransitioning()) return { data: [] as Movie[], hasMore: false, error: 'Oturum değişiyor' };
  const offset = Math.max(0, (page - 1) * limit);
  const query = supabase.from('movies').select('id,tmdb_id,title,genres,release_year,metadata')
    .order('metadata->>vote_average', { ascending: false, nullsFirst: false })
    .order('metadata->>vote_count', { ascending: false, nullsFirst: false })
    .order('id', { ascending: true })
    .range(offset, offset + limit - 1);
  const { data, error } = await query;
  if (requestEpoch !== getSessionEpoch() || isSessionTransitioning()) return { data: [] as Movie[], hasMore: false, error: 'Oturum değişti' };
  return { data: (data ?? []) as Movie[], hasMore: (data ?? []).length === limit, error: error?.message ?? null };
}
export async function searchMovies(query: string, page = 1) {
  const normalized = query.trim();
  if (normalized.length < 2) return { data: [] as MovieSearchResult[], hasMore: false, error: null };
  const requestEpoch = getSessionEpoch();
  if (isSessionTransitioning()) return { data: [] as MovieSearchResult[], hasMore: false, error: 'Oturum değişiyor' };
  // Search the catalog by title first.  Loading the complete 5,000-row table for
  // every keystroke can exceed Supabase's row limit and made both local search
  // and the provider fallback look like a catalog outage.
  const catalog = await getMovies({ search: normalized, limit: 100 });
  const matchCatalog = (rows: Movie[]) => rows.filter((movie) => {
    const metadata = movie.metadata ?? {};
    const values = [movie.title, typeof metadata.original_title === 'string' ? metadata.original_title : ''];
    return values.some((value) => movieSearchRelevance(normalized, value) > 0);
  }).map((movie): MovieSearchResult => ({ ...movie, tmdb_id: typeof movie.tmdb_id === 'number' ? movie.tmdb_id : typeof movie.metadata?.tmdb_id === 'number' ? movie.metadata.tmdb_id : 0, in_catalog: true, original_title: typeof movie.metadata?.original_title === 'string' ? movie.metadata.original_title : undefined, overview_tr: typeof movie.metadata?.overview_tr === 'string' ? movie.metadata.overview_tr : undefined, overview_language: typeof movie.metadata?.overview_language === 'string' ? movie.metadata.overview_language : undefined, overview: typeof movie.metadata?.overview === 'string' ? movie.metadata.overview : undefined, poster_path: typeof movie.metadata?.poster_path === 'string' ? movie.metadata.poster_path : null }));
  const { data, error } = await supabase.functions.invoke('movie-search', { body: { operation: 'search', query: normalized, page } });
  if (requestEpoch !== getSessionEpoch() || isSessionTransitioning()) return { data: [] as MovieSearchResult[], hasMore: false, error: 'Oturum değişti' };
  let catalogMatches = matchCatalog(catalog.data);
  // If the Edge Function/TMDB path is unavailable, walk the catalog in bounded
  // pages so accent, dash and whitespace folding still works locally.
  if (!catalogMatches.length) {
    for (let offset = 0; offset < 5000 && catalogMatches.length < 100; offset += 500) {
      const pageResult = await getMovies({ limit: 500, offset });
      if (pageResult.error || !pageResult.data.length) break;
      catalogMatches = [...catalogMatches, ...matchCatalog(pageResult.data)];
      if (pageResult.data.length < 500) break;
    }
  }
  const providerResults = (Array.isArray(data?.results) ? data.results : []) as MovieSearchResult[];
  if (error && process.env.NODE_ENV !== 'production') {
    const context = (error as unknown as { context?: { status?: number; response?: { status?: number } }; status?: number }).context;
    const status = context?.status ?? context?.response?.status ?? (error as unknown as { status?: number }).status ?? null;
    console.debug('[movie-search]', { status, reason: typeof data?.error === 'string' ? data.error : 'non_2xx' });
  }
  const merged = new Map<string, MovieSearchResult>();
  for (const movie of [...catalogMatches, ...providerResults]) {
    const key = movie.tmdb_id > 0 ? `tmdb:${movie.tmdb_id}` : `catalog:${movie.id}`;
    const current = merged.get(key);
    if (!current) { merged.set(key, movie); continue; }
    const currentMetadata = current.metadata ?? {};
    const incomingMetadata = movie.metadata ?? {};
    const preferred = movie.in_catalog && !current.in_catalog ? movie : current;
    merged.set(key, {
      ...current,
      ...movie,
      ...preferred,
      id: preferred.in_catalog ? preferred.id : current.id,
      in_catalog: current.in_catalog || movie.in_catalog,
      title: preferred.title || current.title,
      original_title: preferred.original_title || current.original_title,
      overview: current.overview || movie.overview,
      poster_path: current.poster_path || movie.poster_path,
      metadata: { ...incomingMetadata, ...currentMetadata },
    });
  }
  const ranked = [...merged.values()].sort((a, b) => {
    return movieSearchRelevance(normalized, b.title, b.original_title) - movieSearchRelevance(normalized, a.title, a.original_title)
      || Number(b.in_catalog) - Number(a.in_catalog) || a.title.localeCompare(b.title, 'tr');
  });
  const safeError = error && !ranked.length ? 'Film araması şu anda kullanılamıyor. Lütfen tekrar deneyin.' : null;
  return { data: ranked, hasMore: data?.has_more === true, error: safeError };
}
export async function importMovieFromTmdb(tmdbId: number) {
  const requestEpoch = getSessionEpoch();
  if (isSessionTransitioning()) return { data: null as Movie | null, error: 'Oturum değişiyor' };
  const { data, error } = await supabase.functions.invoke('movie-search', { body: { operation: 'import', tmdb_id: tmdbId } });
  if (requestEpoch !== getSessionEpoch() || isSessionTransitioning()) return { data: null as Movie | null, error: 'Oturum değişti' };
  return { data: data?.movie as Movie | null, error: error?.message ?? data?.error ?? (!data?.movie ? 'Film kataloğa eklenemedi' : null) };
}
export async function translateMovieOverview(movie: Movie) {
  const requestEpoch = getSessionEpoch();
  if (isSessionTransitioning() || requestEpoch !== getSessionEpoch()) return { data: movie, translated: false, error: 'Oturum değişiyor' };
  let current = movie;
  const tmdbId = typeof movie.tmdb_id === 'number' ? movie.tmdb_id : typeof movie.metadata?.tmdb_id === 'number' ? movie.metadata.tmdb_id : null;
  if (tmdbId && !metadataHasTurkishOverview(movie)) {
    const enriched = await importMovieFromTmdb(tmdbId);
    if (enriched.data) current = enriched.data;
  }
  if (metadataHasTurkishOverview(current)) return { data: current, translated: false, error: null };
  const { data, error } = await supabase.functions.invoke('movie-search', { body: { operation: 'translate', movie_id: current.id } });
  if (requestEpoch !== getSessionEpoch() || isSessionTransitioning()) return { data: movie, translated: false, error: 'Oturum değişti' };
  return { data: (data?.movie as Movie | undefined) ?? current, translated: data?.translated === true, error: error?.message ?? data?.error ?? null };
}
export function rankOnboardingMovies(movies: Movie[], excludedIds: Set<number>, limit = 40) {
  const eligible = movies.filter((movie) => !excludedIds.has(movie.id));
  const score = (movie: Movie) => {
    const metadata = movie.metadata ?? {};
    const weighted = typeof metadata.movielens_weighted_rating === 'number' ? metadata.movielens_weighted_rating : 0;
    const votes = typeof metadata.movielens_rating_count === 'number' ? metadata.movielens_rating_count : 0;
    const tmdbVotes = typeof metadata.vote_count === 'number' ? metadata.vote_count : 0;
    return weighted * 10 + Math.log1p(Math.max(votes, tmdbVotes)) * 2;
  };
  const ranked = [...eligible].sort((a, b) => score(b) - score(a) || a.title.localeCompare(b.title, 'tr'));
  const selected: Movie[] = [];
  const genres = new Set<string>();
  const decades = new Set<number>();
  while (ranked.length && selected.length < limit) {
    let index = ranked.findIndex((movie) => {
      const movieGenres = movie.genres ?? [];
      const decade = movie.release_year ? Math.floor(movie.release_year / 10) : 0;
      return movieGenres.some((genre) => !genres.has(genre)) || !decades.has(decade);
    });
    if (index < 0) index = 0;
    const movie = ranked.splice(index, 1)[0];
    selected.push(movie);
    for (const genre of movie.genres ?? []) genres.add(genre);
    if (movie.release_year) decades.add(Math.floor(movie.release_year / 10));
  }
  return selected;
}
export async function getExcludedMovieIds() {
  const requestEpoch = getSessionEpoch();
  if (isSessionTransitioning()) return { data: new Set<number>(), error: 'Oturum deÄŸiÅŸiyor' };
  const { data, error } = await supabase.from('user_movies').select('movie_id');
  if (requestEpoch !== getSessionEpoch() || isSessionTransitioning()) return { data: new Set<number>(), error: 'Oturum deÄŸiÅŸti' };
  const ids = new Set((data ?? []).map((row: any) => row.movie_id).filter((id: unknown): id is number => typeof id === 'number' && Number.isSafeInteger(id) && id > 0));
  return { data: ids, error: error?.message ?? null };
}
export async function getLocalRecommendationPool(offset: number, excludedIds: Set<number>, limit = 50) {
  const requestEpoch = getSessionEpoch();
  if (isSessionTransitioning()) return { data: [] as Movie[], nextOffset: offset, hasMore: false, error: 'Oturum deÄŸiÅŸiyor' };
  const pool: Movie[] = [];
  const seen = new Set<number>();
  let cursor = offset;
  let hasMore = true;
  while (pool.length < limit && hasMore) {
    const page = await getMovies({ limit: 50, offset: cursor });
    if (page.error) return { data: pool, nextOffset: cursor, hasMore: false, error: page.error };
    for (const movie of page.data) {
      if (!excludedIds.has(movie.id) && !seen.has(movie.id)) {
        seen.add(movie.id);
        pool.push(movie);
      }
    }
    hasMore = page.data.length === 50;
    cursor += page.data.length;
    if (!page.data.length) hasMore = false;
  }
  if (requestEpoch !== getSessionEpoch() || isSessionTransitioning()) return { data: [] as Movie[], nextOffset: cursor, hasMore: false, error: 'Oturum deÄŸiÅŸti' };
  return { data: pool, nextOffset: cursor, hasMore, error: null };
}
export async function getMoviesByIds(ids: number[]) {
  const requestEpoch = getSessionEpoch();
  if (isSessionTransitioning()) return { data: [] as Movie[], error: 'Oturum değişiyor' };
  if (!ids.length) return { data: [] as Movie[], error: null };
  const { data, error } = await supabase.from('movies').select('id,tmdb_id,title,genres,release_year,metadata').in('id', ids);
  if (requestEpoch !== getSessionEpoch() || isSessionTransitioning()) return { data: [] as Movie[], error: 'Oturum değişti' };
  return { data: (data ?? []) as Movie[], error: error?.message ?? null };
}
export async function getMyRatings() { const requestEpoch = getSessionEpoch(); if (isSessionTransitioning()) return { data: [] as Rating[], error: 'Oturum deÄŸiÅŸiyor' }; const { data, error } = await supabase.from('ratings').select('movie_id,rating'); if (requestEpoch !== getSessionEpoch() || isSessionTransitioning()) return { data: [] as Rating[], error: 'Oturum deÄŸiÅŸti' }; return { data: (data ?? []) as Rating[], error: error?.message ?? null }; }
export async function getMyList(status: MovieListStatus) {
  const requestEpoch = getSessionEpoch();
  if (isSessionTransitioning()) return { data: [] as Movie[], error: 'Oturum değişiyor' };
  const cached = listDataCache.get(status);
  if (cached && cached.epoch === requestEpoch && cached.expiresAt > Date.now()) return { data: cached.data, error: cached.error };
  const pending = listDataInFlight.get(`${requestEpoch}:${status}`);
  if (pending) return pending;
  const request = (async () => {
    const { data, error } = await supabase.from('user_movies').select('movie_id,status,movies(id,title,genres,release_year,metadata)').eq('status', status);
    if (requestEpoch !== getSessionEpoch() || isSessionTransitioning()) return { data: [] as Movie[], error: 'Oturum değişti' };
    const rows = data ?? [];
    if (!error) publishMovieList(status, rows.map((row: any) => row.movie_id).filter((id: unknown): id is number => typeof id === 'number'));
    const movies = rows.map((row: any) => row.movies).filter(Boolean) as Movie[];
    const result = { data: movies, error: error?.message ?? null };
    if (!result.error) listDataCache.set(status, { ...result, epoch: requestEpoch, expiresAt: Date.now() + 15_000 });
    return result;
  })().finally(() => listDataInFlight.delete(`${requestEpoch}:${status}`));
  listDataInFlight.set(`${requestEpoch}:${status}`, request);
  return request;
}
export async function removeRating(movieId: number) {
  const requestEpoch = getSessionEpoch();
  if (isSessionTransitioning()) return { error: 'Oturum değişiyor; puan silinemedi.' };
  if (!Number.isInteger(movieId) || movieId <= 0) return { error: 'Geçersiz film kimliği.' };
  const { error } = await supabase.rpc('remove_my_rating', { p_movie_id: movieId });
  if (requestEpoch !== getSessionEpoch() || isSessionTransitioning()) return { error: 'Oturum değişti; puan silme sonucu yok sayıldı.' };
  listDataCache.delete('watchlist'); listDataCache.delete('watched');
  return { error: error?.message ?? null };
}
export async function saveRating(movieId: number, rating: number) { return saveRatingAndMarkWatched(movieId, rating); }

export async function saveListStatus(movieId: number, status: MovieListStatus | null) {
  const requestEpoch = getSessionEpoch();
  if (isSessionTransitioning()) return { error: 'Oturum değişiyor' };
  const { data: { user } } = await supabase.auth.getUser();
  if (!user || requestEpoch !== getSessionEpoch() || isSessionTransitioning()) return { error: 'Oturum değişti; işlem yeniden denenmeli' };
  const result = !status
    ? await supabase.from('user_movies').delete().match({ user_id: user.id, movie_id: movieId })
    : await supabase.from('user_movies').upsert({ user_id: user.id, movie_id: movieId, status, watched_at: status === 'watched' ? new Date().toISOString() : null }, { onConflict: 'user_id,movie_id' });
  if (!result.error) {
    listDataCache.delete('watchlist'); listDataCache.delete('watched');
    const current = ensureListSnapshot();
    if (!status) {
      publishMovieList('watchlist', current.watchlist.filter((id) => id !== movieId));
      publishMovieList('watched', current.watched.filter((id) => id !== movieId));
    } else {
      publishMovieList(status, [...current[status], movieId]);
      const other = status === 'watchlist' ? 'watched' : 'watchlist';
      publishMovieList(other, current[other].filter((id) => id !== movieId));
    }
  }
  return { error: result.error?.message ?? null };
}
export async function saveRatingAndMarkWatched(movieId: number, rating: number) {
  const requestEpoch = getSessionEpoch();
  if (isSessionTransitioning()) return { error: 'Oturum deÄŸiÅŸiyor; puanlama tamamlanamadÄ±.' };
  if (!Number.isInteger(movieId) || movieId <= 0) return { error: 'GeÃ§ersiz film kimliÄŸi.' };
  if (!isValidHalfStepRating(rating)) return { error: 'Puan 0.5 ile 5.0 arasÄ±nda ve 0.5 adÄ±mlÄ± olmalÄ±dÄ±r.' };

  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) return { error: 'Oturum bulunamadÄ±. Puanlamak iÃ§in yeniden baÄŸlanÄ±n.' };
  if (requestEpoch !== getSessionEpoch() || isSessionTransitioning()) return { error: 'Oturum deÄŸiÅŸti; puanlama yeniden denenmeli.' };

  const { error } = await supabase.rpc('save_rating_and_mark_watched', { p_movie_id: movieId, p_rating: rating });
  if (requestEpoch !== getSessionEpoch() || isSessionTransitioning()) return { error: 'Oturum deÄŸiÅŸti; eski puanlama sonucu yok sayÄ±ldÄ±.' };
  if (error) {
    const missingRpc = error.code === 'PGRST202' || /function .*save_rating_and_mark_watched.*does not exist/i.test(error.message);
    return { error: missingRpc ? 'Atomik puanlama servisi henÃ¼z Supabase Ã¼zerinde etkinleÅŸtirilmemiÅŸ.' : `Puanlama kaydedilemedi: ${error.message}` };
  }
  listDataCache.delete('watchlist'); listDataCache.delete('watched');
  const current = ensureListSnapshot();
  publishMovieList('watched', [...current.watched, movieId]);
  publishMovieList('watchlist', current.watchlist.filter((id) => id !== movieId));
  return { error: null };
}

export async function getRecommendations() { const requestEpoch = getSessionEpoch(); if (isSessionTransitioning()) return { data: [] as Recommendation[], source: 'fallback' as const, error: 'Oturum deÄŸiÅŸiyor' }; const { data, error } = await supabase.functions.invoke('recommendations', { body: {} }); if (requestEpoch !== getSessionEpoch()) return { data: [] as Recommendation[], source: 'fallback' as const, error: 'Oturum deÄŸiÅŸti' }; if (error || !Array.isArray(data?.recommendations)) return { data: [] as Recommendation[], source: 'fallback' as const, error: error?.message ?? data?.error ?? 'Ã–neri servisi hazÄ±r deÄŸil' }; return { data: data.recommendations as Recommendation[], source: data.source === 'gemini' ? 'gemini' as const : 'fallback' as const, error: null }; }
