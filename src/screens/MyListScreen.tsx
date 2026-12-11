import React, { useEffect, useMemo, useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { AppHeader } from '../components/AppHeader';
import { MoviePoster } from '../components/MoviePoster';
import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { ScreenContainer } from '../components/ScreenContainer';
import { colors, borderRadius, spacing, typography } from '../theme';
import { Movie, MovieListStatus, getMyList, getMyRatings } from '../services/movies';
import { translateGenres } from '../utils/genres';

type SortKey = 'latest' | 'title' | 'rating-desc' | 'rating-asc' | 'year';
type ListMovie = Movie & { userRating: number | null; originalIndex: number };

export function MyListScreen({ onSelect, initialStatus = 'watched', onStatusChange }: { onSelect: (movie: Movie) => void; initialStatus?: MovieListStatus; onStatusChange?: (status: MovieListStatus) => void }) {
  const [status, setStatus] = useState<MovieListStatus>(initialStatus);
  const [movies, setMovies] = useState<ListMovie[]>([]);
  const [counts, setCounts] = useState({ watchlist: 0, watched: 0 });
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<SortKey>('latest');
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true); setError(null);
    void Promise.all([getMyList(status), getMyRatings(), getMyList(status === 'watchlist' ? 'watched' : 'watchlist')]).then(([current, ratings, other]) => {
      if (!active) return;
      setError(current.error || ratings.error || other.error);
      const ratingMap = new Map(ratings.data.map((item) => [item.movie_id, item.rating]));
      setMovies(current.data.map((movie, index) => ({ ...movie, userRating: ratingMap.get(movie.id) ?? null, originalIndex: index })));
      setCounts(status === 'watchlist' ? { watchlist: current.data.length, watched: other.data.length } : { watchlist: other.data.length, watched: current.data.length });
      setLoading(false);
    });
    return () => { active = false; };
  }, [status]);

  useEffect(() => { setSort('latest'); onStatusChange?.(status); }, [status, onStatusChange]);
  const visibleMovies = useMemo(() => { const normalized = query.trim().toLocaleLowerCase('tr-TR'); return movies.filter((movie) => !normalized || movie.title.toLocaleLowerCase('tr-TR').includes(normalized)).sort((a, b) => { if (sort === 'title') return a.title.localeCompare(b.title, 'tr'); if (sort === 'rating-desc' || sort === 'rating-asc') { if (a.userRating === null && b.userRating !== null) return 1; if (a.userRating !== null && b.userRating === null) return -1; return ((sort === 'rating-desc' ? 1 : -1) * ((b.userRating ?? 0) - (a.userRating ?? 0))) || a.title.localeCompare(b.title, 'tr'); } if (sort === 'year') return (b.release_year ?? 0) - (a.release_year ?? 0); return b.originalIndex - a.originalIndex; }); }, [movies, query, sort]);
  const sortOptions: Array<{ key: SortKey; label: string }> = status === 'watched' ? [{ key: 'latest', label: 'En son eklenen' }, { key: 'title', label: 'Film adı' }, { key: 'rating-desc', label: 'Puanım (yüksekten düşüğe)' }, { key: 'rating-asc', label: 'Puanım (düşükten yükseğe)' }] : [{ key: 'latest', label: 'En son eklenen' }, { key: 'title', label: 'Film adı' }, { key: 'year', label: 'Çıkış yılı' }];

  return <ScreenContainer><KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}><AppHeader title="Listem" subtitle="Kişisel film arşivin." /><View style={styles.segment}><Pressable onPress={() => setStatus('watched')} style={[styles.segmentItem, status === 'watched' && styles.active]}><Text style={styles.segmentText}>İzlediklerim ({counts.watched})</Text></Pressable><Pressable onPress={() => setStatus('watchlist')} style={[styles.segmentItem, status === 'watchlist' && styles.active]}><Text style={styles.segmentText}>İzleyeceklerim ({counts.watchlist})</Text></Pressable></View><View style={styles.search}><Text style={styles.searchIcon}>⌕</Text><TextInput value={query} onChangeText={setQuery} placeholder="Listemde ara…" placeholderTextColor={colors.textSecondary} style={styles.input} /><Pressable onPress={() => setQuery('')} accessibilityLabel="Liste aramasını temizle"><Text style={styles.clear}>×</Text></Pressable></View><View style={styles.sortRow}><Text style={styles.sortLabel}>Sırala:</Text><Pressable onPress={() => setSortMenuOpen((open) => !open)} style={styles.sortMenu}><Text style={styles.sortText}>{sortOptions.find((option) => option.key === sort)?.label ?? 'En son eklenen'}</Text><Text style={styles.sortChevron}>⌄</Text></Pressable></View>{sortMenuOpen ? <View style={styles.sortMenuOptions}>{sortOptions.map((option) => <Pressable key={option.key} onPress={() => { setSort(option.key); setSortMenuOpen(false); }} style={[styles.sortOption, sort === option.key && styles.sortActive]}><Text style={styles.sortText}>{option.label}</Text></Pressable>)}</View> : null}{error ? <ErrorState message={error} /> : loading ? <LoadingState /> : <FlatList data={visibleMovies} numColumns={2} keyExtractor={(movie) => String(movie.id)} columnWrapperStyle={styles.columns} renderItem={({ item }) => <ListMovieCard movie={item} watched={status === 'watched'} onPress={() => onSelect(item)} />} initialNumToRender={6} maxToRenderPerBatch={6} updateCellsBatchingPeriod={50} windowSize={5} removeClippedSubviews={Platform.OS === 'android'} contentContainerStyle={visibleMovies.length ? undefined : styles.emptyListContent} ListEmptyComponent={ <EmptyState compact message={status === 'watched' ? 'Henüz izlediğin bir film eklemedin. Film puanladıkça kişisel film arşivin burada oluşacak.' : 'İzleme listen henüz boş. İzlemek istediğin filmleri kaydederek burada biriktirebilirsin.'} />} keyboardShouldPersistTaps="handled" />}</KeyboardAvoidingView></ScreenContainer>;
}

function ListMovieCard({ movie, watched, onPress }: { movie: ListMovie; watched: boolean; onPress: () => void }) { const genres = translateGenres(movie.genres); return <Pressable onPress={onPress} style={styles.card}><MoviePoster movie={movie} contentFit="contain" style={styles.poster} /><Text numberOfLines={2} style={styles.movieTitle}>{movie.title}</Text>{watched ? <Text style={styles.meta}>{movie.userRating === null ? 'Puanlanmadı' : `★ ${movie.userRating.toFixed(1)}`}</Text> : <Text style={styles.meta}>▱ {movie.release_year ?? 'Yıl yok'}{genres.length ? ` · ${genres[0]}` : ''}</Text>}</Pressable>; }

const styles = StyleSheet.create({ flex: { flex: 1 }, emptyListContent: { flexGrow: 1, paddingTop: spacing.sm }, segment: { flexDirection: 'row', backgroundColor: colors.surface, borderRadius: borderRadius.md, padding: spacing.xs, marginBottom: spacing.md }, segmentItem: { flex: 1, alignItems: 'center', paddingVertical: spacing.md, borderRadius: borderRadius.sm }, active: { backgroundColor: colors.primary }, segmentText: { color: colors.textPrimary, ...typography.caption }, search: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: 14, paddingHorizontal: spacing.md, marginBottom: spacing.md }, searchIcon: { color: colors.accent, fontSize: 24, marginRight: spacing.sm }, input: { flex: 1, color: colors.textPrimary, ...typography.body, paddingVertical: spacing.md }, clear: { color: colors.textSecondary, fontSize: 24 }, sortRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.sm }, sortLabel: { color: colors.textSecondary, ...typography.caption }, sortMenu: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, backgroundColor: colors.surface, borderRadius: borderRadius.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.sm }, sortChevron: { color: colors.accent, fontSize: 16 }, sortMenuOptions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginBottom: spacing.md }, sortOption: { backgroundColor: colors.surface, borderRadius: borderRadius.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.sm }, sortActive: { backgroundColor: colors.primary }, sortText: { color: colors.textPrimary, ...typography.caption }, columns: { justifyContent: 'space-between' }, card: { width: '47%', marginBottom: spacing.lg }, poster: { width: '100%', aspectRatio: 2 / 3, marginBottom: spacing.sm }, movieTitle: { color: colors.textPrimary, ...typography.label, minHeight: 36 }, meta: { color: colors.textSecondary, ...typography.caption, marginTop: spacing.xs, minHeight: 18 } });
