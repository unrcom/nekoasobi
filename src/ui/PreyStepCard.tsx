/**
 * 順番の 1 段の枠（PreyStepCard。U3。BR1.1〜BR1.5・BR1.8〜BR1.10・BR4.2・NFR1.3・NFR7。`frontend-components.md` の PreyStepCard）。
 * 見出し「N 番目」（見出しとして読む）・止まった絵（`PreyStill`）・種類の行・匹数と見せる時間の `Stepper`（今の部品）・「設定」「上へ」「下へ」「消す」。
 * props だけを受ける（AppState を読まない・状態を持たない）。押せるか（`can*`）と理由の文は、親が U1 の `check` と、時間の端（`orderBoundary`）で決めて渡す。ここでは計算しない（BR1.7）。
 * `React.memo`：props が同じなら描き直さない（NFR1.3）。そのため、関数の props は、位置を引数に取る形（`(position, …)`）で、親が作り直さない関数を渡す。
 * 押せない「上へ」「下へ」は `ReasonButton`（押すと理由を読む）。「−」「＋」は `Stepper`（押せない側を押すと理由を読む）。押せる範囲は 44 pt 以上・文字は切らない（折り返す）。
 * 保存の失敗の文（`errorText`）は、この段の下（枠の中の最後）に出す。足す・消す・並べ替えの失敗は、親が一覧の下に出す（NFR6.2）。
 * testID：`prey-step-<位置>`。子は `-heading`・`-still`・`-kind`・`-count`（`-dec`・`-inc`・`-value`）・`-seconds`（同じ）・`-settings`・`-up`・`-down`・`-remove`・`-error`。
 */
import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import {
  kindRowLabel,
  kindRowText,
  ORDER_TEXT,
  stepActionLabel,
  stepCountText,
  stepHeading,
  stepSecondsText,
  stepStepperLabel,
} from '../preySetup/orderTexts';
import type { Background } from '../settings';
import { ErrorMessage, SubHeading } from './controls';
import { PreyStill } from './PreyStill';
import { ReasonButton } from './ReasonButton';
import { Stepper } from './Stepper';
import { colors, fontSize, MIN_TOUCH, spacing } from './theme';

/** 押す先へフォーカスを移すための ref（親が段ごとに持つ。どれも付けなくてよい） */
export type PreyStepCardRefs = {
  kind?: React.RefObject<unknown>;
  settings?: React.RefObject<unknown>;
  up?: React.RefObject<unknown>;
  down?: React.RefObject<unknown>;
  remove?: React.RefObject<unknown>;
};

export type PreyStepCardProps = {
  /** 段の位置（0 から。見出しは 位置 + 1 の番号） */
  position: number;
  kindId: string;
  /** 種類の名前（親が種類の一覧から読んで渡す） */
  kindName: string;
  count: number;
  displaySeconds: number;
  /** 絵の背景（設定の背景） */
  background: Background;
  /** 押せるかの答え（親が決める） */
  canCountDecrease: boolean;
  canCountIncrease: boolean;
  canSecondsDecrease: boolean;
  canSecondsIncrease: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
  /** 押せない理由の文（押せない側を押したとき読む） */
  countDecreaseReason: string;
  countIncreaseReason: string;
  secondsDecreaseReason: string;
  secondsIncreaseReason: string;
  moveUpReason: string;
  moveDownReason: string;
  /** 全体を押せなくする（読み込み中など）。理由は読まない */
  disabled?: boolean;
  /** この段の保存の失敗の文（なければ出さない） */
  errorText?: string;
  /** 種類の行・各ボタンの関数。どれも、この段の位置を引数に受ける（親は、段ごとに作り直さない関数を渡す） */
  onOpenKind: (position: number) => void;
  onCountStep: (position: number, delta: 1 | -1) => void;
  onSecondsStep: (position: number, delta: 1 | -1) => void;
  onOpenSettings: (position: number) => void;
  onMoveUp: (position: number) => void;
  onMoveDown: (position: number) => void;
  onRemove: (position: number) => void;
  refs?: PreyStepCardRefs;
};

export const PreyStepCard = React.memo(function PreyStepCard(props: PreyStepCardProps) {
  const { position, kindId, kindName, count, displaySeconds, background, disabled = false, errorText, refs } = props;
  const id = `prey-step-${position}`;
  const number = position + 1;
  return (
    <View style={styles.card} testID={id}>
      <SubHeading testID={`${id}-heading`}>{stepHeading(number)}</SubHeading>
      <View style={styles.kindLine}>
        <PreyStill kindId={kindId} name={kindName} background={background} testID={`${id}-still`} />
        <Pressable
          ref={refs?.kind as never}
          accessibilityRole="button"
          accessibilityLabel={kindRowLabel(number, kindName)}
          accessibilityHint={disabled ? ORDER_TEXT.blockedHint : ORDER_TEXT.kindHint}
          accessibilityState={{ disabled }}
          disabled={disabled}
          onPress={() => props.onOpenKind(position)}
          style={styles.kindRow}
          testID={`${id}-kind`}
        >
          <Text style={styles.kindText}>{kindRowText(kindName)}</Text>
        </Pressable>
      </View>
      <Stepper
        label={stepStepperLabel(number, ORDER_TEXT.countLabel)}
        valueText={stepCountText(count)}
        canDecrease={props.canCountDecrease}
        canIncrease={props.canCountIncrease}
        decreaseBlockedText={props.countDecreaseReason}
        increaseBlockedText={props.countIncreaseReason}
        onDecrease={() => props.onCountStep(position, -1)}
        onIncrease={() => props.onCountStep(position, 1)}
        disabled={disabled}
        testID={`${id}-count`}
      />
      <Stepper
        label={stepStepperLabel(number, ORDER_TEXT.secondsLabel)}
        valueText={stepSecondsText(displaySeconds)}
        canDecrease={props.canSecondsDecrease}
        canIncrease={props.canSecondsIncrease}
        decreaseBlockedText={props.secondsDecreaseReason}
        increaseBlockedText={props.secondsIncreaseReason}
        onDecrease={() => props.onSecondsStep(position, -1)}
        onIncrease={() => props.onSecondsStep(position, 1)}
        disabled={disabled}
        testID={`${id}-seconds`}
      />
      <View style={styles.actions}>
        <ReasonButton
          label={ORDER_TEXT.settings}
          accessibilityLabel={stepActionLabel(number, ORDER_TEXT.settings)}
          onPress={() => props.onOpenSettings(position)}
          allowed={!disabled}
          reason=""
          buttonRef={refs?.settings}
          testID={`${id}-settings`}
        />
        <ReasonButton
          label={ORDER_TEXT.moveUp}
          accessibilityLabel={stepActionLabel(number, ORDER_TEXT.moveUp)}
          onPress={() => props.onMoveUp(position)}
          allowed={!disabled && props.canMoveUp}
          reason={disabled ? '' : props.moveUpReason}
          buttonRef={refs?.up}
          testID={`${id}-up`}
        />
        <ReasonButton
          label={ORDER_TEXT.moveDown}
          accessibilityLabel={stepActionLabel(number, ORDER_TEXT.moveDown)}
          onPress={() => props.onMoveDown(position)}
          allowed={!disabled && props.canMoveDown}
          reason={disabled ? '' : props.moveDownReason}
          buttonRef={refs?.down}
          testID={`${id}-down`}
        />
        <ReasonButton
          label={ORDER_TEXT.remove}
          accessibilityLabel={stepActionLabel(number, ORDER_TEXT.remove)}
          onPress={() => props.onRemove(position)}
          allowed={!disabled}
          reason=""
          variant="dangerOutline"
          buttonRef={refs?.remove}
          testID={`${id}-remove`}
        />
      </View>
      {errorText ? <ErrorMessage message={errorText} testID={`${id}-error`} /> : null}
    </View>
  );
});

const styles = StyleSheet.create({
  card: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
    paddingBottom: spacing.md,
    marginBottom: spacing.sm,
  },
  kindLine: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  kindRow: {
    flex: 1,
    flexShrink: 1,
    minHeight: MIN_TOUCH,
    justifyContent: 'center',
    paddingHorizontal: spacing.sm,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  kindText: { fontSize: fontSize.body, color: colors.text, fontWeight: '600' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm, marginTop: spacing.sm },
});
