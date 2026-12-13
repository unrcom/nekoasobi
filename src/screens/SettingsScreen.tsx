/**
 * S9 その他設定と、その中の S9a「記録とアカウントを消す」（SettingsScreen。WF6・WF7・Step 22）。route が home のとき、S2 の「設定」から開く画面（`app/settings.tsx` が返す）。
 * 並び（フォーカスの順。interaction-spec §5）：「< ホーム」（初めのフォーカス）→ 見出し「設定」→ （知らせの帯 M32・M56）→ 遊び → 音と背景 → アカウント → このアプリについて。
 * 設定は、変えたらすぐ画面の値を変えて保存を頼む（`updateSettings`。WF2）。選べるか・次の値は、U3 の `check`・`apply` で決める（ここで範囲を持たない）。
 * 保存できなかったとき、頼んだ項目の下に M22。印を保存できていない端末で断られたときは M56（読み上げの関数では読まない。止めない）。
 * アカウント（`AccountSection`）は、「記録を守る」のサインイン・消すのボタンが、押した同期でまとめて押せなくなり（1 つの latch。`usePressOnce`）、
 * 「記録を守る」は、まとめる道（`restoreIntoLinked`）だけに結ぶ（0.3.1。OQ9。つなぐ道 `link` は S9 から通らない。サービスには残す）。
 * 操作が走っている間は、結果が返るまで「< ホーム」・Android の戻る・スワイプを止める（FR9.7）。結果の文は、この画面を開いたあとの操作のものだけ。
 * 「記録とアカウントを消す」は、S9a のダイアログを開く（操作はまだ始めない）。「消す」を押して、初めて U6 の `deleteAccount` を呼ぶ。
 * 消せたら、U6 が not_started にして、Navigation が S0 へ移す（この画面は外れる。戻る先は残らない）。U6 を直接呼ばない：すべて AccountContext の関数を通る。
 * U5（0.4.0）：つないだ人（linked）には、「ログアウト」（S9b を開くだけ。操作は、まだ始めない。BR1.5）を足した。ログアウトの結果は、S9b（`LogoutConfirmScreen`）で扱う。
 * アカウントの切り替えは、1.0.0（U1）でなくした（ログアウトしてから、入り直す）。
 */
import { useNavigation, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text } from 'react-native';

import type { Provider } from '../account/types';
import { ABSENT_END_OPTIONS, BORED_OPTIONS, BACKGROUND_OPTIONS, apply, check } from '../settings';
import type { Change } from '../settings';
import { MESSAGES, type MessageId } from '../shell/operationMessages';
import { SCREEN_TEXT } from '../shell/screenTexts';
import {
  BACKGROUND_LABELS,
  deleteButtonsFor,
  deleteDialogParagraphs,
  DELETE_DIALOG_TEXT,
  playCapText,
  secondsLabel,
  SETTINGS_TEXT,
  versionText,
} from '../shell/settingsTexts';
import { useAccount, usePlay, usePorts, useScreen } from '../state/AppStateProvider';
import { AccountSection, type AccountActivity } from '../ui/AccountSection';
import { Segmented, SwitchRow } from '../ui/choices';
import { BackHeader, ErrorMessage, Heading, NoticeBanner, Screen, SubHeading } from '../ui/controls';
import { CONFIRM_BUTTONS, ConfirmDialog } from '../ui/ConfirmDialog';
import { useBlockBack, useFocusOn, usePressOnce, useScreenPresence } from '../ui/hooks';
import { InAppPageLink } from '../ui/InAppPageLink';
import { Stepper } from '../ui/Stepper';
import { colors, fontSize, MIN_TOUCH, spacing } from '../ui/theme';

/** M22 を出す項目の名前（`updateSettings` に渡す `field`。画面ごとに、この名前の下に出す） */
const FIELD = { playCap: 'playCap', camera: 'camera', absentEnd: 'absentEnd', bored: 'bored', sound: 'sound', background: 'background' } as const;

type Action = { kind: 'restore'; provider: Provider } | { kind: 'delete'; appleReauth: boolean };

/** S9b ログアウトの確認の画面の道（`app/logout.tsx`。U5。BR4.2） */
export const LOGOUT_ROUTE = '/logout';

/** ライセンスの画面の道（`app/license.tsx`。1.0.0 の U1。FR3.1） */
export const LICENSE_ROUTE = '/license';

export type SettingsScreenProps = {
  /** 「< ホーム」・見出しなどへフォーカスを移すとき、端末の取っ手を取る関数（初めは `findNodeHandle`。端末の部品のないテストが差しかえる） */
  focusHandleOf?: (node: unknown) => number | null | undefined;
};

export function SettingsScreen({ focusHandleOf }: SettingsScreenProps) {
  const router = useRouter();
  const navigation = useNavigation();
  const account = useAccount();
  const { settings, updateSettings } = usePlay();
  const { notices, saveError, saveBlocked } = useScreen();
  const ports = usePorts();
  useScreenPresence('S9');

  const backRef = useRef<unknown>(null);
  const linkedRef = useRef<unknown>(null);
  const deleteRef = useRef<unknown>(null);
  useFocusOn(backRef, true, focusHandleOf);

  // この画面を開く前の操作の結果は、出さない（開いたあとの操作のものだけ）
  const openedAtSeq = useRef(account.result?.seq ?? 0);
  const result = account.result && account.result.seq > openedAtSeq.current ? account.result : undefined;

  const op = account.operation;
  const running = op.status === 'running';
  const activity: AccountActivity = running
    ? op.kind === 'link'
      ? 'linking'
      : op.kind === 'restore_merge'
        ? 'restoring'
        : op.kind === 'delete'
          ? 'deleting'
          : op.kind === 'logout'
            ? 'loggingOut'
            : 'none'
    : 'none';

  // ボタン（「記録を守る」のサインイン・消す）は 1 つの latch を分け合う（どれかを押した同期で、まとめて押せなくなる）
  const { press, pressing } = usePressOnce((action: Action) => {
    if (action.kind === 'restore') return account.restoreIntoLinked(action.provider);
    return account.deleteAccount(action.appleReauth);
  });
  const busy = running || pressing;

  // 「ログアウト」は S9b を開くだけ（BR1.5）。二度押しで S9b が 2 つ重ならないよう、S9 に戻る（focus）まで 1 回だけ開く。
  // 「ライセンス」の行（1.0.0 の U1。BR2.1）も、同じ形（戻ってくる focus まで 1 回だけ開く）
  const logoutOpening = useRef(false);
  const licenseOpening = useRef(false);
  useEffect(
    () =>
      navigation.addListener?.('focus', () => {
        logoutOpening.current = false;
        licenseOpening.current = false;
      }),
    [navigation],
  );
  const openLogout = () => {
    if (logoutOpening.current) return;
    logoutOpening.current = true;
    router.push(LOGOUT_ROUTE);
  };
  const openLicense = () => {
    if (licenseOpening.current) return;
    licenseOpening.current = true;
    router.push(LICENSE_ROUTE);
  };

  // 待つ間は、「< ホーム」・Android の戻る・スワイプを止める（FR9.7・FR11.4）
  const setGestureEnabled = useCallback((enabled: boolean) => navigation.setOptions({ gestureEnabled: enabled }), [navigation]);
  useBlockBack(busy, setGestureEnabled);

  // つないだあと（つなぐ・まとめて戻す）は、「つないでいます」の文へフォーカスを移す
  const justLinked = result !== undefined && result.effect === 'show_linked';
  useFocusOn(linkedRef, justLinked ? result.seq : 0, focusHandleOf);

  /* ---------- 設定（WF2・U3 の check・apply） ---------- */
  const change = (c: Change, field: string) => {
    const next = apply(settings, c);
    if (next !== settings) updateSettings(next, 'S9', field);
  };
  const prefs = settings.playPreferences;
  const canStep = (delta: 1 | -1) => check(settings, { type: 'stepPlayCap', delta }).allowed;
  const m22 = (field: string) => (saveError.S9 === field ? <ErrorMessage message={SCREEN_TEXT.M22} testID={`settings-M22-${field}`} /> : null);

  /* ---------- アカウントの結果の文 ---------- */
  const accountResult =
    result && (result.kind === 'link' || result.kind === 'restore_merge') && result.message && result.tone !== 'none'
      ? { text: MESSAGES[result.message], tone: result.tone }
      : undefined;

  /* ---------- S9a ---------- */
  const [dialogOpen, setDialogOpen] = useState(false);
  const [reason, setReason] = useState<MessageId | undefined>(undefined);
  const lastDeleteSeq = useRef(0);
  useEffect(() => {
    // 消す頼みの結果が届いたら、理由とボタンの組を決める。サインインをやめた（文なし）ときは、前のまま
    if (result && result.kind === 'delete' && result.seq !== lastDeleteSeq.current) {
      lastDeleteSeq.current = result.seq;
      if (result.message) setReason(result.message);
    }
  }, [result]);
  const closeDialog = () => {
    setDialogOpen(false);
    setReason(undefined);
  };
  // 閉じたら、フォーカスを「記録とアカウントを消す」に戻す
  const closedAt = useRef(0);
  const [closeCount, setCloseCount] = useState(0);
  useFocusOn(deleteRef, closeCount, focusHandleOf);
  const cancelDialog = () => {
    closeDialog();
    closedAt.current += 1;
    setCloseCount(closedAt.current);
  };

  const deleting = running && op.kind === 'delete';
  const buttons = deleteButtonsFor(reason);
  const shownReason =
    reason && !deleting
      ? { text: MESSAGES[reason], tone: reason === 'M37' ? ('info' as const) : ('error' as const) }
      : undefined;
  const pair = CONFIRM_BUTTONS[buttons];
  const phase = account.account.phase;
  const accountPhase = phase === 'pending' || phase === 'anonymous' || phase === 'linked' ? phase : 'anonymous';

  return (
    <Screen testID="settings">
      <BackHeader label={SETTINGS_TEXT.back} onPress={() => router.back()} disabled={busy} testID="settings-back" buttonRef={backRef} />
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false} testID="settings-scroll">
        <Heading testID="settings-heading">{SETTINGS_TEXT.heading}</Heading>

        {notices.S9 ? <NoticeBanner text={SCREEN_TEXT.M32} testID="settings-M32" /> : null}
        {saveBlocked ? <NoticeBanner text={SCREEN_TEXT.M56} testID="settings-M56" /> : null}

        <SubHeading>{SETTINGS_TEXT.playHeading}</SubHeading>
        <Stepper
          label={SETTINGS_TEXT.playCap}
          valueText={playCapText(prefs.playCapMinutes)}
          canDecrease={canStep(-1)}
          canIncrease={canStep(1)}
          decreaseBlockedText={SETTINGS_TEXT.M40}
          increaseBlockedText={SETTINGS_TEXT.M41}
          onDecrease={() => change({ type: 'stepPlayCap', delta: -1 }, FIELD.playCap)}
          onIncrease={() => change({ type: 'stepPlayCap', delta: 1 }, FIELD.playCap)}
          testID="settings-cap"
        />
        {prefs.playCapMinutes === 'unlimited' ? <Text style={styles.note}>{SETTINGS_TEXT.M21}</Text> : null}
        {m22(FIELD.playCap)}
        {/* U4（BR7.1〜BR7.3）：カメラを使うかの切り替え。値は設定のカメラ（初めは OFF）。切り替えは回数・印を変えず、許可も頼まない
            （ON にしたあとの許可は、次の遊びが始まった時に頼む）。次の 2 つの行は、カメラの ON / OFF で出し分けず、押せなくもしない */}
        <SwitchRow
          label={SETTINGS_TEXT.camera}
          value={prefs.cameraOn}
          onChange={(on) => change({ type: 'setCameraOn', value: on }, FIELD.camera)}
          testID="settings-camera"
        />
        <Text style={styles.note} testID="settings-camera-note">
          {SETTINGS_TEXT.cameraNote}
        </Text>
        {m22(FIELD.camera)}
        <Segmented
          label={SETTINGS_TEXT.absentEnd}
          options={ABSENT_END_OPTIONS}
          value={prefs.absentEndSeconds}
          optionLabel={secondsLabel}
          onSelect={(v) => change({ type: 'setPlayChoice', field: 'absentEndSeconds', value: v }, FIELD.absentEnd)}
          testIDPrefix="settings-absent"
        />
        <Text style={styles.note}>{SETTINGS_TEXT.M20}</Text>
        {m22(FIELD.absentEnd)}
        <Segmented
          label={SETTINGS_TEXT.bored}
          options={BORED_OPTIONS}
          value={prefs.boredSeconds}
          optionLabel={secondsLabel}
          onSelect={(v) => change({ type: 'setPlayChoice', field: 'boredSeconds', value: v }, FIELD.bored)}
          testIDPrefix="settings-bored"
        />
        <Text style={styles.note}>{SETTINGS_TEXT.M20}</Text>
        {m22(FIELD.bored)}

        <SubHeading>{SETTINGS_TEXT.soundHeading}</SubHeading>
        <SwitchRow
          label={SETTINGS_TEXT.sound}
          value={prefs.soundOn}
          onChange={(on) => change({ type: 'setPlayChoice', field: 'soundOn', value: on }, FIELD.sound)}
          testID="settings-sound"
        />
        {m22(FIELD.sound)}
        <Segmented
          label={SETTINGS_TEXT.background}
          options={BACKGROUND_OPTIONS}
          value={prefs.background}
          optionLabel={(v) => BACKGROUND_LABELS[v]}
          onSelect={(v) => change({ type: 'setPlayChoice', field: 'background', value: v }, FIELD.background)}
          testIDPrefix="settings-background"
        />
        {m22(FIELD.background)}

        <AccountSection
          place="settings"
          providers={account.providers}
          phase={accountPhase}
          linkedProvider={account.account.linkedProvider}
          linkedEmail={account.account.linkedEmail}
          activity={activity}
          result={accountResult}
          linkedFocusRef={linkedRef}
          deleteButtonRef={deleteRef}
          onRestore={(provider) => press({ kind: 'restore', provider })}
          onLogout={openLogout}
          onDelete={() => setDialogOpen(true)}
          testID="settings-account"
        />

        <SubHeading>{SETTINGS_TEXT.aboutHeading}</SubHeading>
        <InAppPageLink label={SETTINGS_TEXT.privacy} page="privacy" ports={ports.page} log={ports.log} testID="settings-privacy" />
        {/* 1.0.0 の U1（FR3.1・BR2.4）：「プライバシー」の次。アプリの中のライセンスの画面を開く。読み上げの補足（hint）は、押せるときも出す（`InAppPageLink` は、押せない間だけ） */}
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={SETTINGS_TEXT.license}
          accessibilityHint={SETTINGS_TEXT.licenseHint}
          accessibilityState={{ disabled: busy }}
          disabled={busy}
          onPress={openLicense}
          hitSlop={8}
          testID="settings-license"
          style={styles.link}
        >
          <Text style={[styles.linkText, busy && styles.linkTextDisabled]}>{`${SETTINGS_TEXT.license} >`}</Text>
        </Pressable>
        <InAppPageLink label={SETTINGS_TEXT.support} page="support" ports={ports.page} log={ports.log} testID="settings-support" />
        <Text style={styles.version} testID="settings-version">
          {versionText(ports.versionLabel)}
        </Text>
      </ScrollView>

      <ConfirmDialog
        visible={dialogOpen}
        title={DELETE_DIALOG_TEXT.title}
        message={deleteDialogParagraphs(account.pendingStatus.count, phase)}
        reason={shownReason}
        cancelLabel={pair.cancel}
        confirmLabel={pair.confirm}
        confirmVariant={pair.variant === 'danger' ? 'danger' : 'primary'}
        busy={deleting || pressing}
        busyLabel={DELETE_DIALOG_TEXT.M24}
        onCancel={cancelDialog}
        onConfirm={() => press({ kind: 'delete', appleReauth: buttons === 'reauth' })}
        testID="s9a"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingBottom: spacing.lg },
  note: { fontSize: fontSize.caption, color: colors.textMuted, marginBottom: spacing.sm },
  version: { fontSize: fontSize.body, color: colors.textMuted, marginTop: spacing.sm },
  /** 「ライセンス」の行：文字だけのリンクも、押せる範囲は 44 pt（`InAppPageLink` と同じ見た目） */
  link: { minHeight: MIN_TOUCH, justifyContent: 'center' },
  linkText: { fontSize: fontSize.body, color: colors.primary, textDecorationLine: 'underline' },
  linkTextDisabled: { color: colors.disabledText },
});
