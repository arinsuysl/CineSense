import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { colors, spacing, typography } from '../theme';
export function AppHeader({ title, subtitle }: { title: string; subtitle?: string }) { return <View style={styles.container}><Text style={styles.brand}>CineSense</Text><Text style={styles.title}>{title}</Text>{subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}</View>; }
const styles = StyleSheet.create({ container: { paddingTop: spacing.lg, paddingBottom: spacing.md }, brand: { color: colors.accent, ...typography.label, letterSpacing: 1.5, textTransform: 'uppercase', marginBottom: spacing.sm }, title: { color: colors.textPrimary, ...typography.title }, subtitle: { color: colors.textSecondary, ...typography.body, marginTop: spacing.sm } });
