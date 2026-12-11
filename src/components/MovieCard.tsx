import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, spacing, typography } from '../theme';
import { Movie } from '../services/movies';
import { MoviePoster } from './MoviePoster';
import { translateGenres } from '../utils/genres';
import { metadataValue } from '../utils/movieMetadata';
export const MovieCard = React.memo(function MovieCard({ movie, onPress, compact = false }: { movie: Movie; onPress: () => void; compact?: boolean }) { const metadataGenres = metadataValue(movie, ['genres']); const genres = translateGenres(movie.genres?.length ? movie.genres : Array.isArray(metadataGenres) ? metadataGenres.filter((value): value is string => typeof value === 'string') : []); return <Pressable onPress={onPress} style={[styles.card, compact && styles.compact]}><MoviePoster movie={movie} style={compact ? styles.smallPoster : styles.poster} /><View style={styles.info}><Text numberOfLines={2} style={styles.title}>{movie.title}</Text><Text style={styles.meta}>{movie.release_year ?? 'Yıl yok'}{genres.length ? ` · ${genres.slice(0, 2).join(' · ')}` : ''}</Text></View></Pressable>; });
const styles = StyleSheet.create({ card: { width: '47%', marginBottom: spacing.lg }, compact: { width: '100%', flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.md, marginBottom: 0, borderBottomColor: colors.border, borderBottomWidth: 1 }, poster: { height: 190, marginBottom: spacing.sm }, smallPoster: { width: 56, height: 76, marginRight: spacing.md }, info: { flex: 1 }, title: { color: colors.textPrimary, ...typography.label, marginBottom: spacing.xs }, meta: { color: colors.textSecondary, ...typography.caption } });
