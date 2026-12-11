import React from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { borderRadius, colors, spacing, typography } from '../theme';

type Props = { value: string; onChangeText: (value: string) => void; onSubmit: () => void; onClear?: () => void; placeholder?: string; busy?: boolean };

export function MovieSearchBar({ value, onChangeText, onSubmit, onClear, placeholder = 'Film ara…', busy = false }: Props) {
  return <View style={styles.container}>
    <TextInput value={value} onChangeText={onChangeText} onSubmitEditing={onSubmit} placeholder={placeholder}
      placeholderTextColor={colors.textSecondary} style={styles.input} autoCapitalize="none" autoCorrect={false}
      returnKeyType="search" enablesReturnKeyAutomatically />
    {value ? <Pressable accessibilityLabel="Aramayı temizle" onPress={onClear} style={styles.action}><Ionicons name="close" size={20} color={colors.textSecondary} /></Pressable> : null}
    <Pressable accessibilityRole="button" accessibilityLabel="Ara" onPress={onSubmit} disabled={busy} style={styles.action}><Ionicons name="search" size={21} color={colors.accent} /></Pressable>
  </View>;
}

const styles = StyleSheet.create({
  container: { flexDirection: 'row', alignItems: 'center', backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: borderRadius.md, paddingLeft: spacing.md, paddingRight: spacing.xs },
  input: { flex: 1, color: colors.textPrimary, ...typography.body, paddingVertical: spacing.md },
  action: { width: 42, height: 42, alignItems: 'center', justifyContent: 'center' },
});
