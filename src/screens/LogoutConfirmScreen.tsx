/**
 * S9b ログアウトの確認（LogoutConfirmScreen。U5・0.4.0。BR1.5・BR4.2・BR4.5。道 `/logout`。`app/logout.tsx` が返す）。
 * route が home のとき、S9 の「ログアウト」から開く（S0 を終えた人だけの道の組。`RootNavigator` の `ROUTE_NAMES.home`）。
 * 出すもの：見出し「ログアウトしますか？」（開いたとき、フォーカスが移る）・本文（記録が端末に残ること・渡らないこと・入り直すと見えること）・「ログアウト」（主）・「やめる」（副）。
 * 開いただけでは、操作を始めない（BR1.5）。「ログアウト」を押して、初めて AccountContext の `logout` を 1 回頼む（押した同期でまとめて押せなくなる。`usePressOnce`）。
 * 「やめる」は S9 に戻るだけ（何も変えない。BR4.2）。
 * 走っている間は、2 つのボタンを押せなくし、待つ間の文（M70）を出し、Android の戻る・スワイプを止める（BR4.5。S9 と同じ作り）。
 * 結果：成功は文を出さない（状態が not_started になり、道が S0 へ移って、この画面は外れる）。失敗は赤い文（M69）を出して、この画面に残る。
 * `account_gone` は文を出さず、道に任せる。文は 1 か所の表（`operationMessages.ts`）と `settingsTexts.ts`。U6 を直接呼ばない：すべて AccountContext の関数を通る。
 */
import { useNavigation, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import { MESSAGES } from '../shell/operationMessages';
import { LOGOUT_TEXT } from '../shell/settingsTexts';
import { useAccount } from '../state/AppStateProvider';
import { useAnnounceEach } from '../ui/announcer';
import { Button, ErrorMessage, Heading, Screen, StatusText } from '../ui/controls';
import { useBlockBack, useFocusOn, usePressOnce } from '../ui/hooks';
import { colors, fontSize, spacing } from '../ui/theme';

export type LogoutConfirmScreenProps = {
  /** 見出しへフォーカスを移すとき、端末の取っ手を取る関数（初めは `findNodeHandle`。端末の部品のないテストが差しかえる） */
  focusHandleOf?: (node: unknown) => number | null | undefined;
};

export function LogoutConfirmScreen({ focusHandleOf }: LogoutConfirmScreenProps) {
  const router = useRouter();
  const navigation = useNavigation();
  const account = useAccount();
  const sayEach = useAnnounceEach();
  const headingRef = useRef<unknown>(null);

  useFocusOn(headingRef, true, focusHandleOf);

  // この画面を開く前の操作の結果は、出さない（開いたあとの操作のものだけ）
  const openedAtSeq = useRef(account.result?.seq ?? 0);
  const result = account.result && account.result.seq > openedAtSeq.current ? account.result : undefined;

  const op = account.operation;
  const running = op.status === 'running';
  const loggingOut = running && op.kind === 'logout';

  // 「ログアウト」は 1 回だけ頼む（押した同期で、2 つのボタンとも押せなくなる。NFR6.14）
  const { press, pressing } = usePressOnce(() => account.logout());
  const busy = running || pressing;

  // 待つ間は、Android の戻る・スワイプを止める（BR4.5）
  const setGestureEnabled = useCallback((enabled: boolean) => navigation.setOptions({ gestureEnabled: enabled }), [navigation]);
  useBlockBack(busy, setGestureEnabled);

  // 待つ間の文：出たとき 1 回読む（描き直しでは読まない）
  useEffect(() => {
    if (loggingOut) sayEach(LOGOUT_TEXT.M70);
  }, [loggingOut, sayEach]);

  // 失敗の文（M69）。成功・`account_gone`・やめた（文なし）は出さない（道に任せる）
  const failure =
    result && result.kind === 'logout' && result.message && result.tone !== 'none' ? MESSAGES[result.message] : undefined;

  return (
    <Screen testID="logout">
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false} testID="logout-scroll">
        <Heading testID="logout-heading" headingRef={headingRef}>
          {LOGOUT_TEXT.title}
        </Heading>
        <Text style={styles.body} testID="logout-body">
          {LOGOUT_TEXT.body}
        </Text>

        {loggingOut ? <StatusText text={LOGOUT_TEXT.M70} testID="logout-status" /> : null}
        {failure && !busy ? <ErrorMessage message={failure} testID="logout-result" /> : null}

        <View style={styles.buttons}>
          <Button label={LOGOUT_TEXT.confirm} disabled={busy} onPress={() => press()} testID="logout-confirm" />
          <Button
            label={LOGOUT_TEXT.cancel}
            variant="secondary"
            disabled={busy}
            onPress={() => router.back()}
            testID="logout-cancel"
            style={styles.second}
          />
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingBottom: spacing.lg },
  body: { fontSize: fontSize.body, color: colors.text, marginBottom: spacing.md },
  /** 2 つのボタンの間は 8 pt 以上。押せる大きさは `Button` が 44 pt 以上にする（NFR7.2） */
  buttons: { marginTop: spacing.md },
  second: { marginTop: spacing.sm },
});
