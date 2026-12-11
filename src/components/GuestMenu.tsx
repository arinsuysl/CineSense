import React, { useState } from 'react';
import { Modal, Pressable, SafeAreaView, StyleSheet, Text, View } from 'react-native';
import { borderRadius, colors, spacing, typography } from '../theme';
import { ConfirmDialog } from './ConfirmDialog';
import { TmdbAttribution } from './TmdbAttribution';
import { AccountDeletionResult, SessionChangeResult } from '../services/session';

export function UserGlyph({ size = 28 }: { size?: number }) {
  const head = Math.max(5, size * 0.22);
  return <View style={[styles.userGlyph, { width: size, height: size }]}><View style={[styles.userHead, { width: head, height: head, borderRadius: head / 2 }]} /><View style={[styles.userBody, { width: size * 0.56, height: size * 0.28, borderRadius: size * 0.28 }]} /></View>;
}

function ActionGlyph({ kind }: { kind: 'refresh' | 'trash' }) {
  return <View style={[styles.actionGlyph, kind === 'trash' && styles.trashGlyph]}><Text style={styles.actionGlyphText}>{kind === 'refresh' ? '↻' : '⌫'}</Text></View>;
}

type DialogType = 'new-session' | 'delete-data';

export function GuestMenu({ visible, onClose, onStartNewSession, onDeleteAccount }: { visible: boolean; onClose: () => void; onStartNewSession: () => Promise<SessionChangeResult>; onDeleteAccount: () => Promise<AccountDeletionResult> }) {
  const [dialog, setDialog] = useState<DialogType | null>(null);
  const [transitioning, setTransitioning] = useState(false);
  const [transitionError, setTransitionError] = useState<string | null>(null);
  const [showAbout, setShowAbout] = useState(false);

  function closeMenu() {
    setDialog(null);
    setShowAbout(false);
    onClose();
  }

  const showingDialog = dialog !== null;

  async function confirmNewSession() {
    if (transitioning) return;
    setTransitioning(true);
    setTransitionError(null);
    let result: SessionChangeResult;
    try {
      result = await onStartNewSession();
    } catch {
      result = { session: null, error: 'Oturum değişimi tamamlanamadı. Yeniden deneyin.' };
    }
    if (result.error || !result.session) {
      setTransitionError(result.error);
      setTransitioning(false);
      return;
    }
    setTransitioning(false);
    closeMenu();
  }

  async function confirmDeleteAccount() {
    if (transitioning) return;
    setTransitioning(true);
    setTransitionError(null);
    let result: AccountDeletionResult;
    try {
      result = await onDeleteAccount();
    } catch {
      result = { deleted: false, session: null, error: 'Hesap silme işlemi tamamlanamadı. Sonuç doğrulanamadı.' };
    }
    if (result.error || !result.deleted || !result.session) {
      setTransitionError(result.error ?? (result.deleted ? 'Veriler silindi ancak yeni anonim oturum oluşturulamadı. Yeniden deneyin.' : 'Hesap silme işlemi tamamlanamadı.'));
      setTransitioning(false);
      return;
    }
    setTransitioning(false);
    closeMenu();
  }

  return <Modal visible={visible} transparent animationType="slide" onRequestClose={closeMenu}>
    <View style={styles.overlay}>
      {showingDialog ? <ConfirmDialog
        visible
        modal={false}
        title={dialog === 'new-session' ? 'Yeni oturum başlatılsın mı?' : 'Verilerin silinsin mi?'}
        description={dialog === 'new-session' ? 'Mevcut anonim oturumuna tekrar erişemeyeceksin. Eski verilerin otomatik olarak silinmeyecek. Yeni bir kullanıcı olarak sıfırdan başlayacaksın.' : 'Film puanların, listelerin, CineDNA verilerin ve mevcut anonim hesabın kalıcı olarak silinecek. Bu işlem geri alınamaz.'}
        confirmLabel={dialog === 'new-session' ? 'Yeni oturum başlat' : 'Verilerimi sil'}
        destructive={dialog === 'delete-data'}
        disabled={false}
        statusMessage={dialog === 'new-session' ? 'Yeni kullanıcı için onboarding başlatılacak.' : 'Silme tamamlandıktan sonra yeni anonim onboarding başlatılacak.'}
        loading={transitioning}
        error={transitionError}
        onConfirm={() => void (dialog === 'new-session' ? confirmNewSession() : confirmDeleteAccount())}
        onCancel={() => setDialog(null)}
      /> : <>
        <Pressable style={StyleSheet.absoluteFill} onPress={closeMenu} accessibilityLabel="Misafir menüsünü kapat" />
        <SafeAreaView style={styles.sheet}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <View style={styles.headerIdentity}><View style={styles.headerIcon}><UserGlyph size={28} /></View><View><Text style={styles.title}>Misafir kullanıcı</Text><Text style={styles.subtitle}>Oturumun aktif</Text></View></View>
            <Pressable onPress={closeMenu} style={styles.close} accessibilityLabel="Menüyü kapat"><Text style={styles.closeText}>×</Text></Pressable>
          </View>
          <View style={styles.divider} />
          {showAbout ? <View style={styles.about}><Text style={styles.optionTitle}>Hakkında</Text><Text style={styles.optionDescription}>CineSense film keşif uygulamasıdır.</Text><TmdbAttribution /><Pressable onPress={() => setShowAbout(false)} style={styles.aboutClose}><Text style={styles.chevron}>‹ Geri</Text></Pressable></View> : <>
          <Pressable onPress={() => setDialog('new-session')} style={styles.option} accessibilityRole="button">
            <View style={styles.optionIcon}><ActionGlyph kind="refresh" /></View><View style={styles.optionCopy}><Text style={styles.optionTitle}>Yeni oturum başlat</Text><Text style={styles.optionDescription}>Yeni bir kullanıcı olarak sıfırdan başla.</Text></View><Text style={styles.chevron}>›</Text>
          </Pressable>
          <Pressable onPress={() => setDialog('delete-data')} style={styles.option} accessibilityRole="button">
            <View style={[styles.optionIcon, styles.dangerIcon]}><ActionGlyph kind="trash" /></View><View style={styles.optionCopy}><Text style={styles.optionTitle}>Kişisel verilerimi sil</Text><Text style={styles.optionDescription}>Film puanlarını, listelerini ve CineDNA verilerini kalıcı olarak sil.</Text></View><Text style={[styles.chevron, styles.dangerText]}>›</Text>
          </Pressable>
          <Pressable onPress={() => setShowAbout(true)} style={styles.option} accessibilityRole="button"><View style={styles.optionIcon}><Text style={styles.actionGlyphText}>i</Text></View><View style={styles.optionCopy}><Text style={styles.optionTitle}>Hakkında</Text><Text style={styles.optionDescription}>Kaynaklar ve lisans bilgileri.</Text></View><Text style={styles.chevron}>›</Text></Pressable>
          </>}
        </SafeAreaView>
      </>}
    </View>
  </Modal>;
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(5, 5, 12, 0.72)' },
  sheet: { padding: spacing.lg, paddingTop: spacing.sm, backgroundColor: colors.surface, borderTopLeftRadius: borderRadius.lg, borderTopRightRadius: borderRadius.lg, borderColor: colors.border, borderWidth: 1 },
  handle: { alignSelf: 'center', width: 42, height: 4, marginBottom: spacing.lg, borderRadius: borderRadius.pill, backgroundColor: colors.border },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  headerIdentity: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  headerIcon: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24, backgroundColor: '#281A40' },
  userGlyph: { alignItems: 'center', justifyContent: 'flex-start' },
  userHead: { backgroundColor: colors.accent, marginTop: 1 },
  userBody: { backgroundColor: colors.accent, marginTop: 3 },
  title: { color: colors.textPrimary, ...typography.headline, fontSize: 18 },
  subtitle: { color: colors.textSecondary, ...typography.caption, marginTop: 2 },
  close: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  closeText: { color: colors.textSecondary, fontSize: 30, fontWeight: '300' },
  divider: { height: 1, marginVertical: spacing.lg, backgroundColor: colors.border },
  option: { flexDirection: 'row', alignItems: 'center', paddingVertical: spacing.md, gap: spacing.md },
  optionIcon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22, backgroundColor: '#281A40' },
  dangerIcon: { backgroundColor: '#39202C' },
  actionGlyph: { width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  actionGlyphText: { color: colors.accent, fontSize: 28, lineHeight: 30 },
  trashGlyph: { transform: [{ rotate: '180deg' }] },
  optionCopy: { flex: 1 },
  optionTitle: { color: colors.textPrimary, ...typography.body, fontWeight: '700' },
  optionDescription: { color: colors.textSecondary, ...typography.caption, marginTop: 3 },
  chevron: { color: colors.accent, fontSize: 28 },
  dangerText: { color: colors.danger },
  about: { gap: spacing.sm },
  aboutClose: { alignSelf: 'flex-start', paddingVertical: spacing.sm },
});
