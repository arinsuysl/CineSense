import AsyncStorage from '@react-native-async-storage/async-storage';
import { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { requestAccountDeletion } from './account';

export const KNOWN_USER_KEY = 'cinesense.auth.known-user-id';
const SESSION_TRANSITION_KEY = 'cinesense.auth.session-transition';
const ACCOUNT_DELETION_KEY = 'cinesense.auth.account-deletion';

type TransitionMarker = { oldUserId: string; stage: 'pending' | 'signed-out' };
type AccountDeletionMarker = { userId: string; stage: 'pending' | 'server-deleted' };
export type SessionChangeResult = { session: Session | null; error: string | null };
export type AccountDeletionResult = SessionChangeResult & { deleted: boolean };

let transitionInFlight: Promise<SessionChangeResult> | null = null;
let deletionInFlight: Promise<AccountDeletionResult> | null = null;
let accountFlowInFlight: Promise<AccountDeletionResult> | null = null;
let sessionEpoch = 0;
let sessionTransitioning = false;

function anonymousSignInError(error: { status?: number; code?: string; message?: string } | null, fallback: string) {
  const details = `${error?.status ?? ''} ${error?.code ?? ''} ${error?.message ?? ''}`.toLowerCase();
  if (error?.status === 429 || details.includes('429') || details.includes('rate limit') || details.includes('too many')) {
    return 'Çok kısa sürede fazla oturum açma denemesi yapıldı. Birkaç dakika bekleyip yeniden deneyin.';
  }
  if (details.includes('captcha') || details.includes('turnstile') || details.includes('robot')) {
    return 'Güvenlik doğrulaması tamamlanamadı. CAPTCHA zorunlu hale getirilmeden önce yeniden deneyin veya bağlantınızı değiştirin.';
  }
  return fallback;
}

export function getSessionEpoch() { return sessionEpoch; }
export function isSessionTransitioning() { return sessionTransitioning; }

async function readTransition(): Promise<TransitionMarker | null> {
  const raw = await AsyncStorage.getItem(SESSION_TRANSITION_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as TransitionMarker;
    return (parsed?.stage === 'pending' || parsed?.stage === 'signed-out') && typeof parsed.oldUserId === 'string' ? parsed : null;
  } catch { return null; }
}

async function readDeletion(): Promise<AccountDeletionMarker | null> {
  const raw = await AsyncStorage.getItem(ACCOUNT_DELETION_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as AccountDeletionMarker;
    return (parsed?.stage === 'pending' || parsed?.stage === 'server-deleted') && typeof parsed.userId === 'string' ? parsed : null;
  } catch { return null; }
}

export async function getPendingAccountDeletion() { return readDeletion(); }
export async function hasPendingSessionTransition() { return Boolean(await readTransition()); }

async function clearUserLocalState(userId: string) {
  const keys = await AsyncStorage.getAllKeys();
  const userKeys = keys.filter((key) => key.includes(userId));
  if (userKeys.length) await AsyncStorage.multiRemove(userKeys);
  await AsyncStorage.removeItem(KNOWN_USER_KEY);
}

async function runSessionChange(expectedOldUserId?: string): Promise<SessionChangeResult> {
  sessionTransitioning = true;
  sessionEpoch += 1;
  const pending = await readTransition();
  const initial = await supabase.auth.getSession();
  if (initial.error) return { session: null, error: 'Mevcut oturum doğrulanamadı. Bağlantınızı kontrol edip yeniden deneyin.' };

  const oldUserId = pending?.oldUserId ?? initial.data.session?.user.id ?? null;
  if (!oldUserId) return { session: null, error: 'Yeni oturum başlatılamadı çünkü aktif oturum bulunamadı.' };
  if (expectedOldUserId && oldUserId !== expectedOldUserId) return { session: null, error: 'Oturum değişimi sırasında kullanıcı kimliği değişti.' };

  if (!pending) {
    if (!initial.data.session || initial.data.session.user.id !== oldUserId) return { session: null, error: 'Mevcut oturum doğrulanamadı. Yeni oturum oluşturulmadı.' };
    await AsyncStorage.setItem(SESSION_TRANSITION_KEY, JSON.stringify({ oldUserId, stage: 'pending' } satisfies TransitionMarker));
  }

  const current = await supabase.auth.getSession();
  if (current.error) return { session: null, error: 'Oturum değişimi sırasında mevcut oturum doğrulanamadı.' };
  if (pending?.stage === 'signed-out' && current.data.session) return { session: null, error: 'Yarım kalan geçişte beklenmeyen bir oturum bulundu.' };
  if (current.data.session && current.data.session.user.id !== oldUserId) return { session: null, error: 'Oturum değişimi sırasında farklı bir kullanıcı bulundu.' };

  if (!pending || pending.stage === 'pending') {
    if (current.data.session) {
      const signOutResult = await supabase.auth.signOut();
      if (signOutResult.error) return { session: null, error: 'Mevcut oturum kapatılamadı. Yeni oturum oluşturulmadı.' };
    }
    const verification = await supabase.auth.getSession();
    if (verification.error || verification.data.session) return { session: null, error: 'Eski oturumun kapatıldığı doğrulanamadı.' };
    await AsyncStorage.setItem(SESSION_TRANSITION_KEY, JSON.stringify({ oldUserId, stage: 'signed-out' } satisfies TransitionMarker));
    await clearUserLocalState(oldUserId);
  }

  const signInResult = await supabase.auth.signInAnonymously();
  if (signInResult.error) return { session: null, error: anonymousSignInError(signInResult.error, 'Yeni anonim oturum oluşturulamadı. Yeniden deneyin.') };
  if (signInResult.error || !signInResult.data.session) return { session: null, error: 'Yeni anonim oturum oluşturulamadı. Yeniden deneyin.' };
  const newSession = signInResult.data.session;
  if (newSession.user.id === oldUserId) return { session: null, error: 'Yeni oturum eski kullanıcıyla aynı kimliği döndürdü.' };

  await AsyncStorage.setItem(KNOWN_USER_KEY, newSession.user.id);
  await AsyncStorage.removeItem(SESSION_TRANSITION_KEY);
  return { session: newSession, error: null };
}

export function startNewAnonymousSession(expectedOldUserId?: string): Promise<SessionChangeResult> {
  if (sessionTransitioning && !transitionInFlight) return Promise.resolve({ session: null, error: 'Başka bir oturum işlemi devam ediyor.' });
  if (!transitionInFlight) {
    transitionInFlight = runSessionChange(expectedOldUserId).catch(() => ({ session: null, error: 'Oturum değişimi tamamlanamadı. Yeniden deneyin.' })).finally(() => {
      sessionTransitioning = false;
      transitionInFlight = null;
    });
  }
  return transitionInFlight;
}

async function runAccountDeletion(expectedUserId?: string): Promise<AccountDeletionResult> {
  sessionTransitioning = true;
  sessionEpoch += 1;
  const current = await supabase.auth.getSession();
  if (current.error || !current.data.session) return { deleted: false, session: null, error: 'Mevcut kullanıcı oturumu doğrulanamadı.' };
  const userId = current.data.session.user.id;
  if (expectedUserId && expectedUserId !== userId) return { deleted: false, session: null, error: 'Silme sırasında kullanıcı kimliği değişti.' };

  const existing = await readDeletion();
  if (existing && existing.userId !== userId) return { deleted: false, session: null, error: 'Başka bir kullanıcıya ait silme işlemi bekliyor.' };
  if (!existing) await AsyncStorage.setItem(ACCOUNT_DELETION_KEY, JSON.stringify({ userId, stage: 'pending' } satisfies AccountDeletionMarker));

  const deletion = await requestAccountDeletion(userId);
  if (deletion.error) return { deleted: false, session: null, error: deletion.error };

  await AsyncStorage.setItem(ACCOUNT_DELETION_KEY, JSON.stringify({ userId, stage: 'server-deleted' } satisfies AccountDeletionMarker));
  await clearUserLocalState(userId);
  const localSignOut = await supabase.auth.signOut({ scope: 'local' });
  if (localSignOut.error) return { deleted: true, session: null, error: 'Veriler silindi ancak eski yerel oturum kaldırılamadı. Yeniden deneyin.' };
  await AsyncStorage.removeItem(ACCOUNT_DELETION_KEY);
  sessionEpoch += 1;
  return { deleted: true, session: null, error: null };
}

export function deleteCurrentAnonymousAccount(expectedUserId?: string): Promise<AccountDeletionResult> {
  if (sessionTransitioning && !deletionInFlight) return Promise.resolve({ deleted: false, session: null, error: 'Başka bir oturum işlemi devam ediyor.' });
  if (!deletionInFlight) {
    deletionInFlight = runAccountDeletion(expectedUserId).catch(() => ({ deleted: false, session: null, error: 'Hesap silme işlemi tamamlanamadı. Sonuç doğrulanamadı.' })).finally(() => {
      sessionTransitioning = false;
      deletionInFlight = null;
    });
  }
  return deletionInFlight;
}

async function runNewSessionAfterDeletion(): Promise<SessionChangeResult> {
  sessionTransitioning = true;
  sessionEpoch += 1;
  try {
    const marker = await readDeletion();
    if (!marker || marker.stage !== 'server-deleted') return { session: null, error: 'Silme işlemi doğrulanmadan yeni oturum başlatılamaz.' };
    const current = await supabase.auth.getSession();
    if (current.error) return { session: null, error: 'Silme sonrası mevcut oturum doğrulanamadı. Yeni oturum başlatılmadı.' };
    if (current.data.session && current.data.session.user.id !== marker.userId) {
      return { session: null, error: 'Silme sonrası farklı bir kullanıcı oturumu bulundu. Yeni oturum başlatılmadı.' };
    }
    await AsyncStorage.removeItem(KNOWN_USER_KEY);
    const localSignOut = await supabase.auth.signOut({ scope: 'local' });
    if (localSignOut.error) return { session: null, error: 'Eski yerel oturum kaldırılamadı. Yeni oturum başlatılmadı.' };
    const result = await supabase.auth.signInAnonymously();
    if (result.error) return { session: null, error: `Veriler silindi ancak ${anonymousSignInError(result.error, 'yeni anonim oturum oluşturulamadı. Yeniden deneyin.')}` };
    if (result.error || !result.data.session) return { session: null, error: 'Veriler silindi ancak yeni anonim oturum oluşturulamadı. Yeniden deneyin.' };
    await AsyncStorage.setItem(KNOWN_USER_KEY, result.data.session.user.id);
    await AsyncStorage.removeItem(ACCOUNT_DELETION_KEY);
    return { session: result.data.session, error: null };
  } finally {
    sessionTransitioning = false;
  }
}

export async function deleteAccountAndStartNewSession(expectedUserId?: string): Promise<AccountDeletionResult> {
  if (accountFlowInFlight) return accountFlowInFlight;
  accountFlowInFlight = (async () => {
    const marker = await readDeletion();
    if (!marker || marker.stage !== 'server-deleted') {
      const deletion = await deleteCurrentAnonymousAccount(expectedUserId);
      if (deletion.error) return deletion;
    }
    const session = await runNewSessionAfterDeletion().catch(() => ({ session: null, error: 'Yeni anonim oturum oluşturulamadı. Yeniden deneyin.' }));
    return { ...session, deleted: true };
  })().finally(() => {
    accountFlowInFlight = null;
  });
  return accountFlowInFlight;
}
