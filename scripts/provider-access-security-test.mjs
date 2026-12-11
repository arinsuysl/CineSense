import assert from 'node:assert/strict';
import fs from 'node:fs';
import { isProviderAllowed } from '../supabase/functions/_shared/providerAccess.ts';

const userId = '11111111-1111-4111-8111-111111111111';
let checks = 0;
async function check(name, fn) { await fn(); checks += 1; console.log(`PASS ${name}`); }

await check('allowlist allows only the provider returned by the server RPC', async () => {
  const calls = [];
  const admin = { rpc: async (name, args) => { calls.push({ name, args }); return { data: true, error: null }; } };
  assert.equal(await isProviderAllowed(admin, userId, 'gemini'), true);
  assert.equal(calls[0].name, 'check_provider_access');
  assert.equal(calls[0].args.p_user_id, userId);
  assert.equal(calls[0].args.p_provider, 'gemini');
});

await check('deny and RPC failures fail closed', async () => {
  const deny = { rpc: async () => ({ data: false, error: null }) };
  const failure = { rpc: async () => ({ data: null, error: new Error('database unavailable') }) };
  const invalid = { rpc: async () => { throw new Error('must not be called'); } };
  assert.equal(await isProviderAllowed(deny, userId, 'tmdb'), false);
  assert.equal(await isProviderAllowed(failure, userId, 'tmdb'), false);
  assert.equal(await isProviderAllowed(invalid, 'not-a-uuid', 'gemini'), false);
});

const recommendations = fs.readFileSync('supabase/functions/recommendations/index.ts', 'utf8');
const movieSearch = fs.readFileSync('supabase/functions/movie-search/index.ts', 'utf8');
const catalogAdmin = fs.readFileSync('supabase/functions/catalog-admin/index.ts', 'utf8');
const tmdbTest = fs.readFileSync('supabase/functions/tmdb-connection-test/index.ts', 'utf8');
const migration = fs.readFileSync('supabase/migrations/20261211090000_add_provider_access_allowlist.sql', 'utf8');

await check('Gemini is guarded before quota/provider work', () => {
  assert.ok(recommendations.includes("isProviderAllowed(admin, userId, 'gemini')"));
  assert.ok(recommendations.indexOf("isProviderAllowed(admin, userId, 'gemini')") < recommendations.indexOf('reservation = await reserveAiQuota'));
  assert.ok(recommendations.includes("isProviderAllowed(admin, user.id, 'gemini')"));
});

await check('all TMDB paths are guarded server-side', () => {
  assert.ok(recommendations.includes("isProviderAllowed(admin, userId, 'tmdb')"));
  assert.ok(movieSearch.includes("isProviderAllowed(admin, user.id, 'tmdb')"));
  assert.ok(movieSearch.includes("isProviderAllowed(admin, userId, 'gemini')"));
  assert.ok(catalogAdmin.includes("isProviderAllowed(dependencies.adminClient, userId, 'tmdb')"));
  assert.ok(tmdbTest.includes("isProviderAllowed(admin, data.user.id, 'tmdb')"));
});

await check('external providers stay disabled without explicit server flags', () => {
  assert.match(recommendations, /Deno\.env\.get\('TMDB_ENABLED'\)\?\.toLowerCase\(\) === 'true'/);
  assert.match(movieSearch, /deno\?\.env\.get\('TMDB_ENABLED'\)\?\.toLowerCase\(\) !== 'true'/);
  assert.match(catalogAdmin, /deno\.env\.get\('CATALOG_ADMIN_ENABLED'\)\?\.toLowerCase\(\) === 'true'/);
  assert.match(tmdbTest, /env\.get\('TMDB_ENABLED'\)\?\.toLowerCase\(\) === 'true'/);
});

await check('migration is private, service-role-only and fail-closed', () => {
  assert.match(migration, /references auth\.users\(id\) on delete cascade/);
  assert.match(migration, /enable row level security/);
  assert.match(migration, /force row level security/);
  assert.match(migration, /revoke all on private\.provider_access_allowlist from public, anon, authenticated/);
  assert.match(migration, /grant execute on function public\.check_provider_access\(uuid, text\) to service_role/);
  assert.match(migration, /else false/);
  assert.doesNotMatch(migration, /grant .*auth\.users/);
});

console.log(`${checks} provider access security checks passed`);
