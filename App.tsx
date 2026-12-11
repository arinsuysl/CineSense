import { StatusBar } from 'expo-status-bar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { ErrorState } from './src/components/States';
import { ScreenContainer } from './src/components/ScreenContainer';
import { AppNavigator } from './src/navigation/AppNavigator';
import { OnboardingNavigator } from './src/screens/onboarding/OnboardingNavigator';
import { supabase, supabaseConfig } from './src/lib/supabase';
import { deleteAccountAndStartNewSession, getPendingAccountDeletion, hasPendingSessionTransition, KNOWN_USER_KEY, startNewAnonymousSession, AccountDeletionResult, SessionChangeResult } from './src/services/session';
import { loadOnboardingState, markOnboardingCompleted } from './src/services/onboarding';
import { colors, spacing } from './src/theme';
import { SafeAreaProvider } from 'react-native-safe-area-context';

export default function App() {
  const [booting, setBooting] = useState(true);
  const [configError, setConfigError] = useState<string | null>(null);
  const [onboardingRequired, setOnboardingRequired] = useState(false);
  const [userId, setUserId] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    let active = true;
    async function boot() {
      setBooting(true);
      setConfigError(null);
      if (!supabaseConfig.ready) {
        setConfigError('Supabase ortam değişkenleri eksik.');
        setBooting(false);
        return;
      }

      const pendingDeletion = await getPendingAccountDeletion();
      if (pendingDeletion?.stage === 'pending' && retry === 0) {
        if (active) setConfigError('Hesap silme işleminin sonucu doğrulanamadı. Yeniden denemek için açıkça onay verin.');
        setBooting(false);
        return;
      }
      if (pendingDeletion && (pendingDeletion.stage === 'server-deleted' || retry > 0)) {
        const recovery = await deleteAccountAndStartNewSession(pendingDeletion.userId);
        if (recovery.error || !recovery.session) {
          if (active) setConfigError(recovery.error ?? 'Silme sonrası yeni oturum oluşturulamadı.');
          setBooting(false);
          return;
        }
        if (active) {
          setUserId(recovery.session.user.id);
          setOnboardingRequired(true);
          setBooting(false);
        }
        return;
      }

      let { data: { session }, error } = await supabase.auth.getSession();
      if (error) {
        if (active) setConfigError('Oturum yüklenemedi. Bağlantınızı kontrol edip yeniden deneyin.');
        setBooting(false);
        return;
      }

      if (!session) {
        const pendingTransition = await hasPendingSessionTransition();
        if (pendingTransition && retry > 0) {
          const result = await startNewAnonymousSession();
          if (result.error || !result.session) {
            if (active) setConfigError(result.error ?? 'Oturum değişimi tamamlanamadı.');
            setBooting(false);
            return;
          }
          session = result.session;
        } else {
          let knownUserId: string | null = null;
          try {
            knownUserId = await AsyncStorage.getItem(KNOWN_USER_KEY);
          } catch {
            if (active) setConfigError('Mevcut oturum bilgisi okunamadı.');
            setBooting(false);
            return;
          }
          if (knownUserId || pendingTransition) {
            if (active) setConfigError(pendingTransition ? 'Yarım kalan oturum değişimi var. Devam etmek için yeniden deneyin.' : 'Mevcut oturum yüklenemedi. Bağlantınızı kontrol edip uygulamayı yeniden deneyin.');
            setBooting(false);
            return;
          }
          const result = await supabase.auth.signInAnonymously();
          if (result.error || !result.data.session) {
            if (active) setConfigError('Anonim oturum başlatılamadı. Supabase ayarlarını kontrol edin.');
            setBooting(false);
            return;
          }
          session = result.data.session;
        }
      }

      const currentUserId = session.user.id;
      try {
        await AsyncStorage.setItem(KNOWN_USER_KEY, currentUserId);
        const onboarding = await loadOnboardingState(currentUserId);
        if (onboarding.warning) console.warn(onboarding.warning);
        if (active) {
          setUserId(currentUserId);
          setOnboardingRequired(!onboarding.completed);
          setBooting(false);
        }
      } catch {
        if (active) {
          setConfigError('Oturum veya onboarding durumu okunamadı. Yeniden deneyin.');
          setBooting(false);
        }
      }
    }
    void boot();
    return () => { active = false; };
  }, [retry]);

  async function completeOnboarding() {
    if (!userId) return;
    try {
      const result = await markOnboardingCompleted(userId);
      if (result.warning) console.warn(result.warning);
      setOnboardingRequired(false);
    } catch {
      setConfigError('Onboarding tamamlanma durumu kaydedilemedi.');
    }
  }

  async function handleNewSession(): Promise<SessionChangeResult> {
    const result = await startNewAnonymousSession(userId ?? undefined);
    if (result.error || !result.session) return result;
    setConfigError(null);
    setUserId(result.session.user.id);
    setOnboardingRequired(true);
    return result;
  }

  async function handleDeleteAccount(): Promise<AccountDeletionResult> {
    const result = await deleteAccountAndStartNewSession(userId ?? undefined);
    if (result.error || !result.session) {
      if (result.deleted) setConfigError(result.error ?? 'Veriler silindi ancak yeni anonim oturum oluşturulamadı.');
      return result;
    }
    setConfigError(null);
    setUserId(result.session.user.id);
    setOnboardingRequired(true);
    return result;
  }

  return <SafeAreaProvider><View style={styles.root}><StatusBar style="light" />{booting ? <ScreenContainer centered><ActivityIndicator color={colors.accent} size="large" /><View style={{ height: spacing.sm }} /></ScreenContainer> : configError ? <ScreenContainer centered><ErrorState message={configError} actionLabel="Yeniden dene" onAction={() => setRetry((value) => value + 1)} /></ScreenContainer> : onboardingRequired ? <OnboardingNavigator key={userId ?? 'onboarding'} userId={userId} onComplete={() => void completeOnboarding()} /> : <AppNavigator key={userId ?? 'app'} onStartNewSession={handleNewSession} onDeleteAccount={handleDeleteAccount} />}</View></SafeAreaProvider>;
}

const styles = { root: { flex: 1, backgroundColor: colors.background } };
