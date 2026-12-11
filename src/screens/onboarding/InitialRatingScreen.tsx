import React, { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { MoviePoster } from '../../components/MoviePoster';
import { MovieSearchBar } from '../../components/MovieSearchBar';
import { PrimaryButton, SecondaryButton } from '../../components/Buttons';
import { RatingStars } from '../../components/RatingStars';
import { ErrorState, LoadingState } from '../../components/States';
import { getMoviesByIds, getMyRatings, getPopularOnboardingMovies, importMovieFromTmdb, Movie, MovieSearchResult, removeRating, saveRatingAndMarkWatched, searchMovies } from '../../services/movies';
import { colors, spacing, typography } from '../../theme';
import { translateGenre } from '../../utils/genres';
import { metadataOverview, metadataValue } from '../../utils/movieMetadata';
import { formatTmdbRating } from '../../utils/movieRating';

type Props = { onBack: () => void; onComplete: () => void };
type GridMovie = Movie & { tmdb_id?: number | null; in_catalog?: boolean; original_title?: string };
function searchMovieToMovie(item: MovieSearchResult): GridMovie { return { ...item, metadata: { ...(item.metadata ?? {}), poster_path: item.poster_path ?? undefined, overview_tr: item.overview_tr ?? undefined, overview: item.overview ?? undefined, overview_language: item.overview_language ?? undefined } }; }

export function InitialRatingScreen({ onBack, onComplete }: Props) {
  const [movies, setMovies] = useState<GridMovie[]>([]); const [popularMovies, setPopularMovies] = useState<GridMovie[]>([]); const [selected, setSelected] = useState<GridMovie | null>(null); const [rating, setRating] = useState(0); const [descriptionExpanded, setDescriptionExpanded] = useState(false); const [ratings, setRatings] = useState<Record<number, number>>({}); const [ratedTitles, setRatedTitles] = useState<Record<number, string>>({}); const [query, setQuery] = useState(''); const [loading, setLoading] = useState(true); const [searching, setSearching] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0); const metadataRequestId = useRef(0); const metadataCache = useRef(new Map<number, ReturnType<typeof importMovieFromTmdb>>()); const lastQuery = useRef(''); const genres = useMemo(() => selected?.genres?.map(translateGenre).join(' · '), [selected]);
  useEffect(() => { let active = true; async function load() { const [popular, existing] = await Promise.all([getPopularOnboardingMovies(20), getMyRatings()]); if (!active) return; if (popular.error || existing.error) { setError(popular.error ?? existing.error); setLoading(false); return; } const ratedMovies = await getMoviesByIds(existing.data.map((item) => item.movie_id)); if (!active) return; if (ratedMovies.error) { setError(ratedMovies.error); setLoading(false); return; } const existingRatings: Record<number, number> = {}; existing.data.forEach((item) => { existingRatings[item.movie_id] = item.rating; }); const movieById = new Map(ratedMovies.data.map((movie) => [movie.id, movie])); setRatings(existingRatings); setRatedTitles(Object.fromEntries(existing.data.map((item) => [item.movie_id, movieById.get(item.movie_id)?.title ?? 'Film adı mevcut değil']))); setPopularMovies(popular.data); setMovies(popular.data); setLoading(false); } void load(); return () => { active = false; }; }, []);
  async function runSearch() { const normalized = query.trim(); if (normalized.length < 2 || normalized === lastQuery.current) return; lastQuery.current = normalized; closePanel(); const id = ++requestId.current; setSearching(true); setError(null); const result = await searchMovies(normalized); if (id !== requestId.current) return; setSearching(false); if (result.error) { setError(result.error); return; } setMovies(result.data.map(searchMovieToMovie)); }
  async function enrichSelectedMovie(movie: GridMovie, requestId: number) {
    if (!movie.tmdb_id) return;
    const cached = metadataCache.current.get(movie.tmdb_id); const request = cached ?? importMovieFromTmdb(movie.tmdb_id); if (!cached) metadataCache.current.set(movie.tmdb_id, request); const imported = await request;
    if (requestId !== metadataRequestId.current || !imported.data) return;
    const importedMovie = imported.data as GridMovie;
    setSelected((current) => {
      if (!current || current.tmdb_id !== movie.tmdb_id) return current;
      return { ...current, ...importedMovie, metadata: { ...(current.metadata ?? {}), ...(importedMovie.metadata ?? {}) } };
    });
  }
  function selectMovie(movie: GridMovie) {
    if (busy) return;
    if (!ratings[movie.id] && Object.keys(ratings).length >= 10) {
      setError('10/10 film puanına ulaştın. Mevcut puanlarını değiştirebilirsin.');
      return;
    }
    setError(null);
    const requestId = ++metadataRequestId.current;
    setSelected(movie);
    setRating(ratings[movie.id] ?? 0);
    setDescriptionExpanded(false);
    if (movie.tmdb_id) void enrichSelectedMovie(movie, requestId);
  }
  function closePanel() { if (busy) return; setSelected(null); setRating(0); setDescriptionExpanded(false); }
  async function saveSelected() {
    if (!selected || busy || (rating < 0.5 && !(rating === 0 && ratings[selected.id] !== undefined))) return;
    const isNewRating = ratings[selected.id] === undefined;
    if (isNewRating && Object.keys(ratings).length >= 10) {
      setError('10/10 film puanına ulaştın. Mevcut puanlarını değiştirebilirsin.');
      return;
    }
    setBusy(true); setError(null);
    let movie = selected;
    if (!movie.id && movie.tmdb_id) {
      const imported = await importMovieFromTmdb(movie.tmdb_id);
      if (imported.data) movie = imported.data;
      else { setBusy(false); setError(imported.error ?? 'Film kataloğa eklenemedi.'); return; }
      setMovies((current) => current.map((item) => item.tmdb_id === movie.tmdb_id ? { ...item, ...movie } : item));
    }
    const result = rating === 0 ? await removeRating(movie.id) : await saveRatingAndMarkWatched(movie.id, rating);
    setBusy(false);
    if (result.error) { setError(result.error); return; }
    if (rating === 0) {
      setRatings((current) => { const next = { ...current }; delete next[movie.id]; return next; });
      setRatedTitles((current) => { const next = { ...current }; delete next[movie.id]; return next; });
    } else {
      setRatings((current) => ({ ...current, [movie.id]: rating }));
      setRatedTitles((current) => ({ ...current, [movie.id]: movie.title }));
    }
    closePanel();
  }
  if (loading) return <LoadingState label="Film adayları hazırlanıyor…" />;
  const originalTitle = selected ? metadataValue(selected, ['original_title']) : null;
  const director = selected ? metadataValue(selected, ['director']) : null;
  const cast = selected && Array.isArray(selected.metadata?.cast) ? selected.metadata.cast.slice(0, 3) : [];
  const overview = selected ? metadataOverview(selected) : null;
  return <View style={styles.safe}><View style={styles.container}><Pressable accessibilityRole="button" accessibilityLabel="Geri" onPress={onBack} style={styles.backButton}><Text style={styles.backText}>‹  Geri</Text></Pressable><Text style={styles.title}>Film zevkini seç</Text><Text style={styles.subtitle}>İzlediğin filmleri ara, seç ve puanla.</Text><MovieSearchBar value={query} onChangeText={(value) => { setQuery(value); if (!value.trim()) { lastQuery.current = ''; requestId.current += 1; setSearching(false); setError(null); setMovies(popularMovies); closePanel(); } }} onSubmit={() => void runSearch()} onClear={() => { setQuery(''); lastQuery.current = ''; requestId.current += 1; setSearching(false); setError(null); setMovies(popularMovies); closePanel(); }} busy={searching} /><Text style={styles.progress}>{Object.keys(ratings).length} / 10 film puanlandı · En az 5 film gerekli</Text>{Object.keys(ratedTitles).length ? <Text style={styles.ratedTitles}>Seçtiklerin: {Object.values(ratedTitles).join(' · ')}</Text> : null}{error ? <Text style={styles.error}>{error}</Text> : null}{searching ? <Text style={styles.searching}>Aranıyor…</Text> : null}<FlatList data={movies} keyExtractor={(movie, index) => movie.tmdb_id ?? movie.id ? String(movie.tmdb_id ?? movie.id) : String(index)} numColumns={3} columnWrapperStyle={styles.row} contentContainerStyle={styles.grid} renderItem={({ item }) => <Pressable onPress={() => selectMovie(item)} style={styles.tile}><MoviePoster movie={item} style={styles.poster} /><Text style={styles.movieTitle} numberOfLines={2}>{item.title}</Text><Text style={styles.year}>{item.release_year ?? 'Yıl bilgisi yok'} · ★ {formatTmdbRating(item)}</Text></Pressable>} ListEmptyComponent={<Text style={styles.empty}>Yeni bir film ara.</Text>} />{selected ? <View style={styles.panelOverlay}><Pressable accessibilityLabel="Puanlama panelini kapat" onPress={closePanel} style={styles.panelBackdrop} /><ScrollView style={styles.selectedPanel} contentContainerStyle={[styles.panelContent, { paddingBottom: spacing.md }]} keyboardShouldPersistTaps="handled"><View style={styles.sheetHeader}><View style={styles.handle} /><Pressable accessibilityLabel="Puanlama panelini kapat" onPress={closePanel} style={styles.closeButton}><Text style={styles.closeText}>×</Text></Pressable></View><View style={styles.identityRow}><MoviePoster movie={selected} style={styles.selectedPoster} /><View style={styles.selectedInfo}><Text style={styles.selectedTitle}>{selected.title}</Text>{originalTitle && originalTitle !== selected.title ? <Text style={styles.originalTitle}>{String(originalTitle)}</Text> : null}<Text style={styles.meta}>{selected.release_year ?? 'Yıl bilgisi yok'}{genres ? ' · ' + genres : ''}</Text><Text style={styles.meta}>Yönetmen: {director ? String(director) : 'Bilgi mevcut değil'}</Text><Text style={styles.meta}>Oyuncular: {cast.length ? cast.join(', ') : 'Bilgi mevcut değil'}</Text></View></View><Pressable onPress={() => overview && setDescriptionExpanded((value) => !value)} disabled={!overview} style={styles.aboutHeader}><Text style={styles.aboutTitle}>Film hakkında</Text><Text style={styles.aboutChevron}>{overview ? (descriptionExpanded ? '⌃' : '⌄') : ''}</Text></Pressable>{descriptionExpanded && overview ? <Text style={styles.description}>{overview}</Text> : null}{!overview ? <Text style={styles.description}>Film açıklaması mevcut değil</Text> : null}<View style={styles.ratingSection}><RatingStars value={rating} interactive onChange={setRating} /><Text style={styles.rating}>{rating ? rating.toFixed(1) + ' / 5.0' : 'Puan seçilmedi'}</Text></View><PrimaryButton label={busy ? 'Kaydediliyor…' : 'Puanı kaydet'} onPress={() => void saveSelected()} disabled={busy || (rating < 0.5 && !(rating === 0 && ratings[selected?.id ?? -1] !== undefined))} /></ScrollView></View> : null}{Object.keys(ratings).length >= 5 ? <SecondaryButton label="CineDNA oluştur" onPress={onComplete} disabled={busy} /> : null}</View></View>;


}
const styles = StyleSheet.create({ safe: { flex: 1, backgroundColor: colors.background }, backButton: { minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center', paddingHorizontal: spacing.xs }, backText: { color: colors.accent, ...typography.body, fontWeight: '600' }, container: { flex: 1, backgroundColor: colors.background, padding: spacing.lg, gap: spacing.sm }, state: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg, backgroundColor: colors.background, gap: spacing.md }, title: { color: colors.textPrimary, ...typography.headline, textAlign: 'center' }, subtitle: { color: colors.textSecondary, ...typography.body, textAlign: 'center' }, progress: { color: colors.accent, ...typography.body, textAlign: 'center' }, ratedTitles: { color: colors.textSecondary, ...typography.caption, textAlign: 'center' }, searching: { color: colors.textPrimary, fontSize: 16, lineHeight: 22, textAlign: 'center' }, error: { color: colors.danger, ...typography.caption, textAlign: 'center' }, grid: { gap: spacing.md, paddingVertical: spacing.sm }, row: { gap: spacing.sm }, tile: { flex: 1, maxWidth: '32%', gap: spacing.xs }, poster: { width: '100%', aspectRatio: 2 / 3 }, movieTitle: { color: colors.textPrimary, ...typography.body }, year: { color: colors.textSecondary, ...typography.caption }, empty: { color: colors.textSecondary, ...typography.body, textAlign: 'center', padding: spacing.lg }, panelOverlay: { ...StyleSheet.absoluteFill, justifyContent: 'flex-end' }, panelBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(0,0,0,0.32)' }, selectedPanel: { maxHeight: '88%', backgroundColor: colors.surface, borderTopColor: colors.border, borderTopWidth: 1, paddingHorizontal: spacing.md, borderTopLeftRadius: 18, borderTopRightRadius: 18 }, panelContent: { gap: spacing.sm }, sheetHeader: { height: 30, alignItems: 'center', justifyContent: 'center' }, handle: { width: 42, height: 4, borderRadius: 2, backgroundColor: colors.border }, closeButton: { position: 'absolute', right: 0, top: 2, minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center' }, closeText: { color: colors.textSecondary, fontSize: 28, lineHeight: 30 }, identityRow: { flexDirection: 'row', gap: spacing.md }, selectedPoster: { width: 80, aspectRatio: 2 / 3 }, selectedInfo: { flex: 1, gap: spacing.xs, minWidth: 0, justifyContent: 'center' }, selectedTitle: { color: colors.textPrimary, ...typography.body, fontWeight: '700' }, originalTitle: { color: colors.textSecondary, ...typography.caption, fontStyle: 'italic' }, meta: { color: colors.textSecondary, ...typography.caption }, aboutHeader: { marginTop: spacing.sm, minHeight: 40, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', borderTopColor: colors.border, borderTopWidth: 1 }, aboutTitle: { color: colors.textPrimary, ...typography.body, fontWeight: '600' }, aboutChevron: { color: colors.accent, fontSize: 20 }, ratingSection: { alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.sm }, description: { color: colors.textSecondary, ...typography.caption }, more: { color: colors.accent, ...typography.caption }, rating: { color: colors.gold, ...typography.caption } });
