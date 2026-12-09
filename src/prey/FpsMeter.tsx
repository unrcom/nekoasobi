/**
 * 開発用のコマ数の計測表示（NFR1）。showDebug が true のときだけ遊び画面に出す（PlayField が決める。
 * v0.2 ループバック1：ホーム画面の隠し操作で切り替える端末内の設定）。
 * UI スレッドのコマの間隔を数え、1 秒ごとのコマ数と、30 秒の平均のコマ数を画面の隅に出す。
 * 30 秒の平均はログにも出す（実機で 30 匹・50 匹のそれぞれを 30 秒測り、平均 58 コマ以上なら合格）。
 * 落ちこみは、遊び始めからの「1 秒ごとの最低」と「床（45 コマ。PLAY_FPS_FLOOR）を下回った秒の合計」も画面に出す
 * （始めた直後の PLAY_FPS_WARMUP_SEC 秒は数えない。2026-12-09 に、床を 30 から 45 に直した）。
 * Release の実機ではログの行が見えないので、画面で読めるようにした（本人の決め。2026-11-27）。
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

/**
 * 落ちこみの床（コマ数）。1 秒ごとのコマ数がこれを下回った秒を数える（本人の決め。床ちょうどは数えない）。
 * 見本の測り（src/preySetup/measureLines.ts）が使う線。遊びの画面の線は PLAY_FPS_FLOOR（下）で、この値は変えない
 */
export const FPS_FLOOR = 30;

/**
 * 遊びの画面の測りの床（コマ数）。どの 1 秒も 45 コマ以上を合格の線にする（本人の決め。2026-12-09。project.md の Corrections）。
 * 床ちょうどは数えない（FPS_FLOOR と同じ）。この画面の測り（FpsMeter）だけが使う
 */
export const PLAY_FPS_FLOOR = 45;

/**
 * 遊びの画面の測りで、始めた直後に「最低」と「床を下回った秒」へ数えない長さ（秒）。**仮の値で、本人はまだ決めていない**
 * （code-generation-plan.md の「決めていないこと」の 2。見本の測りの「有効な窓 5 秒」に合わせた私の案。NFR3.1）。
 * 変えるときは、この定数だけを直す
 */
export const PLAY_FPS_WARMUP_SEC = 5;

type Counter = {
  windowStart: number;
  windowFrames: number;
  secondStart: number;
  secondFrames: number;
  lastAverage: number;
  /** 遊び始めからの、1 秒ごとのコマ数の最低（まだ 1 秒もなければ -1） */
  minFps: number;
  /** 床を下回った秒の合計 */
  lowSeconds: number;
  /** 数えた秒の合計（遊びの画面の測り foldPlaySecond では、始めの数えない秒を除いた秒の合計） */
  totalSeconds: number;
  /** 遊びの画面の測り（foldPlaySecond）だけが使う：測り始めからの秒（数えない始めの秒も含む）。なければ 0 */
  sinceStartSeconds?: number;
};

/** 1 回の測りが何秒ぶんか（止まって間が空いたときは、その長さぶんの秒に数える。最低 1 秒） */
export function secondsOf(elapsedMs: number): number {
  'worklet';
  return Math.max(1, Math.floor(elapsedMs / SECOND_MS));
}

/** 1 秒ぶんの測り（コマ数と、かかった長さ）を、最低・下回った秒・秒の合計に足す。 */
export function foldSecond(c: Counter, fps: number, elapsedMs: number): void {
  'worklet';
  const seconds = secondsOf(elapsedMs);
  c.totalSeconds += seconds;
  if (c.minFps < 0 || fps < c.minFps) c.minFps = fps;
  if (fps < FPS_FLOOR) c.lowSeconds += seconds;
}

/**
 * 遊びの画面の測り用の 1 秒ぶん：線は PLAY_FPS_FLOOR（45）。測り始めからの最初の PLAY_FPS_WARMUP_SEC 秒は、
 * 「最低」「床を下回った秒」「秒の合計」に数えない（その 5 秒の中で始まった秒は除く。止まって間が空いた秒は、重みの秒ぶんまとめて除くか数える）。
 * foldSecond（見本の測りが同じ数え方に使う）は、そのまま残す
 */
export function foldPlaySecond(c: Counter, fps: number, elapsedMs: number): void {
  'worklet';
  const seconds = secondsOf(elapsedMs);
  const before = c.sinceStartSeconds ?? 0;
  c.sinceStartSeconds = before + seconds;
  if (before < PLAY_FPS_WARMUP_SEC) return;
  c.totalSeconds += seconds;
  if (c.minFps < 0 || fps < c.minFps) c.minFps = fps;
  if (fps < PLAY_FPS_FLOOR) c.lowSeconds += seconds;
}

/** 数えたコマから 1 秒あたりのコマ数を出す。 */
export function framesPerSecond(frames: number, elapsedMs: number): number {
  'worklet';
  return elapsedMs > 0 ? (frames * SECOND_MS) / elapsedMs : 0;
}

/**
 * preyCount：出す匹数（古い入口の、世界を作ったときの合計）。
 * preyCountRef：順番の入口のとき、PlayField が「いまの段の匹数」を書く入れ物（JS スレッド。段が変わったときだけ書く）。
 * 渡されたら、文を作る 1 秒ごとの瞬間に、その値を読む（毎コマ React に渡さない。再描画もしない。NFR3.1）
 */
export function FpsMeter({ preyCount, preyCountRef }: { preyCount: number; preyCountRef?: { readonly current: number } }) {
  // 安全な範囲の値がないとき（テストなど）は、画面の端から間隔だけあける
  const insets = useContext(SafeAreaInsetsContext);
  // 左上は CameraDebugOverlay（play.tsx）が使うため、右上に置く（重ならないように）
  const position = { top: (insets?.top ?? 0) + FPS_METER_MARGIN, right: (insets?.right ?? 0) + FPS_METER_MARGIN };
  const [text, setText] = useState('-- fps');
  const counter = useSharedValue<Counter>({
    windowStart: -1,
    windowFrames: 0,
    secondStart: -1,
    secondFrames: 0,
    lastAverage: -1,
    minFps: -1,
    lowSeconds: 0,
    totalSeconds: 0,
  });

  const report = useCallback(
    (current: number, average: number, windowDone: boolean, minFps: number, lowSeconds: number, totalSeconds: number) => {
      const avg = average >= 0 ? `${average.toFixed(1)}` : '--';
      const shown = preyCountRef !== undefined ? preyCountRef.current : preyCount;
      // 始めの PLAY_FPS_WARMUP_SEC 秒は数えないので、まだ 1 秒も数えていない間の「最低」は --
      const lowest = minFps >= 0 ? minFps.toFixed(0) : '--';
      setText(
        `${current.toFixed(0)} fps / 30秒平均 ${avg}（${shown}匹）\n` +
          `最低 ${lowest} / ${PLAY_FPS_FLOOR} 未満 ${lowSeconds} 秒 / 計 ${totalSeconds} 秒（始めの ${PLAY_FPS_WARMUP_SEC} 秒は除く）`,
      );
      if (windowDone) console.log(`[fps] UI thread 30s average ${average.toFixed(1)} fps (${shown} prey)`);
    },
    [preyCount, preyCountRef],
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
    const elapsed = t - c.secondStart;
    const current = framesPerSecond(c.secondFrames, elapsed);
    foldPlaySecond(c, current, elapsed);
    c.secondStart = t;
    c.secondFrames = 0;
    let windowDone = false;
    if (t - c.windowStart >= FPS_WINDOW_MS) {
      c.lastAverage = framesPerSecond(c.windowFrames, t - c.windowStart);
      c.windowStart = t;
      c.windowFrames = 0;
      windowDone = true;
    }
    scheduleOnRN(report, current, c.lastAverage, windowDone, c.minFps, c.lowSeconds, c.totalSeconds);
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
