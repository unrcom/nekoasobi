/**
 * S7「獲物の順番」（PreyOrderScreen。U3。`functional-spec.md` の手順 1〜5・`rules.md` の BR1.1〜BR1.10・BR2.1・BR4.1・BR4.2）。
 * route が home のとき、`app/prey/index.tsx` が返す（道の名前 `/prey` は変えない。古い `PreySelectScreen` の置きかえ）。
 *
 * 入り口（U4・U10 が使う所）：`<PreyOrderScreen focusHandleOf?={…} />` だけ。設定・保存・失敗・読み込み済みかは `usePlay`・`useScreen` から読む。
 * 並び（フォーカスの順）：「< ホーム」→ 見出し → M32 の帯 → 説明 → 段の枠 ×段の数（または「順番が空です」）→ 保存の失敗（一覧の下）→ 「段を足す」→ 「順番：N 段」。
 *
 * 操作は、どれも同じ流れ：いまの設定（`settingsRef`）に `check` を聞く → 押せなければ、何も変えず、理由を読み上げる →
 * 押せれば `apply` の結果を `updateSettings(次の設定, 'S7', 項目の名前)` に渡す（BR1.7）。画面では、押せるか・範囲・変更の中身を計算しない。
 * 例外は、見せる時間の「−」「＋」の端だけ（U1 の `check` は、時間の端で断らない）。`orderBoundary` が U1 の定数から決める（計画の「見てほしい点」の 1）。
 * 段の位置は、毎回、いまの設定から読む（`stepAt`）。古い位置を覚えない。覚えるのは、「設定」を押した段の位置だけ（S8 から戻ったとき、その段の「設定」へフォーカスを戻すため）。
 *
 * 段の枠（`PreyStepCard`）は `React.memo`。描き直しを減らすため、枠へ渡す関数は `useCallback`（依存なし。最新の物は ref から読む）・
 * 枠ごとの ref は位置ごとに 1 組だけ作る・押せるかと理由の文は文字と真偽だけ。1 つの段を操作しても、変わっていない段の枠は描き直されない（NFR1.3）。
 *
 * 保存の失敗（`saveError.S7`＝`updateSettings` に渡した項目の名前）：匹数・時間・種類の失敗は、その段の下（BR4.1）。
 * 足す・消す・並べ替えの失敗は、設定が戻って段の位置がずれるので、一覧の下の 1 つに出す（NFR6.2。計画の「見てほしい点」の 5）。読めない名前も一覧の下（`parseOrderField`）。
 *
 * フォーカス：足したら、足した段の「種類」の行。消したら、次の段（なければ前の段）の「消す」（段が 0 なら「段を足す」）。並べ替えたら、動かした段の同じボタン。
 * 種類の一覧を閉じたら、開いた部品（「段を足す」か、その段の「種類」の行）。S8 から戻ったら、開いた段の「設定」。
 * S8 から戻った合図は、画面が前面に戻ったこと（`useScreenFocus`＝`useFocusEffect`）から取る。動く見本の環境（`usePreviewEnv`）には頼らない（この画面に動く見本はない）。
 * アプリを後ろに回して戻しただけ（S8 を開いていない）では、フォーカスを移さない。
 */
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, findNodeHandle, ScrollView, StyleSheet, Text } from 'react-native';

import { PREY_KINDS } from '../prey/kinds';
import {
  focusAfterRemove,
  orderField,
  parseOrderField,
  secondsAllowance,
  stepAt,
  steppedSeconds,
  type OrderSaveField,
} from '../preySetup/orderBoundary';
import { addedText, movedText, ORDER_TEXT, orderCountLine, removedText } from '../preySetup/orderTexts';
import { SETUP_TEXT } from '../preySetup/setupTexts';
import { useScreenFocus } from '../preySetup/useScreenFocus';
import { apply, check } from '../settings';
import type { Change } from '../settings/types';
import { SCREEN_TEXT } from '../shell/screenTexts';
import { usePlay, useScreen } from '../state/AppStateProvider';
import { useAnnounceEach } from '../ui/announcer';
import { BackHeader, ErrorMessage, Heading, NoticeBanner, Screen } from '../ui/controls';
import { useFocusOn, useScreenPresence } from '../ui/hooks';
import { PreyKindPicker } from '../ui/PreyKindPicker';
import { PreyStepCard, type PreyStepCardRefs } from '../ui/PreyStepCard';
import { ReasonButton } from '../ui/ReasonButton';
import { colors, fontSize, spacing } from '../ui/theme';

export type PreyOrderScreenProps = {
  /** フォーカスを移すとき、端末の取っ手を取る関数（初めは `findNodeHandle`。端末の部品のないテストが差しかえる） */
  focusHandleOf?: (node: unknown) => number | null | undefined;
};

/** 種類の一覧を開いた理由：「段を足す」か、どの段の種類を変えるか */
type PickerState = { mode: 'add' } | { mode: 'change'; position: number } | null;

type StepFocusItem = 'kind' | 'settings' | 'up' | 'down' | 'remove';
/** フォーカスを移す先（描かれたあとに移す。足した段は、描かれるまで待つ） */
type FocusRequest = { target: 'add' } | { target: 'step'; position: number; item: StepFocusItem };

const defaultHandleOf = (node: unknown): number | null | undefined => findNodeHandle(node as Parameters<typeof findNodeHandle>[0]);

/** 「段を足す」を押せるか聞くときの種類（押せるかは、段の数で決まる。種類は、一覧の初めの種類を借りる） */
const ADD_PROBE_KIND = PREY_KINDS[0].id;

const kindNameOf = (kindId: string): string => PREY_KINDS.find((k) => k.id === kindId)?.name ?? kindId;

export function PreyOrderScreen({ focusHandleOf }: PreyOrderScreenProps) {
  const router = useRouter();
  const { settings, updateSettings } = usePlay();
  const { ready, notices, saveError } = useScreen();
  const sayEach = useAnnounceEach();
  const focused = useScreenFocus();
  useScreenPresence('S7');

  // 最新の物を ref に置く。段の枠へ渡す関数は、作り直さない（依存なし）で、ここから読む
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const api = useRef({ updateSettings, sayEach, router, handleOf: focusHandleOf ?? defaultHandleOf });
  api.current = { updateSettings, sayEach, router, handleOf: focusHandleOf ?? defaultHandleOf };

  const backRef = useRef<unknown>(null);
  useFocusOn(backRef, true, focusHandleOf);

  // 枠ごとの ref（位置ごとに 1 組。作り直さない）と、「段を足す」の ref
  const stepRefs = useRef<Record<number, PreyStepCardRefs>>({});
  const refsOf = useCallback((position: number): PreyStepCardRefs => {
    return (stepRefs.current[position] ??= {
      kind: React.createRef<unknown>(),
      settings: React.createRef<unknown>(),
      up: React.createRef<unknown>(),
      down: React.createRef<unknown>(),
      remove: React.createRef<unknown>(),
    });
  }, []);
  const addRef = useRef<unknown>(null);

  // フォーカスを移す：先に頼みを置き、描かれたあと（順番が変わったあと）に移す。移す先がまだ描かれていなければ、次の描きまで待つ
  const pendingFocus = useRef<FocusRequest | null>(null);
  const [focusTick, setFocusTick] = useState(0);
  const requestFocus = useCallback((request: FocusRequest) => {
    pendingFocus.current = request;
    setFocusTick((n) => n + 1);
  }, []);
  useEffect(() => {
    const request = pendingFocus.current;
    if (request === null) return;
    const node = request.target === 'add' ? addRef.current : refsOf(request.position)[request.item]?.current;
    if (!node) return;
    pendingFocus.current = null;
    try {
      const handle = api.current.handleOf(node);
      if (handle != null) AccessibilityInfo.setAccessibilityFocus(handle);
    } catch {
      // フォーカスを移せなくても、画面の結果は変わらない
    }
  }, [focusTick, settings.preyOrder, refsOf]);

  // S8 から戻ったら、開いた段の「設定」へフォーカスを戻す。S8 を開いていない「前に出直し」では移さない
  const openedPosition = useRef<number | null>(null);
  useEffect(() => {
    if (!focused || openedPosition.current === null) return;
    const position = openedPosition.current;
    openedPosition.current = null;
    requestFocus({ target: 'step', position, item: 'settings' });
  }, [focused, requestFocus]);

  // 種類の一覧
  const [picker, setPicker] = useState<PickerState>(null);
  const pickerRef = useRef<PickerState>(null);
  pickerRef.current = picker;

  /**
   * 1 つの操作：いまの設定に `check` を聞く。押せなければ、何も変えず、端・段がいっぱいのときだけ理由を読む。
   * 押せれば `apply` の結果を保存に頼み、次の押しが、頼んだ設定に対して `check` を聞けるよう、ref も進める。成功したかを返す。
   */
  const run = useCallback((change: Change, field: OrderSaveField, blockedText: string): boolean => {
    const current = settingsRef.current;
    const verdict = check(current, change);
    if (!verdict.allowed) {
      if (verdict.reason === 'at_edge' || verdict.reason === 'step_full') api.current.sayEach(blockedText);
      return false;
    }
    const next = apply(current, change);
    settingsRef.current = next;
    api.current.updateSettings(next, 'S7', field);
    return true;
  }, []);

  const onCountStep = useCallback(
    (position: number, delta: 1 | -1) => {
      run({ type: 'stepStepCount', position, delta }, orderField(position, 'count'), delta < 0 ? ORDER_TEXT.countAtMin : ORDER_TEXT.countAtMax);
    },
    [run],
  );

  const onSecondsStep = useCallback(
    (position: number, delta: 1 | -1) => {
      const step = stepAt(settingsRef.current, position);
      if (step) {
        // 端は U1 の定数から決める（U1 の `check` は、時間の端で断らない）
        const allowance = secondsAllowance(step.displaySeconds);
        if (delta < 0 ? !allowance.canDecrease : !allowance.canIncrease) {
          api.current.sayEach(delta < 0 ? ORDER_TEXT.secondsAtMin : ORDER_TEXT.secondsAtMax);
          return;
        }
      }
      // 段がない（`step_not_found`）ときは、`check` が断る
      run({ type: 'setStepSeconds', position, value: step ? steppedSeconds(step.displaySeconds, delta) : 0 }, orderField(position, 'seconds'), '');
    },
    [run],
  );

  const onMoveUp = useCallback(
    (position: number) => {
      if (!run({ type: 'moveStepUp', position }, orderField(position, 'move'), ORDER_TEXT.atTop)) return;
      api.current.sayEach(movedText(position + 1, position));
      requestFocus({ target: 'step', position: position - 1, item: 'up' });
    },
    [run, requestFocus],
  );

  const onMoveDown = useCallback(
    (position: number) => {
      if (!run({ type: 'moveStepDown', position }, orderField(position, 'move'), ORDER_TEXT.atBottom)) return;
      api.current.sayEach(movedText(position + 1, position + 2));
      requestFocus({ target: 'step', position: position + 1, item: 'down' });
    },
    [run, requestFocus],
  );

  const onRemove = useCallback(
    (position: number) => {
      // 確認なしで、すぐ消す（BR1.9）。最後の 1 段も消せる
      if (!run({ type: 'removeStep', position }, orderField(position, 'remove'), '')) return;
      api.current.sayEach(removedText(position + 1));
      const target = focusAfterRemove(settingsRef.current.preyOrder.length, position);
      requestFocus(target.kind === 'add' ? { target: 'add' } : { target: 'step', position: target.position, item: 'remove' });
    },
    [run, requestFocus],
  );

  const onOpenSettings = useCallback((position: number) => {
    const step = stepAt(settingsRef.current, position);
    if (!step) return;
    openedPosition.current = position; // 戻ったとき、この段の「設定」へフォーカスを戻す
    api.current.router.push(`/prey/${step.kindId}`);
  }, []);

  const onOpenKind = useCallback((position: number) => {
    if (!stepAt(settingsRef.current, position)) return;
    setPicker({ mode: 'change', position });
  }, []);

  const onAddPress = useCallback(() => {
    const verdict = check(settingsRef.current, { type: 'addStep', kindId: ADD_PROBE_KIND });
    if (!verdict.allowed) {
      if (verdict.reason === 'step_full') api.current.sayEach(ORDER_TEXT.orderFull);
      return;
    }
    setPicker({ mode: 'add' });
  }, []);

  const onPickerClose = useCallback(() => {
    const opened = pickerRef.current;
    setPicker(null);
    // 開いた部品へフォーカスを戻す
    if (opened?.mode === 'change') requestFocus({ target: 'step', position: opened.position, item: 'kind' });
    else requestFocus({ target: 'add' });
  }, [requestFocus]);

  const onPickerSelect = useCallback(
    (kindId: string) => {
      const opened = pickerRef.current;
      setPicker(null);
      if (opened === null) return;
      if (opened.mode === 'add') {
        const position = settingsRef.current.preyOrder.length; // 末尾に足される位置
        if (run({ type: 'addStep', kindId }, orderField(position, 'add'), ORDER_TEXT.orderFull)) {
          api.current.sayEach(addedText(position + 1, kindNameOf(kindId)));
          requestFocus({ target: 'step', position, item: 'kind' });
        } else {
          requestFocus({ target: 'add' });
        }
        return;
      }
      // 種類の変更：同じ種類を選んだときは、保存を頼まず、閉じるだけ（BR1.4）
      const step = stepAt(settingsRef.current, opened.position);
      if (step && step.kindId !== kindId) run({ type: 'setStepKind', position: opened.position, kindId }, orderField(opened.position, 'kind'), '');
      requestFocus({ target: 'step', position: opened.position, item: 'kind' });
    },
    [run, requestFocus],
  );

  // 保存の失敗の文の場所：段の項目なら、その段の下。ほかは、一覧の下
  const order = settings.preyOrder;
  const failed = parseOrderField(saveError.S7);
  const failedStep = failed.tag === 'step' && failed.position < order.length ? failed.position : null;
  const listFailed = failed.tag === 'list' || (failed.tag === 'step' && failedStep === null);

  const addVerdict = check(settings, { type: 'addStep', kindId: ADD_PROBE_KIND });
  const addReason = addVerdict.reason === 'step_full' ? ORDER_TEXT.orderFull : '';
  const pickerStep = picker?.mode === 'change' ? stepAt(settings, picker.position) : undefined;
  const background = settings.playPreferences.background;

  return (
    <Screen testID="prey-order">
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scroll} testID="prey-order-scroll">
        <BackHeader label={SETUP_TEXT.s7Back} onPress={() => router.back()} buttonRef={backRef} testID="prey-order-back" />
        <Heading testID="prey-order-heading">{SETUP_TEXT.s7OrderHeading}</Heading>
        {notices.S7 ? <NoticeBanner text={SCREEN_TEXT.M32} testID="prey-order-notice" /> : null}
        <Text style={styles.intro} testID="prey-order-intro">
          {ORDER_TEXT.intro}
        </Text>
        {!ready ? (
          <Text style={styles.status} testID="prey-order-loading">
            {ORDER_TEXT.loading}
          </Text>
        ) : (
          <>
            {order.length === 0 ? (
              <Text style={styles.status} testID="prey-order-empty">
                {ORDER_TEXT.empty}
              </Text>
            ) : null}
            {order.map((step, position) => (
              <PreyStepCard
                key={position}
                position={position}
                kindId={step.kindId}
                kindName={kindNameOf(step.kindId)}
                count={step.count}
                displaySeconds={step.displaySeconds}
                background={background}
                canCountDecrease={check(settings, { type: 'stepStepCount', position, delta: -1 }).allowed}
                canCountIncrease={check(settings, { type: 'stepStepCount', position, delta: 1 }).allowed}
                canSecondsDecrease={secondsAllowance(step.displaySeconds).canDecrease}
                canSecondsIncrease={secondsAllowance(step.displaySeconds).canIncrease}
                canMoveUp={check(settings, { type: 'moveStepUp', position }).allowed}
                canMoveDown={check(settings, { type: 'moveStepDown', position }).allowed}
                countDecreaseReason={ORDER_TEXT.countAtMin}
                countIncreaseReason={ORDER_TEXT.countAtMax}
                secondsDecreaseReason={ORDER_TEXT.secondsAtMin}
                secondsIncreaseReason={ORDER_TEXT.secondsAtMax}
                moveUpReason={ORDER_TEXT.atTop}
                moveDownReason={ORDER_TEXT.atBottom}
                errorText={failedStep === position ? SCREEN_TEXT.M22 : undefined}
                onOpenKind={onOpenKind}
                onCountStep={onCountStep}
                onSecondsStep={onSecondsStep}
                onOpenSettings={onOpenSettings}
                onMoveUp={onMoveUp}
                onMoveDown={onMoveDown}
                onRemove={onRemove}
                refs={refsOf(position)}
              />
            ))}
            {listFailed ? <ErrorMessage message={SCREEN_TEXT.M22} testID="prey-order-error" /> : null}
            <ReasonButton
              label={ORDER_TEXT.addStep}
              onPress={onAddPress}
              allowed={addVerdict.allowed}
              reason={addReason}
              variant="primary"
              buttonRef={addRef}
              testID="prey-order-add"
              style={styles.add}
            />
            <Text style={styles.count} testID="prey-order-count">
              {orderCountLine(order.length)}
            </Text>
          </>
        )}
      </ScrollView>
      <PreyKindPicker
        visible={picker !== null}
        currentKindId={pickerStep ? pickerStep.kindId : null}
        background={background}
        onSelect={onPickerSelect}
        onClose={onPickerClose}
        testID="prey-order-picker"
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingBottom: spacing.xl },
  intro: { fontSize: fontSize.body, color: colors.text, marginBottom: spacing.sm },
  status: { fontSize: fontSize.body, color: colors.text, marginVertical: spacing.sm },
  add: { marginTop: spacing.md },
  count: { fontSize: fontSize.body, color: colors.text, fontWeight: '600', marginTop: spacing.md },
});
