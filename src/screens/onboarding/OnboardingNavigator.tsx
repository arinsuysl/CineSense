import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, SafeAreaView, StyleSheet, View } from 'react-native';
import { LoadingState } from '../../components/States';
import { colors } from '../../theme';
import { WelcomeScreen } from './WelcomeScreen';
import { InitialRatingScreen } from './InitialRatingScreen';
import { CineDNAReadyScreen } from './CineDNAReadyScreen';
import { saveOnboardingStep, OnboardingStep } from '../../services/onboarding';
import { primePersonalization } from '../../services/recommendations';
import { useReducedMotion } from '../../hooks/useReducedMotion';

type Props = { userId: string | null; onComplete: () => void };

export function OnboardingNavigator({ userId, onComplete }: Props) {
  const [step, setStep] = useState<OnboardingStep | null>(null);
  const reducedMotion = useReducedMotion();
  const transition = useRef(new Animated.Value(1)).current;
  const stepKey = userId ? `cinesense.onboarding.step.${userId}` : null;

  useEffect(() => {
    let active = true;
    async function restoreStep() {
      const saved = stepKey ? await AsyncStorage.getItem(stepKey) : null;
      if (active) setStep(saved === 'rating' || saved === 'ready' ? saved : 'welcome');
    }
    void restoreStep();
    return () => { active = false; };
  }, [stepKey]);

  async function goTo(next: OnboardingStep) {
    if (!reducedMotion) { Animated.timing(transition, { toValue: 0, duration: 140, useNativeDriver: true }).start(() => { setStep(next); Animated.timing(transition, { toValue: 1, duration: 180, useNativeDriver: true }).start(); }); } else setStep(next);
    if (next === 'ready') {
      // Calls are sequential because the server enforces one active AI request per user.
      await primePersonalization();
    }
    if (userId) {
      const result = await saveOnboardingStep(userId, next);
      if (result.warning) console.warn(result.warning);
    } else if (stepKey) {
      await AsyncStorage.setItem(stepKey, next);
    }
  }

  if (!step) return <LoadingState label="Onboarding hazırlanıyor…" />;
  return <SafeAreaView style={styles.safe}><Animated.View style={[styles.container, { opacity: transition, transform: [{ translateX: transition.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] }]}>{step === 'welcome' ? <WelcomeScreen onStart={() => void goTo('rating')} /> : step === 'rating' ? <InitialRatingScreen onBack={() => void goTo('welcome')} onComplete={() => void goTo('ready')} /> : <CineDNAReadyScreen onComplete={onComplete} />}</Animated.View></SafeAreaView>;
}
const styles = StyleSheet.create({ safe: { flex: 1, backgroundColor: colors.background }, container: { flex: 1 } });
