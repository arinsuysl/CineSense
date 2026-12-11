import assert from 'node:assert/strict';
import { clearExploreSearchState, getExploreSearchState, updateExploreSearchState } from '../src/services/exploreState.ts';

const scope = 'navigation-test-epoch';
clearExploreSearchState(scope);
const movies = [
  { id: 10, tmdb_id: 10, title: 'Batman', genres: ['Action'], release_year: 2008 },
  { id: 11, tmdb_id: 11, title: 'Batman Begins', genres: ['Action'], release_year: 2005 },
];
updateExploreSearchState(scope, { initialized: true, query: 'Batman', movies, page: 2, hasMore: true, scrollOffset: 418 });

// Simulate ExploreScreen unmounting for MovieDetail and remounting on back.
const restored = getExploreSearchState(scope);
assert.equal(restored.query, 'Batman');
assert.deepEqual(restored.movies.map((movie) => movie.id), [10, 11]);
assert.equal(restored.page, 2);
assert.equal(restored.hasMore, true);
assert.equal(restored.scrollOffset, 418);

updateExploreSearchState(scope, { scrollOffset: 512 });
assert.equal(getExploreSearchState(scope).scrollOffset, 512);
clearExploreSearchState(scope);
assert.equal(getExploreSearchState(scope).query, '');
assert.deepEqual(getExploreSearchState(scope).movies, []);
console.log('explore navigation behavior passed: query, results, pagination and scroll survive remount; explicit clear resets state');
