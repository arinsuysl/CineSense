import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { colors, spacing, typography } from '../theme';
import { useReducedMotion } from '../hooks/useReducedMotion';
import { TabKey } from '../types/navigation';

type NavItemConfig = { key: TabKey; label: string } & ({ family: 'ionicons'; icon: keyof typeof Ionicons.glyphMap } | { family: 'material'; icon: keyof typeof MaterialCommunityIcons.glyphMap });
const items: NavItemConfig[] = [
  { key: 'home', label: 'Ana Sayfa', family: 'ionicons', icon: 'home-outline' }, { key: 'explore', label: 'Keşfet', family: 'ionicons', icon: 'search-outline' },
  { key: 'dna', label: 'CineDNA', family: 'material', icon: 'dna' }, { key: 'list', label: 'Listem', family: 'ionicons', icon: 'bookmark-outline' },
];
export function BottomNavigation({ active, onChange }: { active: TabKey; onChange: (tab: TabKey) => void }) {
  const reducedMotion = useReducedMotion();
  return <View style={styles.bar}>{items.map((item) => <NavItem key={item.key} item={item} selected={active === item.key} reducedMotion={reducedMotion} onPress={() => onChange(item.key)} />)}</View>;
}
function NavItem({ item, selected, reducedMotion, onPress }: { item: typeof items[number]; selected: boolean; reducedMotion: boolean; onPress: () => void }) {
  const scale = useRef(new Animated.Value(selected ? 1 : 0.96)).current;
  useEffect(() => { const animation = Animated.timing(scale, { toValue: selected ? 1 : 0.96, duration: reducedMotion ? 0 : 180, useNativeDriver: true }); animation.start(); return () => animation.stop(); }, [reducedMotion, scale, selected]);
  return <Pressable accessibilityRole="tab" accessibilityState={{ selected }} onPress={onPress} style={styles.item}><Animated.View style={[styles.itemContent, { transform: [{ scale }] }]}>{item.family === 'material' ? <MaterialCommunityIcons name={item.icon} size={24} color={selected ? colors.accent : colors.navigationInactive} /> : <Ionicons name={item.icon} size={24} color={selected ? colors.accent : colors.navigationInactive} />}<Text style={[styles.label, selected && styles.active]}>{item.label}</Text></Animated.View>{selected ? <View style={styles.indicator} /> : null}</Pressable>;
}
const styles = StyleSheet.create({ bar: { flexDirection: 'row', backgroundColor: colors.surface, borderTopColor: colors.border, borderTopWidth: 1, paddingTop: spacing.sm, paddingBottom: spacing.md, minHeight: 78 }, item: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center', minHeight: 58, position: 'relative', paddingHorizontal: spacing.xs }, itemContent: { alignItems: 'center', justifyContent: 'center', minWidth: 0 }, label: { color: colors.navigationInactive, ...typography.caption, fontSize: 13, lineHeight: 17, marginTop: spacing.xs, textAlign: 'center' }, active: { color: colors.accent }, indicator: { position: 'absolute', bottom: 0, alignSelf: 'center', width: 24, height: 3, borderRadius: 2, backgroundColor: colors.primary } });
