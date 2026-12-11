import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { borderRadius, colors, spacing, typography } from '../theme';
export function GenreChip({ label }: { label: string }) { return <View style={styles.chip}><Text style={styles.text}>{label}</Text></View>; }
const styles = StyleSheet.create({ chip: { alignSelf: 'flex-start', backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: borderRadius.pill, paddingHorizontal: spacing.md, paddingVertical: spacing.xs }, text: { color: colors.textSecondary, ...typography.caption } });
