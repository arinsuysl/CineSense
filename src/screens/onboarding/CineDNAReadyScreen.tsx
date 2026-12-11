import React, { useEffect, useState } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';
import { DNAHelix } from '../../components/DNAHelix';
import { PrimaryButton } from '../../components/Buttons';
import { ErrorState, LoadingState } from '../../components/States';
import { getMoviesByIds, getMyRatings } from '../../services/movies';
import { calculateCineDNAStats, CineDNAStats } from '../../utils/cineDNA';
import { borderRadius, colors, spacing, typography } from '../../theme';
import { requestPersonalization, CineDnaAnalysis } from '../../services/recommendations';

export function CineDNAReadyScreen({ onComplete }: { onComplete: () => void }) {
  const [stats, setStats] = useState<CineDNAStats | null>(null);
  const [analysis, setAnalysis] = useState<CineDnaAnalysis | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let active = true;
    async function load() {
      const ratings = await getMyRatings();
      if (!active) return;
      if (ratings.error) { setError(`Puanların okunamadı: ${ratings.error}`); return; }
      const movies = await getMoviesByIds(ratings.data.map((item) => item.movie_id));
      if (movies.error) { setError(`Film türleri okunamadı: ${movies.error}`); return; }
      setStats(calculateCineDNAStats(ratings.data, movies.data));
      const ai = await requestPersonalization('cinedna');
      if (!active) return;
      if (ai.result && typeof ai.result === 'object' && 'identity_name' in ai.result) setAnalysis(ai.result as CineDnaAnalysis);
    }
    void load();
    return () => { active = false; };
  }, [reload]);
  if (error) return <View style={styles.state}><ErrorState message={error} actionLabel="Yeniden dene" onAction={() => { setError(null); setStats(null); setReload((value) => value + 1); }} /></View>;
  if (!stats) return <LoadingState label="CineDNA bilgilerin hazırlanıyor…" />;
  return <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
    <Text style={styles.check}>✓</Text><Text style={styles.title}>CineDNA'n hazır!</Text><Text style={styles.subtitle}>İlk film zevki profilin oluşturuldu.</Text>
    <View style={styles.card}><DNAHelix compact /><Text style={styles.cardTitle}>İlk CineDNA profilin</Text><Text style={styles.identity}>{analysis?.identity_name ?? 'Film zevki profilin oluşturuldu.'}</Text><Text style={styles.note}>{analysis?.identity_description ?? 'Sinematik kimlik ve kişisel analiz henüz hazır değil.'}</Text>
      <View style={styles.stats}><Stat value={`${stats.ratedMovieCount}`} label="Puanlanan" /><Stat value={stats.averageRating === null ? '—' : stats.averageRating.toFixed(1)} label="Ortalama" /><Stat value={`${stats.uniqueGenreCount}`} label="Tür" /></View>
      <View style={styles.tags}>{(analysis?.taste_tags?.length ? analysis.taste_tags : stats.genrePreferences.slice(0, 3).map((item) => item.genre)).map((tag, index) => <Text key={`${tag}-${index}`} style={styles.tag}>{tag}</Text>)}</View>
    </View>
    <PrimaryButton label="CineSense'i keşfet" onPress={onComplete} />
  </ScrollView>;
}
function Stat({ value, label }: { value: string; label: string }) { return <View style={styles.stat}><Text style={styles.statValue}>{value}</Text><Text style={styles.statLabel}>{label}</Text></View>; }
const styles = StyleSheet.create({ content: { flexGrow: 1, padding: spacing.lg, gap: spacing.md, alignItems: 'stretch', backgroundColor: colors.background }, state: { flex: 1, backgroundColor: colors.background, justifyContent: 'center' }, check: { color: colors.accent, fontSize: 34, textAlign: 'center' }, title: { color: colors.textPrimary, ...typography.headline, textAlign: 'center' }, subtitle: { color: colors.textSecondary, ...typography.body, textAlign: 'center' }, card: { backgroundColor: '#21182F', borderColor: '#64468A', borderWidth: 1, borderRadius: borderRadius.lg, padding: spacing.lg, alignItems: 'center' }, cardTitle: { color: colors.accent, ...typography.label, marginTop: spacing.sm }, identity: { color: colors.textPrimary, ...typography.body, textAlign: 'center', marginTop: spacing.xs }, note: { color: colors.textSecondary, ...typography.caption, textAlign: 'center', marginTop: spacing.sm }, stats: { flexDirection: 'row', width: '100%', justifyContent: 'space-around', marginTop: spacing.lg }, stat: { alignItems: 'center' }, statValue: { color: colors.gold, ...typography.headline }, statLabel: { color: colors.textSecondary, ...typography.caption }, tags: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing.xs, marginTop: spacing.md }, tag: { color: colors.accent, backgroundColor: colors.surface, borderRadius: borderRadius.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.xs, ...typography.caption } });
