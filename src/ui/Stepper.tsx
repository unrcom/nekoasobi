/**
 * Stepper（「−」「＋」。今の `PlaySettings.tsx` の StepButton から移した。S8・S9）。
 * タップは 1 段だけ変える。長押しは、初めの遅れ（450 ミリ秒）のあと一定の間で段を繰り返し、押し続けるほど間が短くなる（加速）。今と同じ。
 * 押せない側を押すと、わけの文を読み上げる（S9 の上限は M40・M41。S8 の数は U9 の文）。範囲の端に達したら、繰り返しを止める。
 * 時計（`setTimeout`）を使うのは、長押しの間だけ。離す・押せなくなる・部品が消えると、必ず止める。
 */
import React, { useCallback, useEffect, useRef } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { useAnnounceEach } from './announcer';
import { colors, fontSize, MIN_TOUCH, spacing } from './theme';

/** 長押しの繰り返しの、最初の遅れ（ミリ秒） */
export const LONG_PRESS_INITIAL_DELAY_MS = 450;
/** 繰り返しの間隔（ミリ秒）。押し続けるほど短くなる */
export const LONG_PRESS_INTERVALS_MS = [220, 160, 110, 70] as const;
/** 何回繰り返したら次の間隔に進むか */
export const LONG_PRESS_SPEEDUP_EVERY = 4;

export type StepperProps = {
  /** 名前（例：「遊びの長さの上限」） */
  label: string;
  /** 今の値の文（例：「5 分」） */
  valueText: string;
  canDecrease: boolean;
  canIncrease: boolean;
  /** 押せない側を押したときに読む、わけの文 */
  decreaseBlockedText: string;
  increaseBlockedText: string;
  onDecrease: () => void;
  onIncrease: () => void;
  /** 全体を押せなくする（待つ間など）。わけの文は読まない */
  disabled?: boolean;
  testID: string;
};

type StepButtonProps = {
  sign: '−' | '＋';
  name: string;
  enabled: boolean;
  blockedText: string;
  onStep: () => void;
  testID: string;
  disabled: boolean;
};

function StepButton({ sign, name, enabled, blockedText, onStep, testID, disabled }: StepButtonProps) {
  const sayEach = useAnnounceEach();
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const repeats = useRef(0);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  // 長押しの間に値が変わって onStep が新しい関数になっても、タイマーは最新の関数を呼ぶ
  const stepRef = useRef(onStep);
  stepRef.current = onStep;

  const clear = useCallback(() => {
    if (timer.current !== null) {
      clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  // 範囲の端に達して押せなくなったら、押しっぱなしでも止める。部品が消えるときも止める
  useEffect(() => {
    if (!enabled) clear();
  }, [enabled, clear]);
  useEffect(() => clear, [clear]);

  const schedule = useCallback(() => {
    const idx = Math.min(Math.floor(repeats.current / LONG_PRESS_SPEEDUP_EVERY), LONG_PRESS_INTERVALS_MS.length - 1);
    timer.current = setTimeout(() => {
      if (!enabledRef.current) return;
      repeats.current += 1;
      stepRef.current();
      schedule();
    }, LONG_PRESS_INTERVALS_MS[idx]);
  }, []);

  const onPress = () => {
    if (disabled) return;
    if (!enabledRef.current) {
      sayEach(blockedText); // 押せない側：わけを読む
      return;
    }
    stepRef.current();
  };

  // delayLongPress のあとに呼ばれる。ここから 1 段進め、繰り返しを始める（離すまで）
  const onLongPress = () => {
    if (disabled || !enabledRef.current) return;
    repeats.current = 1;
    stepRef.current();
    schedule();
  };

  const inactive = disabled || !enabled;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${name} ${sign === '−' ? '減らす' : '増やす'}`}
      accessibilityHint={inactive ? '押せません' : undefined}
      accessibilityState={{ disabled: inactive }}
      hitSlop={spacing.sm}
      delayLongPress={LONG_PRESS_INITIAL_DELAY_MS}
      onPress={onPress}
      onLongPress={onLongPress}
      onPressOut={clear}
      testID={testID}
      style={[styles.step, inactive && styles.stepInactive]}
    >
      <Text style={[styles.stepText, inactive && styles.stepTextInactive]}>{sign}</Text>
    </Pressable>
  );
}

export function Stepper(props: StepperProps) {
  const { label, valueText, canDecrease, canIncrease, disabled = false, testID } = props;
  return (
    <View style={styles.row} accessibilityLabel={`${label} ${valueText}`} testID={testID}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.controls}>
        <StepButton
          sign="−"
          name={label}
          enabled={canDecrease}
          blockedText={props.decreaseBlockedText}
          onStep={props.onDecrease}
          disabled={disabled}
          testID={`${testID}-dec`}
        />
        <Text style={styles.value} testID={`${testID}-value`}>
          {valueText}
        </Text>
        <StepButton
          sign="＋"
          name={label}
          enabled={canIncrease}
          blockedText={props.increaseBlockedText}
          onStep={props.onIncrease}
          disabled={disabled}
          testID={`${testID}-inc`}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { marginVertical: spacing.sm },
  label: { fontSize: fontSize.body, color: colors.text, marginBottom: spacing.xs },
  controls: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  value: { fontSize: fontSize.body, color: colors.text, minWidth: 64, textAlign: 'center' },
  step: {
    minWidth: MIN_TOUCH,
    minHeight: MIN_TOUCH,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepInactive: { backgroundColor: colors.disabledSurface, borderColor: colors.disabledText },
  stepText: { fontSize: fontSize.title, fontWeight: '700', color: colors.primary },
  stepTextInactive: { color: colors.disabledText },
});
