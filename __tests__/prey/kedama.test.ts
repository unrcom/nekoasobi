import { KEDAMA_NOTE_BASE, kedamaBehavior, kedamaStillPose, type KedamaState } from '../../src/prey/behaviors/kedama';
import { travelSpeedOf } from '../../src/prey/behaviors/toyMotion';
import type { CreateContext, Field, NoteSlots, VisibleRect } from '../../src/prey/types';

const field: Field = { width: 800, height: 1000 };
const DT = 1 / 60;
const STEP_MS = 1000 / 60;
const R = 40;
const TAIL_LENGTH = 0.95 * R + 15 * 14;
/** 端の番号の並び：上・右・下・左。内向きの角 */
const INWARD = { top: Math.PI / 2, right: Math.PI, bottom: -Math.PI / 2, left: 0 } as const;
const OPPOSITE = { top: 'bottom', right: 'left', bottom: 'top', left: 'right' } as const;
type Edge = keyof typeof INWARD;

function seeded(seed = 7) {
  let x = seed;
  return () => {
    x = (x * 16807) % 2147483647;
    return x / 2147483647;
  };
}

/** 初めの数個だけ決めた値を返し、あとは 0.5 */
function first(...values: number[]) {
  let i = 0;
  return () => (i < values.length ? values[i++] : 0.5);
}

function makeNotes(): NoteSlots {
  return { seen: [0, 0], count: 0, codes: new Array(64).fill(0), got: new Array(64).fill(0) };
}

function ctx(scale = 1, notes: NoteSlots | null = null): CreateContext {
  return { field, isTablet: true, scale, now: 0, rand: () => 0.5, notes };
}

/** 0 上・1 右・2 下・3 左の端から出す */
function appeared(edgeNumber: number, visible?: VisibleRect, scale = 1): KedamaState {
  const s = kedamaBehavior.create(ctx(scale));
  kedamaBehavior.appear(s, field, 0, first(edgeNumber / 4 + 0.01, 0.5, 0.5), scale, visible);
  return s;
}

type Seen = { phase: string; from: number; to: number; edge: Edge; along: number; maxDepth: number; gazes: number[] };

/** 進めて、局面の移り変わりを集める */
function run(
  s: KedamaState,
  seconds: number,
  { rand = seeded(5), start = 0, visible, until }: { rand?: () => number; start?: number; visible?: VisibleRect; until?: (s: KedamaState) => boolean } = {},
) {
  let now = start;
  const seen: Seen[] = [];
  const cues: string[] = [];
  let done = 0;
  for (let i = 0; i < Math.round(seconds * 60); i += 1) {
    now += STEP_MS;
    const r = kedamaBehavior.step(s, field, now, DT, rand, 1, visible);
    let last = seen[seen.length - 1];
    if (!last || last.phase !== s.phase) {
      last = { phase: s.phase, from: now, to: now, edge: s.edge, along: s.along, maxDepth: s.depth, gazes: [] };
      seen.push(last);
    }
    last.to = now;
    last.maxDepth = Math.max(last.maxDepth, s.depth);
    last.gazes.push(s.gaze);
    if (r.cue) cues.push(r.cue);
    if (r.done) done += 1;
    if (done > 0 || until?.(s)) break;
  }
  return { now, seen, phases: seen.map((x) => x.phase), cues, done };
}

const inPhase = (phase: string) => (s: KedamaState) => s.phase === phase;
const angle = (to: number, from: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

describe('けだま：窓をのぞいて、通り過ぎる', () => {
  test('のぞく → 引っ込む → 隠れる を 2〜3 回くり返し、安全を確かめてから通り過ぎて出きる。出きったは 1 回、合図 move は 1 回', () => {
    for (const seed of [1, 7, 11, 23, 99]) {
      const rand = seeded(seed);
      const s = kedamaBehavior.create(ctx());
      kedamaBehavior.appear(s, field, 0, rand, 1);
      const r = run(s, 40, { rand });
      const round = ['rise', 'look', 'sink', 'hide'];
      const tail = ['rise', 'look', 'pass', 'offstage'];
      expect(r.phases.slice(-4)).toEqual(tail);
      const before = r.phases.slice(0, -4);
      expect([8, 12]).toContain(before.length);
      expect(before).toEqual(Array.from({ length: before.length }, (_, i) => round[i % 4]));
      expect(r.done).toBe(1);
      expect(r.cues).toEqual(['move']);
    }
  });

  test('回ごとに少し深く出て、安全を確かめる番がいちばん深い。回の中は同じ端の近く', () => {
    const rand = seeded(3);
    const s = kedamaBehavior.create(ctx());
    kedamaBehavior.appear(s, field, 0, rand, 1);
    const r = run(s, 40, { rand });
    const looks = r.seen.filter((x) => x.phase === 'look');
    for (let i = 1; i < looks.length; i += 1) {
      expect(looks[i].maxDepth).toBeGreaterThan(looks[i - 1].maxDepth);
      expect(looks[i].edge).toBe(looks[0].edge);
      expect(Math.abs(looks[i].along - looks[i - 1].along)).toBeLessThanOrEqual(0.06 + 1e-9);
    }
    expect(looks[looks.length - 1].maxDepth).toBeCloseTo(1.85 * R, 5);
  });

  test('長さ：出る 0.6 秒・きょろきょろ 1〜1.5 秒・引っ込む 0.2 秒・隠れる 0.5〜2 秒・確かめる 1 秒', () => {
    const rand = seeded(17);
    const s = kedamaBehavior.create(ctx());
    kedamaBehavior.appear(s, field, 0, rand, 1);
    const r = run(s, 40, { rand });
    const lengths = (phase: string) => r.seen.map((x, i) => [x, r.seen[i + 1]] as const).filter(([x, next]) => x.phase === phase && next);
    const ms = (pair: readonly [Seen, Seen]) => pair[1].from - pair[0].from;
    const slack = STEP_MS + 1;
    for (const p of lengths('rise')) expect(Math.abs(ms(p) - 600)).toBeLessThanOrEqual(slack);
    for (const p of lengths('sink')) expect(Math.abs(ms(p) - 200)).toBeLessThanOrEqual(slack);
    for (const p of lengths('hide')) {
      expect(ms(p)).toBeGreaterThanOrEqual(500 - slack);
      expect(ms(p)).toBeLessThanOrEqual(2000 + slack);
    }
    const looks = lengths('look');
    for (const p of looks.slice(0, -1)) {
      expect(ms(p)).toBeGreaterThanOrEqual(1000 - slack);
      expect(ms(p)).toBeLessThanOrEqual(1500 + slack);
    }
    expect(Math.abs(ms(looks[looks.length - 1]) - 1000)).toBeLessThanOrEqual(slack);
  });

  test('きょろきょろ：目玉が内向きの左右の両側へ振れる', () => {
    for (let k = 0; k < 4; k += 1) {
      const s = appeared(k);
      const inward = INWARD[s.edge];
      const rand = seeded(2);
      const r = run(s, 5, { rand, until: inPhase('sink') });
      const gazes = r.seen.find((x) => x.phase === 'look')!.gazes.map((g) => angle(g, inward));
      expect(Math.min(...gazes)).toBeLessThan(-0.8);
      expect(Math.max(...gazes)).toBeGreaterThan(0.8);
    }
  });

  test('4 つの端から出る。出た直後は玉が全部外で、尻尾も外へまっすぐ。次に出るときは、別の端', () => {
    const edges: string[] = [];
    for (let k = 0; k < 4; k += 1) {
      const s = appeared(k);
      edges.push(s.edge);
      const { x, y } = s.center;
      const outside = Math.max(-x - R, x - field.width - R, -y - R, y - field.height - R);
      expect(outside).toBeCloseTo(20, 5);
      const last = s.tail[15];
      expect(Math.hypot(last.x - x, last.y - y)).toBeCloseTo(TAIL_LENGTH, 3);
    }
    expect(edges).toEqual(['top', 'right', 'bottom', 'left']);
    const rand = seeded(8);
    const s = kedamaBehavior.create(ctx());
    let before = '';
    for (let i = 0; i < 40; i += 1) {
      kedamaBehavior.appear(s, field, 0, rand, 1);
      expect(s.edge).not.toBe(before);
      before = s.edge;
    }
  });

  test('最初ののぞきで、目が 2 つとも画面の中に見える（体は全部は出ない）', () => {
    for (let k = 0; k < 4; k += 1) {
      const s = appeared(k);
      run(s, 2, { until: inPhase('look') });
      // 描き方（render/kedama.ts）の目の位置
      const g = s.gaze;
      const pairX = s.center.x + 0.38 * R * Math.cos(g);
      const pairY = s.center.y - 0.22 * R + 0.3 * R * Math.sin(g);
      const white = 0.21 * R;
      for (const x of [pairX - 0.25 * R, pairX + 0.25 * R]) {
        expect(x - white).toBeGreaterThanOrEqual(-1e-6);
        expect(x + white).toBeLessThanOrEqual(field.width + 1e-6);
      }
      expect(pairY - white).toBeGreaterThanOrEqual(-1e-6);
      expect(pairY + white).toBeLessThanOrEqual(field.height + 1e-6);
      expect(s.depth).toBeLessThan(2 * R);
    }
  });

  test('通り過ぎる：向かいの端へ、紐と同じ速さ（毎秒 1280）で抜ける', () => {
    for (let k = 0; k < 4; k += 1) {
      const rand = seeded(31 + k);
      const s = appeared(k);
      const a = run(s, 40, { rand, until: inPhase('pass') });
      const from = s.edge;
      let now = a.now;
      let prev = { ...s.center };
      const speeds: number[] = [];
      let done = false;
      while (!done && now - a.now < 10_000) {
        now += STEP_MS;
        done = kedamaBehavior.step(s, field, now, DT, rand, 1).done;
        speeds.push(Math.hypot(s.center.x - prev.x, s.center.y - prev.y) / DT);
        prev = { ...s.center };
      }
      expect(done).toBe(true);
      const string = travelSpeedOf({ kind: 'string' } as never);
      expect(string).toBe(1280);
      for (const speed of speeds) expect(speed).toBeCloseTo(string, 6);
      expect(now - a.now).toBeLessThanOrEqual(1500);
      const exit = OPPOSITE[from];
      if (exit === 'top') expect(s.center.y).toBeLessThan(0);
      if (exit === 'bottom') expect(s.center.y).toBeGreaterThan(field.height);
      if (exit === 'left') expect(s.center.x).toBeLessThan(0);
      if (exit === 'right') expect(s.center.x).toBeGreaterThan(field.width);
      for (const p of s.tail) expect(p.x < 0 || p.x > field.width || p.y < 0 || p.y > field.height).toBe(true);
    }
  });

  test('拡大している間は、見えている広さの端からのぞき、そこから出きる', () => {
    const visible = { left: 100, top: 125, width: 600, height: 750 };
    const rand = seeded(6);
    const s = appeared(2, visible);
    run(s, 2, { rand, visible, until: inPhase('look') });
    expect(s.center.y - R + 0).toBeCloseTo(visible.top + visible.height - s.depth, 5);
    const r = run(s, 40, { rand, visible, start: 2000 });
    expect(r.done).toBe(1);
    expect(s.center.y + R).toBeLessThan(visible.top);
  });

  test('速さの倍率（進める時間）が 2 倍なら、出る動きも半分の長さ', () => {
    const s = appeared(2);
    let now = 0;
    let frames = 0;
    while (s.phase === 'rise') {
      now += STEP_MS;
      frames += 1;
      kedamaBehavior.step(s, field, now, DT * 2, () => 0.5, 1);
    }
    expect(frames).toBeLessThanOrEqual(19);
  });
});

describe('けだま：触られたとき', () => {
  /** 下の端でのぞいている形 */
  function looking(rand = seeded(4)) {
    const s = appeared(2);
    const r = run(s, 3, { rand, until: inPhase('look') });
    return { s, rand, now: r.now };
  }

  test('のぞいている間に触ると、さっと引っ込み、長めに隠れて、別の端でのぞき直す（合図は増えない）', () => {
    const { s, rand, now } = looking();
    expect(s.edge).toBe('bottom');
    expect(kedamaBehavior.startle(s, { x: s.center.x, y: field.height - 5 }, field, now, rand, 1)).toBeNull();
    expect(s.phase).toBe('sink');
    const r = run(s, 20, { rand, start: now, until: inPhase('rise') });
    expect(r.phases).toEqual(['sink', 'hide', 'rise']);
    expect(r.seen[1].from - now).toBeLessThanOrEqual(150 + 2 * STEP_MS);
    const hidden = r.seen[2].from - r.seen[1].from;
    expect(hidden).toBeGreaterThanOrEqual(2500 - STEP_MS);
    expect(hidden).toBeLessThanOrEqual(4000 + STEP_MS);
    expect(s.edge).not.toBe('bottom');
    expect(s.peekCount).toBe(0);
    expect(r.cues).toEqual([]);
  });

  test('引っ込んでいる途中にまた触っても延びない。隠れている間は触れない', () => {
    const { s, rand, now } = looking();
    kedamaBehavior.startle(s, { x: 0, y: 0 }, field, now, rand, 1);
    kedamaBehavior.step(s, field, now + STEP_MS, DT, rand, 1);
    const elapsed = s.elapsed;
    kedamaBehavior.startle(s, { x: 0, y: 0 }, field, now + STEP_MS, rand, 1);
    expect(s.elapsed).toBe(elapsed);
    run(s, 2, { rand, start: now + STEP_MS, until: inPhase('hide') });
    expect(kedamaBehavior.touchArea(s, 1).points).toHaveLength(0);
    expect(kedamaBehavior.distanceTo(s, { x: s.center.x, y: s.center.y })).toBe(Number.POSITIVE_INFINITY);
    const until = s.until;
    kedamaBehavior.startle(s, { x: 0, y: 0 }, field, now + 1000, rand, 1);
    expect(s.until).toBe(until);
    expect(s.phase).toBe('hide');
  });

  /** 通り過ぎ始めて 0.2 秒 */
  function passing() {
    const rand = seeded(12);
    const s = appeared(2);
    const a = run(s, 40, { rand, until: inPhase('pass') });
    const b = run(s, 0.2, { rand, start: a.now });
    return { s, rand, now: b.now };
  }

  test('通り過ぎる間に触ると、0.4 秒その場で止まって逃げる向きを見て、900 点で逃げて出きる', () => {
    const { s, rand, now } = passing();
    const from = { x: s.center.x + 50, y: s.center.y };
    kedamaBehavior.startle(s, from, field, now, rand, 1); // 右から触る → 左へ
    expect(s.phase).toBe('caught');
    expect(s.wantHeading).toBeCloseTo(Math.PI, 5);
    const x = s.center.x;
    const a = run(s, 1, { rand, start: now, until: inPhase('flee') });
    expect(a.now - now).toBeGreaterThanOrEqual(400 - 1e-6);
    expect(Math.abs(angle(s.gaze, Math.PI))).toBeLessThan(0.15);
    expect(Math.abs(s.center.x - x)).toBeLessThanOrEqual(900 * DT + 1e-6);
    const b = run(s, 6, { rand, start: a.now });
    expect(b.done).toBe(1);
    expect(s.center.x).toBeLessThan(0);
  });

  test('止まっている間にまた当たっても延ばさない。同じ点なら、体の向きの反対へ逃げる', () => {
    const { s } = passing();
    const heading = s.heading;
    kedamaBehavior.startle(s, { x: s.center.x, y: s.center.y }, field, 100_000, () => 0.5, 1);
    expect(s.wantHeading).toBeCloseTo(heading + Math.PI, 5);
    kedamaBehavior.startle(s, { x: 0, y: 0 }, field, 100_300, () => 0.5, 1);
    expect(s.caughtUntil).toBe(100_400);
  });

  test('今触れる所：のぞいている間は画面に出ている分の 3 点、通り過ぎる間は玉と尻尾の 22 点', () => {
    const { s } = looking();
    const a = kedamaBehavior.touchArea(s, 1);
    expect(a.points).toHaveLength(3);
    expect(a.radius).toBe(Math.min(36, s.depth));
    for (const p of a.points) {
      expect(p.y).toBeLessThan(field.height);
      expect(p.y).toBeGreaterThanOrEqual(field.height - s.depth - 1e-6);
    }
    const p = passing();
    const b = kedamaBehavior.touchArea(p.s, 1);
    expect(b.points).toHaveLength(1 + 6 + 15);
    expect(b.radius).toBe(36);
    expect(kedamaBehavior.touchArea(p.s, 2).radius).toBe(72);
    expect(kedamaBehavior.touchArea(kedamaBehavior.create(ctx()), 1).points).toHaveLength(0);
  });

  test('通り過ぎる間、尻尾の隣の点どうしはいつも 14 × 体の大きさ。根もとは玉の後ろの 0.95 × r', () => {
    for (const size of [1, 2]) {
      const rand = seeded(19);
      const s = appeared(3, undefined, size);
      let now = 0;
      let checked = 0;
      for (let i = 0; i < 60 * 40; i += 1) {
        now += STEP_MS;
        if (kedamaBehavior.step(s, field, now, DT, rand, size).done) break;
        if (s.phase !== 'pass') continue;
        checked += 1;
        for (let j = 1; j < s.tail.length; j += 1) {
          expect(Math.hypot(s.tail[j].x - s.tail[j - 1].x, s.tail[j].y - s.tail[j - 1].y)).toBeCloseTo(14 * size, 5);
        }
        expect(Math.hypot(s.tail[0].x - s.center.x, s.tail[0].y - s.center.y)).toBeCloseTo(0.95 * 40 * size, 5);
      }
      expect(checked).toBeGreaterThan(30);
    }
  });
});

describe('V4-BR3.7: けだまの去る動き（順番の時間切れ）', () => {
  const leave = (s: KedamaState, now: number, f: Field = field, bodySize?: number) => kedamaBehavior.leave!(s, f, now, () => 0.5, bodySize);

  test('V4-BR3.7: a kedama that peeks goes back behind the edge and is done, with no sound', () => {
    for (const phase of ['rise', 'look', 'sink'] as const) {
      const s = appeared(2);
      const a = run(s, 5, { until: inPhase(phase) });
      expect(leave(s, a.now)).toBeNull();
      const r = run(s, 3, { start: a.now });
      expect([phase, r.phases, r.done]).toEqual([phase, phase === 'sink' && r.phases.length === 1 ? ['offstage'] : ['sink', 'offstage'], 1]);
    }
  });

  test('V4-BR3.7: a hidden kedama is done on the next frame', () => {
    const s = appeared(2);
    const a = run(s, 5, { until: inPhase('hide') });
    leave(s, a.now);
    expect(kedamaBehavior.step(s, field, a.now + STEP_MS, DT, () => 0.5, 1)).toEqual({ cue: null, done: true });
    expect(s.phase).toBe('offstage');
  });

  test('V4-BR3.7: a touch while leaving does not bring it back', () => {
    const s = appeared(2);
    const a = run(s, 5, { until: inPhase('look') });
    leave(s, a.now);
    kedamaBehavior.startle(s, { x: 0, y: 0 }, field, a.now, () => 0.5, 1);
    expect(s.retreat).toBe('leave');
    expect(run(s, 3, { start: a.now }).done).toBe(1);
  });

  test('V4-BR3.7: pass, caught, flee and offstage are not changed', () => {
    for (const phase of ['pass', 'caught', 'flee', 'offstage'] as const) {
      const s = appeared(2);
      s.phase = phase;
      const before = JSON.stringify(s);
      expect([phase, leave(s, 1000)]).toEqual([phase, null]);
      expect(JSON.stringify(s)).toBe(before);
    }
  });

  test('V4-BR3.7: the body size handed to leave is kept; a time or a field that is out of range is ignored without throwing (log codes of the kedama)', () => {
    const notes = makeNotes();
    const s = appeared(2);
    s.notes = notes;
    leave(s, 1000, field, 2);
    expect(s.size).toBe(2);
    for (const [now, f] of [[Number.NaN, field], [1000, { width: 0, height: Number.NaN }]] as const) {
      const t = appeared(2);
      t.notes = notes;
      expect(() => leave(t, now, f)).not.toThrow();
      expect(t.phase).toBe('rise');
    }
    const codes = notes.codes.slice(0, notes.count);
    expect(codes).toContain(KEDAMA_NOTE_BASE + 2);
    expect(codes).toContain(KEDAMA_NOTE_BASE + 4);
  });
});

describe('BR6.7: けだまの止まった形', () => {
  test('玉と尻尾の点がすべて世界の広さの中。尻尾は玉の下へまっすぐ垂れる。部品の状態も notes も持たない', () => {
    const s = kedamaStillPose({ bodySize: 1, field });
    expect(s.notes).toBeNull();
    expect(s.gaze).toBe(0);
    for (const p of s.tail) {
      expect(p.x).toBeCloseTo(field.width / 2, 5);
      expect(p.y).toBeGreaterThan(s.center.y);
      expect(p.y).toBeLessThanOrEqual(field.height);
    }
    expect(s.center.y).toBeCloseTo(field.height * 0.4, 5);
  });
});

describe('T-N5: けだまの範囲の外の値は、直して続ける', () => {
  test('体の大きさ（0・NaN・−3）は 1 として計算し、ログは 1 回', () => {
    const notes = makeNotes();
    const s = appeared(2);
    s.notes = notes;
    for (const bad of [0, Number.NaN, -3]) {
      expect(() => kedamaBehavior.step(s, field, 100, DT, () => 0.5, bad)).not.toThrow();
      expect(s.size).toBe(1);
    }
    expect(notes.count).toBe(1);
    expect(notes.codes[0]).toBe(KEDAMA_NOTE_BASE + 0);
  });

  test('進める時間（−1・NaN・Infinity）は 0 として扱い、位置は変わらず、数でない値が状態に入らない', () => {
    const notes = makeNotes();
    const s = appeared(2);
    s.notes = notes;
    const y = s.center.y;
    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY]) {
      kedamaBehavior.step(s, field, 100, bad, () => 0.5, 1);
      expect(s.center.y).toBe(y);
      for (const v of [s.center.x, s.center.y, s.heading, s.gaze, s.depth, s.elapsed]) expect(Number.isFinite(v)).toBe(true);
    }
    expect(notes.codes[0]).toBe(KEDAMA_NOTE_BASE + 1);
  });

  test('広さが使えない（幅 0・NaN・高さ負）ときは、そのコマは状態を変えずに返す。出るときは数でない値を作らない', () => {
    const notes = makeNotes();
    const s = appeared(2);
    s.notes = notes;
    const before = JSON.stringify({ ...s, notes: null });
    for (const bad of [{ width: 0, height: 100 }, { width: Number.NaN, height: 100 }, { width: 100, height: -2 }]) {
      expect(kedamaBehavior.step(s, bad, 100, DT, () => 0.5, 1)).toEqual({ cue: null, done: false });
    }
    expect(JSON.stringify({ ...s, notes: null })).toBe(before);
    const a = kedamaBehavior.create(ctx(1, notes));
    kedamaBehavior.appear(a, { width: 0, height: Number.NaN }, 0, () => 0.5, 1);
    for (const v of [a.center.x, a.center.y, a.heading, a.depth, a.toDepth, a.along]) expect(Number.isFinite(v)).toBe(true);
    expect(notes.codes.slice(0, notes.count)).toContain(KEDAMA_NOTE_BASE + 4);
  });

  test('乱数が範囲の外（NaN・負・1 以上）でも、0 以上 1 未満に収めて、数でない値を作らない', () => {
    const notes = makeNotes();
    const s = kedamaBehavior.create(ctx(1, notes));
    for (const bad of [Number.NaN, -1, 2]) {
      kedamaBehavior.appear(s, field, 0, () => bad, 1);
      for (const v of [s.center.x, s.center.y, s.along, s.toDepth]) expect(Number.isFinite(v)).toBe(true);
    }
    expect(notes.codes.slice(0, notes.count)).toContain(KEDAMA_NOTE_BASE + 6);
  });

  test('触った点が数でないとき、体の向きの反対へ逃げる（ログ 1 回）', () => {
    const notes = makeNotes();
    const s = appeared(2);
    s.notes = notes;
    s.phase = 'pass';
    s.heading = 0;
    kedamaBehavior.startle(s, { x: Number.NaN, y: 3 }, field, 1000, () => 0.5, 1);
    expect(s.wantHeading).toBeCloseTo(Math.PI, 5);
    expect(notes.codes[0]).toBe(KEDAMA_NOTE_BASE + 7);
  });
});
