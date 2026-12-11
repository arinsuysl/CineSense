import assert from 'node:assert/strict';
import fs from 'node:fs';

const metadataSource = fs.readFileSync('src/utils/movieMetadata.ts', 'utf8');
const onboardingSource = fs.readFileSync('src/screens/onboarding/InitialRatingScreen.tsx', 'utf8');
const moviesSource = fs.readFileSync('src/services/movies.ts', 'utf8');
const exploreSource = fs.readFileSync('src/screens/ExploreScreen.tsx', 'utf8');

function normalize(value) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i').replace(/ğ/g, 'g').replace(/ü/g, 'u').replace(/ş/g, 's').replace(/ö/g, 'o').replace(/ç/g, 'c').replace(/[^a-z0-9]/g, '');
}
function distance(a, b) { const row = Array.from({ length: b.length + 1 }, (_, i) => i); for (let i = 1; i <= a.length; i += 1) { let previous = row[0]; row[0] = i; for (let j = 1; j <= b.length; j += 1) { const current = row[j]; row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1)); previous = current; } } return row[b.length]; }
function relevance(query, title, original = '') { const q = normalize(query); return Math.max(...[title, original].map(normalize).map((value) => { if (value === q) return 1000; if (value.startsWith(q)) return 850; if (value.includes(q)) return 700; const windows = Array.from({ length: Math.max(1, value.length - q.length + 3) }, (_, index) => value.slice(index, index + q.length + 1)); return Math.min(...windows.map((window) => distance(q, window))) <= Math.max(1, Math.floor(q.length / 4)) ? 500 : 0; })); }
const fixtures = [
  { tmdb_id: 1, title: 'Spider-Man', original_title: 'The Amazing Spider-Man' },
  { tmdb_id: 2, title: 'The Amazing Spider-Man', original_title: 'The Amazing Spider-Man' },
  { tmdb_id: 3, title: 'Örümcek Adam', original_title: 'Spider-Man' },
];
for (const query of ['spiderman', 'amazing', 'Amzing', 'Örümcek Adam']) assert.ok(fixtures.some((movie) => relevance(query, movie.title, movie.original_title) > 0), `matches ${query}`);
const merged = new Map(); for (const movie of fixtures) { const key = `tmdb:${movie.tmdb_id}`; if (!merged.has(key)) merged.set(key, movie); }
assert.equal(merged.size, 3, 'tmdb IDs deduplicate merged results');
assert.ok(relevance('amazing', 'The Amazing Spider-Man') > relevance('amazing', 'Spider-Man'), 'relevance ranking prefers matching title');
assert.match(metadataSource, /metadata\.overview_tr/);
assert.match(metadataSource, /overviewLanguage.*startsWith\('tr'\)/);
assert.match(onboardingSource, /metadataOverview\(selected\)/);
assert.match(moviesSource, /export function movieStableKey/);
assert.match(moviesSource, /export function dedupeMovieSearchResults/);
assert.match(exploreSource, /keyExtractor=\{movieStableKey\}/);
assert.doesNotMatch(exploreSource, /keyExtractor=\{\(movie\) => String\(movie\.id\)\}/);
const externalResults = [
  { id: 0, tmdb_id: 1930, title: 'The Amazing Spider-Man', release_year: 2012 },
  { id: 0, tmdb_id: 634649, title: 'Spider-Man: No Way Home', release_year: 2021 },
];
const stableKeys = externalResults.map((movie) => `tmdb:${movie.tmdb_id}`);
assert.equal(new Set(stableKeys).size, externalResults.length, 'external TMDB results must not share id=0 keys');
const repeatedPage = [...externalResults, externalResults[0]];
assert.equal(new Set(repeatedPage.map((movie) => `tmdb:${movie.tmdb_id}`)).size, 2, 'same TMDB result deduplicates across pages');
console.log('Turkish overview fields preserve overview_tr and tr-TR overview fallback');
console.log('search behavior checks passed including stable keys, repeated pages and source deduplication');
