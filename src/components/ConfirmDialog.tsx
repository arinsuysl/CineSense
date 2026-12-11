import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { borderRadius, colors, spacing, typography } from '../theme';

type ConfirmDialogProps = {
  visible: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  error?: string | null;
  disabled?: boolean;
  statusMessage?: string;
  modal?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
};

export function ConfirmDialog({
  visible,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Vazgeç',
  destructive = false,
  loading = false,
  error = null,
  disabled = false,
  statusMessage,
  modal = true,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const [submitting, setSubmitting] = useState(false);
  const busy = loading || submitting;

  useEffect(() => {
    if (!visible) setSubmitting(false);
  }, [visible]);

  async function handleConfirm() {
    if (busy || disabled) return;
    setSubmitting(true);
    try {
      await onConfirm();
    } finally {
      setSubmitting(false);
    }
  }

  const content = <View style={styles.card}>
    <Text style={styles.title}>{title}</Text>
    <Text style={styles.description}>{description}</Text>
    {statusMessage ? <Text style={styles.status}>{statusMessage}</Text> : null}
    {error ? <Text style={styles.error}>{error}</Text> : null}
    <View style={styles.actions}>
      <Pressable disabled={busy} onPress={onCancel} style={[styles.cancel, busy && styles.disabled]}>
        <Text style={styles.cancelText}>{cancelLabel}</Text>
      </Pressable>
      <Pressable disabled={busy || disabled} onPress={() => void handleConfirm()} style={[destructive ? styles.danger : styles.confirm, (busy || disabled) && styles.disabled]}>
        {busy ? <ActivityIndicator color={colors.textPrimary} /> : <Text style={styles.confirmText}>{confirmLabel}</Text>}
      </Pressable>
    </View>
  </View>;

  if (!modal) return <View style={styles.inlineBackdrop}><Pressable style={StyleSheet.absoluteFill} onPress={onCancel} accessibilityLabel="Pencereyi kapat" />{content}</View>;
  return <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}><View style={styles.backdrop}><Pressable style={StyleSheet.absoluteFill} onPress={onCancel} accessibilityLabel="Pencereyi kapat" />{content}</View></Modal>;
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, backgroundColor: 'rgba(5, 5, 12, 0.78)' },
  inlineBackdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, backgroundColor: 'rgba(5, 5, 12, 0.78)' },
  card: { width: '100%', maxWidth: 380, padding: spacing.xl, backgroundColor: colors.surface, borderColor: colors.border, borderWidth: 1, borderRadius: borderRadius.lg },
  title: { color: colors.textPrimary, ...typography.headline },
  description: { color: colors.textSecondary, ...typography.body, marginTop: spacing.md },
  status: { color: colors.accent, ...typography.caption, marginTop: spacing.md },
  error: { color: colors.danger, ...typography.caption, marginTop: spacing.md },
  actions: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.xl },
  cancel: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderColor: colors.border, borderWidth: 1, borderRadius: borderRadius.md },
  confirm: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.md, backgroundColor: colors.primary },
  danger: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: borderRadius.md, backgroundColor: '#A84B60' },
  cancelText: { color: colors.accent, ...typography.label },
  confirmText: { color: colors.textPrimary, ...typography.label },
  disabled: { opacity: 0.48 },
});
