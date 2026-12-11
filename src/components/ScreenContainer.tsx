import React from 'react';
import { SafeAreaView, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { colors, spacing } from '../theme';
type Props = { children: React.ReactNode; centered?: boolean; style?: StyleProp<ViewStyle> };
export function ScreenContainer({ children, centered = false, style }: Props) { return <SafeAreaView style={styles.safe}><View style={[styles.container, centered && styles.centered, style]}>{children}</View></SafeAreaView>; }
const styles = StyleSheet.create({ safe: { flex: 1, backgroundColor: colors.background }, container: { flex: 1, paddingHorizontal: spacing.lg }, centered: { alignItems: 'center', justifyContent: 'center' } });
