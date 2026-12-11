import React from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { DNAHelix } from '../../components/DNAHelix';
import { borderRadius, colors, spacing, typography } from '../../theme';

export function WelcomeScreen({ onStart }: { onStart: () => void }) {
  return <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
    <View style={styles.logo}><Text style={styles.logoCine}>Cine</Text><Text style={styles.logoSense}>Sense</Text></View>
    <Text style={styles.slogan}>YOUR CINEMA. YOUR DNA.</Text>
    <DNAHelix />
    <Text style={styles.title}>Her film zevki benzersizdir.</Text>
    <Text style={styles.body}>Sevdiğin filmleri keşfedelim, sinematik kimliğini oluşturalım ve sana özel film önerileri hazırlayalım.</Text>
    <Pressable accessibilityRole="button" onPress={onStart} style={styles.button}><Text style={styles.buttonText}>Yolculuğa başla</Text></Pressable>
  </ScrollView>;
}

const styles = StyleSheet.create({
  content: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, backgroundColor: colors.background },
  logo: { flexDirection: 'row', marginBottom: spacing.xs }, logoCine: { color: colors.textPrimary, fontSize: 24, fontWeight: '800' }, logoSense: { color: colors.accent, fontSize: 24, fontWeight: '800' },
  slogan: { color: colors.textSecondary, ...typography.caption, letterSpacing: 1.2, marginBottom: spacing.md },
  title: { color: colors.textPrimary, ...typography.headline, textAlign: 'center', marginTop: spacing.md }, body: { color: colors.textSecondary, ...typography.body, textAlign: 'center', marginTop: spacing.sm, maxWidth: 330 },
  button: { width: '100%', backgroundColor: colors.primary, borderRadius: borderRadius.md, paddingVertical: spacing.md, alignItems: 'center', marginTop: spacing.xxl }, buttonText: { color: colors.textPrimary, ...typography.label },
});
