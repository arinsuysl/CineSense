import { createTmdbClient, TmdbApiError } from '../_shared/tmdb.ts';
import { mergeTmdbMetadata } from '../_shared/movieMetadata.ts';
import { isProviderAllowed } from '../_shared/providerAccess.ts';

type CatalogConfig = {
  enabled: boolean;
  adminSecret: string;
  tmdbEnabled: boolean;
  tmdbToken: string;
  supabaseUrl: string;
  anonKey: string;
  serviceRoleKey: string;
};

type Dependencies = {
  config: CatalogConfig;
  authenticate: (token: string) => Promise<boolean>;
  getUserId?: (token: string) => Promise<string | null>;
  adminClient: any;
  tmdbClient: { getMovieDetails: (id: number, language?: 'tr-TR' | 'en-US') => Promise<any> };
};

const json = (body: Record<string, unknown>, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
});

function bearer(value: string | null) {
  const match = value?.match(/^Bearer\s+(.+)$/i);
  return match?.[1]?.trim() || null;
}

function validPositiveInteger(value: unknown, maximum = 20_000): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 && value <= maximum;
}

function safeReason(error: unknown) {
  if (!(error instanceof TmdbApiError)) return 'tmdb_operation_failed';
  if (error.code === 'rate_limited') return 'tmdb_rate_limited';
  if (error.code === 'server_error') return 'tmdb_service_unavailable';
  return `tmdb_${error.code}`;
}

function isNonFatalTmdbItemFailure(reasonCode: string) {
  return reasonCode === 'tmdb_not_found'
    || reasonCode === 'tmdb_invalid_response'
    || reasonCode === 'tmdb_invalid_json'
    || reasonCode === 'metadata_empty';
}

function metadataWithMovieLens(existing: unknown, value: Record<string, unknown>) {
  const current = existing && typeof existing === 'object' && !Array.isArray(existing) ? existing : {};
  return { ...current, ...value };
}

async function applyMovieLens(adminClient: any, entries: unknown[]) {
  if (!Array.isArray(entries) || entries.length === 0 || entries.length > 10) return json({ success: false, reason_code: 'invalid_batch' }, 400);
  const valid = entries.filter((entry): entry is Record<string, unknown> => {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return false;
    const value = entry as Record<string, unknown>;
    return validPositiveInteger(value.movielens_id, 100_000_000)
      && typeof value.movielens_average_rating === 'number'
      && typeof value.movielens_rating_count === 'number'
      && typeof value.movielens_weighted_rating === 'number';
  });
  if (valid.length !== entries.length) return json({ success: false, reason_code: 'invalid_aggregate' }, 400);
  const uniqueValid = [...new Map(valid.map((entry) => [entry.movielens_id, entry])).values()];
  const ids = uniqueValid.map((entry) => entry.movielens_id);
  const { data: movies, error } = await adminClient.from('movies').select('id,movielens_id,metadata').in('movielens_id', ids);
  if (error) return json({ success: false, reason_code: 'database_unavailable' }, 503);
  const byId = new Map((movies ?? []).map((movie: any) => [movie.movielens_id, movie]));
  let updated = 0;
  let missing = 0;
  let failed = 0;
  for (const entry of uniqueValid) {
    const movie = byId.get(entry.movielens_id);
    if (!movie) { missing += 1; continue; }
    const { error: updateError } = await adminClient.from('movies').update({ metadata: metadataWithMovieLens(movie.metadata, entry) }).eq('id', movie.id).eq('movielens_id', movie.movielens_id);
    if (updateError) { failed += 1; continue; }
    updated += 1;
  }
  return json({ success: failed === 0, operation: 'movielens_ratings', requested: valid.length, matched: updated + failed, updated, skipped: missing, failed, reason_code: failed ? 'database_update_failed' : null }, failed ? 503 : 200);
}

async function listMovieLensIds(adminClient: any, offset: number, limit: number) {
  if (!Number.isSafeInteger(offset) || offset < 0 || !validPositiveInteger(limit, 500)) return json({ success: false, reason_code: 'invalid_page' }, 400);
  const { data, error } = await adminClient.from('movies').select('movielens_id').not('movielens_id', 'is', null).order('id').range(offset, offset + limit - 1);
  if (error) return json({ success: false, reason_code: 'database_unavailable' }, 503);
  const movielensIds = (data ?? []).map((row: any) => row.movielens_id).filter((id: unknown) => validPositiveInteger(id, 100_000_000));
  return json({ success: true, operation: 'list_movielens_ids', offset, limit, movielens_ids: movielensIds, has_more: movielensIds.length === limit });
}

async function listMovieLensMetadata(adminClient: any, offset: number, limit: number) {
  if (!Number.isSafeInteger(offset) || offset < 0 || !validPositiveInteger(limit, 500)) return json({ success: false, reason_code: 'invalid_page' }, 400);
  const { data, error } = await adminClient.from('movies').select('movielens_id,metadata').not('movielens_id', 'is', null).order('id').range(offset, offset + limit - 1);
  if (error) return json({ success: false, reason_code: 'database_unavailable' }, 503);
  const movies = (data ?? []).map((row: any) => ({ movielens_id: row.movielens_id, metadata: row.metadata ?? {} })).filter((row: any) => validPositiveInteger(row.movielens_id, 100_000_000));
  return json({ success: true, operation: 'list_movielens_metadata', offset, limit, movies, has_more: movies.length === limit });
}

async function listTmdbMetadata(adminClient: any, offset: number, limit: number) {
  if (!Number.isSafeInteger(offset) || offset < 0 || !validPositiveInteger(limit, 500)) return json({ success: false, reason_code: 'invalid_page' }, 400);
  const { data, error } = await adminClient.from('movies').select('tmdb_id,metadata').not('tmdb_id', 'is', null).order('id').range(offset, offset + limit - 1);
  if (error) return json({ success: false, reason_code: 'supabase_database_unavailable' }, 503);
  const movies = (data ?? []).filter((row: any) => validPositiveInteger(row.tmdb_id, 10_000_000_000)).map((row: any) => ({ tmdb_id: row.tmdb_id, metadata: row.metadata ?? {} }));
  return json({ success: true, operation: 'list_tmdb_metadata', offset, limit, movies, has_more: movies.length === limit });
}

async function enrichTmdb(adminClient: any, tmdbClient: Dependencies['tmdbClient'], offset: number, limit: number, requestedTmdbIds?: unknown) {
  if (!validPositiveInteger(limit, 10) || !Number.isSafeInteger(offset) || offset < 0) return json({ success: false, reason_code: 'invalid_page' }, 400);
  const requestedIds = Array.isArray(requestedTmdbIds) ? requestedTmdbIds.filter((id): id is number => validPositiveInteger(id, 10_000_000_000)).slice(0, 5) : [];
  if (Array.isArray(requestedTmdbIds) && requestedIds.length !== requestedTmdbIds.length) return json({ success: false, reason_code: 'invalid_tmdb_ids' }, 400);
  const query = adminClient.from('movies').select('id,tmdb_id,metadata').not('tmdb_id', 'is', null).order('id');
  const { data: movies, error } = requestedIds.length ? await query.in('tmdb_id', requestedIds) : await query.range(offset, offset + limit - 1);
  if (error) return json({ success: false, reason_code: 'supabase_database_unavailable' }, 503);
  let updated = 0;
  let skipped = Math.max(0, requestedIds.length - (movies?.length ?? 0));
  const failureDetails: Array<{ tmdb_id: number; reason_code: string }> = [];
  const completedTmdbIds: number[] = [];
  let stopReason: string | null = null;
  for (const movie of movies ?? []) {
    try {
      const tr = await tmdbClient.getMovieDetails(movie.tmdb_id, 'tr-TR');
      let source = { ...tr, overview_tr: tr.overview, overview_language: 'tr-TR', genres: tr.genres?.map((genre: any) => genre.name), production_countries: tr.production_countries?.map((country: any) => country.name) };
      if (!tr.overview) {
        const en = await tmdbClient.getMovieDetails(movie.tmdb_id, 'en-US');
        source = { ...en, overview_en: en.overview, overview_language: 'en-US', genres: en.genres?.map((genre: any) => genre.name), production_countries: en.production_countries?.map((country: any) => country.name) };
      }
      const metadata = mergeTmdbMetadata(movie.metadata, source);
      if (!metadata) { failureDetails.push({ tmdb_id: movie.tmdb_id, reason_code: 'metadata_empty' }); continue; }
      const { error: updateError } = await adminClient.from('movies').update({ metadata }).eq('id', movie.id).eq('tmdb_id', movie.tmdb_id);
      if (updateError) {
        failureDetails.push({ tmdb_id: movie.tmdb_id, reason_code: 'supabase_update_failed' });
        stopReason = 'supabase_database_unavailable';
        break;
      }
      updated += 1;
      completedTmdbIds.push(movie.tmdb_id);
    } catch (error) {
      const reasonCode = safeReason(error);
      failureDetails.push({ tmdb_id: movie.tmdb_id, reason_code: reasonCode });
      if (!isNonFatalTmdbItemFailure(reasonCode)) { stopReason = reasonCode; break; }
    }
  }
  const reasonCode = stopReason ?? (failureDetails.length ? 'item_failures' : null);
  return json({
    success: !stopReason,
    operation: 'tmdb_metadata',
    offset,
    requested: requestedIds.length || movies?.length || 0,
    processed: movies?.length ?? 0,
    updated,
    skipped,
    failed: failureDetails.length,
    failure_details: failureDetails,
    completed_tmdb_ids: completedTmdbIds,
    reason_code: reasonCode,
    stopped: Boolean(stopReason),
  }, stopReason ? 503 : 200);
}

async function expandCatalog(adminClient: any, candidates: unknown[]) {
  if (!Array.isArray(candidates) || candidates.length === 0 || candidates.length > 50) return json({ success: false, reason_code: 'invalid_batch' }, 400);
  const valid = candidates.filter((candidate): candidate is Record<string, unknown> => {
    if (candidate === null || typeof candidate !== 'object' || Array.isArray(candidate)) return false;
    const value = candidate as Record<string, unknown>;
    return validPositiveInteger(value.movielens_id, 100_000_000)
      && validPositiveInteger(value.tmdb_id, 10_000_000_000)
      && typeof value.title === 'string' && value.title.trim().length > 0 && value.title.length <= 500
      && typeof value.movielens_average_rating === 'number' && Number.isFinite(value.movielens_average_rating) && value.movielens_average_rating >= 0.5 && value.movielens_average_rating <= 5
      && validPositiveInteger(value.movielens_rating_count, 2_147_483_647)
      && typeof value.movielens_weighted_rating === 'number' && Number.isFinite(value.movielens_weighted_rating) && value.movielens_weighted_rating >= 0 && value.movielens_weighted_rating <= 5;
  });
  if (valid.length !== candidates.length) return json({ success: false, reason_code: 'invalid_candidate' }, 400);
  const movieLensIds = valid.map((candidate) => candidate.movielens_id);
  const tmdbIds = valid.map((candidate) => candidate.tmdb_id);
  const [{ data: existingMovieLens }, { data: existingTmdb }] = await Promise.all([
    adminClient.from('movies').select('movielens_id').in('movielens_id', movieLensIds),
    adminClient.from('movies').select('tmdb_id').in('tmdb_id', tmdbIds),
  ]);
  const usedMovieLens = new Set((existingMovieLens ?? []).map((row: any) => row.movielens_id));
  const usedTmdb = new Set((existingTmdb ?? []).map((row: any) => row.tmdb_id));
  const batchMovieLens = new Set<number>();
  const batchTmdb = new Set<number>();
  const unique = valid.filter((candidate) => {
    if (usedMovieLens.has(candidate.movielens_id) || usedTmdb.has(candidate.tmdb_id)
      || batchMovieLens.has(candidate.movielens_id) || batchTmdb.has(candidate.tmdb_id)) return false;
    batchMovieLens.add(candidate.movielens_id);
    batchTmdb.add(candidate.tmdb_id);
    return true;
  });
  if (!unique.length) return json({ success: true, operation: 'expand_catalog', inserted: 0, skipped: valid.length });
  const { error } = await adminClient.from('movies').insert(unique.map((candidate) => ({
    movielens_id: candidate.movielens_id,
    tmdb_id: candidate.tmdb_id,
    title: candidate.title,
    genres: Array.isArray(candidate.genres) ? candidate.genres : [],
    release_year: typeof candidate.release_year === 'number' ? candidate.release_year : null,
    metadata: {
      movielens_average_rating: candidate.movielens_average_rating,
      movielens_rating_count: candidate.movielens_rating_count,
      movielens_weighted_rating: candidate.movielens_weighted_rating,
    },
  })));
  if (error) return json({ success: false, reason_code: 'database_insert_failed' }, 503);
  return json({ success: true, operation: 'expand_catalog', inserted: unique.length, skipped: valid.length - unique.length });
}

export async function handleCatalogAdmin(request: Request, dependencies: Dependencies) {
  if (request.method !== 'POST') return json({ success: false, reason_code: 'method_not_allowed' }, 405);
  if (!dependencies.config.enabled) return json({ success: false, reason_code: 'catalog_admin_disabled' }, 503);
  if (!dependencies.config.adminSecret) return json({ success: false, reason_code: 'admin_secret_not_configured' }, 503);
  if (request.headers.get('x-catalog-admin-secret') !== dependencies.config.adminSecret) return json({ success: false, reason_code: 'unauthorized' }, 401);
  const token = bearer(request.headers.get('Authorization'));
  if (!token || !await dependencies.authenticate(token)) return json({ success: false, reason_code: 'unauthorized' }, 401);
  let body: any;
  try {
    const raw = await request.text();
    if (raw.length > 100_000) return json({ success: false, reason_code: 'request_too_large' }, 413);
    body = JSON.parse(raw);
  } catch { return json({ success: false, reason_code: 'invalid_json' }, 400); }
  if (!body || typeof body.action !== 'string') return json({ success: false, reason_code: 'invalid_action' }, 400);
  if (body.action === 'validate_catalog') {
    const { count, error } = await dependencies.adminClient.from('movies').select('id', { count: 'exact', head: true });
    return error ? json({ success: false, reason_code: 'database_unavailable' }, 503) : json({ success: true, operation: body.action, movie_count: count ?? 0 });
  }
  if (body.action === 'list_movielens_ids') return listMovieLensIds(dependencies.adminClient, body.offset ?? 0, body.limit ?? 500);
  if (body.action === 'list_movielens_metadata') return listMovieLensMetadata(dependencies.adminClient, body.offset ?? 0, body.limit ?? 500);
  if (body.action === 'list_tmdb_metadata') return listTmdbMetadata(dependencies.adminClient, body.offset ?? 0, body.limit ?? 500);
  if (body.action === 'movielens_ratings') return applyMovieLens(dependencies.adminClient, body.entries);
  if (body.action === 'tmdb_metadata') {
    if (!dependencies.config.tmdbEnabled || !dependencies.config.tmdbToken) return json({ success: false, reason_code: 'tmdb_disabled' }, 503);
    const userId = dependencies.getUserId ? await dependencies.getUserId(token) : null;
    if (!userId || !await isProviderAllowed(dependencies.adminClient, userId, 'tmdb')) return json({ success: false, reason_code: 'provider_not_allowlisted' }, 403);
    return enrichTmdb(dependencies.adminClient, dependencies.tmdbClient, body.offset ?? 0, body.limit ?? 5, body.tmdb_ids);
  }
  if (body.action === 'expand_catalog') return expandCatalog(dependencies.adminClient, body.candidates);
  return json({ success: false, reason_code: 'unsupported_action' }, 400);
}

const deno = (globalThis as typeof globalThis & { Deno?: any }).Deno;
if (deno?.serve) {
  deno.serve(async (request: Request) => {
    const config: CatalogConfig = {
      enabled: deno.env.get('CATALOG_ADMIN_ENABLED')?.toLowerCase() === 'true',
      adminSecret: deno.env.get('CATALOG_ADMIN_SECRET') ?? '',
      tmdbEnabled: deno.env.get('TMDB_ENABLED')?.toLowerCase() === 'true',
      tmdbToken: deno.env.get('TMDB_READ_ACCESS_TOKEN') ?? '',
      supabaseUrl: deno.env.get('SUPABASE_URL') ?? '',
      anonKey: deno.env.get('SUPABASE_ANON_KEY') ?? '',
      serviceRoleKey: deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '',
    };
    if (!config.supabaseUrl || !config.anonKey || !config.serviceRoleKey) return json({ success: false, reason_code: 'server_not_configured' }, 503);
    const { createClient } = await import('https://esm.sh/@supabase/supabase-js@2');
    const authClient = createClient(config.supabaseUrl, config.anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
    const adminClient = createClient(config.supabaseUrl, config.serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
    return handleCatalogAdmin(request, {
      config,
      adminClient,
      tmdbClient: createTmdbClient({ token: config.tmdbToken, enabled: config.tmdbEnabled }),
      authenticate: async (token) => { const { data, error } = await authClient.auth.getUser(token); return !error && Boolean(data.user); },
      getUserId: async (token) => { const { data, error } = await authClient.auth.getUser(token); return error ? null : data.user?.id ?? null; },
    });
  });
}
