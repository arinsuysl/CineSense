import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';
import { getSessionEpoch, isSessionTransitioning } from './session';
import { getMoviesByIds, type Movie } from './movies';

export type PersonalizationOperation = 'pool' | 'cinedna';
export type CineDnaAnalysis = { identity_name: string; identity_description: string; taste_tags: string[]; analysis_tr: string };
export type PoolResult = { pool: number[]; daily: Array<{ date: string; candidate_id: number }> };
export type PersonalizationResult = {
  version: 2; operation: PersonalizationOperation; source: 'gemini' | 'gemini-cache' | 'fallback';
  result: PoolResult | CineDnaAnalysis | null; available_ids?: number[]; expires_at?: string; error?: string;
  synthetic_fixture?: 'v2-catalog-120'; synthetic_demo?: boolean;
};
type Persisted = { pool?: PersonalizationResult; cinedna?: PersonalizationResult; attemptedAt?: Record<string, string>; consumedIds?: number[]; selectedMovieId?: number | null; shuffleIds?: number[]; updatedAt: string };
const PREFIX = 'cinesense.ai.v2.';
const SYNTHETIC_DEMO = process.env.EXPO_PUBLIC_SYNTHETIC_GEMINI_DEMO === 'true';
const inFlight = new Map<string, Promise<PersonalizationResult>>();
// A failed provider attempt is suppressed for the current app run. The persisted
// timestamp remains diagnostic/backoff state, but must not block an existing user
// from trying again after a later app launch when server access is enabled.
const attemptedThisAppRun = new Set<string>();
let persistQueue: Promise<void> = Promise.resolve();

function validId(value: unknown): value is number { return typeof value === 'number' && Number.isSafeInteger(value) && value > 0; }
function validPool(value: unknown): value is PoolResult {
  if (!value || typeof value !== 'object') return false;
  const item = value as PoolResult;
  return Array.isArray(item.pool) && new Set(item.pool).size === item.pool.length && item.pool.every(validId)
    && Array.isArray(item.daily) && new Set(item.daily.map((d) => d?.date)).size === item.daily.length
    && item.daily.every((d) => !!d && /^\d{4}-\d{2}-\d{2}$/.test(d.date) && validId(d.candidate_id) && item.pool.includes(d.candidate_id));
}
function validDna(value: unknown): value is CineDnaAnalysis {
  if (!value || typeof value !== 'object') return false;
  const item = value as CineDnaAnalysis;
  return typeof item.identity_name === 'string' && item.identity_name.length > 0 && item.identity_name.length <= 40
    && typeof item.identity_description === 'string' && item.identity_description.length <= 180
    && typeof item.analysis_tr === 'string' && item.analysis_tr.length <= 400
    && Array.isArray(item.taste_tags) && item.taste_tags.length <= 4 && item.taste_tags.every((tag) => typeof tag === 'string' && tag.length <= 30);
}
function validateResponse(value: unknown, operation: PersonalizationOperation): PersonalizationResult | null {
  if (!value || typeof value !== 'object') return null;
  const item = value as PersonalizationResult;
  if (item.version !== 2 || item.operation !== operation || !['gemini', 'gemini-cache', 'fallback'].includes(item.source)) return null;
  if (operation === 'cinedna' ? !validDna(item.result) && item.result !== null : !validPool(item.result)) return null;
  if (item.available_ids !== undefined && (!Array.isArray(item.available_ids) || !item.available_ids.every(validId))) return null;
  if (item.synthetic_fixture !== undefined && item.synthetic_fixture !== 'v2-catalog-120') return null;
  if (item.synthetic_fixture && !SYNTHETIC_DEMO) return null;
  if (item.synthetic_demo !== undefined && typeof item.synthetic_demo !== 'boolean') return null;
  return item;
}
async function userId() { const { data } = await supabase.auth.getUser(); return data.user?.id ?? null; }
async function readStore(id: string): Promise<Persisted> {
  try { const raw = await AsyncStorage.getItem(PREFIX + (SYNTHETIC_DEMO ? 'synthetic.catalog.v3.' : '') + id); if (!raw) return { updatedAt: new Date(0).toISOString() }; const parsed = JSON.parse(raw); return parsed && typeof parsed === 'object' ? parsed : { updatedAt: new Date(0).toISOString() }; } catch { return { updatedAt: new Date(0).toISOString() }; }
}
async function writeStore(id: string, value: Persisted, epoch: number) { if (epoch !== getSessionEpoch() || isSessionTransitioning()) return; await AsyncStorage.setItem(PREFIX + (SYNTHETIC_DEMO ? 'synthetic.catalog.v3.' : '') + id, JSON.stringify({ ...value, updatedAt: new Date().toISOString() })); }
export async function clearRecommendationCache(id?: string) { const target = id ?? await userId(); if (target) { await AsyncStorage.multiRemove([PREFIX + target, PREFIX + 'synthetic.' + target, PREFIX + 'synthetic.catalog.v2.' + target, PREFIX + 'synthetic.catalog.v3.' + target]); } }
export async function readRecommendationCache() { const id = await userId(); return id ? readStore(id) : null; }
export async function persistRecommendationState(patch: Partial<Persisted>) {
  const id = await userId();
  if (!id) return;
  const epoch = getSessionEpoch();
  const task = persistQueue.then(async () => { const current = await readStore(id); await writeStore(id, { ...current, ...patch }, epoch); });
  persistQueue = task.catch(() => undefined);
  await task;
}

export async function requestPersonalization(operation: PersonalizationOperation, consumedIds: number[] = []): Promise<PersonalizationResult> {
  const epoch = getSessionEpoch();
  if (isSessionTransitioning()) return { version: 2, operation, source: 'fallback', result: operation === 'cinedna' ? null : { pool: [], daily: [] }, error: 'Oturum değişiyor' };
  const id = await userId();
  if (!id || epoch !== getSessionEpoch()) return { version: 2, operation, source: 'fallback', result: operation === 'cinedna' ? null : { pool: [], daily: [] }, error: 'Oturum değişti' };
  const key = `${id}:${operation}`;
  const store = await readStore(id);
  const cached = operation === 'pool' ? store.pool : store.cinedna;
  if (cached && validateResponse(cached, operation) && Date.parse(cached.expires_at ?? '') > Date.now() && (cached.source === 'gemini' || cached.source === 'gemini-cache')) return cached;
  const attemptKey = operation;
  if (!cached && attemptedThisAppRun.has(`${id}:${attemptKey}`)) {
    return { version: 2, operation, source: 'fallback', result: operation === 'cinedna' ? null : { pool: [], daily: [] }, error: 'AI sonucu mevcut değil' };
  }
  const current = inFlight.get(key); if (current) return current;
  const request: Promise<PersonalizationResult> = (async () => {
    const safeConsumedIds = consumedIds.filter(validId).slice(0, 5000);
    // Keep the empty v2 request minimal so the server-controlled synthetic
    // allowlisted user can use the same mobile flow without client fixtures.
    const body = { version: 2, operation, ...(safeConsumedIds.length ? { consumed_ids: safeConsumedIds } : {}) };
    const { data, error } = await supabase.functions.invoke('recommendations', { body });
    if (epoch !== getSessionEpoch() || isSessionTransitioning()) return { version: 2 as const, operation, source: 'fallback' as const, result: operation === 'cinedna' ? null : { pool: [], daily: [] }, error: 'Oturum değişti' };
    const parsed = validateResponse(data, operation);
    if (error || !parsed) {
      attemptedThisAppRun.add(`${id}:${attemptKey}`);
      if (!cached) await writeStore(id, { ...store, attemptedAt: { ...(store.attemptedAt ?? {}), [attemptKey]: new Date().toISOString() } }, epoch);
      return cached && validateResponse(cached, operation) ? cached : { version: 2 as const, operation, source: 'fallback' as const, result: operation === 'cinedna' ? null : { pool: [], daily: [] }, error: error?.message ?? 'Geçersiz öneri yanıtı' };
    }
    const normalized = parsed.synthetic_fixture === 'v2-catalog-120' ? await mapSyntheticResult(parsed, operation) : parsed;
    const next = operation === 'pool' ? { ...store, pool: normalized } : { ...store, cinedna: normalized };
    await writeStore(id, next, epoch); return normalized;
  })().finally(() => inFlight.delete(key));
  inFlight.set(key, request); return request;
}

async function mapSyntheticResult(result: PersonalizationResult, operation: PersonalizationOperation): Promise<PersonalizationResult> {
  if (operation === 'cinedna' || !validPool(result.result)) return { ...result, synthetic_demo: true };
  // Synthetic responses already contain real public.movies IDs. Resolve those
  // exact IDs only; never substitute by catalog order.
  const ids = [...new Set([
    ...result.result.pool,
    ...result.result.daily.map((item) => item.candidate_id),
    ...(result.available_ids ?? []),
  ])];
  const catalog = await getMoviesByIds(ids);
  const validCatalogIds = new Set(catalog.data.map((movie) => movie.id));
  const pool = result.result.pool.filter((id) => validCatalogIds.has(id));
  const daily = result.result.daily.filter((item) => validCatalogIds.has(item.candidate_id));
  const available_ids = result.available_ids?.filter((id) => validCatalogIds.has(id));
  return { ...result, synthetic_demo: true, available_ids, result: { pool: [...new Set(pool)], daily } };
}
export async function getPersonalizedMovies(operation: PersonalizationOperation, consumedIds: number[] = []) {
  const result = await requestPersonalization(operation, consumedIds);
  if (!validPool(result.result)) return { ...result, movies: [] as Movie[] };
  const ids = result.available_ids?.length ? result.available_ids : result.result.pool;
  if (!ids.length) return { ...result, movies: [] as Movie[], error: result.error ?? null };
  const { data, error } = await supabase.from('movies').select('id,title,genres,release_year,metadata').in('id', [...new Set(ids)].slice(0, 100));
  return { ...result, movies: (data ?? []) as Movie[], error: result.error ?? error?.message ?? null };
}
export async function primePersonalization() {
  const pool = await requestPersonalization('pool');
  // The server quota lock is per user, so these calls intentionally remain sequential.
  const cinedna = await requestPersonalization('cinedna');
  return { pool, cinedna };
}
