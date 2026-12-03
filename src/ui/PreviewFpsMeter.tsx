/**
 * 見本のコマ数の測り（LC11 の表示とログ。PD9・NFR2.1〜NFR2.3）。**確かめ用の表示がオンのときだけ**、S7・S8 の画面が置く（オフのとき、この部品は置かれず、何も付かない）。
 * 動いている見本が 1 つでもある間、UI スレッドのコマを数える（`fpsTally.ts`）。動いている見本がなくなったら（S7 は 5 秒で止まる）・窓の長さ（S8 は 10 秒）に届いたら、窓を閉じて
 * 判定し、ログ 2 行（`[fps] S7 …`）と画面の隅の文字にする。窓が開いたまま画面を離れたら、`valid no` の 1 組を出す（R-11）。
 * 線は引数（`MEASURE_LINES`。仮の値。Build and Test で決める）。出し口が投げても、結果は変えない。
 * Release ではログの行が見えないので、画面にも出す（本人の決め。2026-11-27）。読み上げからは外す。
 */
import React, { useCallback, useEffect, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFrameCallback, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { addFrame, classifyRun, closeTally, fpsLines, openTally, type RunConditions, type Tally, type TallyWindow } from '../preySetup/fpsTally';
import { MEASURE_LINES, type MeasureLines } from '../preySetup/measureLines';

export type PreviewFpsMeterProps = {
  screen: 'S7' | 'S8';
  /** ログの 2 つ目の語。S7 は `previews`、S8 は獲物の種類の id */
  label: string;
  /** 動いている見本の数（見本が `setPreviewActive` で増減する） */
  runningCount: SharedValue<number>;
  /** 見本の数（S7 は 7、S8 は 1）。動き出したときに、これだけ動いていたかを見る */
  preyCount: number;
  isTablet: boolean;
  /** 窓の長さ（ミリ秒）。S7 は null（見本が止まったら閉じる）、S8 は 10000 */
  windowMs: number | null;
  /** 線の表。渡さなければ `MEASURE_LINES` */
  lines?: MeasureLines;
  /** ログの出し口（初めは `console.log`）。投げても、結果は変えない */
  emit?: (line: string) => void;
  /** 測った組を受け取る（テスト用） */
  onWindow?: (window: TallyWindow) => void;
};

const defaultEmit = (line: string) => console.log(line);

export function PreviewFpsMeter({ screen, label, runningCount, preyCount, isTablet, windowMs, lines = MEASURE_LINES, emit = defaultEmit, onWindow }: PreviewFpsMeterProps) {
  const [text, setText] = useState('-- fps');
  const tally = useSharedValue<Tally | null>(null);
  const runningAtOpen = useSharedValue(0);
  const floorFps = lines.floorFps;
  const minWindowMs = lines.minWindowMs;

  const report = useCallback(
    (window: TallyWindow, atOpen: number, leftEarly: boolean) => {
      try {
        const build = __DEV__ ? 'debug' : 'release';
        const conditions: RunConditions = { crossedAtMs: [], build, enoughRunning: atOpen >= preyCount && !leftEarly, windowStartMs: 0 };
        const result = classifyRun(window, conditions, lines, isTablet);
        const [first, second] = fpsLines(screen, label, window, atOpen, result, lines, build);
        setText(`${first}\n${second}`);
        onWindow?.(window);
        emit(first);
        emit(second);
      } catch {
        // 測りが投げても、見本の動き・設定の操作は変えない
      }
    },
    [screen, label, preyCount, lines, isTablet, emit, onWindow],
  );

  const onFrame = useCallback(
    (frame: { timestamp: number }) => {
      'worklet';
      const t = frame.timestamp;
      const running = runningCount.value;
      const open = tally.value;
      if (open === null) {
        if (running > 0) {
          tally.value = openTally(t);
          runningAtOpen.value = running;
        }
        return;
      }
      if (running > 0) {
        const next = addFrame(open, t);
        tally.value = next;
        if (windowMs !== null && t - next.startMs >= windowMs) {
          const window = closeTally(next, t, minWindowMs);
          tally.value = null;
          scheduleOnRN(report, window, runningAtOpen.value, false);
        }
        return;
      }
      // 動いている見本がなくなった：窓を閉じる
      const window = closeTally(open, t, minWindowMs);
      tally.value = null;
      scheduleOnRN(report, window, runningAtOpen.value, false);
    },
    [runningCount, tally, runningAtOpen, windowMs, minWindowMs, report],
  );
  useFrameCallback(onFrame);

  // 窓が開いたまま画面を離れたら、`valid no` の 1 組を出す
  useEffect(
    () => () => {
      const open = tally.value;
      if (open === null) return;
      tally.value = null;
      report(closeTally(open, open.lastMs, Number.POSITIVE_INFINITY), runningAtOpen.value, true);
    },
    // 入れ物は変わらない。report は、離れるときの値でよい
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [],
  );

  void floorFps;
  return (
    <View style={styles.box} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID={`fps-meter-${screen}`}>
      <Text style={styles.text}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { position: 'absolute', top: 4, right: 4, paddingHorizontal: 6, paddingVertical: 2, backgroundColor: 'rgba(0, 0, 0, 0.6)', borderRadius: 4 },
  text: { color: '#7CFC00', fontSize: 10, fontVariant: ['tabular-nums'] },
});
