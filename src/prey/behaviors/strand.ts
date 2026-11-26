/**
 * 紐・しっぽの動きの部品（FR1.1・FR1.3）。動きは toyMotion.ts の関数をそのまま使う（値と動きを変えない）。
 * 状態：隠れている（travel.visible = false）・横切っている・捕まって止まっている（caughtUntil）・逃げている（startledUntil）
 */
import type { Behavior, CreateContext, Field, PreyStillPose, Rand, StepResult, TouchArea } from '../types';
import {
  appearToy,
  createToys,
  distanceToToy,
  // worklet にした部品のメソッドと同じ名前にならないよう、別の名前で使う
  hitRadius as toyHitRadius,
  isToyOnScreen,
  isToyVisible,
  poseTeaserStill,
  setToyBodySize,
  startle as startleToy,
  stepToy,
  type Toy,
  type ToyKind,
} from './toyMotion';

/** 紐・しっぽ・猫じゃらしの状態。toy は toyMotion.ts の形のまま。 */
export type ToyAgentState = {
  toy: Toy;
  /** 前のフレームで画面に見えていたか（見えていない → 見えたときに音を鳴らす） */
  wasOnScreen: boolean;
};

/** toyMotion.ts の 1 本を、画面の外で待っている形で作る。スマートフォンの大きさは toyMotion.ts の phoneToyScale（定義の size と同じ値）。 */
export function createToyState(kind: ToyKind, ctx: CreateContext): ToyAgentState {
  'worklet';
  const toy = createToys(ctx.field, { kinds: [kind], colors: [''], isTablet: ctx.isTablet, now: ctx.now }, ctx.rand)[0];
  setToyBodySize(toy, ctx.scale); // 体の大きさ ＝ 基準の大きさ × 大きさの倍率（BR3.1）
  return { toy, wasOnScreen: false };
}

/** 世界が渡した体の大きさを、太さ・節の長さ・当たる範囲に当てる（渡されなければ、作ったときの大きさのまま）。 */
export function syncToySize(state: ToyAgentState, bodySize: number | undefined): void {
  'worklet';
  if (bodySize !== undefined) setToyBodySize(state.toy, bodySize);
}

/** 今触れる所（BR5.1）：体の点の並びと、半径（大きさの倍率を掛けたあと。BR3.2）。隠れていれば、点は空。 */
export function toyTouchArea(state: ToyAgentState, bodySize: number | undefined): TouchArea {
  'worklet';
  syncToySize(state, bodySize);
  if (!isToyVisible(state.toy)) return { points: [], radius: 0 };
  return { points: state.toy.points, radius: toyHitRadius(state.toy) };
}

/**
 * 止まった形（見本の止まった絵。BR6.6）。紐は世界の真ん中を左から右へゆるい S の字に、しっぽはゆるい弧で横切る（頭・先が右）。
 * 体がまるごと世界の中に見えるよう、長さは世界の幅の 8 割までにする。notes は持たない（D3）。
 */
export function strandStillPose(kind: 'string' | 'tail'): PreyStillPose<ToyAgentState> {
  return ({ bodySize, field }) => {
    'worklet';
    const toy = createToys(field, { kinds: [kind], colors: [''], isTablet: true, now: 0 }, () => 0.5)[0];
    setToyBodySize(toy, bodySize);
    const n = toy.points.length;
    const length = Math.min(toy.segLen * (n - 1), field.width * 0.8);
    const cx = field.width / 2;
    const cy = field.height / 2;
    for (let i = 0; i < n; i += 1) {
      const u = i / (n - 1); // 0 が頭（右）、1 が後ろ（左）
      toy.points[i] = {
        x: cx + length / 2 - u * length,
        y: kind === 'string' ? cy - Math.sin(u * Math.PI * 2) * field.height * 0.1 : cy + (0.5 - 2 * u * (1 - u)) * field.height * 0.15,
      };
    }
    toy.travel!.visible = true;
    toy.travel!.hasBeenInside = true;
    return { toy, wasOnScreen: true };
  };
}

/** 猫じゃらしの止まった形：下の端の外から世界の真ん中まで伸び、穂先が真ん中にある。 */
export const teaserStillPose: PreyStillPose<ToyAgentState> = ({ bodySize, field }) => {
  'worklet';
  const toy = createToys(field, { kinds: ['teaser'], colors: [''], isTablet: true, now: 0 }, () => 0.5)[0];
  setToyBodySize(toy, bodySize);
  poseTeaserStill(toy, field, { x: field.width / 2, y: field.height / 2 });
  return { toy, wasOnScreen: true };
};

/** 画面の外から入り始める（出る）。 */
export function appearToyState(state: ToyAgentState, field: Field, now: number, rand: Rand, bodySize?: number): void {
  'worklet';
  syncToySize(state, bodySize);
  appearToy(state.toy, field, now, rand);
}

/**
 * 1 フレーム進める。猫じゃらしが素早く飛び始めたとき・画面に入ってきて見えたときに 'move' を返す。
 * 体が全部見えなくなった（紐・しっぽは画面の外へ出きった、猫じゃらしは引っ込みきった）ら、done を返す。
 */
export function stepToyState(state: ToyAgentState, field: Field, now: number, dt: number, rand: Rand, bodySize?: number): StepResult {
  'worklet';
  syncToySize(state, bodySize);
  const wasVisible = isToyVisible(state.toy);
  const darted = stepToy(state.toy, field, now, dt, rand);
  const onScreen = isToyOnScreen(state.toy, field);
  const appeared = onScreen && !state.wasOnScreen;
  state.wasOnScreen = onScreen;
  return { cue: darted || appeared ? 'move' : null, done: wasVisible && !isToyVisible(state.toy) };
}

export function strandBehavior(kind: 'string' | 'tail'): Behavior<ToyAgentState> {
  return {
    create(ctx) {
      'worklet';
      return createToyState(kind, ctx);
    },
    appear(state, field, now, rand, bodySize) {
      'worklet';
      appearToyState(state, field, now, rand, bodySize);
    },
    step(state, field, now, dt, rand, bodySize) {
      'worklet';
      return stepToyState(state, field, now, dt, rand, bodySize);
    },
    startle(state, from, field, now, _rand, bodySize) {
      'worklet';
      syncToySize(state, bodySize);
      startleToy(state.toy, from, field, now);
      return null;
    },
    isOnScreen(state, field) {
      'worklet';
      return isToyOnScreen(state.toy, field);
    },
    isVisible(state) {
      'worklet';
      return isToyVisible(state.toy);
    },
    touchArea(state, bodySize) {
      'worklet';
      return toyTouchArea(state, bodySize);
    },
    distanceTo(state, p) {
      'worklet';
      return distanceToToy(state.toy, p);
    },
    hitRadius(state, bodySize) {
      'worklet';
      syncToySize(state, bodySize);
      return toyHitRadius(state.toy);
    },
  };
}
