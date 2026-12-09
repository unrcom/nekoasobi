/**
 * けだまの動きの部品（FR2.2〜FR2.4。BR2.2〜BR2.5・BR2.9・BR6.7）。
 * 状態：画面の外（offstage）・入る（enter）・動き回る（roam）・出ていく（leave）・捕まえた（caught）・逃げる（flee）・
 * 置かれている（posed。顔を出す部品が体を置いている間。元の動きは進まない）。
 * 向きを変えるときは、目玉（gaze）が先に新しい向きを見て、0.25 秒あとに体（heading）が向きを変え始める。
 * 尻尾は 16 点で、前の点から体の大きさ × 14 の所に置き直す（長さが変わらない）。画面の下の持ち手にはつながない。
 * すべて UI スレッドの worklet。毎コマ新しい物を作らない（尻尾の 16 点は作ったときのものを使い回す）。
 */
import type { Behavior, CreateContext, Field, NoteSlots, PreyStillPose, Rand, TouchArea, Vec, VisibleRect } from '../types';
import type { Edge } from './peekGeometry';
import { inwardX, inwardY } from './peekGeometry';
import { angleDiff, clampNumber, fieldForAppear, fieldOk, fixDt, fixRand, fixScale, isFiniteNumber, nowOk, pointOk } from './safe';

/** note の code の土台（種類の並びの番号 6 × 8） */
export const KEDAMA_NOTE_BASE = 48;

export type KedamaPhase = 'offstage' | 'enter' | 'roam' | 'leave' | 'caught' | 'flee' | 'posed';

export type KedamaState = {
  center: Vec;
  /** 体の向き（ラジアン） */
  heading: number;
  /** 目玉の見る向き */
  gaze: number;
  /** 行きたい向き */
  wantHeading: number;
  /** 見る向きが行きたい向きになった時刻（なければ null。BR2.2 の 0.25 秒を数える） */
  gazeSettledAt: number | null;
  target: Vec;
  /** 前のコマの行き先までの長さ（行き先を選ぶたびに null） */
  prevTargetDist: number | null;
  /** 今の行き先を選んでから、一度でも近づいたか */
  approached: boolean;
  /** 前のコマで、中心が「40 点 ＋ r」の内側の四角の中にあったか */
  insideInner: boolean;
  phase: KedamaPhase;
  /** 出ていく時刻（出てから 8〜14 秒。実際の時刻） */
  leaveAt: number;
  caughtUntil: number;
  /** 尻尾の 16 点。作ったときの物を使い回す */
  tail: Vec[];
  /** 前のコマで画面の中に見えていたか（move の合図） */
  wasOnScreen: boolean;
  /** 体の大きさ */
  size: number;
  notes: NoteSlots | null;
};

const KEDAMA = {
  radius: 40,
  speed: 240,
  fleeSpeed: 900,
  turnSlow: 0.4,
  turnSlowRad: Math.PI / 3,
  gazeRate: 20,
  bodyRate: 4,
  bodyWaitMs: 250,
  newDirRad: 0.52,
  settleRad: 0.1,
  tailPoints: 16,
  tailGap: 14,
  tailRoot: 0.95,
  innerMargin: 40,
  arriveDist: 24,
  leaveSec: [8, 14] as const,
  catchMs: 400,
  offEdge: 8,
  alongRange: [0.15, 0.85] as const,
  hitRadius: 36,
  ringPoints: 6,
  ringRadius: 0.5,
  peekDepthRatio: 1.3,
};

/** 描き方が使う：玉の半径（体の大きさ 1 のとき）と尻尾の点の数・間（BR2.1・BR2.3） */
export const KEDAMA_RADIUS = KEDAMA.radius;
export const KEDAMA_TAIL_POINTS = KEDAMA.tailPoints;
export const KEDAMA_TAIL_GAP = KEDAMA.tailGap;
export const KEDAMA_TAIL_ROOT = KEDAMA.tailRoot;

function rnd(rand: Rand, notes: NoteSlots | null): number {
  'worklet';
  return fixRand(notes, KEDAMA_NOTE_BASE, rand());
}

function between(rand: Rand, notes: NoteSlots | null, min: number, max: number): number {
  'worklet';
  return min + (max - min) * rnd(rand, notes);
}

/** 尻尾を置き直す：根もとを玉の後ろに置き、1 番から順に、前の点から体の大きさ × 14 の所に置く（BR2.3）。 */
function layTail(s: KedamaState): void {
  'worklet';
  const r = KEDAMA.radius * s.size;
  const gap = KEDAMA.tailGap * s.size;
  const hx = Math.cos(s.heading);
  const hy = Math.sin(s.heading);
  const tail = s.tail;
  tail[0].x = s.center.x - hx * KEDAMA.tailRoot * r;
  tail[0].y = s.center.y - hy * KEDAMA.tailRoot * r;
  for (let i = 1; i < tail.length; i += 1) {
    const prev = tail[i - 1];
    const p = tail[i];
    let ax = p.x - prev.x;
    let ay = p.y - prev.y;
    let d = Math.hypot(ax, ay);
    if (!(d > 1e-9)) {
      // 2 点が重なったときは、体の向きの反対へ置く
      ax = -hx;
      ay = -hy;
      d = 1;
    }
    p.x = prev.x + (ax / d) * gap;
    p.y = prev.y + (ay / d) * gap;
  }
}

/** 尻尾を、玉の後ろへまっすぐ並べる（作る・顔を出す形に置く・止まった形で使う）。 */
function straightTail(s: KedamaState, dirX: number, dirY: number): void {
  'worklet';
  const r = KEDAMA.radius * s.size;
  const gap = KEDAMA.tailGap * s.size;
  for (let i = 0; i < s.tail.length; i += 1) {
    const d = KEDAMA.tailRoot * r + i * gap;
    s.tail[i].x = s.center.x + dirX * d;
    s.tail[i].y = s.center.y + dirY * d;
  }
}

/** 行き先を、どの端からも「40 点 ＋ r」より内側の四角の中で選ぶ（四角が作れないほど細ければ、真ん中。NFR7.2）。 */
function pickTarget(s: KedamaState, field: Field, rand: Rand): void {
  'worklet';
  const lo = KEDAMA.innerMargin + KEDAMA.radius * s.size;
  const x0 = lo;
  const x1 = field.width - lo;
  const y0 = lo;
  const y1 = field.height - lo;
  s.target.x = x1 > x0 ? x0 + (x1 - x0) * rnd(rand, s.notes) : field.width / 2;
  s.target.y = y1 > y0 ? y0 + (y1 - y0) * rnd(rand, s.notes) : field.height / 2;
  s.prevTargetDist = null;
  s.approached = false;
}

/** 玉の中心が、内側の四角の中にあるか。 */
function insideInnerRect(s: KedamaState, field: Field): boolean {
  'worklet';
  const lo = KEDAMA.innerMargin + KEDAMA.radius * s.size;
  return s.center.x >= lo && s.center.x <= field.width - lo && s.center.y >= lo && s.center.y <= field.height - lo;
}

/** 玉が全部画面の中にあるか。 */
function ballFullyInside(s: KedamaState, field: Field): boolean {
  'worklet';
  const r = KEDAMA.radius * s.size;
  return s.center.x - r >= 0 && s.center.x + r <= field.width && s.center.y - r >= 0 && s.center.y + r <= field.height;
}

/** 体のどこか（玉か尻尾）が、画面の中に見えているか。 */
function kedamaOnScreen(s: KedamaState, field: Field): boolean {
  'worklet';
  if (s.phase === 'offstage' || s.phase === 'posed') return s.phase === 'posed';
  const r = KEDAMA.radius * s.size;
  if (s.center.x + r > 0 && s.center.x - r < field.width && s.center.y + r > 0 && s.center.y - r < field.height) return true;
  for (let i = 0; i < s.tail.length; i += 1) {
    const p = s.tail[i];
    if (p.x >= 0 && p.x <= field.width && p.y >= 0 && p.y <= field.height) return true;
  }
  return false;
}

/** 玉と尻尾のどの点も、端から 8 点より外に出たか（出きった）。 */
function kedamaGone(s: KedamaState, field: Field): boolean {
  'worklet';
  const r = KEDAMA.radius * s.size;
  const e = KEDAMA.offEdge;
  const ballOut = s.center.x + r < -e || s.center.x - r > field.width + e || s.center.y + r < -e || s.center.y - r > field.height + e;
  if (!ballOut) return false;
  for (let i = 0; i < s.tail.length; i += 1) {
    const p = s.tail[i];
    if (!(p.x < -e || p.x > field.width + e || p.y < -e || p.y > field.height + e)) return false;
  }
  return true;
}

/** いちばん近い端の外（玉と尻尾が全部出る所）を行き先にする。 */
function setLeaveTarget(s: KedamaState, field: Field): void {
  'worklet';
  const out = KEDAMA.radius * s.size + KEDAMA.tailGap * (KEDAMA.tailPoints - 1) * s.size + 60;
  const dl = s.center.x;
  const dr = field.width - s.center.x;
  const dtp = s.center.y;
  const db = field.height - s.center.y;
  const m = Math.min(dl, dr, dtp, db);
  if (m === dl) {
    s.target.x = -out;
    s.target.y = s.center.y;
  } else if (m === dr) {
    s.target.x = field.width + out;
    s.target.y = s.center.y;
  } else if (m === dtp) {
    s.target.x = s.center.x;
    s.target.y = -out;
  } else {
    s.target.x = s.center.x;
    s.target.y = field.height + out;
  }
  s.prevTargetDist = null;
  s.approached = false;
}

function makeTail(): Vec[] {
  'worklet';
  const tail: Vec[] = [];
  for (let i = 0; i < KEDAMA.tailPoints; i += 1) tail.push({ x: -1e6, y: -1e6 });
  return tail;
}

function createKedama(ctx: CreateContext): KedamaState {
  'worklet';
  const notes = ctx.notes ?? null;
  return {
    center: { x: -1e6, y: -1e6 },
    heading: 0,
    gaze: 0,
    wantHeading: 0,
    gazeSettledAt: null,
    target: { x: 0, y: 0 },
    prevTargetDist: null,
    approached: false,
    insideInner: false,
    phase: 'offstage',
    leaveAt: 0,
    caughtUntil: 0,
    tail: makeTail(),
    wasOnScreen: false,
    size: fixScale(notes, KEDAMA_NOTE_BASE, ctx.scale),
    notes,
  };
}

/** けだまの止まった形：玉の中心を世界の真ん中より少し上（高さの 0.4 倍）に置き、右を向き、尻尾を玉の下へまっすぐ垂らす（BR6.7）。 */
export const kedamaStillPose: PreyStillPose<KedamaState> = ({ bodySize, field }) => {
  'worklet';
  const size = isFiniteNumber(bodySize) && bodySize > 0 ? bodySize : 1;
  const w = isFiniteNumber(field?.width) && field.width > 0 ? field.width : 1;
  const h = isFiniteNumber(field?.height) && field.height > 0 ? field.height : 1;
  const r = KEDAMA.radius * size;
  const tailLength = KEDAMA.tailRoot * r + KEDAMA.tailGap * (KEDAMA.tailPoints - 1) * size;
  // 尻尾の先まで世界の中に入るよう、高さの 0.4 倍のままでは入らないときは上げる（それでも入らない細さなら、玉の上の縁に合わせる）
  const cy = Math.max(r, Math.min(h * 0.4, h - tailLength));
  const s: KedamaState = {
    center: { x: w / 2, y: cy },
    heading: 0,
    gaze: 0,
    wantHeading: 0,
    gazeSettledAt: 0,
    target: { x: w / 2, y: cy },
    prevTargetDist: null,
    approached: false,
    insideInner: false,
    phase: 'roam',
    leaveAt: Number.POSITIVE_INFINITY,
    caughtUntil: 0,
    tail: makeTail(),
    wasOnScreen: true,
    size,
    notes: null,
  };
  straightTail(s, 0, 1);
  return s;
};

/** 目玉を、行きたい向きへ 1 秒に 20 ラジアンまで回す。 */
function rotateGaze(s: KedamaState, dt: number): void {
  'worklet';
  const d = angleDiff(s.wantHeading, s.gaze);
  const limit = KEDAMA.gazeRate * dt;
  s.gaze += clampNumber(d, -limit, limit);
}

export const kedamaBehavior: Behavior<KedamaState> & {
  roaming: (s: KedamaState) => boolean;
  stopPoint: (s: KedamaState) => boolean;
  bodyAnchor: (s: KedamaState) => Vec;
  peekDepth: (s: KedamaState, bodySize?: number) => number;
  placePeek: (s: KedamaState, edge: Edge, along: number, depth: number, bodySize: number | undefined, vis: VisibleRect) => void;
  release: (
    s: KedamaState,
    edge: Edge,
    along: number,
    bodySize: number | undefined,
    vis: VisibleRect,
    field: Field,
    now: number,
    rand: Rand,
  ) => void;
} = {
  create(ctx) {
    'worklet';
    return createKedama(ctx);
  },

  appear(state, field, now, rand, bodySize) {
    'worklet';
    const notes = state.notes;
    const f = fieldForAppear(notes, KEDAMA_NOTE_BASE, field);
    state.size = fixScale(notes, KEDAMA_NOTE_BASE, bodySize === undefined ? state.size : bodySize);
    const t = isFiniteNumber(now) ? now : 0;
    const r = KEDAMA.radius * state.size;
    const out = r + KEDAMA.offEdge;
    const edge = Math.min(3, Math.floor(rnd(rand, notes) * 4)); // 0 上・1 右・2 下・3 左
    const along = between(rand, notes, KEDAMA.alongRange[0], KEDAMA.alongRange[1]);
    if (edge === 0) {
      state.center.x = along * f.width;
      state.center.y = -out;
    } else if (edge === 1) {
      state.center.x = f.width + out;
      state.center.y = along * f.height;
    } else if (edge === 2) {
      state.center.x = along * f.width;
      state.center.y = f.height + out;
    } else {
      state.center.x = -out;
      state.center.y = along * f.height;
    }
    pickTarget(state, f, rand);
    const dir = Math.atan2(state.target.y - state.center.y, state.target.x - state.center.x);
    state.heading = dir;
    state.gaze = dir;
    state.wantHeading = dir;
    state.gazeSettledAt = t - 1000; // 初めから向いている
    state.insideInner = false;
    state.phase = 'enter';
    state.leaveAt = t + 1000 * between(rand, notes, KEDAMA.leaveSec[0], KEDAMA.leaveSec[1]);
    state.caughtUntil = 0;
    state.wasOnScreen = false;
    straightTail(state, -Math.cos(dir), -Math.sin(dir));
  },

  step(state, field, now, dt, rand, bodySize) {
    'worklet';
    const notes = state.notes;
    if (!nowOk(notes, KEDAMA_NOTE_BASE, now) || !fieldOk(notes, KEDAMA_NOTE_BASE, field)) return { cue: null, done: false };
    state.size = fixScale(notes, KEDAMA_NOTE_BASE, bodySize === undefined ? state.size : bodySize);
    if (state.phase === 'offstage' || state.phase === 'posed') return { cue: null, done: false };
    const seconds = fixDt(notes, KEDAMA_NOTE_BASE, dt);

    // 1. 捕まえたで止まっている間は、位置を変えず、見る向きだけを逃げる向きへ回す。過ぎたら逃げる（BR2.5）
    if (state.phase === 'caught') {
      rotateGaze(state, seconds);
      if (now < state.caughtUntil) return { cue: null, done: false };
      state.phase = 'flee';
      state.heading = state.wantHeading;
    }

    // 2. 行き先へ、行きたい向きを向け直す（enter・roam・leave。毎コマ。BR2.2）
    if (state.phase === 'enter' || state.phase === 'roam' || state.phase === 'leave') {
      const desired = Math.atan2(state.target.y - state.center.y, state.target.x - state.center.x);
      if (Math.abs(angleDiff(desired, state.wantHeading)) > KEDAMA.newDirRad) {
        state.wantHeading = desired;
        state.gazeSettledAt = null; // 目玉からやり直す
      } else {
        state.wantHeading = desired; // 静かに直す（目玉が向いた時刻は消さない）
      }
      rotateGaze(state, seconds);
      if (state.gazeSettledAt === null && Math.abs(angleDiff(state.wantHeading, state.gaze)) <= KEDAMA.settleRad) state.gazeSettledAt = now;
      if (state.gazeSettledAt !== null && now - state.gazeSettledAt >= KEDAMA.bodyWaitMs) {
        const d = angleDiff(state.wantHeading, state.heading);
        const limit = KEDAMA.bodyRate * seconds;
        state.heading += clampNumber(d, -limit, limit);
      }
    }

    // 3. 進む（速さは 240 点。flee は 900 点。体の向きと行きたい向きの差が 60 度より大きい間は 0.4 倍）
    let speed = state.phase === 'flee' ? KEDAMA.fleeSpeed : KEDAMA.speed;
    if (Math.abs(angleDiff(state.wantHeading, state.heading)) > KEDAMA.turnSlowRad) speed *= KEDAMA.turnSlow;
    const moved = speed * seconds;
    state.center.x += Math.cos(state.heading) * moved;
    state.center.y += Math.sin(state.heading) * moved;
    // 4. 尻尾を置き直す（BR2.3）
    layTail(state);

    // 5. 状態を移す（BR2.4）
    let done = false;
    if (state.phase === 'enter') {
      if (ballFullyInside(state, field)) {
        state.phase = 'roam';
        state.insideInner = false;
        state.prevTargetDist = null;
        state.approached = false;
      }
    } else if (state.phase === 'roam') {
      if (now >= state.leaveAt) {
        state.phase = 'leave';
        setLeaveTarget(state, field);
      } else {
        const dist = Math.hypot(state.target.x - state.center.x, state.target.y - state.center.y);
        let arrived = dist <= Math.max(KEDAMA.arriveDist, moved);
        if (!arrived && state.prevTargetDist !== null) {
          if (dist < state.prevTargetDist) state.approached = true;
          else if (dist > state.prevTargetDist && state.approached) arrived = true;
        }
        if (arrived) {
          pickTarget(state, field, rand);
        } else {
          state.prevTargetDist = dist;
        }
        // 内側の四角から外へ出たコマに 1 回だけ、行き先を四角の中で選び直す（画面の外へ歩いて行かない）
        const inside = insideInnerRect(state, field);
        if (state.insideInner && !inside && !arrived) pickTarget(state, field, rand);
        state.insideInner = inside;
      }
    }
    if ((state.phase === 'leave' || state.phase === 'flee') && kedamaGone(state, field)) {
      state.phase = 'offstage';
      done = true;
    }

    // 6. 出たあと初めて画面の中に見えたコマで、合図 move（BR6.6）
    const onScreen = state.phase !== 'offstage' && kedamaOnScreen(state, field);
    const cue = onScreen && !state.wasOnScreen ? 'move' : null;
    state.wasOnScreen = onScreen;
    return { cue, done };
  },

  startle(state, from, _field, now, _rand, bodySize) {
    'worklet';
    const notes = state.notes;
    if (!nowOk(notes, KEDAMA_NOTE_BASE, now)) return null;
    state.size = fixScale(notes, KEDAMA_NOTE_BASE, bodySize === undefined ? state.size : bodySize);
    if (state.phase === 'offstage' || state.phase === 'posed') return null;
    // 止まっている間にまた当たっても、延ばさない（U1 の BR-5.2）
    if (state.phase === 'caught' && now < state.caughtUntil) return null;
    state.phase = 'caught';
    state.caughtUntil = now + KEDAMA.catchMs;
    // 逃げる向き ＝ 触った点から玉の中心へ向かう向き。同じ点（または点が使えない）なら、体の向きの反対（BR2.5）
    if (pointOk(notes, KEDAMA_NOTE_BASE, from) && (state.center.x !== from.x || state.center.y !== from.y)) {
      state.wantHeading = Math.atan2(state.center.y - from.y, state.center.x - from.x);
    } else {
      state.wantHeading = state.heading + Math.PI;
    }
    return null;
  },

  // U2（順番の去る動き。BR3.7）：入る・動き回る（enter・roam）なら「出ていく」（leave）の局面にして、出ていく行き先を決める（出ていく時刻が来たときと同じ）。
  // 捕まえた・逃げる・すでに出ていく・置かれている・画面の外には何もしない。音の合図は返さない
  leave(state, field, now, _rand, bodySize) {
    'worklet';
    const notes = state.notes;
    if (!nowOk(notes, KEDAMA_NOTE_BASE, now) || !fieldOk(notes, KEDAMA_NOTE_BASE, field)) return null;
    state.size = fixScale(notes, KEDAMA_NOTE_BASE, bodySize === undefined ? state.size : bodySize);
    if (state.phase === 'enter' || state.phase === 'roam') {
      state.phase = 'leave';
      setLeaveTarget(state, field);
    }
    return null;
  },

  isOnScreen(state, field) {
    'worklet';
    return kedamaOnScreen(state, field);
  },

  isVisible(state) {
    'worklet';
    return state.phase !== 'offstage';
  },

  touchArea(state, bodySize): TouchArea {
    'worklet';
    if (bodySize !== undefined) state.size = fixScale(state.notes, KEDAMA_NOTE_BASE, bodySize);
    if (state.phase === 'offstage' || state.phase === 'posed') return { points: [], radius: 0 };
    const r = KEDAMA.radius * state.size;
    const points: Vec[] = [{ x: state.center.x, y: state.center.y }];
    for (let k = 0; k < KEDAMA.ringPoints; k += 1) {
      const a = (k * Math.PI * 2) / KEDAMA.ringPoints;
      points.push({ x: state.center.x + Math.cos(a) * KEDAMA.ringRadius * r, y: state.center.y + Math.sin(a) * KEDAMA.ringRadius * r });
    }
    for (let i = 1; i < state.tail.length; i += 1) points.push({ x: state.tail[i].x, y: state.tail[i].y });
    return { points, radius: KEDAMA.hitRadius * state.size };
  },

  distanceTo(state, p) {
    'worklet';
    if (state.phase === 'offstage' || state.phase === 'posed') return Number.POSITIVE_INFINITY;
    let best = Math.max(0, Math.hypot(state.center.x - p.x, state.center.y - p.y) - KEDAMA.radius * state.size);
    for (let i = 1; i < state.tail.length; i += 1) best = Math.min(best, Math.hypot(state.tail[i].x - p.x, state.tail[i].y - p.y));
    return best;
  },

  hitRadius(state, bodySize) {
    'worklet';
    if (bodySize !== undefined) state.size = fixScale(state.notes, KEDAMA_NOTE_BASE, bodySize);
    return KEDAMA.hitRadius * state.size;
  },

  // ---- 部品が使う働き（6 章）
  roaming(state) {
    'worklet';
    return state.phase === 'roam';
  },
  stopPoint(state) {
    'worklet';
    return state.phase === 'roam';
  },
  bodyAnchor(state) {
    'worklet';
    return state.center;
  },
  peekDepth(state, bodySize) {
    'worklet';
    const size = bodySize === undefined ? state.size : fixScale(state.notes, KEDAMA_NOTE_BASE, bodySize);
    return KEDAMA.peekDepthRatio * KEDAMA.radius * size;
  },
  placePeek(state, edge, along, depth, bodySize, vis) {
    'worklet';
    if (bodySize !== undefined) state.size = fixScale(state.notes, KEDAMA_NOTE_BASE, bodySize);
    const r = KEDAMA.radius * state.size;
    const nx = inwardX(edge);
    const ny = inwardY(edge);
    const px = edge === 'left' ? vis.left : edge === 'right' ? vis.left + vis.width : vis.left + along * vis.width;
    const py = edge === 'top' ? vis.top : edge === 'bottom' ? vis.top + vis.height : vis.top + along * vis.height;
    // 玉の先（内向き）が、端から深さ depth の所。体と目玉は内向き、尻尾は外へまっすぐ
    state.center.x = px + nx * (depth - r);
    state.center.y = py + ny * (depth - r);
    const a = Math.atan2(ny, nx);
    state.heading = a;
    state.gaze = a;
    state.wantHeading = a;
    straightTail(state, -nx, -ny);
    state.phase = 'posed';
  },
  release(state, _edge, _along, bodySize, _vis, field, now, rand) {
    'worklet';
    if (bodySize !== undefined) state.size = fixScale(state.notes, KEDAMA_NOTE_BASE, bodySize);
    const notes = state.notes;
    const f = fieldForAppear(notes, KEDAMA_NOTE_BASE, field);
    const t = isFiniteNumber(now) ? now : 0;
    // 中の行き先へ入り（enter）、出ていく時刻を決め直す
    pickTarget(state, f, rand);
    state.phase = 'enter';
    state.gazeSettledAt = null;
    state.insideInner = false;
    state.leaveAt = t + 1000 * between(rand, notes, KEDAMA.leaveSec[0], KEDAMA.leaveSec[1]);
    state.wasOnScreen = true;
  },
};
