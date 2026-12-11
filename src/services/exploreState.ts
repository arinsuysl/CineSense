import type { Movie } from './movies';

export type ExploreSearchState = {
  scope: string;
  initialized: boolean;
  query: string;
  movies: Movie[];
  page: number;
  hasMore: boolean;
  defaultPage: number;
  defaultHasMore: boolean;
  error: string | null;
  scrollOffset: number;
};

function empty(scope: string): ExploreSearchState {
  return { scope, initialized: false, query: '', movies: [], page: 1, hasMore: false, defaultPage: 1, defaultHasMore: false, error: null, scrollOffset: 0 };
}

let state = empty('');

export function getExploreSearchState(scope: string) {
  if (state.scope !== scope) state = empty(scope);
  return state;
}

export function updateExploreSearchState(scope: string, patch: Partial<Omit<ExploreSearchState, 'scope'>>) {
  getExploreSearchState(scope);
  state = { ...state, ...patch, scope };
  return state;
}

export function clearExploreSearchState(scope: string) {
  state = empty(scope);
  return state;
}
