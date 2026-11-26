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
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, useWindowDimensions, View } from 'react-native'; // Text は TEMP-U1-CHECK
import { useFrameCallback, useSharedValue } from 'react-native-reanimated';
import { scheduleOnRN, scheduleOnUI } from 'react-native-worklets';

import type { Point, StrokeEnd } from '../domain/alphaGesture';
import { DEFAULT_SETTINGS, preyCountsKey, totalPrey, type Background, type PreyCounts } from '../data/settingsStore';
import { boredMultiplierOf, INITIAL_BOREDOM_STATE, observeBoredom } from '../prey/boredom';
import { FpsMeter } from '../prey/FpsMeter';
import { drawWorld } from '../prey/engine/drawWorld';
import { createWorld, pointWorld, setBoredMultiplier, stepWorld, touchWorld } from '../prey/engine/world';
import { PREY_KINDS } from '../prey/kinds';
import type { Field, SoundCue, TouchResult, World } from '../prey/types';
import { specsOfCounts } from './playSpecs';
import { tempDiagText, withTempAgent } from './tempU1Check'; // TEMP-U1-CHECK（Step 30 で消す）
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
  const sounds = useToySounds(soundOn);

  const field = useSharedValue<Field>({ width, height });
  // 色の組は、世界の側（drawWorld）が背景の設定から選ぶ。地の色も drawWorld が塗る（BR7.6）
  const backgroundValue = useSharedValue<Background>(background);
  const world = useSharedValue<World | null>(null);
  const picture = useSharedValue<SkPicture>(EMPTY_PICTURE);
  const tempBadBackground = useSharedValue(true); // TEMP-U1-CHECK：知らない背景を、最初の 1 コマだけ渡す（①）
  const tempTouches = useRef(0); // TEMP-U1-CHECK：3 回目のタッチの前に、世界を読んで書き戻す（③）
  const tempDiag = useSharedValue(''); // TEMP-U1-CHECK 診断 3：UI スレッドが書く、世界の状態の文（ビルド 16。Step 30 で消す）
  const tempTouchNo = useSharedValue(0); // TEMP-U1-CHECK 診断 3：UI スレッドで数えるタッチの回数
  const tempUiRan = useSharedValue(false); // TEMP-U1-CHECK 診断 2：UI スレッドで、包みを入れる仕事が動いたか
  const tempUiWarnCount = useSharedValue(0); // TEMP-U1-CHECK 診断 2：UI スレッドの console.warn が呼ばれた回数
  const tempUiWarnLast = useSharedValue(''); // TEMP-U1-CHECK 診断 2：最後に呼ばれた文（新しい 3 件まで）
  const [tempText, setTempText] = useState('診断 JS=動いた UI=まだ'); // TEMP-U1-CHECK：画面に出す文

  // TEMP-U1-CHECK 診断 1・2・3（ビルド 16。Release では JS の console.warn が Console に出ないので、画面に出す。Step 30 で、この effect と下の表示を消す）
  useEffect(() => {
    // 診断 2：UI スレッドの console.warn を包み、呼ばれた回数と文を共有の値に残す（JS のスレッドへの送りが効いているかに関わらず、呼ばれたかが分かる）
    scheduleOnUI(() => {
      'worklet';
      tempUiRan.value = true;
      const original = console.warn;
      console.warn = (...args: unknown[]) => {
        tempUiWarnCount.value += 1;
        const lines = tempUiWarnLast.value === '' ? [] : tempUiWarnLast.value.split('\n');
        lines.push(String(args[0]));
        tempUiWarnLast.value = lines.slice(-3).join('\n');
        original(...args);
      };
    });
    // 診断 1・3：JS のスレッドが、共有の値を 0.5 秒ごとに読んで、画面の文を作る（変わったときだけ書きかえる）
    let last = '';
    const timer = setInterval(() => {
      const text =
        `診断 JS=動いた UI=${tempUiRan.value ? '動いた' : 'まだ'} UI の warn=${tempUiWarnCount.value} 回\n` +
        `${tempUiWarnLast.value}\n${tempDiag.value}`;
      if (text !== last) {
        last = text;
        setTempText(text);
      }
    }, 500);
    return () => clearInterval(timer);
  }, [tempDiag, tempUiRan, tempUiWarnCount, tempUiWarnLast]);

  useEffect(() => {
    field.value = { width, height };
  }, [field, width, height]);

  useEffect(() => {
    backgroundValue.value = background;
  }, [backgroundValue, background]);

  // 獲物の世界は、遊び画面を開いたとき（と、種類ごとの数が変わったとき）に作る。画面の大きさは作った時点のもの
  // 数の中身で比べる（同じ数の新しい値が来ても作り直さない）
  const countsKey = preyCountsKey(preyCounts);
  const countsRef = useRef(preyCounts);
  countsRef.current = preyCounts;
  const preyTotal = totalPrey(preyCounts);
  const sizeAtStart = useRef({ width, height, isTablet });
  useEffect(() => {
    const { width: w, height: h, isTablet: tablet } = sizeAtStart.current;
    const created = createWorld({ specs: specsOfCounts(countsRef.current), field: { width: w, height: h }, isTablet: tablet, now: Date.now() });
    world.value = withTempAgent(created); // TEMP-U1-CHECK（Step 30 で、`world.value = created;` に戻す）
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
    const bored = boredMultiplierOf(boredomState.value, now, boredSecondsValue.value, catLookCapableValue.value);
    setBoredMultiplier(w, bored.speed, bored.size); // 世界の持ち物を直接書かず、操作で書く（下限 1 の守り。SD6）
    const cues = stepWorld(w, field.value, now);
    // TEMP-U1-CHECK（Step 30 で、`backgroundValue.value` だけに戻す）：最初の 1 コマだけ、知らない背景 'sepia' を渡す（①）
    const background = tempBadBackground.value ? 'sepia' : backgroundValue.value;
    tempBadBackground.value = false;
    picture.value = drawWorld(w, background, now, field.value);
    if (cues.length > 0) scheduleOnRN(playCues, cues);
  });

  function handleTouchDown(p: Point) {
    // TEMP-U1-CHECK（Step 30 で、この 4 行を消す）：3 回目のタッチの前に、JS のスレッドで世界を 1 回読んで書き戻す（③。U2 の GR13-d と同じ形）
    tempTouches.current += 1;
    if (tempTouches.current === 3) {
      const copy = world.value;
      world.value = copy;
    }
    // 当たり判定・「捕まえた」・逃げる・波紋は UI スレッドの世界で行い、音を鳴らすかどうかだけを返してもらう
    scheduleOnUI(
      (x: number, y: number) => {
        'worklet';
        const w = world.value;
        if (!w) return;
        const result = touchWorld(w, { x, y }, field.value, Date.now());
        tempTouchNo.value += 1; // TEMP-U1-CHECK 診断 3（Step 30 で、この 2 行を消す）
        tempDiag.value = tempDiagText(w, tempTouchNo.value);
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
      {showDebug ? <FpsMeter preyCount={preyTotal} /> : null}
      <View style={tempStyles.box} pointerEvents="none">
        <Text style={tempStyles.text}>{tempText}</Text>
      </View>{/* TEMP-U1-CHECK 画面に出す診断（ビルド 16。Step 30 で消す） */}
    </TouchSurface>
  );
}

// TEMP-U1-CHECK：画面に出す診断の見た目（左下。FpsMeter は右上、CameraDebugOverlay は左上）。Step 30 で消す
const tempStyles = StyleSheet.create({
  box: { position: 'absolute', left: 8, bottom: 16, maxWidth: '92%', paddingHorizontal: 6, paddingVertical: 4, backgroundColor: 'rgba(0, 0, 0, 0.75)', borderRadius: 4 },
  text: { color: '#FFFFFF', fontSize: 11 },
});
