/**
 * 確認ダイアログ（S9a「記録とアカウントを消す」と、ログアウトの確認〔今のホーム。置きかわるまで〕）。
 * 開いている間は外を操作できない（`accessibilityViewIsModal`）。外側を押しても閉じない。入ったらフォーカスは見出し。
 * ボタンの組：「やめる」と「消す」・「やめる」と「もう一度」・「やめる」と「Apple でサインイン」の 3 つ（`CONFIRM_BUTTONS`）。
 * 初めに選ばれているのは「やめる」。待つ間は両方を押せず、戻るボタンも止める。
 * `message` は 1 つの文でも、文の並び（段落ごと）でもよい。`reason` は、理由の文（ふつうの色か、まちがいの赤）。
 */
import React, { useRef } from 'react';
import { Modal, StyleSheet, Text, View } from 'react-native';

import { Button, ErrorMessage } from './controls';
import { useFocusOn } from './hooks';
import { colors, fontSize, MODAL_ORIENTATIONS, spacing } from './theme';

/** ボタンの組（言葉は 1 か所）。`variant`：消す・Apple でサインインは赤い地に白、もう一度はふつう */
export const CONFIRM_BUTTONS = {
  delete: { cancel: 'やめる', confirm: '消す', variant: 'danger' },
  retry: { cancel: 'やめる', confirm: 'もう一度', variant: 'primary' },
  reauth: { cancel: 'やめる', confirm: 'Apple でサインイン', variant: 'danger' },
} as const;

type Props = {
  visible: boolean;
  title: string;
  message: string | readonly string[];
  /** 理由の文（M25・M37・M38・M39 など）。tone：info＝ふつうの色（M37）／error＝まちがいの赤 */
  reason?: { text: string; tone: 'info' | 'error' };
  cancelLabel: string;
  confirmLabel: string;
  confirmVariant?: 'primary' | 'danger';
  onCancel: () => void;
  onConfirm: () => void;
  /** 待つ間（消している）。両方のボタンを押せず、戻るボタンでも閉じない */
  busy?: boolean;
  /** 待つ間のボタンの文（例：「消しています…」。M24） */
  busyLabel?: string;
  testID?: string;
};

export function ConfirmDialog({
  visible,
  title,
  message,
  reason,
  cancelLabel,
  confirmLabel,
  confirmVariant = 'primary',
  onCancel,
  onConfirm,
  busy = false,
  busyLabel,
  testID = 'confirm-dialog',
}: Props) {
  const titleRef = useRef<unknown>(null);
  useFocusOn(titleRef, visible);
  const paragraphs = typeof message === 'string' ? [message] : message;
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      supportedOrientations={[...MODAL_ORIENTATIONS]}
      // 待つ間は、戻るボタンでも閉じない。そうでなければ、「やめる」と同じ
      onRequestClose={() => {
        if (!busy) onCancel();
      }}
      testID={testID}
    >
      <View style={styles.scrim}>
        <View style={styles.box} accessibilityViewIsModal accessibilityRole="alert" testID={`${testID}-box`}>
          <Text ref={titleRef as never} accessible accessibilityRole="header" style={styles.title}>
            {title}
          </Text>
          {paragraphs.map((text, i) => (
            <Text key={i} style={styles.message}>
              {text}
            </Text>
          ))}
          {reason ? (
            reason.tone === 'error' ? (
              <ErrorMessage message={reason.text} testID={`${testID}-reason`} />
            ) : (
              <Text style={styles.reason} testID={`${testID}-reason`}>
                {reason.text}
              </Text>
            )
          ) : null}
          <View style={styles.actions}>
            <Button label={cancelLabel} onPress={onCancel} variant="secondary" disabled={busy} testID={`${testID}-cancel`} />
            <Button
              label={confirmLabel}
              loadingLabel={busyLabel}
              onPress={onConfirm}
              variant={confirmVariant}
              loading={busy}
              testID={`${testID}-confirm`}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: colors.scrim, justifyContent: 'center', padding: spacing.lg },
  box: {
    backgroundColor: colors.surface,
    borderRadius: 12,
    padding: spacing.lg,
    maxWidth: 480,
    width: '100%',
    alignSelf: 'center',
  },
  title: { fontSize: fontSize.title - 4, fontWeight: '700', color: colors.text, marginBottom: spacing.md },
  message: { fontSize: fontSize.body, color: colors.text, marginBottom: spacing.md, lineHeight: 26 },
  reason: { fontSize: fontSize.body, color: colors.text, marginBottom: spacing.md },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.md, flexWrap: 'wrap', marginTop: spacing.sm },
});
