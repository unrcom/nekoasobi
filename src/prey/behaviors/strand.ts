/**
 * 紐・しっぽの動きの部品（FR1.1・FR1.3）。動きは toyMotion.ts の関数をそのまま使う（値と動きを変えない）。
 * 状態：隠れている（travel.visible = false）・横切っている・捕まって止まっている（caughtUntil）・逃げている（startledUntil）
 */
import type { Behavior, CreateContext, Field, Rand, StepResult } from '../types';
import {
  appearToy,
  createToys,
  distanceToToy,
  // worklet にした部品のメソッドと同じ名前にならないよう、別の名前で使う
  hitRadius as toyHitRadius,
  isToyOnScreen,
  isToyVisible,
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
  return { toy, wasOnScreen: false };
}

/** 画面の外から入り始める（出る）。 */
export function appearToyState(state: ToyAgentState, field: Field, now: number, rand: Rand): void {
  'worklet';
  appearToy(state.toy, field, now, rand);
}

/**
 * 1 フレーム進める。猫じゃらしが素早く飛び始めたとき・画面に入ってきて見えたときに 'move' を返す。
 * 体が全部見えなくなった（紐・しっぽは画面の外へ出きった、猫じゃらしは引っ込みきった）ら、done を返す。
 */
export function stepToyState(state: ToyAgentState, field: Field, now: number, dt: number, rand: Rand): StepResult {
  'worklet';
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
    appear(state, field, now, rand) {
      'worklet';
      appearToyState(state, field, now, rand);
    },
    step(state, field, now, dt, rand) {
      'worklet';
      return stepToyState(state, field, now, dt, rand);
    },
    startle(state, from, field, now) {
      'worklet';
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
    distanceTo(state, p) {
      'worklet';
      return distanceToToy(state.toy, p);
    },
    hitRadius(state) {
      'worklet';
      return toyHitRadius(state.toy);
    },
  };
}
