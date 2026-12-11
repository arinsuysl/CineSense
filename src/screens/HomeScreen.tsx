import React, { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Animated, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { GuestMenu, UserGlyph } from '../components/GuestMenu';
import { MoviePoster } from '../components/MoviePoster';
import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { PrimaryButton } from '../components/Buttons';
import { colors, borderRadius, spacing, typography } from '../theme';
import { Movie, getExcludedMovieIds, getLocalRecommendationPool, getLocalRecommendationState, getMovieListSnapshot, getMoviesByIds, getMyList, saveListStatus, subscribeLocalRecommendationState, subscribeMovieList, updateLocalRecommendationState } from '../services/movies';
import { getPersonalizedMovies, persistRecommendationState, readRecommendationCache } from '../services/recommendations';
import { translateGenres } from '../utils/genres';
import { metadataNumber, metadataValue } from '../utils/movieMetadata';
import { formatTmdbRating } from '../utils/movieRating';
import { AccountDeletionResult, SessionChangeResult } from '../services/session';
import { useReducedMotion } from '../hooks/useReducedMotion';

export function HomeScreen({ onSelect, onCurrentMovieChange, selectedMovie, onStartNewSession, onDeleteAccount }: { onSelect: (movie: Movie) => void; onCurrentMovieChange?: (movie: Movie) => void; selectedMovie?: Movie | null; onStartNewSession: () => Promise<SessionChangeResult>; onDeleteAccount: () => Promise<AccountDeletionResult> }) {
  const recommendationState = useSyncExternalStore(subscribeLocalRecommendationState, getLocalRecommendationState, getLocalRecommendationState);
  const listSnapshot = useSyncExternalStore(subscribeMovieList, getMovieListSnapshot, getMovieListSnapshot);
  const { candidates, currentIndex, poolOffset, poolHasMore, poolLoading, excludedIds, recentIds, loading, error } = recommendationState;
  const [guestMenuVisible, setGuestMenuVisible] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const reducedMotion = useReducedMotion();
  const shuffleScale = useRef(new Animated.Value(1)).current;
  const saveScale = useRef(new Animated.Value(1)).current;
  const movieFade = useRef(new Animated.Value(1)).current;
  const [shuffleMessage, setShuffleMessage] = useState<string | null>(null);
  const movie = candidates[currentIndex];

  useEffect(() => {
    if (!movie) return;
    if (reducedMotion) { movieFade.setValue(1); return; }
    movieFade.setValue(0);
    const animation = Animated.timing(movieFade, { toValue: 1, duration: 200, useNativeDriver: true });
    animation.start();
    return () => animation.stop();
  }, [movie?.id, movieFade, reducedMotion]);

  useEffect(() => {
    if (movie) setSaved(listSnapshot.watchlist.includes(movie.id));
  }, [movie?.id, listSnapshot.watchlist]);

  useEffect(() => {
    if (candidates.length || !loading) return;
    let active = true;
    void getMyList('watchlist');
    void getExcludedMovieIds().then(async (excludedResult) => {
      if (excludedResult.error) {
        if (active) updateLocalRecommendationState((current) => ({ ...current, error: excludedResult.error, loading: false }));
        return;
      }
      const personalized = await getPersonalizedMovies('pool', [...excludedResult.data]);
      const result = personalized.error && !personalized.movies.length
        ? await getLocalRecommendationPool(0, excludedResult.data, 50)
        : { data: personalized.movies, nextOffset: 0, hasMore: false, error: personalized.error };
      let next = result.data;
      const dailyDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date());
      const dailyId = personalized.result && typeof personalized.result === 'object' && 'daily' in personalized.result
        ? personalized.result.daily.find((item) => item.date === dailyDate)?.candidate_id ?? null : null;
      if (dailyId && !next.some((candidate) => candidate.id === dailyId)) {
        const daily = await getMoviesByIds([dailyId]);
        if (daily.data.length) next = [daily.data[0], ...next];
      }
      const persisted = await readRecommendationCache();
      const persistedId = persisted?.selectedMovieId;
      if (persistedId && !next.some((candidate) => candidate.id === persistedId)) {
        const selected = await getMoviesByIds([persistedId]);
        if (selected.data.length) next = [selected.data[0], ...next];
      }
      if (selectedMovie && !next.some((candidate) => candidate.id === selectedMovie.id)) {
        next = [selectedMovie, ...next];
      }
      if (active) {
        updateLocalRecommendationState((current) => ({
          ...current,
          candidates: next,
          poolOffset: result.nextOffset,
          poolHasMore: result.hasMore,
          excludedIds: [...excludedResult.data],
          error: next.length ? null : (result.error ?? null),
          loading: false,
          dailyMovieId: dailyId,
          recommendationSource: personalized.source === 'gemini' ? 'gemini' : personalized.source.includes('cache') ? 'cache' : 'fallback',
        }));
        const restored = persistedId ? next.find((candidate) => candidate.id === persistedId) : null;
        const initial = selectedMovie ?? restored ?? (dailyId ? next.find((candidate) => candidate.id === dailyId) : next[0]);
        if (initial) {
          updateLocalRecommendationState((current) => ({ ...current, currentIndex: Math.max(0, next.findIndex((candidate) => candidate.id === initial.id)) }));
          onCurrentMovieChange?.(initial);
        }
      }
    });
    return () => { active = false; };
  }, [candidates.length, loading, selectedMovie]);

  useEffect(() => {
    if (!selectedMovie || !candidates.length) return;
    const selectedIndex = candidates.findIndex((candidate) => candidate.id === selectedMovie.id);
    if (selectedIndex >= 0 && selectedIndex !== currentIndex) updateLocalRecommendationState((current) => ({ ...current, currentIndex: selectedIndex }));
  }, [candidates, selectedMovie?.id]);

  const metadataGenres = movie ? metadataValue(movie, ['genres']) : null;
  const genres = useMemo(() => translateGenres(movie?.genres?.length ? movie.genres : Array.isArray(metadataGenres) ? metadataGenres.filter((value): value is string => typeof value === 'string') : []), [movie, metadataGenres]);
  const rating = movie ? metadataNumber(movie, ['vote_average', 'tmdb_rating', 'rating', 'average_rating']) : null;
  const runtime = movie ? metadataNumber(movie, ['runtime', 'runtime_minutes', 'duration', 'duration_minutes']) : null;

  function changeMovie(nextIndex: number) {
    if (!candidates.length) return;
    setSaved(false);
    setSaveError(null);
    updateLocalRecommendationState((current) => ({ ...current, currentIndex: (nextIndex + current.candidates.length) % current.candidates.length }));
    void persistRecommendationState({ selectedMovieId: candidates[(nextIndex + candidates.length) % candidates.length]?.id, shuffleIds: [...new Set([...recentIds, candidates[(nextIndex + candidates.length) % candidates.length]?.id].filter((id): id is number => typeof id === 'number'))] });
  }

  async function shuffle() {
    if (poolLoading || !candidates.length) return;
    setShuffleMessage(null);
    const currentMovieId = candidates[currentIndex]?.id;
    const recentSet = new Set(recentIds);
    if (currentMovieId) recentSet.add(currentMovieId);
    const available = candidates
      .map((candidate, index) => ({ candidate, index }))
      .filter(({ candidate }) => candidate.id !== currentMovieId && !recentSet.has(candidate.id));
    if (available.length) {
      const selected = available[Math.floor(Math.random() * available.length)];
      recentSet.add(selected.candidate.id);
      updateLocalRecommendationState((current) => ({ ...current, recentIds: [...recentSet] }));
      void persistRecommendationState({ shuffleIds: [...recentSet], consumedIds: [...recentSet] });
      onCurrentMovieChange?.(selected.candidate);
      changeMovie(selected.index);
      return;
    }
    if (!poolHasMore) {
      return;
    }
    updateLocalRecommendationState((current) => ({ ...current, poolLoading: true }));
    const result = await getLocalRecommendationPool(poolOffset, new Set(excludedIds), 50);
    if (result.error || !result.data.length) {
      updateLocalRecommendationState((current) => ({ ...current, poolLoading: false, poolHasMore: result.hasMore, error: result.error ?? current.error }));
      return;
    }
    const nextCandidate = result.data.find((candidate) => candidate.id !== currentMovieId && !recentSet.has(candidate.id));
    const nextRecentIds = nextCandidate ? [...recentSet, nextCandidate.id] : [...recentSet];
    updateLocalRecommendationState((current) => {
      const known = new Set(current.candidates.map((candidate) => candidate.id));
      const nextCandidates = [...current.candidates, ...result.data.filter((candidate) => !known.has(candidate.id))];
      const nextIndex = nextCandidate ? nextCandidates.findIndex((candidate) => candidate.id === nextCandidate.id) : current.currentIndex;
      return { ...current, candidates: nextCandidates, currentIndex: nextIndex >= 0 ? nextIndex : current.currentIndex, poolOffset: result.nextOffset, poolHasMore: result.hasMore, poolLoading: false, recentIds: nextRecentIds };
    });
    if (nextCandidate) onCurrentMovieChange?.(nextCandidate);
  }

  function pressShuffle() {
    Animated.sequence([Animated.timing(shuffleScale, { toValue: 0.94, duration: 70, useNativeDriver: true }), Animated.spring(shuffleScale, { toValue: 1, speed: 20, bounciness: 5, useNativeDriver: true })]).start();
    void shuffle();
  }

  function animateButton(scale: Animated.Value, value: number) {
    Animated.spring(scale, { toValue: value, speed: 30, bounciness: 4, useNativeDriver: true }).start();
  }

  async function saveMovie() {
    if (!movie || saving) return;
    setSaving(true);
    setSaveError(null);
    const result = await saveListStatus(movie.id, saved ? null : 'watchlist');
    if (result.error) {
      setSaveError(result.error);
      setSaving(false);
      return;
    }
    setSaved(!saved);
    updateLocalRecommendationState((current) => ({ ...current, excludedIds: saved ? current.excludedIds.filter((id) => id !== movie.id) : [...new Set([...current.excludedIds, movie.id])] }));
    setSaving(false);
  }

  return <>
    <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.topRow}>
        <View style={styles.logo}><Text style={styles.logoCine}>Cine</Text><Text style={styles.logoSense}>Sense</Text></View>
        <Pressable accessibilityLabel="Misafir kullanıcı menüsünü aç" onPress={() => setGuestMenuVisible(true)} style={styles.profileButton}><UserGlyph size={22} /></Pressable>
      </View>
      <Text style={styles.title}>Bu akşam ne izlesek?</Text>
      <Text style={styles.subtitle}>Bir sonraki favorini birlikte keşfedelim.</Text>
      <Text style={styles.sectionTitle}>{recommendationState.recommendationSource === 'fallback' && !recommendationState.dailyMovieId ? 'Yerel film önerisi' : 'Günün kişisel seçimi'}</Text>
      {loading ? <LoadingState label="Seçimin hazırlanıyor…" /> : error && !movie ? <ErrorState message={error} /> : movie ? <>
        <Animated.View style={[styles.movieCard, { opacity: movieFade }]}><Pressable onPress={() => onSelect(movie)}>
          <MoviePoster movie={movie} variant="backdrop" style={styles.poster} />
          <View style={styles.movieInfo}><Text style={styles.movieTitle}>{movie.title}</Text><Text style={styles.meta}>{movie.release_year ?? 'Yıl yok'}{genres.length ? ` · ${genres.join(' · ')}` : ''}</Text>{rating !== null || runtime !== null ? <Text style={styles.meta}>{rating !== null ? `★ ${formatTmdbRating(movie)}` : ''}{rating !== null && runtime !== null ? '  ·  ' : ''}{runtime !== null ? `${runtime} dk` : ''}</Text> : null}</View>
          <PrimaryButton label="Filmi keşfet" onPress={() => onSelect(movie)} />
        </Pressable></Animated.View>
        <View style={styles.actions}><View style={styles.actionItem}><Animated.View style={{ transform: [{ scale: shuffleScale }] }}><Pressable accessibilityLabel="CineShuffle" onPress={pressShuffle} onPressIn={() => animateButton(shuffleScale, 0.94)} onPressOut={() => animateButton(shuffleScale, 1)} style={[styles.actionButton, styles.shuffleButton]}><Ionicons name="dice-outline" size={27} color={colors.textPrimary} /></Pressable></Animated.View><Text style={styles.actionLabel}>CineShuffle</Text>{shuffleMessage ? <Text style={styles.shuffleMessage}>{shuffleMessage}</Text> : null}</View><View style={styles.actionItem}><Animated.View style={{ transform: [{ scale: saveScale }] }}><Pressable accessibilityLabel={saved ? 'Kaydedildi' : 'Filmi kaydet'} onPress={() => void saveMovie()} onPressIn={() => animateButton(saveScale, 0.94)} onPressOut={() => animateButton(saveScale, 1)} disabled={saving} style={[styles.actionButton, saved ? styles.savedButton : styles.unsavedButton]}><Ionicons name={saved ? 'bookmark' : 'bookmark-outline'} size={27} color={saved ? colors.textPrimary : colors.accent} /></Pressable></Animated.View><Text style={[styles.actionLabel, saved && styles.savedLabel]}>{saved ? 'Kaydedildi' : 'Kaydet'}</Text></View></View>
        {saveError ? <Text style={styles.error}>{saveError}</Text> : null}
      </> : <EmptyState message="Henüz öneri bulunamadı. Keşfet'ten bir filme göz at." />}
    </ScrollView>
    <GuestMenu visible={guestMenuVisible} onClose={() => setGuestMenuVisible(false)} onStartNewSession={onStartNewSession} onDeleteAccount={onDeleteAccount} />
  </>;
}

const styles = StyleSheet.create({
  content: { paddingBottom: spacing.xxl },
  topRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: spacing.lg, marginBottom: spacing.xl },
  logo: { flexDirection: 'row' },
  logoCine: { color: colors.textPrimary, fontSize: 30, fontWeight: '800' },
  logoSense: { color: colors.accent, fontSize: 30, fontWeight: '800' },
  profileButton: { width: 44, height: 44, marginRight: spacing.md, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: '#281A40' },
  title: { color: colors.textPrimary, ...typography.title },
  subtitle: { color: colors.textSecondary, ...typography.body, marginTop: spacing.sm },
  sectionTitle: { color: colors.textPrimary, ...typography.headline, marginTop: spacing.xl, marginBottom: spacing.md },
  optional: { color: colors.textSecondary, ...typography.caption, fontWeight: '400' },
  movieCard: { backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: borderRadius.lg, padding: spacing.md, overflow: 'hidden' },
  poster: { height: 230, borderRadius: borderRadius.md, marginBottom: spacing.md },
  movieInfo: { marginBottom: spacing.md },
  movieTitle: { color: colors.textPrimary, ...typography.headline },
  meta: { color: colors.textSecondary, ...typography.body, marginTop: spacing.xs },
  actions: { flexDirection: 'row', justifyContent: 'space-around', alignItems: 'center', marginTop: spacing.lg },
  actionItem: { alignItems: 'center', minWidth: 82 },
  actionLabel: { color: colors.textSecondary, ...typography.caption, marginTop: spacing.xs },
  actionButton: { width: 60, height: 60, borderRadius: borderRadius.md, alignItems: 'center', justifyContent: 'center' },
  shuffleButton: { backgroundColor: colors.primary },
  unsavedButton: { backgroundColor: '#1E172B', borderColor: colors.accent, borderWidth: 1.5 },
  savedButton: { backgroundColor: colors.accent },
  savedLabel: { color: colors.accent },
  shuffleHint: { color: colors.accent, ...typography.caption, textAlign: 'center', marginTop: spacing.xs },
  shuffleMessage: { color: colors.textSecondary, ...typography.caption, textAlign: 'center', marginTop: spacing.xs },
  error: { color: colors.danger, ...typography.caption, textAlign: 'center', marginTop: spacing.md },
});
