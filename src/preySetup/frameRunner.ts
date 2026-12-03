/**
 * U9 毎コマの仕事（LC6。PD2・R-11）。UI スレッドで呼ぶ（`'worklet'`）。呼べるのは、`phase = running` の見本だけ。
 * ctx は SharedValue（`{ value }`）と PreyEngine の操作だけを持つ。React の `setState`・`console`・コマ数の数えは、毎コマには置かない。
 * 世代（`epoch`）：JS が動かし直すたびに進める。UI スレッドから来る知らせ（5 秒・描けなかった）は世代つきで届き、JS は今の世代と同じときだけ受ける。
 * 動いている見本の数（`runningCount`。確かめ用の表示がオンのときだけ渡される）は、`active` を変える所（`setPreviewActive`）だけで増減する（R-11：窓の終わりが JS の遅れでずれない）。
 */
import type { SkPicture } from '@shopify/react-native-skia';
import { scheduleOnRN } from 'react-native-worklets';

import { drawStill, type DrawStillArgs } from '../prey/engine/drawStill';
import { drawWorld } from '../prey/engine/drawWorld';
import { setPreviewScales, stepWorld } from '../prey/engine/world';
import type { Field, World } from '../prey/types';
import { advancePreview } from './previewMachine';

export type Ref<T> = { value: T };

export type PreviewRefs = {
  world: Ref<World | null>;
  picture: Ref<SkPicture>;
  active: Ref<boolean>;
  /** 世代。JS が動かし直すたびに進める */
  epoch: Ref<number>;
  /** 動いた時間（ミリ秒）。毎コマ書くのは UI スレッドの `runFrame` だけ */
  runMs: Ref<number>;
  /** この見本が、動いている数に入っているか */
  counted: Ref<boolean>;
  box: Ref<Field>;
  background: Ref<unknown>;
};

export type RunnerHooks = {
  /** 止める時間（ミリ秒）。S8 は null（自動で止まらない） */
  stopAfterMs: number | null;
  /** 確かめ用の表示がオンのときだけ渡される、動いている見本の数 */
  runningCount?: Ref<number>;
  /** JS へ渡す知らせ。世代つき */
  onTimeUp: (epoch: number) => void;
  onFail: (epoch: number) => void;
};

export type FrameInfo = { timestamp?: number; timeSincePreviousFrame?: number | null };

/** `active` を変える所は、ここだけ。動いている見本の数もここで増減する */
export function setPreviewActive(refs: PreviewRefs, on: boolean, runningCount?: Ref<number>): void {
  'worklet';
  refs.active.value = on;
  if (runningCount === undefined) return;
  if (on && !refs.counted.value) {
    refs.counted.value = true;
    runningCount.value += 1;
  } else if (!on && refs.counted.value) {
    refs.counted.value = false;
    runningCount.value -= 1;
  }
}

export function runFrame(refs: PreviewRefs, hooks: RunnerHooks, frame: FrameInfo, now: number): void {
  'worklet';
  if (!refs.active.value) return; // 終わったあとの来訪者を捨てる
  const world = refs.world.value;
  if (world === null) return;
  const epoch = refs.epoch.value;
  try {
    const dt = typeof frame.timeSincePreviousFrame === 'number' ? frame.timeSincePreviousFrame : 0;
    const step = advancePreview(refs.runMs.value, dt, hooks.stopAfterMs);
    refs.runMs.value = step.runMs;
    stepWorld(world, refs.box.value, now); // 音の合図は受け取って捨てる（鳴らさない）
    refs.picture.value = drawWorld(world, refs.background.value, now, refs.box.value);
    if (step.timeUp) {
      setPreviewActive(refs, false, hooks.runningCount);
      scheduleOnRN(hooks.onTimeUp, epoch);
    }
  } catch {
    setPreviewActive(refs, false, hooks.runningCount);
    scheduleOnRN(hooks.onFail, epoch);
  }
}

/**
 * 止まった絵を 1 枚描く（UI スレッド。`scheduleOnUI` で呼ぶ）。描けなかったら、世代つきで失敗を知らせる。
 * 世代は、呼ぶ側（見本）が今の状態の世代を渡す（`refs.epoch` は、動かしたときだけ書くので、見えない間に進んだ世代とずれる）
 */
export function paintStill(refs: PreviewRefs, onFail: (epoch: number) => void, args: DrawStillArgs, epoch: number): void {
  'worklet';
  try {
    const picture = drawStill(args);
    if (picture === null) {
      scheduleOnRN(onFail, epoch);
      return;
    }
    refs.picture.value = picture;
  } catch {
    scheduleOnRN(onFail, epoch);
  }
}

/** 世界の大きさ・速さの倍率を入れる（UI スレッド。作り直さない）。動き出す前に呼ぶ */
export function applyScales(refs: PreviewRefs, kindId: string, sizeScale: number, speedScale: number): void {
  'worklet';
  const world = refs.world.value;
  if (world !== null) setPreviewScales(world, kindId, sizeScale, speedScale);
}

/**
 * 動かす（UI スレッド。`scheduleOnUI` で呼ぶ）。順は、倍率 → 世代と動いた時間 → `active`（PD6 の場面 2：動き出す前に倍率が入る）。
 * `resetRun` が真なら、動いた時間を 0 に戻す（また出た・動きを減らすがオフに戻った・S8 の押し）。偽なら続きから。
 */
export function startRun(
  refs: PreviewRefs,
  kindId: string,
  sizeScale: number,
  speedScale: number,
  epoch: number,
  resetRun: boolean,
  runningCount?: Ref<number>,
): void {
  'worklet';
  applyScales(refs, kindId, sizeScale, speedScale);
  refs.epoch.value = epoch;
  if (resetRun) refs.runMs.value = 0;
  setPreviewActive(refs, true, runningCount);
}

/** 止める・休む（UI スレッド）。動いた時間はそのまま（続きから動かすため） */
export function stopRun(refs: PreviewRefs, runningCount?: Ref<number>): void {
  'worklet';
  setPreviewActive(refs, false, runningCount);
}
