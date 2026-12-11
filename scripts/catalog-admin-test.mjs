import { handleCatalogAdmin } from '../supabase/functions/catalog-admin/index.ts';

const requests = [];
const movie = { id: 1, movielens_id: 10, tmdb_id: 20, metadata: { title: 'Existing', movielens_average_rating: 4 } };
const chain = {
  select() { return this; },
  in() { return Promise.resolve({ data: [movie], error: null }); },
  not() { return this; },
  order() { return this; },
  range() { return Promise.resolve({ data: [movie], error: null }); },
  update(value) { requests.push(value); return { eq() { return { eq() { return Promise.resolve({ error: null }); } }; } }; },
  insert(value) { requests.push(value); return Promise.resolve({ error: null }); },
};
const adminClient = { from() { return { ...chain }; } };
function request(body, extra = {}) {
  return new Request('https://example.test', { method: 'POST', headers: { Authorization: 'Bearer test-jwt', 'x-catalog-admin-secret': 'secret', 'content-type': 'application/json', ...extra }, body: JSON.stringify(body) });
}
const dependencies = { config: { enabled: true, adminSecret: 'secret', tmdbEnabled: false, tmdbToken: '', supabaseUrl: '', anonKey: '', serviceRoleKey: '' }, authenticate: async (token) => token === 'test-jwt', getUserId: async () => '11111111-1111-4111-8111-111111111111', adminClient, tmdbClient: { getMovieDetails: async () => { throw new Error('must_not_call'); } } };
async function run(name, expected, responsePromise) { const response = await responsePromise; const result = await response.json(); if (response.status !== expected) throw new Error(`${name}: expected ${expected}, got ${response.status}`); console.log(`PASS ${name} status=${response.status} reason=${result.reason_code ?? 'none'}`); }
await run('method rejected', 405, handleCatalogAdmin(new Request('https://example.test', { method: 'GET' }), dependencies));
await run('disabled rejected', 503, handleCatalogAdmin(request({ action: 'validate_catalog' }), { ...dependencies, config: { ...dependencies.config, enabled: false } }));
await run('wrong secret rejected', 401, handleCatalogAdmin(request({ action: 'validate_catalog' }, { 'x-catalog-admin-secret': 'wrong' }), dependencies));
await run('invalid jwt rejected', 401, handleCatalogAdmin(request({ action: 'validate_catalog' }, { Authorization: 'Bearer invalid' }), dependencies));
await run('tmdb disabled before provider call', 503, handleCatalogAdmin(request({ action: 'tmdb_metadata', offset: 0, limit: 1 }), dependencies));
await run('catalog ids are paginated', 200, handleCatalogAdmin(request({ action: 'list_movielens_ids', offset: 0, limit: 10 }), dependencies));
await run('movielens merge preserves metadata', 200, handleCatalogAdmin(request({ action: 'movielens_ratings', entries: [{ movielens_id: 10, movielens_average_rating: 3.5, movielens_rating_count: 50, movielens_weighted_rating: 3.6 }] }), dependencies));
if (!requests.some((value) => value.metadata?.title === 'Existing')) throw new Error('metadata merge did not preserve existing fields');
const expansionRequests = [];
const expansionClient = { from() { return {
  select() { return this; },
  in() { return Promise.resolve({ data: [], error: null }); },
  insert(value) { expansionRequests.push(value); return Promise.resolve({ error: null }); },
}; } };
const expansion = await handleCatalogAdmin(request({ action: 'expand_catalog', candidates: [{ movielens_id: 999, tmdb_id: 9999, title: 'New Film', genres: ['Drama'], release_year: 2020, movielens_average_rating: 4.1, movielens_rating_count: 77, movielens_weighted_rating: 4.0 }] }), { ...dependencies, adminClient: expansionClient });
const expansionBody = await expansion.json();
if (expansion.status !== 200 || expansionBody.inserted !== 1 || expansionRequests[0]?.[0]?.metadata?.movielens_rating_count !== 77) throw new Error('expansion metadata contract failed');
console.log('PASS expansion inserts validated MovieLens metadata without overwriting existing rows');
console.log(`PASS no-live-network-or-database-test updates=${requests.length}`);
