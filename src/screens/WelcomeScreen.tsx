/**
 * S0 はじめに（WelcomeScreen。WF3・4.3。Step 19）。route が welcome のとき（`RootNavigator` の `Stack.Protected`）に出る。
 * 並び（フォーカスの順。interaction-spec §5）：見出し「ネコあそび」→ 片付け中の帯（M54）→ わけの 1 行（M26・M27・M35・M36・M64〔ログアウト。U5〕）→ 説明 →
 * 前の版の記録の帯（M12）→ カメラの説明（0.4.0 の新しい流れに合わせた案。U4。0.3.1 までは本人の言葉のまま。FR7.6）→ プライバシーポリシー → 待つ間の文・まちがいの文 → 「はじめる」→ 前に使っていたアカウントで入る（サインイン）。
 * 3 つのボタン（はじめる・Apple・Google）は、押した同期でまとめて押せなくなり（`usePressOnce` の 1 つの latch）、操作が走っている間は、結果が返るまで押せない。
 * 待つ間（M1・M3）は、出たとき 1 回読み上げる。結果の文（M2・M5・M8・M9・M42）は、controller が 1 回読み上げ済み。ここは出すだけ。
 * 通信がない・返事がないときの「はじめる」は、エラーを出さず、U6 が S2 の側（pending）へ進める。ここで時計は使わない（NFR2.3）。
 * U6 を直接呼ばない：すべて AccountContext の関数（`start`・`restoreAtWelcome`・`leaveWelcome`）を通る。
 * S0 を離れて home に移ったとき、前の版の記録の帯（M12）を次から出さない（`leaveWelcome`）。
 */
import React, { useEffect, useRef } from 'react';
import { ScrollView, StyleSheet, Text, View } from 'react-native';

import type { Provider } from '../account/types';
import { MESSAGES } from '../shell/operationMessages';
import { goneReasonLine, WELCOME_TEXT } from '../shell/screenTexts';
import { ACCOUNT_TEXT, AccountSection, type AccountActivity } from '../ui/AccountSection';
import { useAnnounceEach } from '../ui/announcer';
import { AppName, Button, ErrorMessage, NoticeBanner, Screen, StatusText } from '../ui/controls';
import { useBlockBack, useFocusOn, usePressOnce } from '../ui/hooks';
import { InAppPageLink } from '../ui/InAppPageLink';
import { colors, fontSize, spacing } from '../ui/theme';
import { useAccount, usePorts } from '../state/AppStateProvider';

export type WelcomeScreenProps = {
  /** 見出しへフォーカスを移すとき、端末の取っ手を取る関数（初めは `findNodeHandle`。端末の部品のないテストが差しかえる） */
  focusHandleOf?: (node: unknown) => number | null | undefined;
};

type Action = { kind: 'start' } | { kind: 'restore'; provider: Provider };

export function WelcomeScreen({ focusHandleOf }: WelcomeScreenProps) {
  const account = useAccount();
  const ports = usePorts();
  const sayEach = useAnnounceEach();
  const headingRef = useRef<unknown>(null);

  useFocusOn(headingRef, true, focusHandleOf);

  // 3 つのボタンは 1 つの latch を分け合う（どれかを押した同期で、3 つとも押せなくなる。PT-10）
  const { press, pressing } = usePressOnce((action: Action) =>
    action.kind === 'start' ? account.start() : account.restoreAtWelcome(action.provider),
  );

  const op = account.operation;
  const running = op.status === 'running';
  const starting = running && op.kind === 'start';
  const restoring = running && op.kind === 'restore_welcome';
  const busy = running || pressing;
  // 片付けを止めている間（`cleanupPending`）は、ボタンをずっと押せなくする（M54 が「新しくはじめることも、前に使っていたアカウントで入ることもできません」と言うのと、見た目をそろえる。
  // 読み直しの合間に押せて、M8 が出る、を作らない。本人の決め：メッセージ 06def406）。読み直しが走っている間も同じ（R-07）。戻るボタンは止めない（操作ではないので）
  const blocked = busy || account.rereading || account.account.cleanupPending;
  // 「戻している」以外の待ち（はじめる・押した直後・ほかの操作・読み直し）は、文は出さず、サインインのボタンだけ押せなくする
  const activity: AccountActivity = restoring ? 'restoring' : blocked ? 'deleting' : 'none';
  const waitingText = starting ? WELCOME_TEXT.M1 : restoring ? ACCOUNT_TEXT.M3 : undefined;

  useBlockBack(busy);

  // 待つ間の文：出たとき 1 回読む（描き直しでは読まない）
  useEffect(() => {
    if (waitingText) sayEach(waitingText);
  }, [waitingText, sayEach]);

  // S0 を離れる（home に移って、この画面が外れる）とき、前の版の記録の帯を次から出さない。
  // 外れる描き直しでは、この画面はもう描かれない（最後の phase を見られない）ので、外れたこと自体を合図にする。
  // `leaveWelcome` は、読めているとき・帯が出ているときだけ働く（controller が見る）。
  const leave = useRef(account.leaveWelcome);
  leave.current = account.leaveWelcome;
  useEffect(
    () => () => {
      void leave.current();
    },
    [],
  );

  // この画面の操作の結果（start・restore_welcome のものだけ。まちがい＝赤、ふつう＝ふつうの色）
  const result = account.result;
  const shown =
    result && (result.kind === 'start' || result.kind === 'restore_welcome') && result.message && result.tone !== 'none'
      ? { text: MESSAGES[result.message], tone: result.tone }
      : undefined;

  const reasonLine = goneReasonLine(account.account.goneReason);
  // カメラの説明は OS で分ける（H9。Android は「ネコが見ているか」を見分けない。iOS は今のまま）
  const android = ports.platform === 'android';
  const cameraLead = android ? WELCOME_TEXT.cameraLeadAndroid : WELCOME_TEXT.cameraLead;
  const cameraItems = android ? WELCOME_TEXT.cameraItemsAndroid : WELCOME_TEXT.cameraItems;
  const hasApple = account.providers.includes('apple');

  return (
    <Screen testID="welcome">
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false} testID="welcome-scroll">
        <AppName testID="welcome-heading" headingRef={headingRef} />

        {account.account.cleanupPending ? <NoticeBanner text={WELCOME_TEXT.M54} testID="welcome-M54" /> : null}
        {reasonLine ? <NoticeBanner text={reasonLine} testID="welcome-reason" /> : null}

        <Text style={styles.body}>{WELCOME_TEXT.intro}</Text>
        <Text style={styles.body}>{WELCOME_TEXT.introNote}</Text>

        {account.showLegacyNotice ? <NoticeBanner text={WELCOME_TEXT.M12} testID="welcome-M12" /> : null}

        <View style={styles.block}>
          <Text style={styles.body}>{cameraLead}</Text>
          {cameraItems.map((item) => (
            <Text key={item} style={styles.item}>
              {item}
            </Text>
          ))}
          <Text style={styles.body}>{WELCOME_TEXT.cameraWhen}</Text>
          <Text style={styles.body}>{WELCOME_TEXT.cameraDenied}</Text>
          <Text style={styles.body}>{WELCOME_TEXT.cameraPrivacy}</Text>
        </View>

        <InAppPageLink label={WELCOME_TEXT.privacyLink} page="privacy" ports={ports.page} log={ports.log} testID="welcome-privacy" />

        {waitingText && !starting ? <StatusText text={waitingText} testID="welcome-status" /> : null}
        {shown ? (
          shown.tone === 'error' ? (
            <ErrorMessage message={shown.text} testID="welcome-result" />
          ) : (
            <StatusText text={shown.text} testID="welcome-result" />
          )
        ) : null}

        <Button
          label={WELCOME_TEXT.start}
          loadingLabel={WELCOME_TEXT.M1}
          loading={starting}
          disabled={blocked}
          onPress={() => press({ kind: 'start' })}
          testID="welcome-start"
          style={styles.start}
        />

        <View style={styles.block}>
          <Text style={styles.body}>{hasApple ? WELCOME_TEXT.restoreLead.both : WELCOME_TEXT.restoreLead.googleOnly}</Text>
          <AccountSection
            place="welcome"
            providers={account.providers}
            activity={activity}
            hideStatus
            onRestore={(provider) => press({ kind: 'restore', provider })}
            onDelete={() => undefined}
            testID="welcome-account"
          />
        </View>
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingBottom: spacing.lg },
  body: { fontSize: fontSize.body, color: colors.text, marginBottom: spacing.sm },
  item: { fontSize: fontSize.body, color: colors.text, marginBottom: spacing.xs },
  block: { marginTop: spacing.md, marginBottom: spacing.md },
  start: { marginTop: spacing.md },
});
