import React from 'react';
import { Image, ImageStyle, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';

type Props = { compact?: boolean; style?: StyleProp<ViewStyle> };
const dnaImage = require('../../assets/dna-helix-premium.png');

export function DNAHelix({ compact = false, style }: Props) {
  return <View style={[styles.wrapper, compact ? styles.compactWrapper : styles.largeWrapper, style]}><Image source={dnaImage} resizeMode="contain" style={[styles.image, compact ? styles.compactImage : styles.largeImage] as StyleProp<ImageStyle>} /></View>;
}

const styles = StyleSheet.create({
  wrapper: { alignSelf: 'center', justifyContent: 'center', alignItems: 'center', overflow: 'hidden' },
  largeWrapper: { width: 232, height: 330, marginVertical: 12 }, compactWrapper: { width: 156, height: 218, marginVertical: 8 },
  image: { width: '100%', height: '100%' }, largeImage: { width: 232, height: 330 }, compactImage: { width: 156, height: 218 },
});
