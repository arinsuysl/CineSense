import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, spacing } from '../theme';

type Props = { value?: number; interactive?: boolean; onChange?: (value: number) => void };

export function nextRatingForStar(value: number, star: number) {
  if (value === star - 0.5) return star;
  if (value === star) return 0;
  return star - 0.5;
}

/** One hit target per star. Tapping cycles that star between half, full, and cleared. */
export function RatingStars({ value = 0, interactive = false, onChange }: Props) {
  return <View style={styles.row}>{[1, 2, 3, 4, 5].map((star) => {
    const state = value >= star ? 'full' : value >= star - 0.5 ? 'half' : 'empty';
    const content = <Text style={[styles.star, state === 'full' && styles.full, state === 'half' && styles.half]}>{state === 'full' ? '★' : state === 'half' ? '◐' : '☆'}</Text>;
    if (!interactive || !onChange) return <View key={star} style={styles.starBox}>{content}</View>;
    return <Pressable key={star} accessibilityRole="button" accessibilityLabel={`${star} yıldız`} onPress={() => onChange(nextRatingForStar(value, star))} style={styles.starBox}>{content}</Pressable>;
  })}</View>;
}

const styles = StyleSheet.create({ row: { flexDirection: 'row', gap: spacing.xs, alignSelf: 'center', justifyContent: 'center' }, starBox: { width: 42, height: 44, alignItems: 'center', justifyContent: 'center' }, star: { color: colors.border, fontSize: 32, lineHeight: 40, textAlign: 'center' }, full: { color: colors.gold }, half: { color: colors.gold } });
