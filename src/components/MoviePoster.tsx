import React, { useEffect, useState } from 'react';
import { ImageStyle, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { Image } from 'expo-image';
import { borderRadius, colors, spacing, typography } from '../theme';
import { Movie } from '../services/movies';
import { tmdbImageUrl } from '../utils/movieMetadata';

type Props = { movie: Movie; style?: StyleProp<ViewStyle>; imageStyle?: StyleProp<ImageStyle>; variant?: 'poster' | 'backdrop'; contentFit?: 'cover' | 'contain' | 'fill' | 'none' | 'scale-down' };

function getImageUri(movie: Movie, variant: 'poster' | 'backdrop') {
  const metadata = movie.metadata && typeof movie.metadata === 'object' ? movie.metadata : {};
  const keys = variant === 'backdrop'
    ? ['backdrop_url', 'backdropUrl', 'backdrop_path', 'backdrop', 'poster_url', 'posterUrl', 'poster_path', 'poster']
    : ['poster_url', 'posterUrl', 'poster_path', 'poster', 'backdrop_url', 'backdropUrl', 'backdrop_path', 'backdrop'];
  for (const key of keys) {
    const value = (metadata as Record<string, unknown>)[key];
    if (typeof value === 'string' && /^https?:\/\//i.test(value)) return value;
    const tmdbUrl = tmdbImageUrl(value, variant === 'backdrop' ? 'w1280' : 'w500');
    if (tmdbUrl) return tmdbUrl;
  }
  return null;
}

export function MoviePoster({ movie, style, imageStyle, variant = 'poster', contentFit = 'cover' }: Props) {
  const uri = getImageUri(movie, variant);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(Boolean(uri));
  useEffect(() => {
    setFailed(false);
    setLoading(Boolean(uri));
  }, [uri]);
  return <View style={[styles.poster, style]}>
    {uri && !failed ? <Image
      source={{ uri }}
      cachePolicy="memory-disk"
      contentFit={contentFit}
      transition={200}
      onLoadStart={() => setLoading(true)}
      onLoad={() => setLoading(false)}
      onError={() => { setFailed(true); setLoading(false); }}
      style={[styles.image, imageStyle]}
    /> : null}
    {!uri || failed || loading ? <View pointerEvents="none" style={styles.placeholder}>
      <Text style={styles.icon}>◇</Text>
      <Text style={styles.placeholderText}>{failed || !uri ? 'Afiş hazır değil' : 'Afiş yükleniyor…'}</Text>
    </View> : null}
  </View>;
}

const styles = StyleSheet.create({
  poster: { overflow: 'hidden', backgroundColor: colors.surface, borderRadius: borderRadius.md },
  image: { width: '100%', height: '100%' },
  placeholder: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', padding: spacing.sm, backgroundColor: colors.surface },
  icon: { color: colors.violet, fontSize: 34, marginBottom: spacing.xs },
  placeholderText: { color: colors.textSecondary, ...typography.caption, textAlign: 'center' },
});
