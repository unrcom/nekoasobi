/**
 * 遊び場（interaction-spec.md の PlayField。FR2.1〜FR2.6。v0.1 で FR3.1・FR4.1・FR5.1 の作りに替えた）
 * - 獲物は一体ずつのエージェント（src/prey/engine/world.ts）。種類ごとの数は設定から受け取る（FR5.2）
 * - 世界は reanimated の useFrameCallback で UI スレッドで進め、Skia の Picture をそのフレームの中で描き直す
 *   （毎フレームの React の再描画をしない）
 * - 触られた獲物は「捕まえた」で止まってから逃げる。何もない所に触っても何も起きない（当たり判定も UI スレッド）
 * - 複数の指を別々に扱う。ボタンや文字は出さない（開発用の計測表示は showDebug が true のときだけ。
 *   ホーム画面の隠し操作で切り替える端末内の設定。v0.2 ループバック1）
 * - 指が離れたら、その指の軌跡（「α」かどうか）を親に渡す（今のまま JS 側）
 * - 獲物の種類ごとの情報は src/prey/kinds/index.ts の定義だけから引く。種類を足しても、このファイルは書き換えない（FR1.4）
 */
import { Canvas, createPicture, Picture, type SkPicture } from '@shopify/react-native-skia';
import React, { useCallback, useEffect, useMemo, useRef } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import { useFrameCallback, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import type { Point, StrokeEnd } from '../domain/alphaGesture';
import { DEFAULT_SETTINGS, preyCountsKey, totalPrey, type Background, type PreyCounts } from '../data/settingsStore';
import { boredMultiplierOf, INITIAL_BOREDOM_STATE, observeBoredom } from '../prey/boredom';
import { FpsMeter } from '../prey/FpsMeter';
import { drawWorld } from '../prey/engine/drawWorld';
import { createWorld, pointWorld, stepWorld, touchWorld } from '../prey/engine/world';
import { PREY_KINDS } from '../prey/kinds';
import { toyPalette } from '../prey/kinds/palette';
import type { Field, SoundCue, TouchResult, World } from '../prey/types';
import { TABLET_MIN_SIDE } from './theme';
import { TouchSurface } from './TouchSurface';
import { useToySounds } from './useToySounds';

type Props = {
  background: Background;
  soundOn: boolean;
  /** 遊び画面に出す獲物の種類ごとの数（設定の値。FR5.1） */
  preyCounts?: PreyCounts;
  onStrokeEnd: (stroke: StrokeEnd) => void;
  onActiveCountChange?: (count: number) => void;
  /** ヒット（当たり範囲内への1タッチ）があったとき、当たった種類（複数可）を渡す（FR5.2・FR5.3）。 */
  onHit?: (hitKinds: string[]) => void;
  /**
   * ネコが「映っている」だけ（見ていない）状態か（FR6.1）。カメラが使えない・「見ているか」が
   * 分からない端末では渡さない（undefined。FR6.2：この動きを出さない）
   */
  catVisibleOnly?: boolean;
  /** 飽きてきたと決めるまでの長さ（秒。FR7.2）。catVisibleOnly が渡されたときだけ使う */
  boredSeconds?: number;
  /** 飼い主メニューを開いている間は、読み上げの対象から外す */
  hiddenFromAccessibility?: boolean;
  /**
   * 開発用のコマ数の計測表示（NFR1）を出すか。ホーム画面の隠し操作（版表示を3秒以内に7回
   * タップ）で切り替える端末内の設定（debugFlagsStore.cameraDebugOn）。既定はオフ。
   */
  showDebug?: boolean;
};

/** Skia の上に重ねて描く表示（Rive など）を持つ種類。定義から作る（種類を足しても、ここは書き換えない） */
const OVERLAY_KINDS = PREY_KINDS.filter((k) => k.Overlay);

/** 指の方を見る獲物（動きの部品に watch がある種類）がいるか。いなければ、指を動かした位置は送らない */
const WATCHES_POINTER = PREY_KINDS.some((k) => k.behavior.watch);
/** 指を動かした位置を UI スレッドへ送る間隔（ミリ秒） */
export const MOVE_SEND_GAP_MS = 32;

/**
 * 指を動かした位置を送るかどうかを決める関数を作る。指の方を見る獲物がいなければ送らない。
 * いれば、前に送った時刻から gapMs たっていないときは送らない（送ったら、その時刻を覚える）。
 */
export function makeMoveGate(watches: boolean, gapMs: number = MOVE_SEND_GAP_MS): (t: number) => boolean {
  let lastSent = Number.NEGATIVE_INFINITY;
  return (t) => {
    if (!watches || t - lastSent < gapMs) return false;
    lastSent = t;
    return true;
  };
}

const EMPTY_PICTURE: SkPicture = createPicture(() => undefined);

export function PlayField({
  background,
  soundOn,
  preyCounts = DEFAULT_SETTINGS.preyCounts,
  onStrokeEnd,
  onActiveCountChange,
  onHit,
  catVisibleOnly,
  boredSeconds = 10,
  hiddenFromAccessibility = false,
  showDebug = false,
}: Props) {
  const { width, height } = useWindowDimensions();
  const isTablet = Math.min(width, height) >= TABLET_MIN_SIDE;
  const palette = toyPalette(background);
  const sounds = useToySounds(soundOn);

  const field = useSharedValue<Field>({ width, height });
  const colors = useSharedValue(palette);
  const world = useSharedValue<World | null>(null);
  const picture = useSharedValue<SkPicture>(EMPTY_PICTURE);
  /** 重ねた表示で描いているので、Skia では描かない種類 */
  const skipKinds = useSharedValue<string[]>([]);

  useEffect(() => {
    field.value = { width, height };
  }, [field, width, height]);

  useEffect(() => {
    colors.value = toyPalette(background);
  }, [colors, background]);

  // 獲物の世界は、遊び画面を開いたとき（と、種類ごとの数が変わったとき）に作る。画面の大きさは作った時点のもの
  // 数の中身で比べる（同じ数の新しい値が来ても作り直さない）
  const countsKey = preyCountsKey(preyCounts);
  const countsRef = useRef(preyCounts);
  countsRef.current = preyCounts;
  const preyTotal = totalPrey(preyCounts);
  const sizeAtStart = useRef({ width, height, isTablet });
  useEffect(() => {
    const { width: w, height: h, isTablet: tablet } = sizeAtStart.current;
    world.value = createWorld({ counts: countsRef.current, field: { width: w, height: h }, isTablet: tablet, now: Date.now() });
  }, [world, countsKey]);

  // ネコが「映っている」だけの継続時間（FR6.1・FR6.2）。catVisibleOnly が渡されない
  // （undefined＝「見ているか」が分からない端末）間は、常に倍率なしのまま（FR6.2）
  const catLookCapable = catVisibleOnly !== undefined;
  const catLookCapableValue = useSharedValue(catLookCapable);
  const boredomState = useSharedValue(INITIAL_BOREDOM_STATE);
  const boredSecondsValue = useSharedValue(boredSeconds);
  useEffect(() => {
    catLookCapableValue.value = catLookCapable;
  }, [catLookCapableValue, catLookCapable]);
  useEffect(() => {
    boredSecondsValue.value = boredSeconds;
  }, [boredSecondsValue, boredSeconds]);
  useEffect(() => {
    if (!catLookCapable) return;
    boredomState.value = observeBoredom(boredomState.value, Date.now(), catVisibleOnly === true);
  }, [boredomState, catLookCapable, catVisibleOnly]);

  // 音は JS 側で鳴らす（UI スレッドからは合図だけを渡す）
  const soundsRef = useRef(sounds);
  soundsRef.current = sounds;
  const playCues = useCallback((cues: SoundCue[]) => {
    cues.forEach((c) => soundsRef.current.play(c.kind, c.cue));
  }, []);
  const onHitRef = useRef(onHit);
  onHitRef.current = onHit;
  const playTouch = useCallback((result: TouchResult) => {
    if (result.hit) soundsRef.current.playStartle();
    result.cues.forEach((c) => soundsRef.current.play(c.kind, c.cue));
    if (result.hitKinds.length > 0) onHitRef.current?.(result.hitKinds);
  }, []);

  useFrameCallback(() => {
    'worklet';
    // 世界は UI スレッドのこの値の中で書き換える（毎フレーム React に渡さない）
    const w = world.value;
    if (!w) return;
    const now = Date.now();
    // ネコが「映っている」だけの継続時間に応じて、速さ・動く幅の倍率を更新する（FR6.1・FR6.2）
    w.boredMultiplier = boredMultiplierOf(boredomState.value, now, boredSecondsValue.value, catLookCapableValue.value);
    const cues = stepWorld(w, field.value, now);
    picture.value = drawWorld(w, colors.value, now, skipKinds.value, field.value);
    if (cues.length > 0) scheduleOnRN(playCues, cues);
  });

  function handleTouchDown(p: Point) {
    // 当たり判定・「捕まえた」・逃げる・波紋は UI スレッドの世界で行い、音を鳴らすかどうかだけを返してもらう
    scheduleOnUI(
      (x: number, y: number) => {
        'worklet';
        const w = world.value;
        if (!w) return;
        const result = touchWorld(w, { x, y }, field.value, Date.now());
        if (result.hit || result.cues.length > 0) scheduleOnRN(playTouch, result);
      },
      p.x,
      p.y,
    );
  }

  // 指を動かした位置を覚える（指の方を見る獲物のため）。動かすたびに UI スレッドへ送らないよう、間を空ける
  const shouldSendMove = useRef(makeMoveGate(WATCHES_POINTER)).current;
  function handleTouchMove(p: Point) {
    if (!shouldSendMove(p.t)) return;
    scheduleOnUI(
      (x: number, y: number, t: number) => {
        'worklet';
        const w = world.value;
        if (w) pointWorld(w, { x, y }, t);
      },
      p.x,
      p.y,
      p.t,
    );
  }

  const overlayHandlers = useMemo(
    () =>
      Object.fromEntries(
        OVERLAY_KINDS.map((k) => [
          k.id,
          (drawsKind: boolean) => {
            const others = skipKinds.value.filter((id) => id !== k.id);
            skipKinds.value = drawsKind ? [...others, k.id] : others;
          },
        ]),
      ),
    [skipKinds],
  );

  return (
    <TouchSurface
      style={[StyleSheet.absoluteFill, { backgroundColor: palette.background }]}
      onTouchDown={handleTouchDown}
      onTouchMove={handleTouchMove}
      onStrokeEnd={onStrokeEnd}
      onActiveCountChange={onActiveCountChange}
      hiddenFromAccessibility={hiddenFromAccessibility}
      testID="play-field"
    >
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <Canvas style={StyleSheet.absoluteFill}>
          <Picture picture={picture} />
        </Canvas>
        {OVERLAY_KINDS.map((k) => {
          const Overlay = k.Overlay!;
          return <Overlay key={k.id} world={world} kind={k.id} onDrawingChange={overlayHandlers[k.id]} />;
        })}
      </View>
      {showDebug ? <FpsMeter preyCount={preyTotal} /> : null}
    </TouchSurface>
  );
}
