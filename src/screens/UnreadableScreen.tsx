/**
 * 読めなかった画面（SD2。route が unreadable のとき。`Stack` を置かない。Step 17。文は `screenTexts.ts` の 1 か所。本人の決め：3.14）
 * 出すもの：見出し M44・開き直しの案内（M57。開き直しても読めなかったなら M58）・M59・「もう一度」・読み直して読めなかったときの M46・
 * 印の付いた種類ごとの「手放すと何が起きるか」（M47〜M50）と、ボタン「手放して続ける」（M51。確かめの `ConfirmDialog`〔M53〕。待つ間は M60）。
 * 道は置かない：S0 にも S2 にも進めない（出口は、開き直す・もう一度・手放して続ける だけ）。時計では読み直さない（NFR2.3）。
 * 「もう一度」は、押した直後に押せなくなり、読み直しの間（と、開いたときの確かめの間）は「読み込んでいます…」（M45）。
 * 戻る：Android の戻るボタンはアプリを閉じる（端末に任せる。ここで止めない）。読み直しの間も止めない（読むだけで、記録を捨てる道がない）。
 * U6 を直接呼ばない：すべて AccountContext の関数（`rereadAccountState`・`acknowledgeLoss`）を通る。保存のキーの文字は持たない。
 */
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';

import type { StorageKind } from '../account/types';
import { LOSS_BUTTON_TEXT, LOSS_TEXT, SCREEN_TEXT, unreadableGuide } from '../shell/screenTexts';
import { useAnnounceEach } from '../ui/announcer';
import { Button, ErrorMessage, Heading, Screen } from '../ui/controls';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import { useFocusOn, usePressOnce } from '../ui/hooks';
import { colors, fontSize, spacing } from '../ui/theme';
import { useAccount } from '../state/AppStateProvider';

export type UnreadableScreenProps = {
  /** 見出しへフォーカスを移すとき、端末の取っ手を取る関数（初めは `findNodeHandle`。端末の部品のないテストが差しかえる） */
  focusHandleOf?: (node: unknown) => number | null | undefined;
};

export function UnreadableScreen({ focusHandleOf }: UnreadableScreenProps) {
  const account = useAccount();
  const sayEach = useAnnounceEach();
  const headingRef = useRef<unknown>(null);
  const [dialogKind, setDialogKind] = useState<StorageKind | undefined>(undefined);

  useFocusOn(headingRef, true, focusHandleOf);

  const { press: pressReread, pressing: rereadPressing } = usePressOnce(() => account.rereadAccountState());
  const { press: pressRelease, pressing: releasing } = usePressOnce(async () => {
    const kind = dialogKind;
    if (!kind) return;
    await account.acknowledgeLoss(kind);
    setDialogKind(undefined); // 手放せたら、route が変わって、この画面は消える。失敗なら、M52 を出して、この画面に残る
  });

  // 読み直したのに読めなかった（M46）・手放しに失敗した（M52）：出たとき 1 回読み上げる（押すたびに、また出る）
  useEffect(() => {
    if (account.rereadFailed) sayEach(SCREEN_TEXT.M46);
  }, [account.rereadFailed, sayEach]);
  useEffect(() => {
    if (account.acknowledgeFailed) sayEach(LOSS_BUTTON_TEXT.M52);
  }, [account.acknowledgeFailed, sayEach]);

  const kinds = account.storageKinds;
  const waiting = rereadPressing || account.rereading || account.checkingOpen; // 「もう一度」を「読み込んでいます…」にして、押せなくする
  const anyBusy = waiting || account.acknowledging || releasing;
  const guide = unreadableGuide(account.storageRepeated, kinds.length > 0);

  return (
    <Screen testID="unreadable">
      <Heading testID="unreadable-heading" headingRef={headingRef}>
        {SCREEN_TEXT.M44}
      </Heading>

      {guide.map((line) => (
        <Text key={line.id} style={styles.body} testID={`unreadable-${line.id}`}>
          {line.text}
        </Text>
      ))}

      <View style={styles.block}>
        <Button
          label="もう一度"
          loadingLabel={SCREEN_TEXT.M45}
          loading={waiting}
          disabled={anyBusy}
          onPress={() => pressReread()}
          testID="unreadable-retry"
        />
        {account.rereadFailed ? <ErrorMessage message={SCREEN_TEXT.M46} testID="unreadable-M46" /> : null}
      </View>

      {kinds.map((kind) => (
        <View key={kind} style={styles.block} testID={`unreadable-loss-${kind}`}>
          <Text style={styles.body}>{LOSS_TEXT[kind].text}</Text>
          <Button
            label={LOSS_BUTTON_TEXT.M51}
            variant="secondary"
            disabled={anyBusy}
            onPress={() => setDialogKind(kind)}
            testID={`unreadable-release-${kind}`}
          />
        </View>
      ))}
      {account.acknowledgeFailed ? <ErrorMessage message={LOSS_BUTTON_TEXT.M52} testID="unreadable-M52" /> : null}

      <ConfirmDialog
        visible={dialogKind !== undefined}
        title={LOSS_BUTTON_TEXT.M51}
        message={dialogKind ? LOSS_TEXT[dialogKind].text : ''}
        cancelLabel={LOSS_BUTTON_TEXT.M53.cancel}
        confirmLabel={LOSS_BUTTON_TEXT.M53.confirm}
        confirmVariant="danger"
        busy={releasing || account.acknowledging}
        busyLabel={SCREEN_TEXT.M60}
        onCancel={() => setDialogKind(undefined)}
        onConfirm={() => pressRelease()}
        testID="unreadable-dialog"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  body: { fontSize: fontSize.body, color: colors.text, marginBottom: spacing.md },
  block: { marginBottom: spacing.lg },
});
