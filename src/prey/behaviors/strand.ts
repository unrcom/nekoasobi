/**
 * 紐・しっぽの動きの部品（FR1.1・FR1.3）。動きは toyMotion.ts の関数をそのまま使う（値と動きを変えない）。
 * 状態：隠れている（travel.visible = false）・横切っている・捕まって止まっている（caughtUntil）・逃げている（startledUntil）
 */
import type { BehaviorWithExtras, CreateContext, Field, PreyStillPose, Rand, StepResult, TouchArea, Vec, VisibleRect } from '../types';
import type { Edge } from './peekGeometry';
import { edgePointX, edgePointY, inwardX, inwardY } from './peekGeometry';
import {
  appearToy,
  createToys,
  distanceToToy,
  // worklet にした部品のメソッドと同じ名前にならないよう、別の名前で使う
  hitRadius as toyHitRadius,
  isToyOnScreen,
  isToyVisible,
  leaveTraveler,
  poseTeaserStill,
  releaseTraveler,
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

/** 端の名前 → toyMotion.ts の端の番号（0 上・1 右・2 下・3 左） */
function edgeIndex(edge: Edge): number {
  'worklet';
  return edge === 'top' ? 0 : edge === 'right' ? 1 : edge === 'bottom' ? 2 : 3;
}

/** しっぽの顔を出す深さ（先から 45 × 体の大きさ。BR4.4） */
export const TAIL_PEEK_DEPTH = 45;

/**
 * 「顔を出す部品」が使う働き（6 章。しっぽ）：頭（0 番の点）を端から深さだけ内に、ほかの点を端の外へまっすぐに置く。
 * 見えているか（travel.visible）は、顔を出す部品が決めるので、ここでは変えない。
 */
function placeTailPeek(state: ToyAgentState, edge: Edge, along: number, depth: number, bodySize: number | undefined, vis: VisibleRect): void {
  'worklet';
  syncToySize(state, bodySize);
  const nx = inwardX(edge);
  const ny = inwardY(edge);
  const px = edgePointX(edge, along, vis);
  const py = edgePointY(edge, along, vis);
  const toy = state.toy;
  const gap = toy.segLen;
  for (let i = 0; i < toy.points.length; i += 1) {
    toy.points[i].x = px + nx * depth - nx * gap * i;
    toy.points[i].y = py + ny * depth - ny * gap * i;
  }
}

export function strandBehavior(kind: 'string' | 'tail'): BehaviorWithExtras<ToyAgentState> {
  const base: BehaviorWithExtras<ToyAgentState> = {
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
    // U2（順番の去る動き。BR3.7）：触られたときの「跳ねて素早く逃げる」と同じ。向きは世界の真ん中から離れる向き。「捕まえた」の止まりは付けない。音の合図は返さない
    leave(state, field, now, rand, bodySize) {
      'worklet';
      syncToySize(state, bodySize);
      leaveTraveler(state.toy, field, now, rand);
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
  if (kind === 'string') {
    // 走り出す部品が使う働き（BR5.5）：頭が画面の中にあり、一度入ったあとで、捕まえた・逃げるの最中でない。止まるのによい時も同じ
    const roaming = (state: ToyAgentState, _bodySize: number | undefined, field: Field, now?: number): boolean => {
      'worklet';
      const t = state.toy.travel;
      if (!t || !t.visible || !t.hasBeenInside) return false;
      const head = state.toy.points[0];
      if (head.x < 0 || head.x > field.width || head.y < 0 || head.y > field.height) return false;
      if (now !== undefined && (now < state.toy.caughtUntil || now < state.toy.startledUntil)) return false;
      return true;
    };
    base.roaming = roaming;
    base.stopPoint = roaming;
  } else {
    // 顔を出す部品が使う働き（6 章。しっぽ）
    base.bodyAnchor = (state: ToyAgentState): Vec => {
      'worklet';
      return state.toy.points[0];
    };
    base.peekDepth = (state: ToyAgentState, bodySize?: number): number => {
      'worklet';
      syncToySize(state, bodySize);
      return TAIL_PEEK_DEPTH * state.toy.sizeScale * state.toy.baseScale;
    };
    base.placePeek = placeTailPeek;
    base.release = (state: ToyAgentState, edge: Edge, _along: number, bodySize: number | undefined, _vis: VisibleRect, field: Field, now: number, rand: Rand): void => {
      'worklet';
      syncToySize(state, bodySize);
      releaseTraveler(state.toy, edgeIndex(edge), field, now, rand);
    };
  }
  return base;
}
