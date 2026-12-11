/**
 * 種類の一覧（PreyKindPicker。U3。BR1.4・BR1.8・BR4.2・NFR7.3。`frontend-components.md`・`functional-spec.md` の手順 4）。
 * 「段を足す」と、段の「種類」の行が、同じ部品を使う。React Native の `Modal`（新しい外の部品は入れない。TD3）で、下から出る板にする。
 * 7 種類を `PREY_KINDS` の順に、止まった絵（`PreyStill`）と名前の行で、いつも全部出す（すでに入っている種類も省かない。同じ種類を 2 回入れられる。BR1.4）。
 * いまの種類（`currentKindId`。「段を足す」から開いたときは `null`）の行に、「いまの種類」の印と読み上げを付ける。
 * 閉じ方は 3 つ：閉じるボタン（`onClose`）・端末の戻る操作（`Modal` の `onRequestClose`。`onClose`）・1 つ選ぶ（`onSelect`）。
 * 選んだとき、この部品は `onSelect` だけを呼ぶ。閉じる（`visible` を偽にする）のは親（同じ種類を選んだときは保存せず閉じるだけ・足したときの読み上げとフォーカスは、親が決める）。
 * 続けて 2 回押されても、`onSelect` は 1 回だけ（足すのが 2 回にならない）。開き直すと、また選べる。
 * 開いたとき「種類を選んでください」を読み上げる（`useAnnounceEach`）。フォーカスを、開いた部品へ戻す所は、親（画面）が受け持つ。
 */
import React, { useEffect, useRef } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { PREY_KINDS } from '../prey/kinds';
import { ORDER_TEXT, pickerRowLabel } from '../preySetup/orderTexts';
import type { Background } from '../settings';
import { useAnnounceEach } from './announcer';
import { Button } from './controls';
import { PreyStill } from './PreyStill';
import { CONTENT_MAX_WIDTH, colors, fontSize, MIN_TOUCH, MODAL_ORIENTATIONS, spacing } from './theme';

export type PreyKindPickerProps = {
  /** 開いているか */
  visible: boolean;
  /** いまの種類の id（その行に印を付ける）。印を付けないとき（段を足す）は `null` */
  currentKindId: string | null;
  /** 絵の背景（設定の背景） */
  background: Background;
  /** 1 つ選んだとき。同じ種類（`currentKindId` と同じ）も呼ばれる */
  onSelect: (kindId: string) => void;
  /** 閉じるボタン・端末の戻る操作のとき */
  onClose: () => void;
  testID: string;
};

export function PreyKindPicker({ visible, currentKindId, background, onSelect, onClose, testID }: PreyKindPickerProps) {
  const sayEach = useAnnounceEach();
  /** 選んだ直後の 2 度目の押しを止める。開き直すと戻す */
  const picked = useRef(false);

  useEffect(() => {
    if (!visible) return;
    picked.current = false;
    sayEach(ORDER_TEXT.pickerTitle);
    // 開いたときだけ読む（`sayEach` は変わらない）
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const select = (kindId: string) => {
    if (picked.current) return;
    picked.current = true;
    onSelect(kindId);
  };

  return (
    <Modal visible={visible} transparent animationType="slide" supportedOrientations={[...MODAL_ORIENTATIONS]} onRequestClose={onClose} testID={testID}>
      <View style={styles.scrim}>
        <View style={styles.sheet} accessibilityViewIsModal>
          <Text accessible accessibilityRole="header" style={styles.title} testID={`${testID}-title`}>
            {ORDER_TEXT.pickerTitle}
          </Text>
          <ScrollView style={styles.list} showsVerticalScrollIndicator={false}>
            {PREY_KINDS.map((kind) => {
              const current = kind.id === currentKindId;
              return (
                <Pressable
                  key={kind.id}
                  accessibilityRole="button"
                  accessibilityLabel={pickerRowLabel(kind.name, current)}
                  accessibilityState={{ selected: current }}
                  onPress={() => select(kind.id)}
                  style={[styles.row, current && styles.rowCurrent]}
                  testID={`${testID}-row-${kind.id}`}
                >
                  <PreyStill kindId={kind.id} name={kind.name} background={background} testID={`${testID}-still-${kind.id}`} />
                  <View style={styles.texts}>
                    <Text style={styles.name}>{kind.name}</Text>
                    {current ? (
                      <Text style={styles.mark} testID={`${testID}-current`}>
                        {ORDER_TEXT.pickerCurrent}
                      </Text>
                    ) : null}
                  </View>
                </Pressable>
              );
            })}
          </ScrollView>
          <Button label={ORDER_TEXT.pickerClose} onPress={onClose} variant="secondary" testID={`${testID}-close`} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: colors.scrim, justifyContent: 'flex-end', alignItems: 'center' },
  sheet: {
    width: '100%',
    maxWidth: CONTENT_MAX_WIDTH,
    maxHeight: '85%',
    backgroundColor: colors.surface,
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    padding: spacing.md,
    gap: spacing.sm,
  },
  title: { fontSize: fontSize.title, fontWeight: '700', color: colors.text },
  list: { flexGrow: 0 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    minHeight: MIN_TOUCH,
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.sm,
    borderRadius: 8,
  },
  rowCurrent: { backgroundColor: colors.surfaceAlt },
  texts: { flex: 1, flexShrink: 1 },
  name: { fontSize: fontSize.body, color: colors.text, fontWeight: '600' },
  mark: { fontSize: fontSize.caption, color: colors.textMuted },
});
