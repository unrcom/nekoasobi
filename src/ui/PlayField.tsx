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
import type { PlaySequence, PlaySoundChoices } from '../settings/types';
import { boredMultiplierOf, INITIAL_BOREDOM_STATE, observeBoredom } from '../prey/boredom';
import { FpsMeter } from '../prey/FpsMeter';
import { drawWorld } from '../prey/engine/drawWorld';
import { currentStepCount, currentStepPosition, stepFrame } from '../prey/engine/frame';
import { createSequenceWorld, createWorld, pointWorld, setBoredMultiplier, touchWorld } from '../prey/engine/world';
import { PREY_KINDS } from '../prey/kinds';
import type { Field, PreyKind, PreySpawnSpec, SoundCue, TouchResult, World } from '../prey/types';
import { MEASURE_CONDITION, measureEntranceOf, measureLine } from '../prey/measureCondition';
import { TABLET_MIN_SIDE } from './theme';
import { TouchSurface } from './TouchSurface';
import { probeLine } from './soundProbe';
import { kindsOfPlay, kindsToPrepare, useToySounds } from './useToySounds';

type Props = {
  background: Background;
  soundOn: boolean;
  /**
   * 獲物の順番の入口（U2。U1 の `PlaySequence`。遊びを始めた時の写し）。渡されたら、画面が出たときの 1 回だけ順番の世界を作り（BR4.2）、
   * 毎コマ stepFrame（順番の決め → 頼みを世界へ → 世界を進める）を動かす。段が 0 なら獲物のいない世界。
   * あとで値が変わっても、作り直さない（**世界は、画面が出たときの 1 回だけ作る**。PD2）。
   * 古い入口（`preyItems`。種類ごとの出し方の並び）は、U4 が消した。渡されないときは、獲物のいない世界（落ちない）
   */
  sequence?: PlaySequence;
  /**
   * 0.4.0 U10：種類ごとの音の選びの写し（遊びを始めた時の写し。`soundChoicesOf`。BR4.1）。遊びを始めた時の値を、遊びの間、同じ物として鳴らす部品に渡す
   * （あとで値が変わっても、鳴る音は変えない）。渡されないときは、どの種類も初めの音
   */
  soundChoices?: PlaySoundChoices;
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
  sequence,
  soundChoices,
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
  // 入口の選び方（U2。BR4.1。U4 で `preyItems` の入口を消した）：測りの条件が段の並びを持つ → その順番／測りの条件が出し方だけ → その出し方（測りの古い形）／
  // 条件がなくて `sequence` が渡された → 順番／どちらもない → 獲物のいない世界
  const measureAtStart = useRef(showDebug && MEASURE_CONDITION !== null ? measureEntranceOf(MEASURE_CONDITION) : null);
  const measure = measureAtStart.current;
  const sequenceAtStart = useRef<PlaySequence | null>(measure !== null ? measure.sequence : (sequence ?? null));
  const sizeAtStart = useRef({ width, height, isTablet });
  const measureSpecsAtStart = useRef<PreySpawnSpec[] | null>(measure !== null ? measure.specs : null);
  const preyTotal = (measureSpecsAtStart.current ?? []).reduce((sum, item) => sum + item.count, 0);

  // 音（0.4.0 U10。BR2.3・BR4.1）：声（再生器）を作る種類は、遊びの順番（測りの条件のときは、その条件）に入っている種類だけ。
  // 種類の一覧と、音の選びの写しは、遊びを始めた時の値を 1 回だけ決め、遊びの間、同じ物を渡す（渡す物が変わるたびに、全部の再生器を作り直すため）。
  // 測りの条件のときの音の選びは、保存した選びのまま（決めていない。私の案）
  const soundChoicesAtStart = useRef(soundChoices);
  const soundKindsAtStart = useRef<readonly PreyKind<unknown>[] | null>(null);
  if (soundKindsAtStart.current === null) {
    const kindIds =
      sequenceAtStart.current !== null ? sequenceAtStart.current.steps.map((step) => step.kindId) : (measureSpecsAtStart.current ?? []).map((spec) => spec.kindId);
    soundKindsAtStart.current = kindsOfPlay(kindIds);
  }
  // 順番を持つ遊びは、再生器を、今の種類と次の種類の分だけ持つ（0.4.0 の REDMI の実機：全部を同時に持つと、AudioTrack が 40 本の上限に達した）。
  // 次の種類は、先に用意する（切り替えの最初の音が落ちないように）。位置は UI スレッドの世界が持つので、変わるたびに JS へ知らせる
  const stagedSounds = sequenceAtStart.current !== null;
  const sounds = useToySounds(soundOn, soundKindsAtStart.current, soundChoicesAtStart.current, stagedSounds);
  const sentStepPosition = useSharedValue(-1);
  const prepareSoundsAt = useCallback(
    function prepareSoundsAt(position: number) {
      probeLine(`position-signal pos=${position}`);
      const steps = sequenceAtStart.current?.steps;
      if (steps !== undefined) sounds.prepare(kindsToPrepare(steps, position));
    },
    [sounds],
  );
  useEffect(() => {
    prepareSoundsAt(0); // 最初の段が始まる前から、初めの段と次の段の分を用意する
  }, [prepareSoundsAt]);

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
    const specs = measureSpecsAtStart.current ?? [];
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
    const stepPosition = currentStepPosition(w);
    if (stepPosition !== sentStepPosition.value) {
      sentStepPosition.value = stepPosition;
      if (stepPosition >= 0) scheduleOnRN(prepareSoundsAt, stepPosition);
    }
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
