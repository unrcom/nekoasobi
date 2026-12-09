/**
 * 動きの部品「隠れてときどき顔を出す」（peek。FR3.1。BR4.1〜BR4.9・BR3.5・BR3.6）。
 * 元の動きが画面から出きったとき、6 割の見込みで、出きったを知らせずに、出ていった端で隠れ始める（1 回出ている間に 1 回まで）。
 * 状態：off（元の動きのまま）・hidden（隠れている。1〜2.5 秒）・slideIn（顔を出す途中）・peeking（とどまる。0.8〜2 秒）・
 * slideOut（引っ込む途中）・caught（捕まえた。0.4 秒）・fleeOut（素早く引っ込む）・exited（出きったを知らせたあと）。
 * 物陰は、見えている広さ（拡大の間は拡大後の画面）の端（BR4.9）。体の先だけを端の内側に出し、残りは端の外に置く（描かれない）。
 * 中の動きに求める働き：bodyAnchor・peekDepth・placePeek・release（6 章）。roaming・stopPoint は作りかえる（off なら中の答え、顔を出している間は「いいえ」）。
 * すべて UI スレッドの worklet。毎コマ新しい物を作らない（今触れる所の点だけ、触ったときに作る）。
 */
import type { BehaviorWithExtras, CreateContext, Field, ModifiedState, MotionModifier, NoteSlots, Pointer, Rand, TouchArea, Vec, VisibleRect } from '../types';
import { alongOf, edgePointX, edgePointY, inwardX, inwardY, outermostEdge, type Edge } from './peekGeometry';
import { fieldOk, fixDt, fixRand, fixScale, fixVisible, isFiniteNumber, nowOk } from './safe';

export type PeekPhase = 'off' | 'hidden' | 'slideIn' | 'peeking' | 'slideOut' | 'caught' | 'fleeOut' | 'exited';

export type PeekState = {
  phase: PeekPhase;
  /** この出ている間に、もう隠れて顔を出したか（BR4.2） */
  used: boolean;
  /** 元の動きを進める前に残した、体の先の位置 */
  anchorX: number;
  anchorY: number;
  /** 隠れる端と、端の上の位置（端の長さに対する割合） */
  edge: Edge;
  along: number;
  /** 体の先が端から内側に出ている長さ（負は外） */
  depth: number;
  /** hidden・peeking・caught の終わる時刻（世界の時刻） */
  phaseUntil: number;
  /** peeking を始めた時刻（深さのゆれに使う） */
  peekStartedAt: number;
  /** 残りの顔を出す回数（1〜3） */
  peeksLeft: number;
  /** 最後に進めたときの広さと見えている広さ（今触れる所の判断に使う。BR4.6） */
  lastField: Field | null;
  lastVisible: VisibleRect | null;
  /** 体の大きさ（今触れる所の半径に使う） */
  size: number;
  /**
   * U2：順番の時間切れで「去らせる」と頼まれた印（BR3.5）。印のあとは、元の動きが出きっても隠れず、隠れている間は次のコマで出きり、
   * 顔を出している途中は引っ込んで出きる。「出てくる」は起きない。出るとき（appear）に外す
   */
  leaving: boolean;
  notes: NoteSlots | null;
};

/** peek の数（種類の定義が渡す）。長さの組は [最小, 最大]（秒。実際の時刻）。 */
export type PeekParams = {
  /** 元の動きが出きったとき、隠れ始める見込み（0.6） */
  hideProb: number;
  hideSec: readonly [number, number];
  staySec: readonly [number, number];
  /** 顔を出す回数 [最小, 最大] */
  peeks: readonly [number, number];
  /** とどまったあと、出てくる見込み（0.35） */
  comeOutProb: number;
  /** 左右の端だけで隠れるか（ネズミ。BR4.2） */
  lrOnly: boolean;
  /** note の code の土台（種類の並びの番号 × 8） */
  noteBase: number;
};

/** どの種類も同じ数（BR6.3）と、動きの数（BR4.x） */
export const PEEK_COMMON = {
  hideProb: 0.6,
  hideSec: [1, 2.5] as const,
  staySec: [0.8, 2] as const,
  peeks: [1, 3] as const,
  comeOutProb: 0.35,
};

const PEEK = {
  hiddenDepth: -20,
  slideSpeed: 300,
  fleeSpeed: 900,
  wobble: 6,
  wobbleHz: 1.5,
  alongJitter: 0.15,
  catchMs: 400,
  touchRatios: [0.15, 0.5, 0.9] as const,
  hitRadius: 36,
};

function pair(v: unknown, fallback: readonly [number, number]): readonly [number, number] {
  return Array.isArray(v) && v.length === 2 && isFiniteNumber(v[0]) && isFiniteNumber(v[1]) ? ([v[0], v[1]] as const) : fallback;
}

/** params（種類の定義が渡す数）を、読める形にする。作るとき（JS のスレッド）に 1 回だけ読む。 */
export function readPeekParams(params: Record<string, unknown>): PeekParams {
  const num = (v: unknown, d: number) => (isFiniteNumber(v) ? v : d);
  return {
    hideProb: num(params.hideProb, PEEK_COMMON.hideProb),
    hideSec: pair(params.hideSec, PEEK_COMMON.hideSec),
    staySec: pair(params.staySec, PEEK_COMMON.staySec),
    peeks: pair(params.peeks, PEEK_COMMON.peeks),
    comeOutProb: num(params.comeOutProb, PEEK_COMMON.comeOutProb),
    lrOnly: params.lrOnly === true,
    noteBase: num(params.noteBase, 0),
  };
}

/** 数のまちがいを、まとめて返す（種類の定義を作るときに止める。NFR11.3・T-N10）。なければ空。 */
export function validatePeekParams(params: Record<string, unknown>): string[] {
  const errors: string[] = [];
  const inRange = (v: unknown, lo: number, hi: number) => isFiniteNumber(v) && v >= lo && v <= hi;
  const prob = (key: string, v: unknown, fallback: number) => {
    const x = v === undefined ? fallback : v;
    if (!inRange(x, 0, 1)) errors.push(`peek.${key}（見込み）は 0〜1 の数にしてください：${String(x)}`);
  };
  prob('hideProb', params.hideProb, PEEK_COMMON.hideProb);
  prob('comeOutProb', params.comeOutProb, PEEK_COMMON.comeOutProb);
  for (const [key, fallback] of [
    ['hideSec', PEEK_COMMON.hideSec],
    ['staySec', PEEK_COMMON.staySec],
    ['peeks', PEEK_COMMON.peeks],
  ] as const) {
    const v = params[key] === undefined ? fallback : params[key];
    if (!(Array.isArray(v) && v.length === 2 && isFiniteNumber(v[0]) && isFiniteNumber(v[1]) && v[0] >= 0 && v[1] >= v[0])) {
      errors.push(`peek.${key}（長さ・回数の組）は 0 以上で、小さい順の 2 つの数にしてください：${JSON.stringify(v)}`);
    }
  }
  return errors;
}

function newPeekState(notes: NoteSlots | null): PeekState {
  'worklet';
  return {
    phase: 'off',
    used: false,
    anchorX: 0,
    anchorY: 0,
    edge: 'left',
    along: 0.5,
    depth: 0,
    phaseUntil: 0,
    peekStartedAt: 0,
    peeksLeft: 0,
    lastField: null,
    lastVisible: null,
    size: 1,
    leaving: false,
    notes,
  };
}

export const peekModifier: MotionModifier = {
  id: 'peek',
  requires: ['bodyAnchor', 'peekDepth', 'placePeek', 'release'],
  validate: validatePeekParams,
  wrap(inner: BehaviorWithExtras, params: Record<string, unknown>): BehaviorWithExtras<ModifiedState> {
    const p = readPeekParams(params);
    const anchorOf = inner.bodyAnchor as (state: unknown, bodySize?: number) => Vec;
    const depthOf = inner.peekDepth as (state: unknown, bodySize?: number) => number;
    const placeOf = inner.placePeek as (state: unknown, edge: Edge, along: number, depth: number, bodySize: number | undefined, vis: VisibleRect) => void;
    const releaseOf = inner.release as (
      state: unknown,
      edge: Edge,
      along: number,
      bodySize: number | undefined,
      vis: VisibleRect,
      field: Field,
      now: number,
      rand: Rand,
    ) => void;
    const roamingOf = inner.roaming as ((state: unknown, bodySize: number | undefined, field: Field, now: number) => boolean) | undefined;
    const stopPointOf = inner.stopPoint as ((state: unknown, bodySize: number | undefined, field: Field, now: number) => boolean) | undefined;
    // 中の去る動き（なくてもよい。BR3.4）。元の動き（off）のときだけ呼ぶ
    const leaveOf = inner.leave as ((state: unknown, field: Field, now: number, rand: Rand, bodySize?: number) => string | null) | undefined;

    const rnd = (o: PeekState, rand: Rand): number => {
      'worklet';
      return fixRand(o.notes, p.noteBase, rand());
    };
    const place = (state: ModifiedState, o: PeekState, bodySize: number | undefined, vis: VisibleRect): void => {
      'worklet';
      placeOf(state.inner, o.edge, o.along, o.depth, bodySize, vis);
    };
    /** 顔を出している間（slideIn・peeking・slideOut・caught・fleeOut）か。 */
    const showing = (o: PeekState): boolean => {
      'worklet';
      return o.phase === 'slideIn' || o.phase === 'peeking' || o.phase === 'slideOut' || o.phase === 'caught' || o.phase === 'fleeOut';
    };
    const startHide = (o: PeekState, now: number, rand: Rand): void => {
      'worklet';
      o.phase = 'hidden';
      o.depth = PEEK.hiddenDepth;
      o.phaseUntil = now + 1000 * (p.hideSec[0] + (p.hideSec[1] - p.hideSec[0]) * rnd(o, rand));
    };

    const wrapped: BehaviorWithExtras<ModifiedState> = {
      create(ctx: CreateContext): ModifiedState {
        'worklet';
        return { modifierId: 'peek', inner: inner.create(ctx), own: newPeekState(ctx.notes ?? null) };
      },

      appear(state: ModifiedState, field: Field, now: number, rand: Rand, bodySize?: number, visible?: VisibleRect) {
        'worklet';
        const o = state.own as PeekState;
        o.phase = 'off';
        o.used = false;
        o.depth = 0;
        o.peeksLeft = 0;
        o.leaving = false;
        inner.appear(state.inner, field, now, rand, bodySize, visible);
      },

      step(state: ModifiedState, field: Field, now: number, dt: number, rand: Rand, bodySize?: number, visible?: VisibleRect, timeScale?: number) {
        'worklet';
        const o = state.own as PeekState;
        if (!nowOk(o.notes, p.noteBase, now) || !fieldOk(o.notes, p.noteBase, field)) return { cue: null, done: false };
        // 1. 広さと見えている広さを残す（BR4.6・BR4.9）
        const vis = fixVisible(o.notes, p.noteBase, visible, field);
        o.lastField = field;
        o.lastVisible = vis;
        o.size = fixScale(o.notes, p.noteBase, bodySize === undefined ? o.size : bodySize);
        const seconds = fixDt(o.notes, p.noteBase, dt);

        if (o.phase === 'off') {
          // off：体の先の位置を残してから、元の動きを 1 コマ進める。出きったを返したら、BR4.2 で決める
          const a = anchorOf(state.inner, bodySize);
          o.anchorX = a.x;
          o.anchorY = a.y;
          const r = inner.step(state.inner, field, now, seconds, rand, bodySize, vis, timeScale);
          // 去らせる印のあとは、出きっても隠れない（乱数も使わない。BR3.5）
          if (r.done && !o.leaving && !o.used && rnd(o, rand) < p.hideProb) {
            o.used = true;
            o.edge = outermostEdge(o.anchorX, o.anchorY, vis, p.lrOnly);
            o.along = alongOf(o.edge, o.anchorX, o.anchorY, vis);
            o.peeksLeft = Math.min(p.peeks[1], p.peeks[0] + Math.floor((p.peeks[1] - p.peeks[0] + 1) * rnd(o, rand)));
            startHide(o, now, rand);
            place(state, o, bodySize, vis);
            return { cue: null, done: false };
          }
          return r;
        }

        const target = depthOf(state.inner, bodySize);
        if (o.phase === 'hidden') {
          // 去らせる印のあとは、隠れている間は、次のコマで出きる（BR3.5）。体は端の外に置いたまま
          if (o.leaving) {
            o.depth = PEEK.hiddenDepth;
            place(state, o, bodySize, vis);
            o.phase = 'exited';
            return { cue: null, done: true };
          }
          // 体を、今の見えている広さの端の外に置き直す。隠れる長さがたったら、顔を出す位置を少しずらして slideIn
          o.depth = PEEK.hiddenDepth;
          if (now >= o.phaseUntil) {
            const jitter = (rnd(o, rand) * 2 - 1) * PEEK.alongJitter;
            o.along = Math.min(0.9, Math.max(0.1, o.along + jitter));
            o.phase = 'slideIn';
          }
          place(state, o, bodySize, vis);
        } else if (o.phase === 'slideIn') {
          o.depth += PEEK.slideSpeed * seconds;
          if (o.depth >= target) {
            o.depth = target;
            o.phase = 'peeking';
            o.peekStartedAt = now;
            o.phaseUntil = now + 1000 * (p.staySec[0] + (p.staySec[1] - p.staySec[0]) * rnd(o, rand));
          }
          place(state, o, bodySize, vis);
        } else if (o.phase === 'peeking') {
          // 深さを ±6 点、1 秒に 1.5 往復でゆらす（顔を出す深さ ＋ 6 を超えない）
          const wobble = PEEK.wobble * Math.sin(((now - o.peekStartedAt) / 1000) * Math.PI * 2 * PEEK.wobbleHz);
          o.depth = Math.min(target + PEEK.wobble, target + wobble);
          place(state, o, bodySize, vis);
          if (now >= o.phaseUntil) {
            o.peeksLeft -= 1;
            if (rnd(o, rand) < p.comeOutProb) {
              // 出てくる：元の動きに、顔を出した端と位置から中へ動き出させて、off に戻す（この出ている間は、もう隠れない）
              releaseOf(state.inner, o.edge, o.along, bodySize, vis, field, now, rand);
              o.phase = 'off';
              o.depth = 0;
            } else {
              o.phase = 'slideOut';
            }
          }
        } else if (o.phase === 'slideOut') {
          o.depth -= PEEK.slideSpeed * seconds;
          if (o.depth <= PEEK.hiddenDepth) {
            o.depth = PEEK.hiddenDepth;
            place(state, o, bodySize, vis);
            if (o.peeksLeft > 0) {
              startHide(o, now, rand);
            } else {
              o.phase = 'exited';
              return { cue: null, done: true };
            }
          } else {
            place(state, o, bodySize, vis);
          }
        } else if (o.phase === 'caught') {
          if (now >= o.phaseUntil) o.phase = 'fleeOut';
        } else if (o.phase === 'fleeOut') {
          o.depth -= PEEK.fleeSpeed * seconds;
          if (o.depth <= PEEK.hiddenDepth) {
            o.depth = PEEK.hiddenDepth;
            place(state, o, bodySize, vis);
            o.phase = 'exited';
            return { cue: null, done: true };
          }
          place(state, o, bodySize, vis);
        }
        // off と exited のほかは、元の動きを進めないので、合図は返さない（顔を出す間は音を出さない）
        return { cue: null, done: false };
      },

      startle(state: ModifiedState, from: Vec, field: Field, now: number, rand: Rand, bodySize?: number) {
        'worklet';
        const o = state.own as PeekState;
        if (o.phase === 'off') return inner.startle(state.inner, from, field, now, rand, bodySize);
        if (!nowOk(o.notes, p.noteBase, now)) return null;
        // 顔を出している間は、0.4 秒止まって、素早く引っ込む（止まっている間にまた当たっても延ばさない。BR4.7）
        if (o.phase === 'slideIn' || o.phase === 'peeking' || o.phase === 'slideOut' || o.phase === 'fleeOut') {
          o.phase = 'caught';
          o.phaseUntil = now + PEEK.catchMs;
        }
        return null;
      },

      // U2（順番の去る動き。BR3.5）：局面ごとに、時間切れのあとは顔を出さずに去る。音の合図は、元の動き（off）のときだけ、中の答えを返す
      leave(state: ModifiedState, field: Field, now: number, rand: Rand, bodySize?: number) {
        'worklet';
        const o = state.own as PeekState;
        if (o.phase === 'off') {
          // 元の動き：印を付けて、中の去る動き（BR3.7）に任せる。元の動きが出きったとき、隠れない（step）
          o.leaving = true;
          return leaveOf === undefined ? null : leaveOf(state.inner, field, now, rand, bodySize);
        }
        if (o.phase === 'hidden') {
          // 隠れている：印だけ付ける。次のコマで出きる（step）
          o.leaving = true;
        } else if (o.phase === 'slideIn' || o.phase === 'peeking') {
          // 顔を出し始め・とどまっている：引っ込んで（slideOut）、残りの回数を 0 にして、出きる。「出てくる」は起きない
          o.leaving = true;
          o.peeksLeft = 0;
          o.phase = 'slideOut';
        } else if (o.phase === 'slideOut') {
          // 引っ込んでいる途中：残りの回数を 0 にして、出きる
          o.leaving = true;
          o.peeksLeft = 0;
        }
        // 捕まえた・素早く引っ込む（caught・fleeOut）・出きった（exited）は、何もしない（今のとおり、そのあと出きる）
        return null;
      },

      isOnScreen(state: ModifiedState, field: Field) {
        'worklet';
        const o = state.own as PeekState;
        if (o.phase === 'off') return inner.isOnScreen(state.inner, field);
        return showing(o) && o.depth > 0;
      },

      isVisible(state: ModifiedState) {
        'worklet';
        const o = state.own as PeekState;
        if (o.phase === 'off') return inner.isVisible(state.inner);
        return showing(o);
      },

      touchArea(state: ModifiedState, bodySize?: number): TouchArea {
        'worklet';
        const o = state.own as PeekState;
        if (o.phase === 'off') return inner.touchArea(state.inner, bodySize);
        const vis = o.lastVisible;
        if (!showing(o) || o.depth <= 0 || vis === null) return { points: [], radius: 0 };
        if (bodySize !== undefined) o.size = fixScale(o.notes, p.noteBase, bodySize);
        // 端の上の顔を出す位置から内側へ向かう線の上の 3 点（深さの 0.15・0.5・0.9 倍の所）
        const nx = inwardX(o.edge);
        const ny = inwardY(o.edge);
        const px = edgePointX(o.edge, o.along, vis);
        const py = edgePointY(o.edge, o.along, vis);
        const points: Vec[] = [];
        for (let i = 0; i < PEEK.touchRatios.length; i += 1) {
          points.push({ x: px + nx * o.depth * PEEK.touchRatios[i], y: py + ny * o.depth * PEEK.touchRatios[i] });
        }
        return { points, radius: Math.min(PEEK.hitRadius * o.size, o.depth) };
      },

      distanceTo(state: ModifiedState, point: Vec) {
        'worklet';
        const o = state.own as PeekState;
        if (o.phase === 'off') return inner.distanceTo(state.inner, point);
        const vis = o.lastVisible;
        if (!showing(o) || o.depth <= 0 || vis === null) return Number.POSITIVE_INFINITY;
        const tx = edgePointX(o.edge, o.along, vis) + inwardX(o.edge) * o.depth;
        const ty = edgePointY(o.edge, o.along, vis) + inwardY(o.edge) * o.depth;
        return Math.hypot(tx - point.x, ty - point.y);
      },

      hitRadius(state: ModifiedState, bodySize?: number) {
        'worklet';
        const o = state.own as PeekState;
        if (o.phase === 'off') return inner.hitRadius(state.inner, bodySize);
        if (bodySize !== undefined) o.size = fixScale(o.notes, p.noteBase, bodySize);
        return Math.min(PEEK.hitRadius * o.size, Math.max(o.depth, 0));
      },

      // 走り出す部品が使う働き（作りかえる）：off なら中の答え。顔を出している間は「いいえ」（BR3.7）
      roaming(state: ModifiedState, bodySize: number | undefined, field: Field, now: number) {
        'worklet';
        const o = state.own as PeekState;
        return o.phase === 'off' && roamingOf !== undefined ? roamingOf(state.inner, bodySize, field, now) : false;
      },
      stopPoint(state: ModifiedState, bodySize: number | undefined, field: Field, now: number) {
        'worklet';
        const o = state.own as PeekState;
        return o.phase === 'off' && stopPointOf !== undefined ? stopPointOf(state.inner, bodySize, field, now) : false;
      },
    };

    // 内側が持つときだけ、持つ。顔を出している間は中に伝えない（見えていない・出ていないので）
    if (inner.react) {
      const react = inner.react;
      wrapped.react = (state: ModifiedState, from: Vec, field: Field, now: number, rand: Rand, bodySize?: number) => {
        'worklet';
        return (state.own as PeekState).phase === 'off' ? react(state.inner, from, field, now, rand, bodySize) : null;
      };
    }
    if (inner.watch) {
      const watch = inner.watch;
      wrapped.watch = (state: ModifiedState, pointer: Pointer | null, now: number) => {
        'worklet';
        watch(state.inner, pointer, now);
      };
    }
    return wrapped;
  },
};
