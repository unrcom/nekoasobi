/**
 * S2 ホーム（HomeScreen。WF4・Step 20）。route が home のときの入口の画面（`app/index.tsx` が返す）。
 * 並び（フォーカスの順。interaction-spec §5）：見出し「ホーム」→ 送れていない記録の帯 → ネコを遊ばせる → 獲物 → 獲物の要約 → 記録 → 設定 → 版。
 * v0.4.0（U3）：順番が空のとき、「ネコを遊ばせる」は押せない見た目になり（押しても動かない）、理由の 1 行が下に出る。要約は出さない（BR3.1）。段があれば、要約は「獲物の順番：A → B → C」（BR3.2）。
 * 確かめ用の表示がオンのときだけ、版のそばに「ログインの復元」の 1 行（C-A7・CT-07）と、カメラ部品の確かめの入口を出す。
 * ログアウトと遊びの設定は置かない（FR8.7。設定は S9）。タブレットの横向きでは 2 列（左：遊ぶ・獲物・要約、右：記録・設定）。
 * 帯の「再試行」は AccountContext の `retryPending` を通す（U6 を直接呼ばない）。再試行の状態（idle・retrying・success・error）は、この画面だけが持つ。
 * 送れた文（「記録しました」）は、一定時間あとに消す。時計（`setTimeout`）は、この 1 つだけ。画面を離れると止める（PD2 の (2)）。
 */
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

import { HOME_TEXT, loginRestoreLine, orderStepNames, orderSummaryLine } from '../shell/homeTexts';
import { PREY_KINDS } from '../prey/kinds';
import { canStartPlay } from '../settings';
import { useAccount, usePlay, useScreen } from '../state/AppStateProvider';
import { AppName, Button, Heading, StatusText, Screen } from '../ui/controls';
import { useFocusOn } from '../ui/hooks';
import { HiddenDebugToggle } from '../ui/HiddenDebugToggle';
import { useLayout } from '../ui/layout';
import { PendingBanner, type RetryState } from '../ui/PendingBanner';
import { appVersionLabel } from '../ui/appVersion';
import { colors, fontSize, spacing } from '../ui/theme';

/** 送れた文を出しておく時間（今の `app/index.tsx` と同じ） */
const SUCCESS_MESSAGE_MS = 3000;

/** 画面の行き先（S7 は U9 が作る。この名前で道のファイルを置く） */
export const HOME_ROUTES = {
  play: '/guide',
  prey: '/prey',
  records: '/records',
  settings: '/settings',
  cameraProbe: '/camera-probe',
  tempCheck: '/temp-check', // TEMP-U3-CHECK・TEMP-U6-CHECK（確かめが終わったら消す）
} as const;

export type HomeScreenProps = {
  /** 見出しへフォーカスを移すとき、端末の取っ手を取る関数（初めは `findNodeHandle`。端末の部品のないテストが差しかえる） */
  focusHandleOf?: (node: unknown) => number | null | undefined;
  /** 版とビルド番号の文字（初めは `appVersionLabel()`）。テストが差しかえる */
  versionLabel?: string;
};

export function HomeScreen({ focusHandleOf, versionLabel }: HomeScreenProps) {
  const router = useRouter();
  const account = useAccount();
  const { settings, toggleCameraDebug } = usePlay();
  const { ready, cameraProbeOn, notices } = useScreen();
  const layout = useLayout();
  const headingRef = useRef<unknown>(null);

  useFocusOn(headingRef, true, focusHandleOf);

  // 再試行の状態（この画面だけが持つ）
  const [retryState, setRetryState] = useState<RetryState>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (timer.current) clearTimeout(timer.current);
    };
  }, []);

  const retry = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    setRetryState('retrying');
    let ok = false;
    try {
      ok = (await account.retryPending()).ok;
    } catch {
      ok = false;
    }
    if (!mounted.current) return;
    if (ok) {
      setRetryState('success');
      timer.current = setTimeout(() => {
        if (mounted.current) setRetryState('idle');
      }, SUCCESS_MESSAGE_MS);
    } else {
      setRetryState('error');
    }
  }, [account]);

  const status = account.pendingStatus;
  const phase = account.account.phase;
  // まだ端末に置いたままの記録があるとき（アカウントがない）は、「記録しました」にしない
  const stillPending = phase === 'pending' && status.count >= 1;
  const shownRetryState: RetryState = retryState === 'success' && stillPending ? 'idle' : retryState;

  // 「ネコを遊ばせる」を押せるか：U1 の `canStartPlay` に聞く（BR3.1。画面で段の数を数えない）。読み込み中は、今のまま（押せる）
  const playBlocked = ready && !canStartPlay(settings).canStart;
  // 獲物の要約：順番の最初の 3 段（BR3.2）。押せないとき（順番が空）は出さない。理由の行が代わりに出る
  const summary = playBlocked ? undefined : orderSummaryLine(orderStepNames(settings, PREY_KINDS));
  const settingsUnreadable = Object.values(notices).some(Boolean);
  const restoreLine = cameraProbeOn ? loginRestoreLine(account.loginRestore) : undefined;
  const label = versionLabel ?? appVersionLabel();
  const twoColumns = layout.columns === 2;

  const playButton = (
    <>
      <Button
        label={HOME_TEXT.play}
        size="large"
        onPress={() => router.push(HOME_ROUTES.play)}
        disabled={playBlocked}
        testID="home-play"
      />
      {playBlocked ? <StatusText text={HOME_TEXT.playBlocked} testID="home-play-blocked" /> : null}
    </>
  );
  const preyBlock = (
    <>
      <Button label={HOME_TEXT.prey} variant="secondary" onPress={() => router.push(HOME_ROUTES.prey)} testID="home-prey" />
      {summary ? <StatusText text={summary} testID="home-prey-summary" /> : null}
      {settingsUnreadable ? <StatusText text={HOME_TEXT.settingsUnreadable} testID="home-settings-unreadable" /> : null}
    </>
  );
  const recordsButton = (
    <Button label={HOME_TEXT.records} variant="secondary" onPress={() => router.push(HOME_ROUTES.records)} testID="home-records" />
  );
  const settingsButton = (
    <Button label={HOME_TEXT.settings} variant="secondary" onPress={() => router.push(HOME_ROUTES.settings)} testID="home-settings" />
  );

  return (
    <Screen testID="home" style={twoColumns ? styles.wide : undefined}>
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false} testID="home-scroll">
        <AppName testID="home-app-name" />
        <Heading testID="home-heading" headingRef={headingRef}>
          {HOME_TEXT.heading}
        </Heading>

        <PendingBanner status={status} phase={phase} retryState={shownRetryState} onRetry={retry} testID="home-pending" />

        {twoColumns ? (
          <View style={styles.row} testID="home-columns">
            <View style={styles.column}>
              {playButton}
              {preyBlock}
            </View>
            <View style={styles.column}>
              {recordsButton}
              {settingsButton}
            </View>
          </View>
        ) : (
          <View style={styles.column} testID="home-column">
            {playButton}
            {preyBlock}
            {recordsButton}
            {settingsButton}
          </View>
        )}

        <HiddenDebugToggle
          label={label}
          onToggle={toggleCameraDebug}
          style={styles.version}
          testID="home-version"
        />
        {restoreLine ? <StatusText text={restoreLine} testID="home-login-restore" /> : null}
        {cameraProbeOn ? (
          <Button
            label={HOME_TEXT.cameraProbe}
            variant="link"
            onPress={() => router.push(HOME_ROUTES.cameraProbe)}
            testID="home-camera-probe"
          />
        ) : null}
        {/* TEMP-U3-CHECK・TEMP-U6-CHECK */}
        {cameraProbeOn ? (
          <Button label="実機の確かめ（一時）" variant="link" onPress={() => router.push(HOME_ROUTES.tempCheck)} testID="home-temp-check" />
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingBottom: spacing.lg },
  /** 2 列のとき、`Screen` の幅の上限（560 pt）を外す（S2 だけ。design-system-mapping §3） */
  wide: { width: '100%' },
  row: { flexDirection: 'row', gap: spacing.lg },
  column: { flex: 1, gap: spacing.md },
  version: { fontSize: fontSize.caption, color: colors.textMuted, textAlign: 'right', marginTop: spacing.md },
});
