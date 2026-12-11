import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, spacing, typography } from '../theme';

/** Keep this in an About/Credits-style area whenever TMDB data or imagery is displayed. */
export function TmdbAttribution() {
  return <View accessible accessibilityLabel="TMDB attribution" style={styles.container}>
    <Text style={styles.logo}>TMDB</Text>
    <Text style={styles.notice}>This product uses the TMDB API but is not endorsed or certified by TMDB.</Text>
  </View>;
}

const styles = StyleSheet.create({
  container: { gap: spacing.xs, padding: spacing.sm, marginBottom: spacing.md, backgroundColor: 'rgba(16,16,24,0.82)', borderRadius: 8 },
  logo: { color: colors.textPrimary, ...typography.caption, fontWeight: '800', letterSpacing: 1.5 },
  notice: { color: colors.textSecondary, ...typography.caption },
});
