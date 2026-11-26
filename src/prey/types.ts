/**
 * 獲物の世界の型（v0.1。FR1.1・FR1.2）。
 * - 獲物は一体ずつ「エージェント」になり、自分の種類（kind）と、その種類の動きの部品が持つ状態を持つ
 * - 動きの部品（Behavior）は状態の切り替え（隠れている・動いている・捕まって止まっている・逃げている）を中で行う
 * - 獲物の種類は 1 つの定義（PreyKind。データ）で表し、一覧は src/prey/kinds/index.ts の 1 か所にまとめる
 *
 * 世界は UI スレッド（reanimated の useFrameCallback）で進めるので、動きの部品と描き方の関数は
 * すべて 'worklet' にする。
 */
import type { SkCanvas, SkPaint } from '@shopify/react-native-skia';
import type { AudioSource } from 'expo-audio';
import type { ComponentType } from 'react';
import type { SharedValue } from 'react-native-reanimated';

export type Vec = { x: number; y: number };
export type Field = { width: number; height: number };
export type Rand = () => number;

/**
 * 見えている広さ（BR4.5）。画面に見えている世界の範囲。世界が毎コマ決め、動きの「出る」「進める」に渡す。
 * 飽きてきたときの大きさの倍率が 1 なら世界の広さそのもの。1 より大きければ、画面の中心を真ん中に、幅・高さを倍率で割った四角。
 */
export type VisibleRect = { left: number; top: number; width: number; height: number };

/** 鳴らす音の合図。種類（kind）の定義の sounds にある名前（cue）で鳴らす。 */
export type SoundCue = { kind: string; cue: string };

/** 獲物を 1 匹作るときに渡すもの。 */
export type CreateContext = {
  field: Field;
  isTablet: boolean;
  /** 大きさの倍率（定義の size から、タブレットかスマートフォンかで選んだ値） */
  scale: number;
  now: number;
  rand: Rand;
};

/**
 * 1 回進めた結果。cue は鳴らす音の合図（なければ null）。
 * done は「出きった」（体のどこも画面に見えなくなった）。世界は、これを受けて待ちに戻す（BR1.2）。
 */
export type StepResult = { cue: string | null; done: boolean };

/**
 * 動きの部品。S はその部品が 1 匹ごとに持つ状態。すべて 'worklet' で書く。
 * 合図（cue）は、定義の sounds にある音の名前。鳴らさないときは null。
 */
export type Behavior<S> = {
  /** 画面の外で待っている形の状態を返す。出る時刻は世界が決める（BR1.4） */
  create(ctx: CreateContext): S;
  /**
   * 出る時刻になったコマで、画面の外から入り始める（世界が呼ぶ。そのコマは進めない。BR1.6）。
   * bodySize（体の大きさ。BR3.1）と visible（見えている広さ。BR4.5）は、世界が呼ぶたびに渡す。
   * 渡されなければ（動きだけを単体で呼ぶとき）、作ったときの体の大きさを使い、見えている広さは使わない
   */
  appear(state: S, field: Field, now: number, rand: Rand, bodySize?: number, visible?: VisibleRect): void;
  /**
   * dt 秒進める。出ている間だけ呼ばれる。bodySize・visible は appear と同じ。
   * dt には、速さの倍率・飽きてきたときの速さ・触ったあとの倍率が掛かっている（BR4.1）。timeScale はその掛けた合計（なければ 1）。
   * 実際の時刻（now）で数える長さは変えない（BR4.2）が、小鳥の 1 回の跳ねだけは timeScale で速くする（BR4.3）
   */
  step(state: S, field: Field, now: number, dt: number, rand: Rand, bodySize?: number, visible?: VisibleRect, timeScale?: number): StepResult;
  /** 当たり範囲の中に触れられた（「捕まえた」で止まってから逃げる） */
  startle(state: S, from: Vec, field: Field, now: number, rand: Rand, bodySize?: number): string | null;
  /** 当たっていない所に触れられた（近くの指に気づいて逃げる獲物のため。なくてもよい） */
  react?(state: S, from: Vec, field: Field, now: number, rand: Rand, bodySize?: number): string | null;
  /** 体のどこかが画面の中に見えているか */
  isOnScreen(state: S, field: Field): boolean;
  /** 描くか（隠れているものは描かず、触っても当たらない） */
  isVisible(state: S): boolean;
  /** 点から体までのいちばん近い距離（隠れているときは Infinity） */
  distanceTo(state: S, p: Vec): number;
  /** 当たる範囲の半径。bodySize を渡すと、その大きさで返す（大きさの倍率を掛けたあと。BR3.2） */
  hitRadius(state: S, bodySize?: number): number;
  /**
   * 毎フレーム、step の前に、いちばん新しい指の位置を知らせる（指の方を見る獲物のため。なくてもよい）。
   * まだ一度も触られていないときは pointer が null。
   */
  watch?(state: S, pointer: Pointer | null, now: number): void;
};

/** いちばん新しい指の位置と、その時刻（触った・動かした）。 */
export type Pointer = { x: number; y: number; at: number };

/** 描くときに渡すもの。筆（paint）はフレームごとに作り、獲物どうしで使い回す。 */
export type DrawContext = {
  color: string;
  outline: string | null;
  now: number;
  stroke: SkPaint;
  fill: SkPaint;
};

/** 獲物 1 匹を Skia で描く関数（'worklet'）。 */
export type Render<S> = (canvas: SkCanvas, state: S, ctx: DrawContext) => void;

/** 1 つの音。sources が 2 つ以上なら順番に鳴らす（ネズミの「テ」「ケ」）。 */
export type PreySound = { sources: AudioSource[]; minGapMs: number };

/** 色の番号。数は遊び画面の色（kinds/palette.ts の toyPalette の toys）の何番目か、'mouse' はネズミの色。 */
export type PreyColor = number | 'mouse';

/** 世界の上に重ねて描く表示（Rive など）に渡すもの。 */
export type OverlayProps = {
  world: SharedValue<World | null>;
  kind: string;
  /** true にすると、その種類を Skia では描かない（重ねた表示で描く）。描けなくなったら false に戻す */
  onDrawingChange: (drawsKind: boolean) => void;
};

/** 獲物の種類の定義（データ）。FR1.2 */
export type PreyKind<S = unknown> = {
  id: string;
  /** 設定の画面に出す名前 */
  label: string;
  behavior: Behavior<S>;
  render: Render<S>;
  /** 合図の名前 → 音 */
  sounds: Record<string, PreySound>;
  /** 大きさの倍率（タブレット・スマートフォン） */
  size: { tablet: number; phone: number };
  color: PreyColor;
  /** 初めの数・間・ばらつき（BR8.1）。出し方に数でない値が来たときの置きかえ先（BR2.4）と、画面（U3・U8）の初めの値 */
  defaultCount: number;
  defaultIntervalSec: number;
  defaultSpreadSec: number;
  /** Skia の上に重ねて描く表示（なければ Skia だけで描く） */
  Overlay?: ComponentType<OverlayProps>;
};

/** 獲物の出ている・待っている（世界が持つのはこの 2 つだけ。出ている間の細かい状態は動きの部品が持つ） */
export type AgentPhase = 'waiting' | 'out';

/**
 * 獲物 1 匹。state の中身は種類の動きの部品が決める（entities.md の motionState）。
 * waiting の間は nextAppearAt に出る時刻があり、out の間は null。
 */
export type Agent = {
  id: number;
  kind: string;
  state: unknown;
  phase: AgentPhase;
  nextAppearAt: number | null;
  /** 「間」と「ばらつき」（秒。世界を作るときに収めた値。BR2.2） */
  intervalSec: number;
  spreadSec: number;
  /** 種類の基準の大きさ（タブレットかスマートフォンかで選んだ値） */
  baseSize: number;
  /** 大きさ・速さの倍率（収めた値。使うのは点 4。BR3.1・BR4.1） */
  sizeScale: number;
  speedScale: number;
  /** 当たったいちばん新しい時刻。まだ触られていないとき null（N6） */
  lastTouchedAt: number | null;
};

/** 種類ごとの出し方（FR5.1〜FR5.6）。世界を作るときに渡す。範囲の外の値は、世界が収める（BR2.1〜BR2.5） */
export type PreySpawnSpec = {
  kindId: string;
  count: number;
  intervalSec: number;
  spreadSec: number;
  sizeScale: number;
  speedScale: number;
};

/** 動きの選び方。full はふつうの動き、base は部品をかぶせる前の動き（BR6.5） */
export type MotionVariant = 'full' | 'base';

/** 見本の指定（BR6.4・BR6.5）。使うのは点 6（Step 17） */
export type PreviewSpec = { boxWidth: number; boxHeight: number; motionVariant: MotionVariant };

/** ネコが当てた場所に広がる波紋。 */
export type Ripple = { x: number; y: number; start: number; color: PreyColor };

/** 遊び画面のすべての獲物と波紋。 */
export type World = {
  agents: Agent[];
  ripples: Ripple[];
  /** 前のフレームの時刻 */
  lastNow: number;
  /** いちばん新しい指の位置（指の方を見る獲物のため。まだ触られていなければ null） */
  pointer: Pointer | null;
  /**
   * ネコが「映っている」だけ（見ていない）の状態が続いたときの、速さ・動く幅の倍率
   * （FR6.1。既定は 1＝倍率なし）。呼び出し側（PlayField.tsx）が、カメラの見分け結果に
   * 応じて UI スレッドの World の値を直接書き換える。worklet（stepWorld・獲物の動きの部品）
   * はこの値をそのまま読むだけで、カメラ・見分けには依存しない
   */
  boredMultiplier: BoredMultiplier;
  /**
   * 触ってから、逃げる速さ（紐・しっぽの移動速度）を 1.5 倍にする期限（ミリ秒。FR6.3）。
   * この時刻を過ぎていなければ速さ 1.5 倍。カメラは使わない（touchWorld が now + 3 秒を設定する）
   */
  speedBoostUntil: number;
};

/** 速さ・動く幅の倍率（FR6.1）。倍率なしのときは speed=1, size=1。 */
export type BoredMultiplier = { speed: number; size: number };

/** 倍率なし（FR6.1 が働いていないときの既定値）。 */
export const NO_BORED_MULTIPLIER: BoredMultiplier = Object.freeze({ speed: 1, size: 1 });

/**
 * 触ったときの結果。hit は当たり範囲の中のものがあったか（「捕まえた」の音を鳴らす）。
 * hitKinds は、当たった獲物の種類（kind）を、当たった数だけ並べたもの（FR5.3：種類ごとの
 * ヒット数を残す。1 回のタッチで複数匹に当たったら、それぞれの種類が入る）。
 */
export type TouchResult = { hit: boolean; cues: SoundCue[]; hitKinds: string[] };
