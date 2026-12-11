import React, { useEffect, useRef, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { AppHeader } from '../components/AppHeader';
import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { ScreenContainer } from '../components/ScreenContainer';
import { colors, spacing, typography } from '../theme';
import { Movie, dedupeMovieSearchResults, getTopRatedMovies, importMovieFromTmdb, movieStableKey, searchMovies } from '../services/movies';
import { getSessionEpoch } from '../services/session';
import { clearExploreSearchState, getExploreSearchState, updateExploreSearchState } from '../services/exploreState';
import { MovieSearchBar } from '../components/MovieSearchBar';
import { MoviePoster } from '../components/MoviePoster';
import { formatTmdbRating } from '../utils/movieRating';

export function ExploreScreen({ onSelect }: { onSelect: (movie: Movie) => void }) {
  const scope = String(getSessionEpoch());
  const restored = getExploreSearchState(scope);
  const listRef = useRef<FlatList<Movie>>(null);
  const [query, setQuery] = useState(restored.query);
  const [movies, setMovies] = useState<Movie[]>(restored.movies);
  const [loading, setLoading] = useState(!restored.initialized);
  const [error, setError] = useState<string | null>(restored.error);
  const [page, setPage] = useState(restored.page);
  const [hasMore, setHasMore] = useState(restored.hasMore);
  const [defaultPage, setDefaultPage] = useState(restored.defaultPage);
  const [defaultHasMore, setDefaultHasMore] = useState(restored.defaultHasMore);
  const requestId = useRef(0);
  const lastQuery = useRef(restored.query);
  const restoreOffset = useRef(restored.scrollOffset);
  const mapResults = (items: Awaited<ReturnType<typeof searchMovies>>['data']) => dedupeMovieSearchResults(items).map((item) => ({ id: item.id, title: item.title, genres: item.genres, release_year: item.release_year, metadata: { ...(item.metadata ?? {}), poster_path: item.poster_path, overview_tr: item.overview_tr, overview_language: item.overview_language, overview: item.overview }, tmdb_id: item.tmdb_id } as Movie));

  useEffect(() => {
    if (restored.initialized) {
      if (restoreOffset.current > 0) requestAnimationFrame(() => listRef.current?.scrollToOffset({ offset: restoreOffset.current, animated: false }));
      setLoading(false);
      return;
    }
    let active = true;
    void getTopRatedMovies(1, 24).then((result) => {
      if (!active || lastQuery.current) return;
      setMovies(result.data); setDefaultHasMore(result.hasMore); setLoading(false); setError(result.error);
      updateExploreSearchState(scope, { initialized: true, movies: result.data, defaultHasMore: result.hasMore, error: result.error });
    });
    return () => { active = false; };
  }, [restored.initialized, scope]);

  async function runSearch() {
    const normalized = query.trim();
    if (normalized.length < 2 || normalized === lastQuery.current) return;
    lastQuery.current = normalized;
    const id = ++requestId.current;
    setPage(1); setLoading(true); setError(null); setMovies([]);
    updateExploreSearchState(scope, { initialized: true, query: normalized, movies: [], page: 1, hasMore: false, error: null, scrollOffset: 0 });
    const result = await searchMovies(normalized);
    if (id !== requestId.current) return;
    const next = mapResults(result.data);
    setMovies(next); setHasMore(result.hasMore); setError(result.error); setLoading(false);
    updateExploreSearchState(scope, { initialized: true, query: normalized, movies: next, page: 1, hasMore: result.hasMore, error: result.error });
  }

  async function clearSearch() {
    requestId.current += 1; clearExploreSearchState(scope); setQuery(''); setHasMore(false); setError(null); lastQuery.current = ''; setDefaultPage(1); setLoading(true);
    const result = await getTopRatedMovies(1, 24);
    setMovies(result.data); setDefaultHasMore(result.hasMore); setError(result.error); setLoading(false);
    updateExploreSearchState(scope, { initialized: true, movies: result.data, defaultHasMore: result.hasMore, error: result.error });
  }

  async function loadMore() {
    if (loading) return;
    if (!lastQuery.current) {
      if (!defaultHasMore) return;
      setLoading(true);
      const nextPage = defaultPage + 1;
      const result = await getTopRatedMovies(nextPage, 24);
      setMovies((current) => {
        const ids = new Set(current.map((movie) => movie.id));
        const nextMovies = [...current, ...result.data.filter((movie) => !ids.has(movie.id))];
        updateExploreSearchState(scope, { initialized: true, movies: nextMovies, defaultPage: nextPage, defaultHasMore: result.hasMore, error: result.error });
        return nextMovies;
      });
      setDefaultPage(nextPage); setDefaultHasMore(result.hasMore); setError(result.error); setLoading(false); return;
    }
    if (!hasMore) return;
    const nextPage = page + 1; const id = ++requestId.current; setLoading(true);
    const result = await searchMovies(lastQuery.current, nextPage);
    if (id !== requestId.current) return;
    const next = mapResults(result.data);
    setMovies((current) => {
      const seen = new Set(current.map(movieStableKey));
      const nextMovies = [...current, ...next.filter((movie) => !seen.has(movieStableKey(movie)))];
      updateExploreSearchState(scope, { initialized: true, movies: nextMovies, page: nextPage, hasMore: result.hasMore, error: result.error });
      return nextMovies;
    });
    setPage(nextPage); setHasMore(result.hasMore); setError(result.error); setLoading(false);
  }

  return <ScreenContainer><KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><AppHeader title="Keşfet" subtitle="Bir sonraki favorini keşfet." /><View style={styles.search}><MovieSearchBar value={query} onChangeText={(value) => { setQuery(value); if (!value.trim()) void clearSearch(); }} onSubmit={() => void runSearch()} onClear={() => void clearSearch()} busy={loading} /></View>{!query.trim() ? <View style={styles.heading}><Text style={styles.headingTitle}>En yüksek puanlı filmler</Text><Text style={styles.headingSubtitle}>Film kataloğumuzun en beğenilenleri.</Text></View> : null}{error && !movies.length ? <ErrorState message={error} /> : <FlatList ref={listRef} data={movies} numColumns={3} keyExtractor={movieStableKey} columnWrapperStyle={styles.columns} onEndReached={() => void loadMore()} onEndReachedThreshold={0.5} onMomentumScrollEnd={(event) => updateExploreSearchState(scope, { scrollOffset: event.nativeEvent.contentOffset.y })} renderItem={({ item }) => <Pressable style={styles.card} onPress={() => { const tmdbId = item.tmdb_id; if (item.id === 0 && tmdbId) void importMovieFromTmdb(tmdbId).then((result) => { if (result.data) onSelect(result.data); }); else onSelect(item); }}><MoviePoster movie={item} style={styles.poster} /><Text numberOfLines={2} style={styles.title}>{item.title}</Text><Text style={styles.meta}>{item.release_year ?? 'Yıl yok'} · ★ {formatTmdbRating(item)}</Text></Pressable>} initialNumToRender={8} maxToRenderPerBatch={8} updateCellsBatchingPeriod={50} windowSize={7} removeClippedSubviews={Platform.OS === 'android'} ListEmptyComponent={loading ? <LoadingState /> : <EmptyState message={query.trim() ? 'Aramanla eşleşen film yok.' : 'Film kataloğu boş.'} />} keyboardShouldPersistTaps="handled" />}</KeyboardAvoidingView></ScreenContainer>;
}

const styles = StyleSheet.create({ flex: { flex: 1 }, search: { marginBottom: spacing.md }, heading: { marginBottom: spacing.md }, headingTitle: { color: colors.textPrimary, ...typography.headline }, headingSubtitle: { color: colors.textSecondary, ...typography.body, marginTop: spacing.xs }, columns: { justifyContent: 'space-between', gap: spacing.sm }, card: { width: '31.5%', marginBottom: spacing.lg }, poster: { width: '100%', aspectRatio: 2 / 3 }, title: { color: colors.textPrimary, ...typography.caption, marginTop: spacing.xs }, meta: { color: colors.textSecondary, ...typography.caption, fontSize: 11 } });
