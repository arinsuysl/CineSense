import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { colors, spacing, typography } from '../theme';

/** Keep this in an About/Credits-style area whenever TMDB data or imagery is displayed. */
export function TmdbAttribution() {
  return <View accessible accessibilityLabel="TMDB attribution" style={styles.container}>
    <Image
      accessibilityLabel="TMDB logo"
      source={require('../../assets/tmdb-logo.svg')}
      contentFit="contain"
      style={styles.logo}
    />
    <Text style={styles.notice}>This product uses the TMDB API but is not endorsed or certified by TMDB.</Text>
  </View>;
}

const styles = StyleSheet.create({
  container: { gap: spacing.xs, padding: spacing.sm, marginBottom: spacing.md, backgroundColor: 'rgba(16,16,24,0.82)', borderRadius: 8 },
  logo: { width: 96, height: 56 },
  notice: { color: colors.textSecondary, ...typography.caption },
});
