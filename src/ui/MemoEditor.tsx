/**
 * メモの入力（S6。FR6.2・UT-29）。今の `app/records.tsx` の `MemoEditor` を移した。
 * 上限（`MEMO_MAX_LENGTH`）で入力が切れる。保存は `onSave` が真偽で答える：偽なら、その場に残って文を出す（投げない）。
 * 「保存」は、押した同期で押せなくなり、終わるまで 2 度目は何もしない（`usePressOnce`）。画面を離れても、時計は残らない。
 */
import React, { useState } from 'react';
import { Modal, StyleSheet, Text, TextInput, View } from 'react-native';

import { MEMO_MAX_LENGTH } from '../domain/records';
import { RECORDS_TEXT } from '../shell/recordsTexts';
import { Button, ErrorMessage } from './controls';
import { usePressOnce } from './hooks';
import { colors, fontSize, MIN_TOUCH, MODAL_ORIENTATIONS, spacing } from './theme';

export type MemoEditorProps = {
  /** いまのメモ（なければ空） */
  initial: string;
  onCancel: () => void;
  /** 保存の結果：真なら呼び手が閉じる。偽なら、ここに残って文を出す */
  onSave: (memo: string) => Promise<boolean>;
};

export function MemoEditor({ initial, onCancel, onSave }: MemoEditorProps) {
  const [memo, setMemo] = useState(initial);
  const [failed, setFailed] = useState(false);
  const { press, pressing } = usePressOnce(async () => {
    setFailed(false);
    let ok = false;
    try {
      ok = await onSave(memo);
    } catch {
      ok = false;
    }
    if (!ok) setFailed(true);
  });

  return (
    <Modal visible transparent animationType="fade" supportedOrientations={[...MODAL_ORIENTATIONS]} onRequestClose={onCancel} testID="memo-editor">
      <View style={styles.scrim}>
        <View style={styles.dialog} accessibilityViewIsModal>
          <Text accessibilityRole="header" style={styles.title} nativeID="memo-label">
            {RECORDS_TEXT.memoTitle}
          </Text>
          <TextInput
            value={memo}
            onChangeText={setMemo}
            maxLength={MEMO_MAX_LENGTH}
            accessibilityLabel={RECORDS_TEXT.memoTitle}
            accessibilityLabelledBy="memo-label"
            style={styles.input}
            testID="memo-input"
            autoFocus
          />
          <Text style={styles.caption}>{RECORDS_TEXT.memoExample}</Text>
          {failed ? <ErrorMessage message={RECORDS_TEXT.memoSaveFailed} testID="memo-error" /> : null}
          <View style={styles.actions}>
            <Button label={RECORDS_TEXT.cancel} onPress={onCancel} variant="secondary" disabled={pressing} testID="memo-cancel-button" />
            <Button label={RECORDS_TEXT.save} onPress={() => press()} loading={pressing} testID="memo-save-button" />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: colors.scrim, justifyContent: 'center', padding: spacing.lg },
  dialog: { backgroundColor: colors.surface, borderRadius: 12, padding: spacing.lg, maxWidth: 480, width: '100%', alignSelf: 'center' },
  title: { fontSize: fontSize.body + 2, fontWeight: '700', color: colors.text, marginBottom: spacing.sm },
  input: {
    minHeight: MIN_TOUCH + 4,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: 8,
    paddingHorizontal: spacing.md,
    fontSize: fontSize.body,
    color: colors.text,
  },
  caption: { fontSize: fontSize.caption, color: colors.textMuted, marginTop: spacing.xs },
  actions: { flexDirection: 'row', justifyContent: 'flex-end', gap: spacing.md, marginTop: spacing.lg },
});
