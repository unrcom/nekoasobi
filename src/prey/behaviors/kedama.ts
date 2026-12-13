/**
 * けだまの動きの部品。画面を「窓」に見立てる：窓の外から何回かのぞいて様子を伺い、安全を確かめてから、窓を通り過ぎる。
 * 流れ：のぞきに出る（rise）→ きょろきょろ（look）→ さっと引っ込む（sink）→ 隠れて待つ（hide）を 2〜3 回
 * → 少し深く出て左右を長めに見る → 通り過ぎる（pass。紐と同じ速さで一気に）。回ごとに、少し深く出る。
 * のぞいている間に触られたら、さっと引っ込み、長めに隠れてから、別の端でのぞき直す。
 * 通り過ぎる間に触られたら、捕まえた（caught。0.4 秒）→ 逃げる（flee）。
 * 端は、見えている広さ（拡大していなければ世界の広さと同じ）の 4 辺。
 * 深さ depth は、玉の先が端から内側に出ている長さ（負は外）。のぞいている間の尻尾は、外へまっすぐ。
 * 待つ長さは実際の時刻、動く速さは進める時間（dt。速さの倍率が効く）で数える。
 * 尻尾は 16 点で、前の点から体の大きさ × 14 の所に置き直す（長さが変わらない）。画面の下の持ち手にはつながない。
 * すべて UI スレッドの worklet。毎コマ新しい物を作らない（尻尾の 16 点と見えている広さは作ったときのものを使い回す）。
 */
import type { Behavior, CreateContext, Field, NoteSlots, PreyStillPose, Rand, TouchArea, Vec, VisibleRect } from '../types';
import type { Edge } from './peekGeometry';
import { edgePointX, edgePointY, inwardX, inwardY } from './peekGeometry';
import { angleDiff, clampNumber, fieldForAppear, fieldOk, fixDt, fixRand, fixScale, fixVisible, isFiniteNumber, nowOk, pointOk } from './safe';
import { MOTION } from './toyMotion';

/** note の code の土台（種類の並びの番号 6 × 8） */
export const KEDAMA_NOTE_BASE = 48;

export type KedamaPhase = 'offstage' | 'hide' | 'rise' | 'look' | 'sink' | 'pass' | 'caught' | 'flee';

/** 引っ込んだあとにすること：次ののぞき・驚いて別の端へ・そのまま去る */
export type KedamaRetreat = 'normal' | 'scared' | 'leave';

export type KedamaState = {
  center: Vec;
  /** 体の向き（ラジアン） */
  heading: number;
  /** 目玉の見る向き */
  gaze: number;
  /** 目玉が向かう向き */
  wantHeading: number;
  phase: KedamaPhase;
  /** のぞいている端と、端の上の位置（端の長さに対する割合） */
  edge: Edge;
  along: number;
  /** この前にのぞいた端の番号（次に出るときは、別の端を選ぶ。まだなければ -1） */
  lastEdge: number;
  /** 玉の先が端から内側に出ている長さ（負は外） */
  depth: number;
  /** rise・sink の、始めと終わりの深さ・進んだ秒数・かかる秒数 */
  fromDepth: number;
  toDepth: number;
  elapsed: number;
  moveSec: number;
  /** hide・look の終わる時刻 */
  until: number;
  lookStartedAt: number;
  /** この回ののぞく回数（2〜3）と、終わった回数。同じになった次が、安全を確かめる番 */
  peeks: number;
  peekCount: number;
  retreat: KedamaRetreat;
  /** 通り過ぎる先の、向かいの端の上の位置 */
  passAlong: number;
  caughtUntil: number;
  /** 見えている広さ。作ったときの物を使い回す */
  vis: VisibleRect;
  /** 尻尾の 16 点。作ったときの物を使い回す */
  tail: Vec[];
  /** この出ている間に、move の合図をもう返したか */
  cued: boolean;
  /** 体の大きさ */
  size: number;
  notes: NoteSlots | null;
};

const KEDAMA = {
  radius: 40,
  /** のぞきに出る・引っ込む・驚いて引っ込む長さ（秒） */
  riseSec: 0.6,
  sinkSec: 0.2,
  scaredSinkSec: 0.15,
  /** きょろきょろする長さ・安全を確かめる長さ・隠れる長さ・驚いて隠れる長さ（ミリ秒） */
  lookMs: [1000, 1500] as const,
  checkMs: 1000,
  hideMs: [500, 2000] as const,
  scaredHideMs: [2500, 4000] as const,
  peeks: [2, 3] as const,
  hiddenDepth: -20,
  /** 目が見える深さ（r の何倍か）。下の端は目が玉の上の側にあるので浅くてよい */
  eyeDepthBottom: 0.95,
  eyeDepth: 1.3,
  deeperStep: 0.2,
  checkDepth: 1.85,
  alongRange: [0.2, 0.8] as const,
  alongJitter: 0.06,
  /** きょろきょろで目玉を左右に振る角・振り替える間（ミリ秒） */
  glanceRad: 1.1,
  glanceMs: 350,
  checkGlanceMs: 450,
  /** 安全を確かめる終わりに、通り過ぎる先を見る時間（ミリ秒） */
  aimMs: 250,
  gazeRate: 14,
  /** 通り過ぎる速さ：紐の進む速さと同じ（toyMotion.ts の travelSpeedOf の紐の値） */
  passSpeed: MOTION.travelSpeed * MOTION.stringSpeedFactor,
  fleeSpeed: 900,
  catchMs: 400,
  tailPoints: 16,
  tailGap: 14,
  tailRoot: 0.95,
  offEdge: 8,
  hitRadius: 36,
  ringPoints: 6,
  ringRadius: 0.5,
  touchRatios: [0.15, 0.5, 0.9] as const,
};

/** 描き方が使う：玉の半径（体の大きさ 1 のとき）と尻尾の点の数・間（BR2.1・BR2.3） */
export const KEDAMA_RADIUS = KEDAMA.radius;
export const KEDAMA_TAIL_POINTS = KEDAMA.tailPoints;
export const KEDAMA_TAIL_GAP = KEDAMA.tailGap;
export const KEDAMA_TAIL_ROOT = KEDAMA.tailRoot;

/** 端の番号の並び：0 上・1 右・2 下・3 左（向かいの端は、番号 ＋ 2） */
function edgeOf(index: number): Edge {
  'worklet';
  const i = index % 4;
  return i === 0 ? 'top' : i === 1 ? 'right' : i === 2 ? 'bottom' : 'left';
}

function edgeIndex(edge: Edge): number {
  'worklet';
  return edge === 'top' ? 0 : edge === 'right' ? 1 : edge === 'bottom' ? 2 : 3;
}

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

/** 尻尾を、玉の後ろへまっすぐ並べる（のぞいている間・止まった形で使う）。 */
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

/** 見えている広さを、状態の物へ写す（見えている広さの指定がなければ、世界の広さ）。 */
function keepVisible(s: KedamaState, visible: VisibleRect | undefined, field: Field): void {
  'worklet';
  const v = fixVisible(s.notes, KEDAMA_NOTE_BASE, visible, field);
  s.vis.left = v.left;
  s.vis.top = v.top;
  s.vis.width = v.width;
  s.vis.height = v.height;
}

/** のぞいている形に置く：玉の先が端から depth の所。尻尾は外へまっすぐ。 */
function placeAtEdge(s: KedamaState): void {
  'worklet';
  const r = KEDAMA.radius * s.size;
  const nx = inwardX(s.edge);
  const ny = inwardY(s.edge);
  s.center.x = edgePointX(s.edge, s.along, s.vis) + nx * (s.depth - r);
  s.center.y = edgePointY(s.edge, s.along, s.vis) + ny * (s.depth - r);
  s.heading = Math.atan2(ny, nx);
  straightTail(s, -nx, -ny);
}

/** 次にのぞく端（番号）と、端の上の位置・この回ののぞく回数を決める。avoid の番号の端は選ばない（-1 なら 4 つから）。 */
function pickSpot(s: KedamaState, avoid: number, rand: Rand): void {
  'worklet';
  const index =
    avoid < 0 ? Math.min(3, Math.floor(rnd(rand, s.notes) * 4)) : (avoid + 1 + Math.min(2, Math.floor(rnd(rand, s.notes) * 3))) % 4;
  s.edge = edgeOf(index);
  s.lastEdge = index;
  s.along = between(rand, s.notes, KEDAMA.alongRange[0], KEDAMA.alongRange[1]);
  s.peeks = Math.min(KEDAMA.peeks[1], KEDAMA.peeks[0] + Math.floor((KEDAMA.peeks[1] - KEDAMA.peeks[0] + 1) * rnd(rand, s.notes)));
  s.peekCount = 0;
}

/** のぞきに出始める。回ごとに少し深く、安全を確かめる番は、体がほとんど出る所まで。 */
function startRise(s: KedamaState): void {
  'worklet';
  const r = KEDAMA.radius * s.size;
  const eye = s.edge === 'bottom' ? KEDAMA.eyeDepthBottom : KEDAMA.eyeDepth;
  s.phase = 'rise';
  s.retreat = 'normal';
  s.fromDepth = s.depth;
  s.toDepth = (s.peekCount >= s.peeks ? KEDAMA.checkDepth : eye + KEDAMA.deeperStep * s.peekCount) * r;
  s.elapsed = 0;
  s.moveSec = KEDAMA.riseSec;
  s.gaze = Math.atan2(inwardY(s.edge), inwardX(s.edge));
  s.wantHeading = s.gaze;
}

/** 引っ込み始める。 */
function startSink(s: KedamaState, retreat: KedamaRetreat, seconds: number): void {
  'worklet';
  s.phase = 'sink';
  s.retreat = retreat;
  s.fromDepth = s.depth;
  s.toDepth = KEDAMA.hiddenDepth;
  s.elapsed = 0;
  s.moveSec = seconds;
}

/** 通り過ぎ始める：向かいの端の外へ向かう。 */
function startPass(s: KedamaState): void {
  'worklet';
  const r = KEDAMA.radius * s.size;
  const goal = edgeOf(edgeIndex(s.edge) + 2);
  const tx = edgePointX(goal, s.passAlong, s.vis) - inwardX(goal) * r;
  const ty = edgePointY(goal, s.passAlong, s.vis) - inwardY(goal) * r;
  s.phase = 'pass';
  s.heading = Math.atan2(ty - s.center.y, tx - s.center.x);
  s.gaze = s.heading;
  s.wantHeading = s.heading;
}

/** のぞいている間（出る・見ている・引っ込む）か。 */
function peeking(s: KedamaState): boolean {
  'worklet';
  return s.phase === 'rise' || s.phase === 'look' || s.phase === 'sink';
}

/** 体のどこか（玉か尻尾）が、画面の中に見えているか。のぞいている間は、玉の先が端の内側にあるか。 */
function kedamaOnScreen(s: KedamaState, field: Field): boolean {
  'worklet';
  if (s.phase === 'offstage' || s.phase === 'hide') return false;
  if (peeking(s)) return s.depth > 0;
  const r = KEDAMA.radius * s.size;
  if (s.center.x + r > 0 && s.center.x - r < field.width && s.center.y + r > 0 && s.center.y - r < field.height) return true;
  for (let i = 0; i < s.tail.length; i += 1) {
    const p = s.tail[i];
    if (p.x >= 0 && p.x <= field.width && p.y >= 0 && p.y <= field.height) return true;
  }
  return false;
}

/** 玉と尻尾のどの点も、見えている広さの端から 8 点より外に出たか（出きった）。 */
function kedamaGone(s: KedamaState): boolean {
  'worklet';
  const r = KEDAMA.radius * s.size;
  const e = KEDAMA.offEdge;
  const left = s.vis.left - e;
  const top = s.vis.top - e;
  const right = s.vis.left + s.vis.width + e;
  const bottom = s.vis.top + s.vis.height + e;
  const ballOut = s.center.x + r < left || s.center.x - r > right || s.center.y + r < top || s.center.y - r > bottom;
  if (!ballOut) return false;
  for (let i = 0; i < s.tail.length; i += 1) {
    const p = s.tail[i];
    if (!(p.x < left || p.x > right || p.y < top || p.y > bottom)) return false;
  }
  return true;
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
    phase: 'offstage',
    edge: 'bottom',
    along: 0.5,
    lastEdge: -1,
    depth: KEDAMA.hiddenDepth,
    fromDepth: KEDAMA.hiddenDepth,
    toDepth: KEDAMA.hiddenDepth,
    elapsed: 0,
    moveSec: KEDAMA.riseSec,
    until: 0,
    lookStartedAt: 0,
    peeks: KEDAMA.peeks[0],
    peekCount: 0,
    retreat: 'normal',
    passAlong: 0.5,
    caughtUntil: 0,
    vis: { left: 0, top: 0, width: 1, height: 1 },
    tail: makeTail(),
    cued: false,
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
  const s = createKedama({ field: { width: w, height: h }, isTablet: true, scale: size, now: 0, rand: () => 0, notes: null });
  s.center.x = w / 2;
  s.center.y = cy;
  s.phase = 'pass';
  s.cued = true;
  s.vis.width = w;
  s.vis.height = h;
  straightTail(s, 0, 1);
  return s;
};

/** 目玉を、向かう向きへ 1 秒に 14 ラジアンまで回す。 */
function rotateGaze(s: KedamaState, dt: number): void {
  'worklet';
  const d = angleDiff(s.wantHeading, s.gaze);
  const limit = KEDAMA.gazeRate * dt;
  s.gaze += clampNumber(d, -limit, limit);
}

/**
 * 見ている間の目玉の向き。きょろきょろは「正面 → 左右を交互」。
 * 安全を確かめる番は、左・右とゆっくり見て、終わりに通り過ぎる先を見る。
 */
function lookAround(s: KedamaState, now: number): void {
  'worklet';
  const inward = Math.atan2(inwardY(s.edge), inwardX(s.edge));
  const since = Math.max(0, now - s.lookStartedAt);
  if (s.peekCount < s.peeks) {
    const k = Math.floor(since / KEDAMA.glanceMs);
    s.wantHeading = k === 0 ? inward : inward + (k % 2 === 1 ? -KEDAMA.glanceRad : KEDAMA.glanceRad);
    return;
  }
  if (now >= s.until - KEDAMA.aimMs) {
    const goal = edgeOf(edgeIndex(s.edge) + 2);
    s.wantHeading = Math.atan2(
      edgePointY(goal, s.passAlong, s.vis) - s.center.y,
      edgePointX(goal, s.passAlong, s.vis) - s.center.x,
    );
    return;
  }
  s.wantHeading = inward + (Math.floor(since / KEDAMA.checkGlanceMs) % 2 === 0 ? -KEDAMA.glanceRad : KEDAMA.glanceRad);
}

export const kedamaBehavior: Behavior<KedamaState> = {
  create(ctx) {
    'worklet';
    return createKedama(ctx);
  },

  appear(state, field, now, rand, bodySize, visible) {
    'worklet';
    const notes = state.notes;
    const f = fieldForAppear(notes, KEDAMA_NOTE_BASE, field);
    state.size = fixScale(notes, KEDAMA_NOTE_BASE, bodySize === undefined ? state.size : bodySize);
    keepVisible(state, visible, f);
    // 前にのぞいた端とは、別の端から
    pickSpot(state, state.lastEdge, rand);
    state.depth = KEDAMA.hiddenDepth;
    state.until = isFiniteNumber(now) ? now : 0;
    state.caughtUntil = 0;
    state.cued = false;
    startRise(state);
    placeAtEdge(state);
  },

  step(state, field, now, dt, rand, bodySize, visible) {
    'worklet';
    const notes = state.notes;
    if (!nowOk(notes, KEDAMA_NOTE_BASE, now) || !fieldOk(notes, KEDAMA_NOTE_BASE, field)) return { cue: null, done: false };
    state.size = fixScale(notes, KEDAMA_NOTE_BASE, bodySize === undefined ? state.size : bodySize);
    if (state.phase === 'offstage') return { cue: null, done: false };
    const seconds = fixDt(notes, KEDAMA_NOTE_BASE, dt);
    keepVisible(state, visible, field);
    let done = false;

    if (state.phase === 'hide') {
      // 隠れている：待つ長さがたったら、同じ端の近くから、またのぞく。去るように言われていれば、出きる
      if (state.retreat === 'leave') {
        state.phase = 'offstage';
        done = true;
      } else if (now >= state.until) {
        startRise(state);
      }
      placeAtEdge(state);
    } else if (state.phase === 'rise') {
      // そっと出る（終わりほどゆっくり）
      state.elapsed += seconds;
      const p = Math.min(1, state.elapsed / state.moveSec);
      state.depth = state.fromDepth + (state.toDepth - state.fromDepth) * (1 - (1 - p) * (1 - p));
      if (p >= 1) {
        state.phase = 'look';
        state.lookStartedAt = now;
        if (state.peekCount >= state.peeks) {
          state.passAlong = between(rand, notes, KEDAMA.alongRange[0], KEDAMA.alongRange[1]);
          state.until = now + KEDAMA.checkMs;
        } else {
          state.until = now + between(rand, notes, KEDAMA.lookMs[0], KEDAMA.lookMs[1]);
        }
      }
      placeAtEdge(state);
    } else if (state.phase === 'look') {
      placeAtEdge(state);
      if (now >= state.until) {
        if (state.peekCount >= state.peeks) startPass(state);
        else startSink(state, 'normal', KEDAMA.sinkSec);
      } else {
        lookAround(state, now);
        rotateGaze(state, seconds);
      }
    } else if (state.phase === 'sink') {
      // さっと引っ込む（終わりほど速い）
      state.elapsed += seconds;
      const p = Math.min(1, state.elapsed / state.moveSec);
      state.depth = state.fromDepth + (state.toDepth - state.fromDepth) * p * p;
      if (p >= 1) {
        if (state.retreat === 'leave') {
          state.phase = 'offstage';
          done = true;
        } else if (state.retreat === 'scared') {
          // 驚いた：別の端を選び、長めに隠れてから、のぞき直す
          pickSpot(state, edgeIndex(state.edge), rand);
          state.phase = 'hide';
          state.until = now + between(rand, notes, KEDAMA.scaredHideMs[0], KEDAMA.scaredHideMs[1]);
        } else {
          state.peekCount += 1;
          const jitter = between(rand, notes, -KEDAMA.alongJitter, KEDAMA.alongJitter);
          state.along = clampNumber(state.along + jitter, KEDAMA.alongRange[0], KEDAMA.alongRange[1]);
          state.phase = 'hide';
          state.until = now + between(rand, notes, KEDAMA.hideMs[0], KEDAMA.hideMs[1]);
        }
      }
      placeAtEdge(state);
    } else if (state.phase === 'caught') {
      // 捕まえたで止まっている間は、位置を変えず、見る向きだけを逃げる向きへ回す。過ぎたら逃げる（BR2.5）
      rotateGaze(state, seconds);
      if (now >= state.caughtUntil) {
        state.phase = 'flee';
        state.heading = state.wantHeading;
      }
    }

    if (state.phase === 'pass' || state.phase === 'flee') {
      const speed = state.phase === 'pass' ? KEDAMA.passSpeed : KEDAMA.fleeSpeed;
      state.center.x += Math.cos(state.heading) * speed * seconds;
      state.center.y += Math.sin(state.heading) * speed * seconds;
      layTail(state);
      if (kedamaGone(state)) {
        state.phase = 'offstage';
        done = true;
      }
    }

    // 出たあと初めて画面の中に見えたコマで、合図 move（BR6.6）。この出ている間に 1 回だけ
    const cue = !state.cued && kedamaOnScreen(state, field) ? 'move' : null;
    if (cue !== null) state.cued = true;
    return { cue, done };
  },

  startle(state, from, _field, now, _rand, bodySize) {
    'worklet';
    const notes = state.notes;
    if (!nowOk(notes, KEDAMA_NOTE_BASE, now)) return null;
    state.size = fixScale(notes, KEDAMA_NOTE_BASE, bodySize === undefined ? state.size : bodySize);
    if (state.phase === 'offstage' || state.phase === 'hide') return null;
    if (peeking(state)) {
      // のぞいている：さっと引っ込む。去る途中なら、去るまま。驚いて引っ込んでいる途中は、延ばさない
      if (state.phase === 'sink' && state.retreat === 'scared') return null;
      const retreat = state.retreat === 'leave' ? 'leave' : 'scared';
      startSink(state, retreat, KEDAMA.scaredSinkSec);
      return null;
    }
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

  // U2（順番の去る動き。BR3.7）：のぞいていれば引っ込んで去る。隠れていれば次のコマで去る。
  // 通り過ぎる・捕まえた・逃げる・画面の外には何もしない（そのまま出ていく）。音の合図は返さない
  leave(state, field, now, _rand, bodySize) {
    'worklet';
    const notes = state.notes;
    if (!nowOk(notes, KEDAMA_NOTE_BASE, now) || !fieldOk(notes, KEDAMA_NOTE_BASE, field)) return null;
    state.size = fixScale(notes, KEDAMA_NOTE_BASE, bodySize === undefined ? state.size : bodySize);
    if (state.phase === 'rise' || state.phase === 'look') startSink(state, 'leave', KEDAMA.sinkSec);
    else if (state.phase === 'sink' || state.phase === 'hide') state.retreat = 'leave';
    return null;
  },

  isOnScreen(state, field) {
    'worklet';
    return kedamaOnScreen(state, field);
  },

  isVisible(state) {
    'worklet';
    return state.phase !== 'offstage' && state.phase !== 'hide';
  },

  touchArea(state, bodySize): TouchArea {
    'worklet';
    if (bodySize !== undefined) state.size = fixScale(state.notes, KEDAMA_NOTE_BASE, bodySize);
    if (state.phase === 'offstage' || state.phase === 'hide') return { points: [], radius: 0 };
    const r = KEDAMA.radius * state.size;
    if (peeking(state)) {
      // のぞいている：端から内側へ出ている分の線の上の 3 点
      if (state.depth <= 0) return { points: [], radius: 0 };
      const nx = inwardX(state.edge);
      const ny = inwardY(state.edge);
      const px = edgePointX(state.edge, state.along, state.vis);
      const py = edgePointY(state.edge, state.along, state.vis);
      const shown: Vec[] = [];
      for (let i = 0; i < KEDAMA.touchRatios.length; i += 1) {
        shown.push({ x: px + nx * state.depth * KEDAMA.touchRatios[i], y: py + ny * state.depth * KEDAMA.touchRatios[i] });
      }
      return { points: shown, radius: Math.min(KEDAMA.hitRadius * state.size, state.depth) };
    }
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
    if (state.phase === 'offstage' || state.phase === 'hide') return Number.POSITIVE_INFINITY;
    if (peeking(state)) {
      if (state.depth <= 0) return Number.POSITIVE_INFINITY;
      const tx = edgePointX(state.edge, state.along, state.vis) + inwardX(state.edge) * state.depth;
      const ty = edgePointY(state.edge, state.along, state.vis) + inwardY(state.edge) * state.depth;
      return Math.hypot(tx - p.x, ty - p.y);
    }
    let best = Math.max(0, Math.hypot(state.center.x - p.x, state.center.y - p.y) - KEDAMA.radius * state.size);
    for (let i = 1; i < state.tail.length; i += 1) best = Math.min(best, Math.hypot(state.tail[i].x - p.x, state.tail[i].y - p.y));
    return best;
  },

  hitRadius(state, bodySize) {
    'worklet';
    if (bodySize !== undefined) state.size = fixScale(state.notes, KEDAMA_NOTE_BASE, bodySize);
    if (peeking(state)) return Math.min(KEDAMA.hitRadius * state.size, Math.max(state.depth, 0));
    return KEDAMA.hitRadius * state.size;
  },
};
