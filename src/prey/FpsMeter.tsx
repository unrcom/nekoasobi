/**
 * 開発用のコマ数の計測表示（NFR1）。showDebug が true のときだけ遊び画面に出す（PlayField が決める。
 * v0.2 ループバック1：ホーム画面の隠し操作で切り替える端末内の設定）。
 * UI スレッドのコマの間隔を数え、1 秒ごとのコマ数と、30 秒の平均のコマ数を画面の隅に出す。
 * 30 秒の平均はログにも出す（実機で 30 匹・50 匹のそれぞれを 30 秒測り、平均 58 コマ以上なら合格）。
 * iPhone の切り欠きや角の丸みで欠けないよう、端末の安全な範囲（safe area）の内側に置く。
 * play.tsx の CameraDebugOverlay（左上）と重ならないよう、右上に置く。
 */
import React, { useCallback, useContext, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useFrameCallback, useSharedValue } from 'react-native-reanimated';
import { SafeAreaInsetsContext } from 'react-native-safe-area-context';
import { scheduleOnRN } from 'react-native-worklets';

/** 平均を出す長さ */
export const FPS_WINDOW_MS = 30_000;
const SECOND_MS = 1_000;
/** 安全な範囲の端からの間隔 */
export const FPS_METER_MARGIN = 8;

type Counter = { windowStart: number; windowFrames: number; secondStart: number; secondFrames: number; lastAverage: number };

/** 数えたコマから 1 秒あたりのコマ数を出す。 */
export function framesPerSecond(frames: number, elapsedMs: number): number {
  'worklet';
  return elapsedMs > 0 ? (frames * SECOND_MS) / elapsedMs : 0;
}

export function FpsMeter({ preyCount }: { preyCount: number }) {
  // 安全な範囲の値がないとき（テストなど）は、画面の端から間隔だけあける
  const insets = useContext(SafeAreaInsetsContext);
  // 左上は CameraDebugOverlay（play.tsx）が使うため、右上に置く（重ならないように）
  const position = { top: (insets?.top ?? 0) + FPS_METER_MARGIN, right: (insets?.right ?? 0) + FPS_METER_MARGIN };
  const [text, setText] = useState('-- fps');
  const counter = useSharedValue<Counter>({ windowStart: -1, windowFrames: 0, secondStart: -1, secondFrames: 0, lastAverage: -1 });

  const report = useCallback(
    (current: number, average: number, windowDone: boolean) => {
      const avg = average >= 0 ? `${average.toFixed(1)}` : '--';
      setText(`${current.toFixed(0)} fps / 30秒平均 ${avg}（${preyCount}匹）`);
      if (windowDone) console.log(`[fps] UI thread 30s average ${average.toFixed(1)} fps (${preyCount} prey)`);
    },
    [preyCount],
  );

  useFrameCallback((frame) => {
    'worklet';
    const t = frame.timestamp;
    // 数える値は UI スレッドのこの値の中で書き換える（毎フレーム React に渡さない）
    const c = counter.value;
    if (c.windowStart < 0) {
      c.windowStart = t;
      c.secondStart = t;
      return;
    }
    c.windowFrames += 1;
    c.secondFrames += 1;
    if (t - c.secondStart < SECOND_MS) return;
    const current = framesPerSecond(c.secondFrames, t - c.secondStart);
    c.secondStart = t;
    c.secondFrames = 0;
    let windowDone = false;
    if (t - c.windowStart >= FPS_WINDOW_MS) {
      c.lastAverage = framesPerSecond(c.windowFrames, t - c.windowStart);
      c.windowStart = t;
      c.windowFrames = 0;
      windowDone = true;
    }
    scheduleOnRN(report, current, c.lastAverage, windowDone);
  });

  return (
    <View style={[styles.box, position]} pointerEvents="none" testID="fps-meter">
      <Text style={styles.text}>{text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  box: { position: 'absolute', paddingHorizontal: 6, paddingVertical: 2, backgroundColor: 'rgba(0, 0, 0, 0.6)', borderRadius: 4 },
  text: { color: '#7CFC00', fontSize: 12, fontVariant: ['tabular-nums'] },
});
