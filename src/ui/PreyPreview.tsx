/**
 * 見本（PreyPreview。LC4。ADR-002・`functional-spec.md` の WF8・4.5）。その獲物 1 匹だけの小さな世界を、遊びと同じ PreyEngine で動かして描く。
 * - 状態の決めは `previewMachine.ts`（純粋）。毎コマの仕事は `frameRunner.ts`（UI スレッド。動いている見本だけが呼ぶ）。
 * - 見えているか・動きを減らすか・「また出た」の合図は、画面（S7・S8）が 1 組だけ決めて渡す。見本ごとには購読を持たない（PD4・PD5）。
 * - 見本は PreyCatalog を読まない（名前は画面が渡す）。音は鳴らさない。触っても何も起きない。
 * - 世界を作れなかった・描けなかったときは、名前の頭の文字を出し、記録を 1 回。設定の操作はそのままできる（SD6）。
 * - 四角の大きさが変わったら、世界を作り直す。状態と動いた時間は変えない（WF8 の 8）。
 */
import { Canvas, createPicture, Picture, type SkPicture } from '@shopify/react-native-skia';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useFrameCallback, useSharedValue, type SharedValue } from 'react-native-reanimated';
import { scheduleOnUI } from 'react-native-worklets';

import { createWorld } from '../prey/engine/world';
import { applyScales, paintStill, runFrame, startRun, stopRun, type FrameInfo, type PreviewRefs } from '../preySetup/frameRunner';
import {
  decidePreview,
  initialPreviewState,
  pressPreview,
  timeUpPreview,
  type PreviewPhase,
  type PreviewState,
} from '../preySetup/previewMachine';
import type { SetupLog } from '../preySetup/setupLog';
import { SETUP_TEXT } from '../preySetup/setupTexts';
import type { Background } from '../settings';
import type { Field } from '../prey/types';
import { colors } from './theme';

const EMPTY_PICTURE: SkPicture = createPicture(() => undefined);

export type PreyPreviewProps = {
  kindId: string;
  /** 名前の頭の文字を出すとき・読み上げに使う（画面が PreyCatalog から読んで渡す） */
  name: string;
  /** 四角の大きさ（pt） */
  boxWidth: number;
  boxHeight: number;
  sizeScale: number;
  speedScale: number;
  background: Background;
  /** S7 は 5。S8 は null（自動で止まらない） */
  stopAfterSec: number | null;
  /** S8：押して止める・動かす */
  toggleable: boolean;
  /** S7 は base、S8 は full（D1・D7） */
  motionVariant: 'base' | 'full';
  /** S7 の「また出た」の合図の数（S8 は 0 のまま） */
  token: number;
  /** 見えている：画面が前に出ている ∧ アプリが前面 ∧ 行が画面の中 */
  visible: boolean;
  /** `null`＝まだ答えがない（動かさない） */
  reduceMotion: boolean | null;
  log: SetupLog;
  /** 確かめ用の表示がオンのときだけ渡される、動いている見本の数 */
  runningCount?: SharedValue<number>;
  /** テストが、今の状態を見るため */
  onPhaseChange?: (phase: PreviewPhase) => void;
  testID: string;
};

function labelOf(phase: PreviewPhase): string {
  if (phase === 'running' || phase === 'hidden') return SETUP_TEXT.previewStop;
  if (phase === 'stopped') return SETUP_TEXT.previewPlay;
  if (phase === 'still') return SETUP_TEXT.previewStill;
  return SETUP_TEXT.previewPlain;
}

export const PreyPreview = React.memo(function PreyPreview(props: PreyPreviewProps) {
  const { kindId, name, boxWidth, boxHeight, sizeScale, speedScale, background, stopAfterSec, toggleable, motionVariant, token, visible, reduceMotion, log, runningCount, testID } =
    props;

  const world = useSharedValue<PreviewRefs['world']['value']>(null);
  const picture = useSharedValue<SkPicture>(EMPTY_PICTURE);
  const active = useSharedValue(false);
  const epoch = useSharedValue(0);
  const runMs = useSharedValue(0);
  const counted = useSharedValue(false);
  const box = useSharedValue<Field>({ width: boxWidth, height: boxHeight });
  const backgroundValue = useSharedValue<unknown>(background);
  const refs = useMemo<PreviewRefs>(
    () => ({ world, picture, active, epoch, runMs, counted, box, background: backgroundValue }),
    [world, picture, active, epoch, runMs, counted, box, backgroundValue],
  );

  const latest = useRef(props);
  latest.current = props;
  const [view, setView] = useState<PreviewState>(() => initialPreviewState(token));
  const viewRef = useRef(view);
  viewRef.current = view;
  const [worldReady, setWorldReady] = useState(false);
  const [failed, setFailed] = useState(false);

  // 5 秒の知らせ・描けなかった知らせ（UI スレッドから、世代つきで届く）。関数は 1 度だけ作る
  const onTimeUp = useCallback((from: number) => setView((v) => timeUpPreview(v, from)), []);
  const onFail = useCallback(
    (from: number) => {
      if (from !== viewRef.current.epoch) return;
      setFailed(true);
      latest.current.log.report('render_failed', { kind: latest.current.kindId });
    },
    [],
  );

  const stopAfterMs = stopAfterSec === null ? null : stopAfterSec * 1000;
  // コマの関数は作り直さない（付け直されるため）。中で使うのは SharedValue と変わらない関数だけ
  const onFrame = useCallback(
    (frame: FrameInfo) => {
      'worklet';
      runFrame(refs, { stopAfterMs, runningCount, onTimeUp, onFail }, frame, Date.now());
    },
    [refs, stopAfterMs, runningCount, onTimeUp, onFail],
  );
  const frame = useFrameCallback(onFrame, false);

  useEffect(() => {
    backgroundValue.value = background;
  }, [backgroundValue, background]);

  // 世界を作る（1 匹・数 1・間は使わない）。四角の大きさが変わったら作り直す。画面を離れたら捨てる
  useEffect(() => {
    box.value = { width: boxWidth, height: boxHeight };
    try {
      const l = latest.current;
      world.value = createWorld({
        specs: [{ kindId, count: 1, intervalSec: 0, spreadSec: 0, sizeScale: l.sizeScale, speedScale: l.speedScale }],
        field: { width: boxWidth, height: boxHeight },
        isTablet: false,
        now: Date.now(),
        motionVariant,
        preview: { boxWidth, boxHeight, motionVariant },
      });
      setWorldReady(true);
    } catch {
      world.value = null;
      setFailed(true);
      log.report('world_create_failed', { kind: kindId });
    }
    return () => {
      world.value = null;
    };
  }, [world, box, kindId, boxWidth, boxHeight, motionVariant, log]);

  // 状態を決める（入力が変わったときだけ）
  const ready = worldReady && reduceMotion !== null;
  const reduce = reduceMotion === true;
  useEffect(() => {
    setView((v) => decidePreview(v, { ready, failed, reduceMotion: reduce, visible, token }));
  }, [ready, failed, reduce, visible, token]);

  useEffect(() => {
    props.onPhaseChange?.(view.phase);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.phase]);

  // 倍率：値が変わった時点で世界に入れる（動いていないときも。絵は描かない）
  useEffect(() => {
    if (!worldReady) return;
    scheduleOnUI(applyScales, refs, kindId, sizeScale, speedScale);
  }, [worldReady, refs, kindId, sizeScale, speedScale]);

  // 動かす・休む。順は 倍率 → 世代と動いた時間 → active → setActive（PD6 の場面 2）
  const running = view.phase === 'running';
  const lastEpoch = useRef(-1);
  useEffect(() => {
    if (running) {
      const resetRun = lastEpoch.current !== view.epoch;
      lastEpoch.current = view.epoch;
      const l = latest.current;
      scheduleOnUI(startRun, refs, l.kindId, l.sizeScale, l.speedScale, view.epoch, resetRun, runningCount);
      frame.setActive(true);
    } else {
      scheduleOnUI(stopRun, refs, runningCount);
      frame.setActive(false);
    }
    // frame・runningCount は変わらない入れ物
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [running, view.epoch, refs]);

  // 止まった絵：stopped・still になったとき 1 回。四角の大きさ・倍率・背景の設定が変わったときだけ描き直す
  const stillPhase = view.phase === 'stopped' || view.phase === 'still';
  useEffect(() => {
    if (!stillPhase || !worldReady) return;
    scheduleOnUI(paintStill, refs, onFail, { kindId, boxWidth, boxHeight, background, sizeScale }, viewRef.current.epoch);
  }, [stillPhase, worldReady, refs, onFail, kindId, boxWidth, boxHeight, background, sizeScale]);

  // 後始末：離れたら止める
  useEffect(
    () => () => {
      scheduleOnUI(stopRun, refs, runningCount);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [refs],
  );

  const onPress = useCallback(() => setView((v) => pressPreview(v)), []);

  const size = { width: boxWidth, height: boxHeight };
  const canvas =
    view.phase === 'error' ? (
      <View style={[styles.box, size, styles.letterBox]} testID={`${testID}-letter`}>
        <Text style={styles.letter}>{name.charAt(0)}</Text>
      </View>
    ) : (
      <View style={[styles.box, size, view.phase === 'loading' && styles.loading]} testID={`${testID}-canvas`}>
        <Canvas style={StyleSheet.absoluteFill}>
          <Picture picture={picture} />
        </Canvas>
      </View>
    );

  if (!toggleable) {
    // S7 の小さい見本：読み上げから外す。フォーカスを受けない。触っても何も起きない
    return (
      <View accessible={false} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none" testID={testID}>
        {canvas}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={labelOf(view.phase)}
      accessibilityState={{ disabled: view.phase === 'still' }}
      disabled={view.phase === 'still'}
      onPress={onPress}
      testID={testID}
    >
      {canvas}
    </Pressable>
  );
});

const styles = StyleSheet.create({
  box: { overflow: 'hidden', borderRadius: 6 },
  loading: { backgroundColor: colors.disabledSurface },
  letterBox: { backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' },
  letter: { fontSize: 20, fontWeight: '700', color: colors.text },
});
