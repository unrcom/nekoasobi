/**
 * ValueSlider（PD3・TS2。`View` と `PanResponder` だけで作る。入れる部品はない）。
 * 指の動きから、刻みに合わせた index を出す。動かしている間、index が変わったときだけ onSliding(値) を呼ぶ。
 * 動かし終えたとき（離す・取り消される・後ろに回る・disabled になる・部品が消える）、動かした中身が変わっていれば onChange(値) をちょうど 1 回。
 * 流れは `sliderDrag.ts`（React に依存しない）。ここは、PanResponder の受け口・見た目・読み上げ（adjustable・increment・decrement・矢印キー）を付ける。
 * 毎コマのアニメーション（reanimated・requestAnimationFrame）は持たない。つまみは、index が変わったときだけ動く（部品の中の状態だけを描き直す）。
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, PanResponder, StyleSheet, View, type AccessibilityActionEvent, type LayoutChangeEvent } from 'react-native';

import { createSliderDrag } from './sliderDrag';
import { fitSlider, stepCount, valueAt } from './sliderMath';
import { colors, MIN_TOUCH } from './theme';
import type { LogSink } from '../shell/logSink';

export type ValueSliderProps = {
  min: number;
  max: number;
  step: number;
  value: number;
  /** 動かしている間、刻みが変わったときだけ来る（渡さなくても動く） */
  onSliding?: (value: number) => void;
  /** 動かし終えたとき（変わっていれば）ちょうど 1 回。読み上げの 1 段でも 1 回 */
  onChange: (value: number) => void;
  disabled?: boolean;
  accessibilityLabel: string;
  /** 読み上げる今の値の文（例：「1.5 倍」）。なければ数字 */
  valueText?: (value: number) => string;
  /** コールバックが投げたとき `slider_callback_threw` を出す出し口（SD8） */
  log?: LogSink;
  testID?: string;
};

const THUMB = 28;

export function ValueSlider(props: ValueSliderProps) {
  const { min, max, step, value, disabled = false } = props;
  const spec = useMemo(() => ({ min, max, step }), [min, max, step]);
  const latest = useRef(props);
  latest.current = props;
  const width = useRef(0);
  /** 動かしている間の index（動かしていないとき undefined）。変わったときだけ描き直す */
  const [dragIndex, setDragIndex] = useState<number | undefined>(undefined);
  const [layoutWidth, setLayoutWidth] = useState(0);

  const drag = useMemo(
    () =>
      createSliderDrag(() => ({
        spec,
        getValue: () => latest.current.value,
        getWidth: () => width.current,
        onSliding: latest.current.onSliding ? (v) => latest.current.onSliding?.(v) : undefined,
        onChange: (v) => latest.current.onChange(v),
        show: setDragIndex,
        onThrow: (kind) => latest.current.log?.report('slider_callback_threw', { kind }),
        subscribeAppState: (listener) => {
          const subscription = AppState.addEventListener('change', listener);
          return () => subscription?.remove();
        },
      })),
    [spec],
  );

  useEffect(() => {
    drag.setDisabled(disabled);
  }, [drag, disabled]);

  // 部品が消えたとき（動かしている途中に画面が閉じる・振り分けが変わる）も、終わらせる
  useEffect(() => () => drag.finish('unmount'), [drag]);

  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => !latest.current.disabled,
        onMoveShouldSetPanResponder: () => !latest.current.disabled,
        // 横の動きが縦より大きいときだけ、縦のスクロールより先に応答者になる
        onMoveShouldSetPanResponderCapture: (_e, g) => !latest.current.disabled && Math.abs(g.dx) > Math.abs(g.dy),
        // 動かしている間は、ほかの JS の部品に応答者を取られない
        onPanResponderTerminationRequest: () => !drag.isActive(),
        onPanResponderGrant: (e) => drag.grant(e.nativeEvent.locationX),
        onPanResponderMove: (e) => drag.move(e.nativeEvent.locationX),
        onPanResponderRelease: () => drag.finish('release'),
        onPanResponderTerminate: () => drag.finish('terminate'),
      }),
    [drag],
  );

  const fitted = fitSlider(value, spec);
  const shown = dragIndex !== undefined ? dragIndex : fitted.index;
  const count = stepCount(spec);
  const ratio = count > 0 ? shown / count : 0;
  const shownValue = valueAt(shown, spec);
  const text = props.valueText ? props.valueText(shownValue) : String(shownValue);

  const onLayout = (e: LayoutChangeEvent) => {
    width.current = e.nativeEvent.layout.width;
    setLayoutWidth(e.nativeEvent.layout.width);
  };

  const onAccessibilityAction = (e: AccessibilityActionEvent) => {
    if (e.nativeEvent.actionName === 'increment') drag.stepBy(1);
    else if (e.nativeEvent.actionName === 'decrement') drag.stepBy(-1);
  };

  const onKeyDown = (e: { nativeEvent: { key?: string } }) => {
    const key = e.nativeEvent.key;
    if (key === 'ArrowRight' || key === 'ArrowUp') drag.stepBy(1);
    else if (key === 'ArrowLeft' || key === 'ArrowDown') drag.stepBy(-1);
  };

  return (
    <View
      accessibilityRole="adjustable"
      accessibilityLabel={props.accessibilityLabel}
      accessibilityValue={{ min, max, now: shownValue, text }}
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      accessibilityState={{ disabled }}
      onAccessibilityAction={onAccessibilityAction}
      testID={props.testID}
      style={styles.hit}
      onLayout={onLayout}
      {...(responder.panHandlers as object)}
      {...({ onKeyDown, focusable: !disabled } as object)}
    >
      <View style={styles.track} pointerEvents="none">
        <View style={[styles.fill, disabled && styles.fillDisabled, { width: ratio * layoutWidth }]} />
        <View
          style={[styles.thumb, disabled && styles.thumbDisabled, { left: Math.max(0, ratio * layoutWidth - THUMB / 2) }]}
          testID={props.testID ? `${props.testID}-thumb` : undefined}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  /** 押せる範囲は 44 pt 以上 */
  hit: { minHeight: MIN_TOUCH, justifyContent: 'center' },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.border, justifyContent: 'center' },
  fill: { position: 'absolute', left: 0, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  fillDisabled: { backgroundColor: colors.disabledText },
  thumb: {
    position: 'absolute',
    width: THUMB,
    height: THUMB,
    borderRadius: THUMB / 2,
    backgroundColor: colors.primary,
    borderWidth: 2,
    borderColor: colors.surface,
  },
  thumbDisabled: { backgroundColor: colors.disabledText },
});
