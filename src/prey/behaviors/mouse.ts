/**
 * ネズミの動きの部品（FR1.1・FR1.3）。動きは toyMotion.ts の関数をそのまま使う。
 * 状態：いない（active = false）・走る・止まる・出ていく・捕まって止まっている・逃げる（mouse.mode・caughtUntil）
 */
import type { Behavior, PreyStillPose } from '../types';
import {
  appearMouse,
  createMouse,
  isMouseOnScreen,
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

export const mouseBehavior: Behavior<MouseAgentState> = {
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
};
