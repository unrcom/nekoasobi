/**
 * ネズミの動きの部品（FR1.1・FR1.3）。動きは toyMotion.ts の関数をそのまま使う。
 * 状態：いない（active = false）・走る・止まる・出ていく・捕まって止まっている・逃げる（mouse.mode・caughtUntil）
 */
import type { BehaviorWithExtras, Field, PreyStillPose, Rand, Vec, VisibleRect } from '../types';
import type { Edge } from './peekGeometry';
import { edgePointX, edgePointY, inwardX, inwardY } from './peekGeometry';
import {
  appearMouse,
  createMouse,
  isMouseOnScreen,
  leaveMouse,
  MOTION,
  startleMouse,
  stepMouse,
  type Mouse,
} from './toyMotion';

/** ネズミの当たる範囲（大きさ1のとき） */
export const MOUSE_HIT_RADIUS = 48;

export type MouseAgentState = {
  mouse: Mouse;
  /** 足が地面についた回数（足の1往復の半分ごと。走った道のりで数える） */
  lastStepCount: number;
};

/** ネズミの止まった形：世界の真ん中に立ち、右を向く。足は止まった形（走った道のりが 0）。 */
export const mouseStillPose: PreyStillPose<MouseAgentState> = ({ bodySize, field }) => {
  'worklet';
  const mouse = createMouse(0, () => 0.5, bodySize);
  Object.assign(mouse, { active: true, x: field.width / 2, y: field.height / 2, dir: 1, angle: 0, vx: 0, vy: 0, mode: 'stop', modeUntil: Number.POSITIVE_INFINITY, hasBeenInside: true });
  return { mouse, lastStepCount: 0 };
};

/** 顔を出す深さ（頭と耳まで。22 × 体の大きさ。BR4.4）と、玉の中心から頭の先までの長さ（30 × 体の大きさ） */
export const MOUSE_PEEK_DEPTH = 22;
const MOUSE_HEAD_REACH = 30;

export const mouseBehavior: BehaviorWithExtras<MouseAgentState> = {
  create(ctx) {
    'worklet';
    return { mouse: createMouse(ctx.now, ctx.rand, ctx.scale), lastStepCount: 0 };
  },
  appear(state, field, now, rand, bodySize) {
    'worklet';
    if (bodySize !== undefined) state.mouse.size = bodySize;
    appearMouse(state.mouse, field, now, rand);
  },
  step(state, field, now, dt, rand, bodySize) {
    'worklet';
    const m = state.mouse;
    if (bodySize !== undefined) m.size = bodySize; // 体の大きさ（BR3.1）。速さには掛けない（BR3.3）
    stepMouse(m, field, now, dt, rand);
    // ネズミの足が地面につくたびに足音を鳴らす
    const stepCount = Math.floor(m.stride / ((MOTION.mouseStepLength * m.size) / 2));
    const stepped = stepCount !== state.lastStepCount && isMouseOnScreen(m, field);
    state.lastStepCount = stepCount;
    // 左右の端から出きったら（active が false になったら）、出きった
    return { cue: stepped ? 'step' : null, done: !m.active };
  },
  startle(state, _from, _field, now, rand, bodySize) {
    'worklet';
    if (bodySize !== undefined) state.mouse.size = bodySize;
    startleMouse(state.mouse, now, rand);
    return null;
  },
  // U2（順番の去る動き。BR3.7）：走る・止まるの最中なら「出ていく」の様子にする（出ていく時刻が来たときと同じ）。音の合図は返さない
  leave(state, field, _now, rand, bodySize) {
    'worklet';
    if (bodySize !== undefined) state.mouse.size = bodySize;
    leaveMouse(state.mouse, field, rand);
    return null;
  },
  isOnScreen(state, field) {
    'worklet';
    return isMouseOnScreen(state.mouse, field);
  },
  isVisible(state) {
    'worklet';
    return state.mouse.active;
  },
  touchArea(state, bodySize) {
    'worklet';
    const m = state.mouse;
    if (bodySize !== undefined) m.size = bodySize;
    if (!m.active) return { points: [], radius: 0 };
    return { points: [{ x: m.x, y: m.y }], radius: MOUSE_HIT_RADIUS * m.size };
  },
  distanceTo(state, p) {
    'worklet';
    const m = state.mouse;
    if (!m.active) return Number.POSITIVE_INFINITY;
    return Math.hypot(m.x - p.x, m.y - p.y);
  },
  hitRadius(state, bodySize) {
    'worklet';
    if (bodySize !== undefined) state.mouse.size = bodySize;
    return MOUSE_HIT_RADIUS * state.mouse.size;
  },

  // ---- 部品が使う働き（6 章。BR3.7・BR5.5）
  /** 動き回っている ＝ 走る・止まるの最中 */
  roaming(state: MouseAgentState): boolean {
    'worklet';
    const m = state.mouse;
    return m.active && (m.mode === 'run' || m.mode === 'stop');
  },
  /** 止まるのによい時 ＝ 画面の中に入ったあとで、自分の「走る」の最中 */
  stopPoint(state: MouseAgentState): boolean {
    'worklet';
    const m = state.mouse;
    return m.active && m.mode === 'run' && m.hasBeenInside;
  },
  /** 体の先の位置（ネズミの中心。x・y を持つ物をそのまま返す。新しい物を作らない） */
  bodyAnchor(state: MouseAgentState): Vec {
    'worklet';
    return state.mouse;
  },
  peekDepth(state: MouseAgentState, bodySize?: number): number {
    'worklet';
    if (bodySize !== undefined) state.mouse.size = bodySize;
    return MOUSE_PEEK_DEPTH * state.mouse.size;
  },
  /** 端に直角に内向きに置き、頭の先を端から深さだけ内にする。足は止める（走った道のりは変えない）。 */
  placePeek(state: MouseAgentState, edge: Edge, along: number, depth: number, bodySize: number | undefined, vis: VisibleRect): void {
    'worklet';
    const m = state.mouse;
    if (bodySize !== undefined) m.size = bodySize;
    const nx = inwardX(edge);
    const ny = inwardY(edge);
    const reach = MOUSE_HEAD_REACH * m.size;
    m.x = edgePointX(edge, along, vis) + nx * (depth - reach);
    m.y = edgePointY(edge, along, vis) + ny * (depth - reach);
    m.angle = Math.atan2(ny, nx);
    if (nx !== 0) m.dir = nx > 0 ? 1 : -1;
    m.vx = 0;
    m.vy = 0;
    m.mode = 'stop';
    m.modeUntil = Number.POSITIVE_INFINITY;
    m.caughtUntil = 0;
    m.active = true;
    m.hasBeenInside = true;
  },
  /** そこから中へ走り出す。出ていく時刻を決め直す（BR4.5）。 */
  release(state: MouseAgentState, edge: Edge, _along: number, bodySize: number | undefined, _vis: VisibleRect, _field: Field, now: number, rand: Rand): void {
    'worklet';
    const m = state.mouse;
    if (bodySize !== undefined) m.size = bodySize;
    const angle = Math.atan2(inwardY(edge), inwardX(edge)) + (rand() - 0.5) * 0.8;
    m.mode = 'run';
    m.modeUntil = now + MOTION.mouseRunMs[0] + (MOTION.mouseRunMs[1] - MOTION.mouseRunMs[0]) * rand();
    m.leaveAt = now + MOTION.mouseRoamMs[0] + (MOTION.mouseRoamMs[1] - MOTION.mouseRoamMs[0]) * rand();
    m.vx = Math.cos(angle) * MOTION.mouseRunSpeed;
    m.vy = Math.sin(angle) * MOTION.mouseRunSpeed;
    m.angle = angle;
    if (m.vx !== 0) m.dir = m.vx > 0 ? 1 : -1;
    m.hasBeenInside = false;
    m.caughtUntil = 0;
    m.active = true;
  },
};
