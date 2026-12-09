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
import React, { useCallback, useEffect, useRef } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import { useFrameCallback, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import type { Point, StrokeEnd } from '../domain/alphaGesture';
import type { Background } from '../settings';
import type { PlaySequence } from '../settings/types';
import { boredMultiplierOf, INITIAL_BOREDOM_STATE, observeBoredom } from '../prey/boredom';
import { FpsMeter } from '../prey/FpsMeter';
import { drawWorld } from '../prey/engine/drawWorld';
import { currentStepCount, stepFrame } from '../prey/engine/frame';
import { createSequenceWorld, createWorld, pointWorld, setBoredMultiplier, touchWorld } from '../prey/engine/world';
import { PREY_KINDS } from '../prey/kinds';
import type { Field, PreySpawnSpec, SoundCue, TouchResult, World } from '../prey/types';
import { MEASURE_CONDITION, measureEntranceOf, measureLine } from '../prey/measureCondition';
import { TABLET_MIN_SIDE } from './theme';
import { TouchSurface } from './TouchSurface';
import { useToySounds } from './useToySounds';

type Props = {
  background: Background;
  soundOn: boolean;
  /**
   * 遊びを始めたときに世界へ渡す、獲物の出し方の並び（`toPlayInput` の並び。FR4.2・FR5.1）。**世界は、画面が出たときの 1 回だけ作る**
   * （PD2。あとで値が変わっても作り直さない・渡す側は、始めたときの値を渡し続ける）。
   * 古い入口（U2 では残す。U4 が `sequence` に替えて消す。BR4.4）。`sequence` と両方渡されたら、`sequence` を使い、これは読まない（BR4.1）。
   * どちらも渡されないときは、獲物のいない世界（落ちない）
   */
  preyItems?: readonly PreySpawnSpec[];
  /**
   * 獲物の順番の入口（U2。U1 の `PlaySequence`。遊びを始めた時の写し）。渡されたら、画面が出たときの 1 回だけ順番の世界を作り（BR4.2）、
   * 毎コマ stepFrame（順番の決め → 頼みを世界へ → 世界を進める）を動かす。段が 0 なら獲物のいない世界。
   * あとで値が変わっても、作り直さない
   */
  sequence?: PlaySequence;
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

export const PlayField = React.memo(function PlayField({
  background,
  soundOn,
  preyItems,
  sequence,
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
  const sounds = useToySounds(soundOn);

  const field = useSharedValue<Field>({ width, height });
  // 色の組は、世界の側（drawWorld）が背景の設定から選ぶ。地の色も drawWorld が塗る（BR7.6）
  const backgroundValue = useSharedValue<Background>(background);
  const world = useSharedValue<World | null>(null);
  const picture = useSharedValue<SkPicture>(EMPTY_PICTURE);

  useEffect(() => {
    field.value = { width, height };
  }, [field, width, height]);

  useEffect(() => {
    backgroundValue.value = background;
  }, [backgroundValue, background]);

  // 獲物の世界は、遊び画面を開いたときの 1 回だけ作る（PD2。画面の大きさ・出し方は、作った時点のもの）。
  // 滑らかさの測り（B4。NFR2.5・U2-LD6）：確かめ用の表示がオンで、測りの条件が入っているときだけ、その条件を渡す。ふだんは null で、設定のとおり。
  // 測りの条件の文は、画面に出す（Release ではログの行が見えない）。showDebug は、この世界を作るときの値だけを使う
  // 入口の選び方（U2。BR4.1）：測りの条件が段の並びを持つ → その順番／測りの条件が出し方だけ → その出し方（古い入口）／
  // 条件がなくて `sequence` が渡された → 順番（`preyItems` は読まない）／`preyItems` だけ → 今のとおり／どちらもない → 獲物のいない世界
  const measureAtStart = useRef(showDebug && MEASURE_CONDITION !== null ? measureEntranceOf(MEASURE_CONDITION) : null);
  const measure = measureAtStart.current;
  const sequenceAtStart = useRef<PlaySequence | null>(measure !== null ? measure.sequence : (sequence ?? null));
  const preyItemsAtStart = useRef(preyItems);
  const sizeAtStart = useRef({ width, height, isTablet });
  const measureSpecsAtStart = useRef<PreySpawnSpec[] | null>(measure !== null ? measure.specs : null);
  const preyTotal = (measureSpecsAtStart.current ?? preyItemsAtStart.current ?? []).reduce((sum, item) => sum + item.count, 0);
  const worldMade = useRef(false);
  useEffect(() => {
    if (worldMade.current) return; // 1 回だけ（`world` の入れ物が作り直されても、世界は作り直さない）
    worldMade.current = true;
    const { width: w, height: h, isTablet: tablet } = sizeAtStart.current;
    const steps = sequenceAtStart.current;
    if (steps !== null) {
      world.value = createSequenceWorld({ steps: steps.steps, field: { width: w, height: h }, isTablet: tablet, now: Date.now() });
      return;
    }
    const specs = measureSpecsAtStart.current ?? preyItemsAtStart.current ?? [];
    world.value = createWorld({ specs: [...specs], field: { width: w, height: h }, isTablet: tablet, now: Date.now() });
  }, [world]);

  // 測りの画面の「○匹」：順番のときは、いまの段の匹数。段が変わったときだけ JS へ知らせる（毎コマは送らない。NFR3.1）。
  // JS 側は、入れ物（ref）に書くだけで、画面は描き直さない。測りの画面が、1 秒ごとの文を作るときに読む
  const stepCountRef = useRef(0);
  const sentStepCount = useSharedValue(0);
  const setStepCount = useCallback((count: number) => {
    stepCountRef.current = count;
  }, []);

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
    const bored = boredMultiplierOf(boredomState.value, now, boredSecondsValue.value, catLookCapableValue.value);
    setBoredMultiplier(w, bored.speed, bored.size); // 世界の持ち物を直接書かず、操作で書く（下限 1 の守り。SD6）
    // 順番を持つ世界は、順番の決め → 頼み → 世界を進める。持たない世界（今の入口）は、stepWorld と同じに動く（frame.ts）
    const cues = stepFrame(w, field.value, now);
    picture.value = drawWorld(w, backgroundValue.value, now, field.value);
    if (cues.length > 0) scheduleOnRN(playCues, cues);
    const stepCount = currentStepCount(w);
    if (stepCount !== sentStepCount.value) {
      sentStepCount.value = stepCount;
      scheduleOnRN(setStepCount, stepCount);
    }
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
        if (w) pointWorld(w, { x, y }, t, field.value);
      },
      p.x,
      p.y,
      p.t,
    );
  }

  return (
    <TouchSurface
      style={StyleSheet.absoluteFill}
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
      </View>
      {showDebug ? <FpsMeter preyCount={preyTotal} preyCountRef={sequenceAtStart.current !== null ? stepCountRef : undefined} /> : null}
      {measure !== null ? (
        <View pointerEvents="none" style={styles.measure} testID="play-measure-line">
          <Text style={styles.measureText}>{measure.sequence !== null ? measureLine(measure.sequence) : measureLine(measure.specs)}</Text>
        </View>
      ) : null}
    </TouchSurface>
  );
});

const styles = StyleSheet.create({
  measure: { position: 'absolute', bottom: 8, left: 8, padding: 6, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 4 },
  measureText: { color: '#fff', fontSize: 12 },
});
