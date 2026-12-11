/**
 * ValueSlider（PD3・TS2。`View` と `PanResponder` だけで作る。入れる部品はない）。
 * 指の動きから、刻みに合わせた index を出す。動かしている間、index が変わったときだけ onSliding(値) を呼ぶ。
 * 動かし終えたとき（離す・取り消される・後ろに回る・disabled になる・部品が消える）、動かした中身が変わっていれば onChange(値) をちょうど 1 回。
 * 流れは `sliderDrag.ts`（React に依存しない）。ここは、PanResponder の受け口・見た目・読み上げ（adjustable・increment・decrement・矢印キー）を付ける。
 * 毎コマのアニメーション（reanimated・requestAnimationFrame）は持たない。つまみは、index が変わったときだけ動く（部品の中の状態だけを描き直す）。
 *
 * 0.3.1（S8 の直し。B-30〜B-33）：
 *   - 名前と今の値を、見える文字で出す（`label`。値は動かしている間も同じ動きで変わる）。両端の文字は `ends`。見える文字は、読み上げからは外す
 *     （同じことは、adjustable の名前・値で読まれる）。
 *   - 触れただけでは応答者にならない。触れてから最初の区間で、横の動きが縦以上のときだけつまみの動きにする。縦が大きければ縦のスクロール
 *     （つまみは動かさず、保存も頼まない）。向きの決めは `createDirectionGate`（`sliderDrag.ts`）。
 *   - 左右に余白を置く（`SLIDER_EDGE_MARGIN`）。つまみが両端で欠けず、画面の縁（OS の戻る動き）に指をかけずに済む。
 *     余白の分だけ、触れる範囲も広げる（`hitSlop`）。両端で、つまみの外側の半分にも触れて動かせる（戻り 3）。
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AppState, PanResponder, Platform, StyleSheet, Text, View, type AccessibilityActionEvent, type LayoutChangeEvent } from 'react-native';

import { createDirectionGate, createSliderDrag } from './sliderDrag';
import { fitSlider, stepCount, valueAt } from './sliderMath';
import { createTouchX } from './sliderTouch';
import { colors, fontSize, MIN_TOUCH, spacing } from './theme';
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
  /** 見える名前（左上）。渡すと、名前と今の値の行を出す。なければ行を出さない */
  label?: string;
  /** 両端の文字（左＝最小・右＝最大）。なければ出さない */
  ends?: readonly [string, string];
  /** 読み上げる今の値の文（例：「1.5 倍」）。なければ数字。見える値の文も、これと同じ */
  valueText?: (value: number) => string;
  /** コールバックが投げたとき `slider_callback_threw` を出す出し口（SD8） */
  log?: LogSink;
  testID?: string;
};

/** つまみの大きさ（pt） */
export const SLIDER_THUMB = 28;
/**
 * トラックの左右の余白（pt。0.3.1。OQ5）。つまみの半分（14 pt）より大きく、画面の縁から引き込みを避けるぶんを含める。
 * 実機（iPad・iPhone・moto）で足りるかを見る。足りなければ、ここだけを直す。
 */
export const SLIDER_EDGE_MARGIN = 24;

export function ValueSlider(props: ValueSliderProps) {
  const { min, max, step, value, disabled = false } = props;
  const spec = useMemo(() => ({ min, max, step }), [min, max, step]);
  const latest = useRef(props);
  latest.current = props;
  const width = useRef(0);
  /** 動かしている間の index（動かしていないとき undefined）。変わったときだけ描き直す */
  const [dragIndex, setDragIndex] = useState<number | undefined>(undefined);
  const [layoutWidth, setLayoutWidth] = useState(0);
  /** 触れてからの最初の区間で、縦か横かを決める（B-33） */
  const gate = useMemo(() => createDirectionGate(), []);
  /** 指の位置。Android は、触れ始めの位置 ＋ 動いた量で出す（`locationX` は、つまみの外へ出ると狂う。`sliderTouch.ts`） */
  const touchX = useMemo(() => createTouchX(Platform.OS === 'android'), []);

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

  const handlers = useMemo(() => {
    const responder = PanResponder.create({
      // 新しく触れたとき、縦か横かの決めを消す（応答者にはならない）
      onStartShouldSetPanResponderCapture: (e) => {
        gate.reset();
        // 触れ始めの位置を覚える（2 本目の指は、覚えを変えない）。覚える前に動かし始めたとき（指が速い・入力の形が違う）は、下の grant が覚える
        if ((e.nativeEvent.touches?.length ?? 1) <= 1) {
          touchX.reset();
          touchX.start(e.nativeEvent);
        }
        return false;
      },
      // 触れてからの最初の区間で、横の動きが縦以上と決まったときだけ、縦のスクロールより先に応答者になる
      onMoveShouldSetPanResponderCapture: (_e, g) => !latest.current.disabled && gate.update(g.dx, g.dy) === 'horizontal',
      // 動かしている間は、ほかの JS の部品に応答者を取られない
      onPanResponderTerminationRequest: () => !drag.isActive(),
      onPanResponderGrant: (e) => {
        if (gate.current() === 'vertical') return; // 縦と決まった触れ方は、つまみの動きにしない（動かさず、保存も頼まない）
        touchX.start(e.nativeEvent);
        drag.grant(touchX.at(e.nativeEvent));
      },
      onPanResponderMove: (e) => drag.move(touchX.at(e.nativeEvent)),
      onPanResponderRelease: () => {
        drag.finish('release');
        touchX.reset();
      },
      onPanResponderTerminate: () => {
        drag.finish('terminate');
        touchX.reset();
      },
    });
    // 触れただけ・動いたあとの「取る」受け口（bubble）は付けない：触れただけでは応答者にならず、縦のスクロールを邪魔しない（B-33）。
    // 取るのは、最初の区間で横と決まったときの先取り（capture）だけ。
    const { onStartShouldSetResponder: _start, onMoveShouldSetResponder: _move, ...rest } = responder.panHandlers as Record<string, unknown>;
    void _start;
    void _move;
    return rest;
  }, [drag, gate, touchX]);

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

  const id = props.testID;
  const { label, ends } = props;
  return (
    <View style={styles.block} testID={id ? `${id}-block` : undefined}>
      {label !== undefined ? (
        // 見える名前と値。読み上げは、下の adjustable の名前と値が受け持つ（二重に読まない）
        <View style={styles.header} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID={id ? `${id}-header` : undefined}>
          <Text style={styles.name} testID={id ? `${id}-name` : undefined}>
            {label}
          </Text>
          <Text style={styles.valueText} testID={id ? `${id}-value` : undefined}>
            {text}
          </Text>
        </View>
      ) : null}
      <View style={styles.edge} testID={id ? `${id}-edge` : undefined}>
        <View
          accessibilityRole="adjustable"
          accessibilityLabel={props.accessibilityLabel}
          accessibilityValue={{ min, max, now: shownValue, text }}
          accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
          accessibilityState={{ disabled }}
          onAccessibilityAction={onAccessibilityAction}
          testID={id}
          style={styles.hit}
          // つまみは、両端で、この範囲の外（左右の余白）へ半分はみ出す。React Native は、親の範囲の外への指を受けないので、
          // 余白の分だけ触れる範囲を広げる（0.3.1 の戻り 3。右端のつまみを、外側の半分で押すと動かない、の直し）。
          // 余白の側の指の位置（locationX が 0 未満・幅より大きい）は、indexFromX が両端に丸める
          hitSlop={{ left: SLIDER_EDGE_MARGIN, right: SLIDER_EDGE_MARGIN }}
          onLayout={onLayout}
          {...(handlers as object)}
          {...({ onKeyDown, focusable: !disabled } as object)}
        >
          <View style={styles.track} pointerEvents="none">
            <View style={[styles.fill, disabled && styles.fillDisabled, { width: ratio * layoutWidth }]} />
            <View
              style={[styles.thumb, disabled && styles.thumbDisabled, { left: ratio * layoutWidth - SLIDER_THUMB / 2 }]}
              testID={id ? `${id}-thumb` : undefined}
            />
          </View>
        </View>
      </View>
      {ends ? (
        <View style={styles.ends} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID={id ? `${id}-ends` : undefined}>
          <Text style={styles.endText} testID={id ? `${id}-end-min` : undefined}>
            {ends[0]}
          </Text>
          <Text style={styles.endText} testID={id ? `${id}-end-max` : undefined}>
            {ends[1]}
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { alignSelf: 'stretch' },
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: spacing.sm, marginTop: spacing.sm },
  name: { flexShrink: 1, fontSize: fontSize.body, color: colors.text, fontWeight: '600' },
  valueText: { fontSize: fontSize.body, color: colors.text, fontWeight: '600' },
  /** トラックの左右の余白。つまみが両端で欠けず、画面の縁に指をかけない（B-31・B-32）。つまみの半分より大きい */
  edge: { paddingHorizontal: SLIDER_EDGE_MARGIN, overflow: 'visible' },
  /** 押せる範囲は 44 pt 以上 */
  hit: { minHeight: MIN_TOUCH, justifyContent: 'center', overflow: 'visible' },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.border, justifyContent: 'center', overflow: 'visible' },
  fill: { position: 'absolute', left: 0, height: 8, borderRadius: 4, backgroundColor: colors.primary },
  fillDisabled: { backgroundColor: colors.disabledText },
  thumb: {
    position: 'absolute',
    width: SLIDER_THUMB,
    height: SLIDER_THUMB,
    borderRadius: SLIDER_THUMB / 2,
    backgroundColor: colors.primary,
    borderWidth: 2,
    borderColor: colors.surface,
  },
  thumbDisabled: { backgroundColor: colors.disabledText },
  ends: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: SLIDER_EDGE_MARGIN },
  endText: { fontSize: fontSize.caption, color: colors.textMuted },
});
