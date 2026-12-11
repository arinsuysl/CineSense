import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.8';
import { mergeTmdbMetadata } from '../_shared/movieMetadata.ts';
import { isProviderAllowed } from '../_shared/providerAccess.ts';

const TMDB_BASE = 'https://api.themoviedb.org/3';
const TIMEOUT_MS = 10_000;
const GEMINI_TIMEOUT_MS = 15_000;
const GEMINI_MODEL = 'gemini-3.5-flash-lite';
const userRequestTimes = new Map<string, number[]>();
let globalRequestTimes: number[] = [];

type Runtime = { get(name: string): string | undefined };
const deno = (globalThis as typeof globalThis & { Deno?: { env: { get: Runtime['get'] }; serve: (handler: (request: Request) => Response | Promise<Response>) => void } }).Deno;

function json(body: Record<string, unknown>, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}

function bearer(request: Request) {
  const value = request.headers.get('Authorization') ?? '';
  return value.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() ?? null;
}

function safeQuery(value: unknown) {
  return typeof value === 'string' ? value.trim().slice(0, 80) : '';
}

function safePage(value: unknown) {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 20 ? value : 1;
}

function withinSearchRateLimit(userId: string) {
  const cutoff = Date.now() - 60_000;
  globalRequestTimes = globalRequestTimes.filter((value) => value > cutoff);
  const userTimes = (userRequestTimes.get(userId) ?? []).filter((value) => value > cutoff);
  if (globalRequestTimes.length >= 10 || userTimes.length >= 5) return false;
  globalRequestTimes.push(Date.now()); userTimes.push(Date.now()); userRequestTimes.set(userId, userTimes);
  return true;
}

function foldSearch(value: unknown) {
  return typeof value === 'string' ? value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('tr-TR').replace(/ı/g, 'i').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/[^a-z0-9]/g, '') : '';
}

async function translateOverview(admin: ReturnType<typeof createClient>, userId: string, movieId: number) {
  if (Deno.env.get('AI_ENABLED')?.toLowerCase() !== 'true') return { error: 'translation_unavailable' };
  if (!await isProviderAllowed(admin, userId, 'gemini')) return { error: 'provider_not_allowlisted' };
  const key = Deno.env.get('GEMINI_API_KEY');
  if (!key) return { error: 'translation_unavailable' };
  const current = await admin.from('movies').select('id,title,genres,release_year,metadata,tmdb_id').eq('id', movieId).maybeSingle();
  if (current.error || !current.data) return { error: 'movie_not_found' };
  const metadata = (current.data.metadata && typeof current.data.metadata === 'object' ? current.data.metadata : {}) as Record<string, unknown>;
  if (typeof metadata.overview_tr === 'string' && metadata.overview_tr.trim()) return { movie: current.data, translated: false };
  const source = typeof metadata.overview_en === 'string' && metadata.overview_en.trim() ? metadata.overview_en : typeof metadata.overview === 'string' && metadata.overview.trim() && metadata.overview_language !== 'tr-TR' ? metadata.overview : '';
  if (!source) return { movie: current.data, translated: false };
  const quota = await admin.rpc('reserve_ai_daily_quota', { p_user_id: userId });
  const reservation = Array.isArray(quota.data) ? quota.data[0] : quota.data;
  if (quota.error || !reservation?.allowed || typeof reservation.request_id !== 'number') return { error: 'quota_denied' };
  let finished = false;
  try {
    const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), GEMINI_TIMEOUT_MS);
    try {
      const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify({ contents: [{ parts: [{ text: `Aşağıdaki film açıklamasını doğal Türkçeye çevir. Yeni bilgi, yorum veya spoiler ekleme. Yalnızca JSON döndür: {"overview_tr":"..."}. Film: ${String(current.data.title).slice(0, 300)}\nAçıklama: ${source.slice(0, 6000)}` }] }], generationConfig: { responseMimeType: 'application/json', responseJsonSchema: { type: 'object', properties: { overview_tr: { type: 'string', minLength: 1, maxLength: 2000 } }, required: ['overview_tr'], additionalProperties: false }, maxOutputTokens: 1024, temperature: 0.2 } }), signal: controller.signal });
      const payload = await response.json(); if (!response.ok) return { error: 'provider_error' };
      const text = payload?.candidates?.[0]?.content?.parts?.[0]?.text; let translated = ''; try { translated = typeof text === 'string' ? JSON.parse(text)?.overview_tr : ''; } catch { translated = ''; }
      if (!translated || typeof translated !== 'string' || translated.length > 2000) return { error: 'invalid_translation' };
      const latest = await admin.from('movies').select('metadata').eq('id', movieId).maybeSingle(); const latestMetadata = (latest.data?.metadata && typeof latest.data.metadata === 'object' ? latest.data.metadata : metadata) as Record<string, unknown>;
      if (typeof latestMetadata.overview_tr === 'string' && latestMetadata.overview_tr.trim()) return { movie: { ...current.data, metadata: latestMetadata }, translated: false };
      const saved = await admin.from('movies').update({ metadata: { ...latestMetadata, overview_tr: translated.trim(), overview_language: 'tr-TR', translation_source: 'gemini-3.5-flash-lite' } }).eq('id', movieId).select('id,title,genres,release_year,metadata,tmdb_id').single();
      return saved.error ? { error: 'translation_save_failed' } : { movie: saved.data, translated: true };
    } finally { clearTimeout(timer); }
  } finally { await admin.rpc('finish_ai_request', { p_request_id: reservation.request_id }); finished = true; }
}

function editDistance(a: string, b: string) { const row = Array.from({ length: b.length + 1 }, (_, index) => index); for (let i = 1; i <= a.length; i += 1) { let previous = row[0]; row[0] = i; for (let j = 1; j <= b.length; j += 1) { const current = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1)); previous = current; } } return row[b.length]; }
function relevance(query: string, title: string, original = '') { const q = foldSearch(query); return Math.max(...[title, original].map(foldSearch).filter(Boolean).map((value) => { if (value === q) return 1000; if (value.startsWith(q)) return 850; if (value.includes(q)) return 700; const windows = Array.from({ length: Math.max(1, value.length - q.length + 3) }, (_, index) => value.slice(index, index + q.length + 1)); const distance = Math.min(...windows.map((window) => editDistance(q, window))); return distance <= Math.max(1, Math.floor(q.length / 4)) ? 500 - distance * 20 : 0; }), 0); }

function catalogSearchResults(rows: any[], query: string) {
  const folded = foldSearch(query);
  return rows.filter((movie) => {
    const original = typeof movie.metadata?.original_title === 'string' ? movie.metadata.original_title : '';
    return relevance(query, movie.title, original) > 0;
  }).map((movie) => ({ id: movie.id, tmdb_id: typeof movie.tmdb_id === 'number' ? movie.tmdb_id : 0, title: movie.title, original_title: movie.metadata?.original_title ?? '', poster_path: movie.metadata?.poster_path ?? null, release_year: movie.release_year, overview_tr: movie.metadata?.overview_tr ?? '', overview_language: movie.metadata?.overview_language ?? '', overview: movie.metadata?.overview ?? '', in_catalog: true }));
}

async function tmdbRequest(path: string, token: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(`${TMDB_BASE}${path}`, {
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      signal: controller.signal,
    });
    if (!response.ok) {
      const error = new Error(`tmdb_${response.status}`) as Error & { status?: number };
      error.status = response.status;
      throw error;
    }
    return await response.json() as Record<string, unknown>;
  } finally { clearTimeout(timeout); }
}

async function handlerInternal(request: Request) {
  let runtimeStage = 'start';
  try {
  if (request.method !== 'POST') return json({ error: 'method_not_allowed' }, 405);
  const token = bearer(request);
  const url = deno?.env.get('SUPABASE_URL');
  const anonKey = deno?.env.get('SUPABASE_ANON_KEY');
  const serviceKey = deno?.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const tmdbToken = deno?.env.get('TMDB_READ_ACCESS_TOKEN');
  // Search only needs the authenticated anon client.  The service role is
  // required for the explicit import operation, so a missing admin secret must
  // not make ordinary catalog search unavailable.
  if (!token || !url || !anonKey) return json({ error: 'unauthorized' }, 401);
  runtimeStage = 'client';
  const authClient = createClient(url, anonKey, { auth: { autoRefreshToken: false, persistSession: false } });
  runtimeStage = 'auth';
  const { data: { user }, error: authError } = await authClient.auth.getUser(token);
  if (authError || !user) return json({ error: 'unauthorized' }, 401);
  if (!withinSearchRateLimit(user.id)) return json({ error: 'rate_limited' }, 429);
  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return json({ error: 'invalid_request' }, 400); }
  const operation = body.operation === 'import' ? 'import' : body.operation === 'translate' ? 'translate' : 'search';
  if (operation === 'search') {
    const query = safeQuery(body.query);
    if (query.length < 2) return json({ results: [], page: 1, has_more: false });
    const admin = serviceKey ? createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } }) : authClient;
    runtimeStage = 'catalog_query';
    let catalogRows: { data: any[] | null; error: { message?: string } | null };
    try {
      catalogRows = await admin.from('movies').select('id,tmdb_id,title,release_year,metadata').range(0, 999);
    } catch {
      return json({ error: 'catalog_query_failed', reason_code: 'catalog_query_exception', results: [] }, 503);
    }
    let catalogData = catalogRows.data ?? [];
    let catalogResults: any[];
    try { catalogResults = catalogSearchResults(catalogData, query); } catch { return json({ error: 'catalog_query_failed', reason_code: 'catalog_result_parse_failed', results: [] }, 503); }
    if (!catalogRows.error && !catalogResults.length && catalogData.length === 1000) {
      runtimeStage = 'catalog_pagination';
      for (let offset = 1000; offset < 5000 && catalogData.length === offset; offset += 1000) {
        const pageRows = await admin.from('movies').select('id,tmdb_id,title,release_year,metadata').range(offset, offset + 999);
        if (pageRows.error || !pageRows.data?.length) break;
        catalogData = [...catalogData, ...pageRows.data];
        try { catalogResults = catalogSearchResults(pageRows.data, query); } catch { return json({ error: 'catalog_query_failed', reason_code: 'catalog_result_parse_failed', results: [] }, 503); }
        if (catalogResults.length || pageRows.data.length < 1000) break;
      }
    }
    if (catalogRows.error) console.debug('movie-search catalog failure', { reason: 'catalog_query_failed' });
    if (!await isProviderAllowed(admin, user.id, 'tmdb')) return json({ results: catalogResults, source: 'catalog', page: 1, has_more: false });
    if (!tmdbToken || deno?.env.get('TMDB_ENABLED')?.toLowerCase() !== 'true') return json({ results: catalogResults, source: 'catalog', page: 1, has_more: false });
    try {
      const page = safePage(body.page);
      const searchPayloads: Record<string, unknown>[] = [];
      for (const language of ['tr-TR', 'en-US']) {
        const encoded = new URLSearchParams({ query, language, include_adult: 'false', page: String(page) });
        try { searchPayloads.push(await tmdbRequest(`/search/movie?${encoded.toString()}`, tmdbToken)); } catch (error) { console.debug('movie-search provider failure', { language, status: error && typeof error === 'object' && 'status' in error ? (error as { status?: number }).status ?? null : null, reason: error instanceof Error ? error.message.startsWith('tmdb_') ? 'provider_http_error' : 'provider_error' : 'provider_error' }); }
      }
      const providerItems = searchPayloads.flatMap((payload) => Array.isArray(payload.results) ? payload.results : []).filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null);
      const ids = providerItems.map((item) => item.id).filter((id): id is number => typeof id === 'number');
      const { data: catalog } = ids.length ? await admin.from('movies').select('id,tmdb_id,title,genres,release_year,metadata').in('tmdb_id', ids) : { data: [] };
      const byTmdb = new Map((catalog ?? []).map((movie: any) => [movie.tmdb_id, movie]));
      const results = providerItems.map((item) => {
        const tmdbId = typeof item.id === 'number' ? item.id : 0;
        const existing = byTmdb.get(tmdbId);
        return { id: existing?.id ?? 0, tmdb_id: tmdbId, title: typeof item.title === 'string' ? item.title : '', original_title: typeof item.original_title === 'string' ? item.original_title : '', poster_path: typeof item.poster_path === 'string' ? item.poster_path : null, release_year: typeof item.release_date === 'string' && /^\d{4}/.test(item.release_date) ? Number(item.release_date.slice(0, 4)) : null, overview: typeof item.overview === 'string' ? item.overview : '', in_catalog: Boolean(existing) };
      }).filter((item) => item.tmdb_id > 0 && item.title);
      const merged = new Map<string, any>();
      for (const item of [...catalogResults, ...results]) {
        const key = item.tmdb_id > 0 ? `tmdb:${item.tmdb_id}` : `catalog:${item.id}`;
        const current = merged.get(key);
        if (!current) { merged.set(key, item); continue; }
        const preferred = item.in_catalog && !current.in_catalog ? item : current;
        merged.set(key, {
          ...current,
          ...item,
          ...preferred,
          id: preferred.in_catalog ? preferred.id : current.id,
          in_catalog: Boolean(current.in_catalog || item.in_catalog),
          title: preferred.title || current.title,
          original_title: preferred.original_title || current.original_title,
          overview: current.overview || item.overview || '',
          poster_path: current.poster_path || item.poster_path || null,
        });
      }
      const ordered = [...merged.values()].sort((a, b) => relevance(query, b.title, b.original_title) - relevance(query, a.title, a.original_title) || Number(b.in_catalog) - Number(a.in_catalog) || a.title.localeCompare(b.title, 'tr'));
      const totalPages = searchPayloads.reduce((max, payload) => Math.max(max, typeof payload.total_pages === 'number' ? payload.total_pages : 1), 1);
      return json({ results: ordered, page, has_more: page < Math.min(totalPages, 20) });
    } catch { return catalogResults.length ? json({ results: catalogResults, source: 'catalog', page: 1, has_more: false }) : json({ error: 'tmdb_unavailable', reason_code: 'provider_unavailable', results: [] }, 502); }
  }
  if (operation === 'translate') {
    if (!serviceKey || typeof body.movie_id !== 'number' || !Number.isSafeInteger(body.movie_id) || body.movie_id <= 0) return json({ error: 'invalid_translation_request' }, 400);
    const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
    const result = await translateOverview(admin, user.id, body.movie_id);
    return json(result, result.error ? 503 : 200);
  }
  if (!serviceKey) return json({ error: 'import_unavailable' }, 503);
  if (!await isProviderAllowed(createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } }), user.id, 'tmdb')) return json({ error: 'provider_not_allowlisted' }, 403);
  const tmdbId = body.tmdb_id;
  if (typeof tmdbId !== 'number' || !Number.isSafeInteger(tmdbId) || tmdbId <= 0 || !tmdbToken || deno?.env.get('TMDB_ENABLED')?.toLowerCase() !== 'true') return json({ error: 'invalid_import' }, 400);
  const admin = createClient(url, serviceKey, { auth: { autoRefreshToken: false, persistSession: false } });
  const existing = await admin.from('movies').select('id,title,genres,release_year,metadata,tmdb_id').eq('tmdb_id', tmdbId).maybeSingle();
  try {
    const tr = await tmdbRequest(`/movie/${tmdbId}?language=tr-TR&append_to_response=credits`, tmdbToken);
    const en = await tmdbRequest(`/movie/${tmdbId}?language=en-US&append_to_response=credits`, tmdbToken);
    const source = { ...tr, overview_tr: tr.overview, overview_en: en.overview, original_title: en.original_title ?? tr.original_title };
    const metadata = mergeTmdbMetadata(existing.data?.metadata ?? null, source);
    const title = typeof tr.title === 'string' && tr.title ? tr.title : typeof en.title === 'string' ? en.title : null;
    if (!title || !metadata) return json({ error: 'invalid_tmdb_movie' }, 422);
    const genres = Array.isArray(tr.genres) ? tr.genres.map((g: any) => g?.name).filter((name: unknown): name is string => typeof name === 'string') : [];
    const year = typeof tr.release_date === 'string' && /^\d{4}/.test(tr.release_date) ? Number(tr.release_date.slice(0, 4)) : null;
    if (existing.data) {
      const updated = await admin.from('movies').update({ metadata, title: existing.data.title || title, genres: existing.data.genres?.length ? existing.data.genres : genres, release_year: existing.data.release_year ?? year }).eq('id', existing.data.id).select('id,title,genres,release_year,metadata,tmdb_id').single();
      return updated.error ? json({ movie: existing.data, created: false, metadata_updated: false }) : json({ movie: updated.data, created: false, metadata_updated: true });
    }
    const inserted = await admin.from('movies').insert({ tmdb_id: tmdbId, title, genres, release_year: year, metadata }).select('id,title,genres,release_year,metadata,tmdb_id').single();
    if (inserted.error) {
      const retry = await admin.from('movies').select('id,title,genres,release_year,metadata,tmdb_id').eq('tmdb_id', tmdbId).maybeSingle();
      return retry.data ? json({ movie: retry.data, created: false }) : json({ error: 'catalog_insert_failed' }, 409);
    }
    return json({ movie: inserted.data, created: true });
  } catch { return json({ error: 'tmdb_unavailable' }, 502); }
  } catch { return json({ error: 'internal_error', reason_code: runtimeStage, results: [] }, 500); }
}

async function handler(request: Request) { return handlerInternal(request); }

if (deno?.serve) deno.serve(handler);
