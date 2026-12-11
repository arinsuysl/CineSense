import AsyncStorage from '@react-native-async-storage/async-storage';
import { getSessionEpoch, isSessionTransitioning } from './session';
import { supabase } from '../lib/supabase';

export type OnboardingStep = 'welcome' | 'rating' | 'ready';
export type OnboardingState = { step: OnboardingStep; completed: boolean; warning: string | null };

const stepOrder: Record<OnboardingStep, number> = { welcome: 0, rating: 1, ready: 2 };

function stepKey(userId: string) { return `cinesense.onboarding.step.${userId}`; }
function completedKey(userId: string) { return `cinesense.onboarding.completed.${userId}`; }

function validStep(value: string | null): OnboardingStep | null {
  return value === 'welcome' || value === 'rating' || value === 'ready' ? value : null;
}

async function readLocal(userId: string) {
  const [storedStep, storedCompleted] = await AsyncStorage.multiGet([stepKey(userId), completedKey(userId)]);
  return {
    step: validStep(storedStep[1]) ?? 'welcome' as OnboardingStep,
    completed: storedCompleted[1] === 'true',
  };
}

async function writeLocal(userId: string, step: OnboardingStep, completed: boolean) {
  const entries: Array<[string, string]> = [[stepKey(userId), step]];
  if (completed) entries.push([completedKey(userId), 'true']);
  await AsyncStorage.multiSet(entries);
}

async function verifiedUser(userId: string) {
  if (isSessionTransitioning()) return false;
  const { data: { user }, error } = await supabase.auth.getUser();
  return !error && user?.id === userId;
}

export async function loadOnboardingState(userId: string): Promise<OnboardingState> {
  const local = await readLocal(userId);
  const requestEpoch = getSessionEpoch();
  if (!(await verifiedUser(userId))) return { ...local, warning: 'Oturum doğrulanamadı; yerel onboarding durumu kullanılıyor.' };

  const { data: profile, error } = await supabase.from('profiles').select('id,onboarding_step,onboarding_completed_at').eq('id', userId).maybeSingle();
  if (requestEpoch !== getSessionEpoch() || isSessionTransitioning()) return { ...local, warning: 'Oturum değişti; eski onboarding sorgusu yok sayıldı.' };
  if (error) return { ...local, warning: 'Sunucu onboarding alanları henüz kullanılamıyor; yerel durum korunuyor.' };

  let serverStep = validStep(profile?.onboarding_step ?? null);
  let serverCompleted = Boolean(profile?.onboarding_completed_at);
  if (!profile) {
    const insert = await supabase.from('profiles').insert({ id: userId, onboarding_step: local.step, onboarding_completed_at: local.completed ? new Date().toISOString() : null });
    if (insert.error) return { ...local, warning: 'Profil oluşturulamadı; yerel onboarding durumu korunuyor.' };
    serverStep = local.step;
    serverCompleted = local.completed;
  }

  const completed = local.completed || serverCompleted;
  const step = completed ? 'ready' : serverStep && stepOrder[serverStep] > stepOrder[local.step] ? serverStep : local.step;
  await writeLocal(userId, step, completed);

  if (local.completed && !serverCompleted && !isSessionTransitioning()) {
    const sync = await supabase.from('profiles').update({ onboarding_step: 'ready', onboarding_completed_at: new Date().toISOString() }).eq('id', userId);
    if (sync.error) return { step, completed, warning: 'Yerel tamamlanma korundu; sunucu senkronizasyonu bekliyor.' };
  }
  return { step, completed, warning: null };
}

export async function saveOnboardingStep(userId: string, step: OnboardingStep) {
  const local = await readLocal(userId);
  if (local.completed) return { error: null };
  await writeLocal(userId, step, false);
  const requestEpoch = getSessionEpoch();
  if (!(await verifiedUser(userId))) return { error: null, warning: 'Yerel onboarding durumu kaydedildi; sunucu oturumu doğrulanamadı.' };
  const { error } = await supabase.from('profiles').update({ onboarding_step: step }).eq('id', userId).is('onboarding_completed_at', null);
  if (requestEpoch !== getSessionEpoch() || isSessionTransitioning()) return { error: null, warning: 'Oturum değişti; eski sunucu onboarding güncellemesi yok sayıldı.' };
  return error ? { error: null, warning: `Sunucu onboarding adımı güncellenemedi: ${error.message}` } : { error: null, warning: null };
}

export async function markOnboardingCompleted(userId: string) {
  await writeLocal(userId, 'ready', true);
  const requestEpoch = getSessionEpoch();
  if (!(await verifiedUser(userId))) return { error: null, warning: 'Onboarding yerelde tamamlandı; sunucu oturumu doğrulanamadı.' };
  const completedAt = new Date().toISOString();
  const update = await supabase.from('profiles').update({ onboarding_step: 'ready', onboarding_completed_at: completedAt }).eq('id', userId);
  if (requestEpoch !== getSessionEpoch() || isSessionTransitioning()) return { error: null, warning: 'Oturum değişti; eski sunucu tamamlanma güncellemesi yok sayıldı.' };
  if (!update.error) return { error: null, warning: null };
  const insert = await supabase.from('profiles').upsert({ id: userId, onboarding_step: 'ready', onboarding_completed_at: completedAt }, { onConflict: 'id' });
  return insert.error ? { error: null, warning: `Sunucu onboarding tamamlanması kaydedilemedi: ${insert.error.message}` } : { error: null, warning: null };
}
