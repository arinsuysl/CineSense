import { supabase } from '../lib/supabase';

export type AccountDeletionRequest = { deleted: boolean; error: string | null };

export async function requestAccountDeletion(expectedUserId: string): Promise<AccountDeletionRequest> {
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user || user.id !== expectedUserId) return { deleted: false, error: 'Mevcut kullanıcı oturumu doğrulanamadı.' };

  const { data, error } = await supabase.functions.invoke('delete-account', { body: {} });
  if (error) return { deleted: false, error: 'Hesap silme servisine ulaşılamadı. Silme sonucu doğrulanamadı.' };
  if (data?.deleted !== true) return { deleted: false, error: 'Hesap silme işlemi doğrulanamadı.' };
  return { deleted: true, error: null };
}
