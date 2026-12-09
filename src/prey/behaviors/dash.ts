/**
 * 動きの部品「止まってから急に走り出す」（dash。FR3.2。BR5.1〜BR5.5・BR3.5・BR3.6）。
 * 状態：normal・stop（止まる。1〜3 秒）・dash（走り出す。倍率 2.5 から 1 秒で 1 に戻る）。
 * 止まっている間は、中の動きを進めず、中の時計も止める（中には「今の時刻 − pausedMs」を渡す。BR5.2）。
 * 包んだ描き方（kinds/define.ts の wrapRender）は、timeOffset を、今の時刻と触られた時刻の両方から引いて中の描き方に渡す。
 * 中の動きに求める働き：roaming（動き回っているか）・stopPoint（止まるのによい時か）。どちらも作りかえない。
 * すべて UI スレッドの worklet。毎コマ新しい物を作らない。
 */
import type { BehaviorWithExtras, CreateContext, Field, ModifiedState, MotionModifier, NoteSlots, Pointer, Rand, VisibleRect, Vec } from '../types';
import { fixDt, fixRand, isFiniteNumber, nowOk } from './safe';

export type DashPhase = 'normal' | 'stop' | 'dash';

export type DashState = {
  phase: DashPhase;
  /** 前のコマで、中の動きが動き回っていたか */
  wasRoaming: boolean;
  /** この時刻を過ぎたら止まってよい（BR5.1） */
  nextStopAt: number | null;
  /** stop・dash を始めた時刻（世界の時刻） */
  phaseStartedAt: number | null;
  stopUntil: number | null;
  /** これまでに止まっていた長さの合計（ミリ秒）。中の動きには、時刻からこれを引いて渡す（BR5.2） */
  pausedMs: number;
  notes: NoteSlots | null;
};

/** dash の数（種類ごとの値は BR6.3）。長さの組は [最小, 最大]（秒。実際の時刻）。 */
export type DashParams = {
  /** 止まるのによい時に、止まる見込み（0〜1） */
  prob: number;
  /** 動き回り始めてから、初めて止まってよくなるまで */
  firstWaitSec: readonly [number, number];
  /** 走り出しが終わってから、次に止まってよくなるまで */
  nextWaitSec: readonly [number, number];
  /** 止まる長さ（Q5 の A：1〜3 秒） */
  stopSec: readonly [number, number];
  /** 走り出した時の倍率（2.5） */
  dashFactor: number;
  /** 倍率が 1 に戻るまで（1 秒） */
  easeSec: number;
  /** note の code の土台（種類の並びの番号 × 8） */
  noteBase: number;
};

/** どの種類も同じ数（BR6.3：止まる 1〜3 秒・倍率 2.5・戻る 1 秒） */
export const DASH_COMMON = { stopSec: [1, 3] as const, dashFactor: 2.5, easeSec: 1 };

function pair(v: unknown, fallback: readonly [number, number]): readonly [number, number] {
  return Array.isArray(v) && v.length === 2 && isFiniteNumber(v[0]) && isFiniteNumber(v[1]) ? ([v[0], v[1]] as const) : fallback;
}

/** params（種類の定義が渡す数）を、読める形にする。作るとき（JS のスレッド）に 1 回だけ読む。 */
export function readDashParams(params: Record<string, unknown>): DashParams {
  const num = (v: unknown, d: number) => (isFiniteNumber(v) ? v : d);
  return {
    prob: num(params.prob, 1),
    firstWaitSec: pair(params.firstWaitSec, [2, 5]),
    nextWaitSec: pair(params.nextWaitSec, [4, 8]),
    stopSec: pair(params.stopSec, DASH_COMMON.stopSec),
    dashFactor: num(params.dashFactor, DASH_COMMON.dashFactor),
    easeSec: num(params.easeSec, DASH_COMMON.easeSec),
    noteBase: num(params.noteBase, 0),
  };
}

/** 数のまちがいを、まとめて返す（種類の定義を作るときに止める。NFR11.3・T-N10）。なければ空。 */
export function validateDashParams(params: Record<string, unknown>): string[] {
  const errors: string[] = [];
  const p = params;
  const inRange = (v: unknown, lo: number, hi: number) => isFiniteNumber(v) && v >= lo && v <= hi;
  if (!inRange(p.prob, 0, 1)) errors.push(`dash.prob（止まる見込み）は 0〜1 の数にしてください：${String(p.prob)}`);
  for (const key of ['firstWaitSec', 'nextWaitSec', 'stopSec'] as const) {
    const v = p[key] === undefined && key === 'stopSec' ? DASH_COMMON.stopSec : p[key];
    if (!(Array.isArray(v) && v.length === 2 && isFiniteNumber(v[0]) && isFiniteNumber(v[1]) && v[0] >= 0 && v[1] >= v[0])) {
      errors.push(`dash.${key}（長さの組）は 0 以上で、小さい順の 2 つの数にしてください：${JSON.stringify(v)}`);
    }
  }
  const factor = p.dashFactor === undefined ? DASH_COMMON.dashFactor : p.dashFactor;
  if (!(isFiniteNumber(factor) && factor >= 1)) errors.push(`dash.dashFactor（走り出しの倍率）は 1 以上の数にしてください：${String(factor)}`);
  const ease = p.easeSec === undefined ? DASH_COMMON.easeSec : p.easeSec;
  if (!(isFiniteNumber(ease) && ease > 0)) errors.push(`dash.easeSec（戻る長さ）は 0 より大きい数にしてください：${String(ease)}`);
  return errors;
}

/** 包んだ描き方が引く、時刻のずれ（ミリ秒）。pausedMs ＋（stop なら、今の時刻 − 止まり始めた時刻）。 */
function dashTimeOffset(own: unknown, now: number): number {
  'worklet';
  const o = own as DashState;
  const paused = isFiniteNumber(o.pausedMs) ? o.pausedMs : 0;
  if (o.phase === 'stop' && o.phaseStartedAt !== null && isFiniteNumber(now)) return paused + Math.max(0, now - o.phaseStartedAt);
  return paused;
}

function newDashState(notes: NoteSlots | null): DashState {
  'worklet';
  return { phase: 'normal', wasRoaming: false, nextStopAt: null, phaseStartedAt: null, stopUntil: null, pausedMs: 0, notes };
}

export const dashModifier: MotionModifier = {
  id: 'dash',
  requires: ['roaming', 'stopPoint'],
  timeOffset: dashTimeOffset,
  validate: validateDashParams,
  wrap(inner: BehaviorWithExtras, params: Record<string, unknown>): BehaviorWithExtras<ModifiedState> {
    const p = readDashParams(params);
    const roamingOf = inner.roaming as (state: unknown, bodySize: number | undefined, field: Field, now: number) => boolean;
    const stopPointOf = inner.stopPoint as (state: unknown, bodySize: number | undefined, field: Field, now: number) => boolean;
    // 中の去る動き（なくてもよい。BR3.4）
    const leaveOf = inner.leave as ((state: unknown, field: Field, now: number, rand: Rand, bodySize?: number) => string | null) | undefined;

    /** 止まっていた長さを合計に足して、止めを解く（BR5.4）。 */
    const endStop = (o: DashState, now: number): void => {
      'worklet';
      if (o.phase === 'stop' && o.phaseStartedAt !== null) o.pausedMs += Math.max(0, now - o.phaseStartedAt);
      o.phase = 'normal';
      o.phaseStartedAt = null;
      o.stopUntil = null;
    };

    const wrapped: BehaviorWithExtras<ModifiedState> = {
      create(ctx: CreateContext): ModifiedState {
        'worklet';
        return { modifierId: 'dash', inner: inner.create(ctx), own: newDashState(ctx.notes ?? null) };
      },

      appear(state: ModifiedState, field: Field, now: number, rand: Rand, bodySize?: number, visible?: VisibleRect) {
        'worklet';
        // 出るとき、部品の状態を初めに戻してから（pausedMs も 0）、中に「出る」を伝える（BR3.3）
        const o = state.own as DashState;
        o.phase = 'normal';
        o.wasRoaming = false;
        o.nextStopAt = null;
        o.phaseStartedAt = null;
        o.stopUntil = null;
        o.pausedMs = 0;
        inner.appear(state.inner, field, now, rand, bodySize, visible);
      },

      step(state: ModifiedState, field: Field, now: number, dt: number, rand: Rand, bodySize?: number, visible?: VisibleRect, timeScale?: number) {
        'worklet';
        const o = state.own as DashState;
        if (!nowOk(o.notes, p.noteBase, now)) return { cue: null, done: false };
        const seconds = fixDt(o.notes, p.noteBase, dt);
        // 1. 止まっている間は、中の動きを進めずに終わる（BR5.2）
        if (o.phase === 'stop') {
          if (o.stopUntil !== null && now < o.stopUntil) return { cue: null, done: false };
          // 2. 止まる長さが過ぎたら、止まっていた長さを合計に足して、走り出す（BR5.3）
          endStop(o, now);
          o.phase = 'dash';
          o.phaseStartedAt = now;
        }
        // 3. 走り出しの倍率（2.5 − 1.5 × 走り出してからの秒数。1 になったら normal に戻す）
        let factor = 1;
        if (o.phase === 'dash') {
          const since = o.phaseStartedAt === null ? 0 : (now - o.phaseStartedAt) / 1000;
          factor = p.dashFactor - (p.dashFactor - 1) * (since / p.easeSec);
          if (factor <= 1) {
            factor = 1;
            o.phase = 'normal';
            o.phaseStartedAt = null;
            o.nextStopAt = now + 1000 * (p.nextWaitSec[0] + (p.nextWaitSec[1] - p.nextWaitSec[0]) * fixRand(o.notes, p.noteBase, rand()));
          }
        }
        // 4. 中の動きを、時刻 ＝ 今の時刻 − pausedMs、進める時間 ＝ 世界の進める時間 × 倍率、で 1 コマ進める
        const inNow = now - o.pausedMs;
        const result = inner.step(state.inner, field, inNow, seconds * factor, rand, bodySize, visible, timeScale);
        // 5. 中の動きが動き回っているか。動き回り始めたら、次に止まる時刻 ＝ 今 ＋ 初めの待ち（BR5.1）。dash の途中で動き回らなくなったら、倍率を戻す（BR5.4）
        const roaming = roamingOf(state.inner, bodySize, field, inNow);
        if (!o.wasRoaming && roaming) {
          o.nextStopAt = now + 1000 * (p.firstWaitSec[0] + (p.firstWaitSec[1] - p.firstWaitSec[0]) * fixRand(o.notes, p.noteBase, rand()));
        }
        o.wasRoaming = roaming;
        if (o.phase === 'dash' && !roaming) {
          o.phase = 'normal';
          o.phaseStartedAt = null;
        }
        // 6. normal で、動き回っていて、止まるのによい時で、止まる時刻を過ぎていれば、見込みで stop にする（BR5.1）
        if (o.phase === 'normal' && roaming && o.nextStopAt !== null && now >= o.nextStopAt && stopPointOf(state.inner, bodySize, field, inNow)) {
          if (fixRand(o.notes, p.noteBase, rand()) < p.prob) {
            o.phase = 'stop';
            o.phaseStartedAt = now;
            o.stopUntil = now + 1000 * (p.stopSec[0] + (p.stopSec[1] - p.stopSec[0]) * fixRand(o.notes, p.noteBase, rand()));
          } else {
            o.nextStopAt = now + 1000 * (p.nextWaitSec[0] + (p.nextWaitSec[1] - p.nextWaitSec[0]) * fixRand(o.notes, p.noteBase, rand()));
          }
        }
        // 7. 中の動きが返した合図と出きったを、そのまま返す
        return result;
      },

      startle(state: ModifiedState, from: Vec, field: Field, now: number, rand: Rand, bodySize?: number) {
        'worklet';
        const o = state.own as DashState;
        // 止まる・走り出すの途中なら、すぐやめて、止めを解く。中へ「捕まえた」を、中の時計で伝える（BR5.4・BR3.5）
        if (isFiniteNumber(now)) endStop(o, now);
        else o.phase = 'normal';
        o.nextStopAt = null;
        return inner.startle(state.inner, from, field, now - o.pausedMs, rand, bodySize);
      },

      // U2（順番の去る動き。BR3.6）：止まっている間は、止まりをやめて（止まっていた長さは数え直す）、中の去る動きに任せる。
      // 走っている（dash）間は、走りを続けてよい（中が去る動きに入る。走りは、動きが終わるときに止まる）。次に止まる時刻は消す（去る途中で止まらない）
      leave(state: ModifiedState, field: Field, now: number, rand: Rand, bodySize?: number) {
        'worklet';
        const o = state.own as DashState;
        if (!nowOk(o.notes, p.noteBase, now)) return null;
        if (o.phase === 'stop') endStop(o, now);
        o.nextStopAt = null;
        return leaveOf === undefined ? null : leaveOf(state.inner, field, now - o.pausedMs, rand, bodySize);
      },

      isOnScreen(state: ModifiedState, field: Field) {
        'worklet';
        return inner.isOnScreen(state.inner, field);
      },
      isVisible(state: ModifiedState) {
        'worklet';
        return inner.isVisible(state.inner);
      },
      touchArea(state: ModifiedState, bodySize?: number) {
        'worklet';
        return inner.touchArea(state.inner, bodySize);
      },
      distanceTo(state: ModifiedState, point: Vec) {
        'worklet';
        return inner.distanceTo(state.inner, point);
      },
      hitRadius(state: ModifiedState, bodySize?: number) {
        'worklet';
        return inner.hitRadius(state.inner, bodySize);
      },
    };

    // 内側が持つときだけ、持つ（世界は「持つか」で分ける）。時刻を渡す操作は、同じ「今の時刻 − pausedMs」を渡す（BR5.2）
    if (inner.react) {
      const react = inner.react;
      wrapped.react = (state: ModifiedState, from: Vec, field: Field, now: number, rand: Rand, bodySize?: number) => {
        'worklet';
        return react(state.inner, from, field, now - (state.own as DashState).pausedMs, rand, bodySize);
      };
    }
    if (inner.watch) {
      const watch = inner.watch;
      wrapped.watch = (state: ModifiedState, pointer: Pointer | null, now: number) => {
        'worklet';
        watch(state.inner, pointer, now - (state.own as DashState).pausedMs);
      };
    }
    return wrapped;
  },
};
