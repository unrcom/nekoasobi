/**
 * はねるボールの動きの部品（FR1.1・FR1.2。BR1.1〜BR1.7・BR6.7）。
 * 状態：画面の外（offstage）・入る（enter）・はずむ（bounce）・出ていく（leave）・捕まえた（caught）・逃げる（flee）。
 * 重さで落ちて、床（画面の下の端）ではずむ。はずむたびに 0.8 倍で低くなり（高さは 0.64 倍）、低くなりすぎたら高くはずむ。
 * 進める時間は 1/120 秒以下に等しく分けて計算する（1 コマ 8 回まで。突き抜けない）。
 * すべて UI スレッドの worklet。毎コマ新しい物を作らない（返す StepResult は、U1 の動きの約束のまま）。
 */
import type { Behavior, CreateContext, Field, NoteSlots, PreyStillPose, Rand, TouchArea, Vec } from '../types';
import { fieldForAppear, fieldOk, fixDt, fixRand, fixScale, isFiniteNumber, nowOk, pointOk } from './safe';

/** note の code の土台（種類の並びの番号 5 × 8）。kinds/ball.ts の並びの番号と同じことを、テストで見る */
export const BALL_NOTE_BASE = 40;

export type BallPhase = 'offstage' | 'enter' | 'bounce' | 'leave' | 'caught' | 'flee';

export type BallState = {
  x: number;
  y: number;
  vx: number;
  /** 縦の速さ（下向きが正） */
  vy: number;
  phase: BallPhase;
  /** 出ていく時刻（出てから 10〜16 秒。実際の時刻） */
  leaveAt: number;
  /** 捕まえたで止まっている時刻まで（0.4 秒） */
  caughtUntil: number;
  /** このコマで床ではずんだか（音の合図と、止まるのによい時に使う） */
  flooredThisStep: boolean;
  /** 逃げる横の向き（触った点から玉の中心へ向かう左右の向き。同じなら今の向き） */
  fleeDir: 1 | -1;
  /** 体の大きさ（世界が呼ぶたびに受け取る。作ったときは基準の大きさ × 倍率） */
  size: number;
  /** 範囲の外の値の受け渡しの入れ物（N2）。止まった形・単体のテストでは null */
  notes: NoteSlots | null;
};

/** 数の決まり（rules.md の BR1.1〜BR1.7） */
const BALL = {
  radius: 28,
  hitRadius: 40,
  gravity: 1800,
  bounceKeep: 0.8,
  lowRatio: 0.15,
  reboundRatio: [0.55, 0.8] as const,
  speedRange: [220, 320] as const,
  enterY: [0.2, 0.45] as const,
  leaveSec: [10, 16] as const,
  catchMs: 400,
  fleeSpeed: 900,
  fleeRiseRatio: 0.3,
  caughtScale: 1.15,
  maxSubSteps: 8,
  subStepSec: 1 / 120,
};

/** 描き方が使う：捕まえたの間の、玉の大きさの倍率（BR1.6） */
export const BALL_CAUGHT_SCALE = BALL.caughtScale;
/** 描き方が使う：玉の半径（体の大きさ 1 のとき。BR1.7） */
export const BALL_RADIUS = BALL.radius;

function between(rand: Rand, notes: NoteSlots | null, min: number, max: number): number {
  'worklet';
  return min + (max - min) * fixRand(notes, BALL_NOTE_BASE, rand());
}

/** ボールの止まった形：玉の中心を世界の真ん中に置き、速さ 0（BR6.7）。部品の状態も notes も持たない。 */
export const ballStillPose: PreyStillPose<BallState> = ({ bodySize, field }) => {
  'worklet';
  const size = isFiniteNumber(bodySize) && bodySize > 0 ? bodySize : 1;
  const w = isFiniteNumber(field?.width) && field.width > 0 ? field.width : 1;
  const h = isFiniteNumber(field?.height) && field.height > 0 ? field.height : 1;
  return { x: w / 2, y: h / 2, vx: 0, vy: 0, phase: 'bounce', leaveAt: Number.POSITIVE_INFINITY, caughtUntil: 0, flooredThisStep: false, fleeDir: 1, size, notes: null };
};

function createBall(ctx: CreateContext): BallState {
  'worklet';
  const notes = ctx.notes ?? null;
  return {
    x: -1e6,
    y: -1e6,
    vx: 0,
    vy: 0,
    phase: 'offstage',
    leaveAt: 0,
    caughtUntil: 0,
    flooredThisStep: false,
    fleeDir: 1,
    size: fixScale(notes, BALL_NOTE_BASE, ctx.scale),
    notes,
  };
}

/** 玉が、画面の中にいくらか見えているか（音の合図と、画面の中か）。 */
function ballOnScreen(s: BallState, field: Field): boolean {
  'worklet';
  if (s.phase === 'offstage') return false;
  const r = BALL.radius * s.size;
  return s.x + r > 0 && s.x - r < field.width && s.y + r > 0 && s.y - r < field.height;
}

/** 床ではずんだ。はずむ高さが低くなりすぎたら、広さの高さの 0.55〜0.8 倍まで高くはずむ（BR1.2・BR1.3）。 */
function bounceOnFloor(s: BallState, field: Field, rand: Rand): void {
  'worklet';
  const r = BALL.radius * s.size;
  s.y = field.height - r;
  let up = Math.abs(s.vy) * BALL.bounceKeep;
  const height = (up * up) / (2 * BALL.gravity);
  if (height < field.height * BALL.lowRatio) {
    const h = between(rand, s.notes, field.height * BALL.reboundRatio[0], field.height * BALL.reboundRatio[1]);
    up = Math.sqrt(2 * BALL.gravity * h);
    const sign = s.vx < 0 ? -1 : 1;
    s.vx = sign * between(rand, s.notes, BALL.speedRange[0], BALL.speedRange[1]);
  }
  s.vy = -up;
  s.flooredThisStep = true;
}

export const ballBehavior: Behavior<BallState> & { roaming: (s: BallState) => boolean; stopPoint: (s: BallState) => boolean } = {
  create(ctx) {
    'worklet';
    return createBall(ctx);
  },

  appear(state, field, now, rand, bodySize) {
    'worklet';
    const notes = state.notes;
    const f = fieldForAppear(notes, BALL_NOTE_BASE, field);
    state.size = fixScale(notes, BALL_NOTE_BASE, bodySize === undefined ? state.size : bodySize);
    const r = BALL.radius * state.size;
    const fromLeft = fixRand(notes, BALL_NOTE_BASE, rand()) < 0.5;
    const t = isFiniteNumber(now) ? now : 0;
    state.x = fromLeft ? -r : f.width + r;
    state.y = f.height * between(rand, notes, BALL.enterY[0], BALL.enterY[1]);
    state.vx = (fromLeft ? 1 : -1) * between(rand, notes, BALL.speedRange[0], BALL.speedRange[1]);
    state.vy = 0;
    state.phase = 'enter';
    state.leaveAt = t + 1000 * between(rand, notes, BALL.leaveSec[0], BALL.leaveSec[1]);
    state.caughtUntil = 0;
    state.flooredThisStep = false;
  },

  step(state, field, now, dt, rand, bodySize) {
    'worklet';
    const notes = state.notes;
    if (!nowOk(notes, BALL_NOTE_BASE, now) || !fieldOk(notes, BALL_NOTE_BASE, field)) return { cue: null, done: false };
    state.size = fixScale(notes, BALL_NOTE_BASE, bodySize === undefined ? state.size : bodySize);
    state.flooredThisStep = false;
    if (state.phase === 'offstage') return { cue: null, done: false };

    const seconds = fixDt(notes, BALL_NOTE_BASE, dt);
    // 1. 捕まえたで止まっている間は、何も変えない。過ぎたら逃げる（BR1.6）
    if (state.phase === 'caught') {
      if (now < state.caughtUntil) return { cue: null, done: false };
      state.phase = 'flee';
      state.vx = state.fleeDir * BALL.fleeSpeed;
      state.vy = -Math.sqrt(2 * BALL.gravity * field.height * BALL.fleeRiseRatio);
    }

    // 3. 進める時間を、1/120 秒以下に等しく分ける（8 回まで。BR1.4）
    const r = BALL.radius * state.size;
    const n = Math.min(BALL.maxSubSteps, Math.max(1, Math.ceil(seconds / BALL.subStepSec)));
    const h = seconds / n;
    for (let i = 0; i < n; i += 1) {
      state.vy += BALL.gravity * h;
      state.y += state.vy * h;
      state.x += state.vx * h;
      if (state.y + r >= field.height) bounceOnFloor(state, field, rand);
      if (state.y - r < 0) {
        state.y = r;
        state.vy = Math.abs(state.vy);
      }
      if (state.phase === 'bounce') {
        if (state.x - r < 0) {
          state.x = r;
          state.vx = Math.abs(state.vx);
        } else if (state.x + r > field.width) {
          state.x = field.width - r;
          state.vx = -Math.abs(state.vx);
        }
      } else if (state.phase === 'enter' && state.x - r >= 0 && state.x + r <= field.width) {
        state.phase = 'bounce';
      }
    }
    // 大きな進める時間で 8 回に収めたとき、端の外に残らない（はね返る間は画面の中に戻す）
    if (state.phase === 'bounce') {
      if (state.x - r < 0) state.x = r;
      else if (state.x + r > field.width) state.x = field.width - r;
    }

    // 4. 出ていく時刻を過ぎたら leave（左右の端でははね返らなくなる。BR1.5）
    if (state.phase === 'bounce' && now >= state.leaveAt) state.phase = 'leave';

    // 5. 出ていく・逃げるで、玉が端の外に出きったら、出きった（BR1.5・BR1.6）
    let done = false;
    if ((state.phase === 'leave' || state.phase === 'flee') && (state.x + r < -10 || state.x - r > field.width + 10)) {
      state.phase = 'offstage';
      done = true;
    }

    // 6. 床ではずんで、玉が画面の中に見えていれば、音の合図（BR1.7）
    const cue = state.flooredThisStep && !done && ballOnScreen(state, field) ? 'bounce' : null;
    return { cue, done };
  },

  startle(state, from, _field, now, _rand, bodySize) {
    'worklet';
    const notes = state.notes;
    if (!nowOk(notes, BALL_NOTE_BASE, now)) return null;
    state.size = fixScale(notes, BALL_NOTE_BASE, bodySize === undefined ? state.size : bodySize);
    if (state.phase === 'offstage') return null;
    // 止まっている間にまた当たっても、延ばさない（U1 の BR-5.2）
    if (state.phase === 'caught' && now < state.caughtUntil) return null;
    state.phase = 'caught';
    state.caughtUntil = now + BALL.catchMs;
    // 逃げる向き：触った点から玉の中心へ向かう左右の向き。同じ（または点が使えない）なら今の向き（BR1.6）
    const dir: 1 | -1 = state.vx < 0 ? -1 : 1;
    if (pointOk(notes, BALL_NOTE_BASE, from) && state.x !== from.x) state.fleeDir = state.x > from.x ? 1 : -1;
    else state.fleeDir = dir;
    return null;
  },

  // U2（順番の去る動き。BR3.7）：入る・はずむ（enter・bounce）なら「出ていく」（leave）の局面にする（出ていく時刻が来たときと同じ。左右の端ではね返らなくなる）。
  // 捕まえた・逃げる・すでに出ていく・画面の外には何もしない。音の合図は返さない
  leave(state, _field, now, _rand, bodySize) {
    'worklet';
    const notes = state.notes;
    if (!nowOk(notes, BALL_NOTE_BASE, now)) return null;
    state.size = fixScale(notes, BALL_NOTE_BASE, bodySize === undefined ? state.size : bodySize);
    if (state.phase === 'enter' || state.phase === 'bounce') state.phase = 'leave';
    return null;
  },

  isOnScreen(state, field) {
    'worklet';
    return ballOnScreen(state, field);
  },

  isVisible(state) {
    'worklet';
    return state.phase !== 'offstage';
  },

  touchArea(state, bodySize): TouchArea {
    'worklet';
    if (state.phase === 'offstage') return { points: [], radius: 0 };
    if (bodySize !== undefined) state.size = fixScale(state.notes, BALL_NOTE_BASE, bodySize);
    const point: Vec = { x: state.x, y: state.y };
    return { points: [point], radius: BALL.hitRadius * state.size };
  },

  distanceTo(state, p) {
    'worklet';
    if (state.phase === 'offstage') return Number.POSITIVE_INFINITY;
    return Math.max(0, Math.hypot(state.x - p.x, state.y - p.y) - BALL.radius * state.size);
  },

  hitRadius(state, bodySize) {
    'worklet';
    if (bodySize !== undefined) state.size = fixScale(state.notes, BALL_NOTE_BASE, bodySize);
    return BALL.hitRadius * state.size;
  },

  // 走り出す部品が使う働き（6 章・BR5.5）：動き回っている ＝ bounce。止まるのによい時 ＝ bounce で、このコマで床ではずんだ
  roaming(state) {
    'worklet';
    return state.phase === 'bounce';
  },
  stopPoint(state) {
    'worklet';
    return state.phase === 'bounce' && state.flooredThisStep;
  },
};
