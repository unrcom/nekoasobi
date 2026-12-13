/**
 * 7 種類の「去る動き」（U2 の Step 8・9。BR3.1〜BR3.7）。本物の動き（PREY_BEHAVIORS。部品をかぶせたあとの物）を、1 匹ずつ動かして確かめる。
 * 時刻と乱数は引数で決める（実際の時計・乱数は使わない）。1 コマは 16 ミリ秒。
 */
import { innermostState, isModifiedState } from '../../src/prey/behaviors/modifiers';
import { stepFrame } from '../../src/prey/engine/frame';
import { createSequenceWorld } from '../../src/prey/engine/world';
import { PREY_BASE_BEHAVIORS, PREY_BEHAVIORS, PREY_KINDS, PREY_KIND_IDS } from '../../src/prey/kinds';
import type { BirdJointState } from '../../src/prey/behaviors/birdJoint';
import type { KedamaState } from '../../src/prey/behaviors/kedama';
import type { BallState } from '../../src/prey/behaviors/ball';
import type { MouseAgentState } from '../../src/prey/behaviors/mouse';
import type { ModifiedState, Rand, SoundCue, VisibleRect } from '../../src/prey/types';
import type { ToyAgentState } from '../../src/prey/behaviors/strand';
import { seeded } from '../helpers/preyRig';
import { step } from '../helpers/sequenceSteps';

const field = { width: 1024, height: 768 };
const FULL: VisibleRect = { left: 0, top: 0, width: field.width, height: field.height };
const FRAME_MS = 16;
const [STRING, TAIL, TEASER, MOUSE, BIRD, BALL, KEDAMA] = PREY_KIND_IDS;
const center = { x: field.width / 2, y: field.height / 2 };

/** 種類ごとに、出して何コマか進めたあと、まだ「去り始めていない」形になっているコマ数（紐は速いので、画面を横切りきる前に止める） */
const WARM_FRAMES: Record<string, number> = { [STRING]: 8, [TAIL]: 30, [TEASER]: 40, [MOUSE]: 40, [BIRD]: 40, [BALL]: 40, [KEDAMA]: 40 };

type Inner = Record<string, unknown>;

/** 種類ごとの、「去り始めた」の見分け方（いちばん中の状態を見る） */
const isLeaving: Record<string, (inner: Inner, now: number) => boolean> = {
  [STRING]: (i, now) => (i as unknown as ToyAgentState).toy.startledUntil > now,
  [TAIL]: (i, now) => (i as unknown as ToyAgentState).toy.startledUntil > now,
  [TEASER]: (i) => (i as unknown as ToyAgentState).toy.teaser!.phase === 'retract',
  [MOUSE]: (i) => (i as unknown as MouseAgentState).mouse.mode === 'leave',
  [BIRD]: (i) => (i as unknown as BirdJointState).mode === 'flee',
  [BALL]: (i) => (i as unknown as BallState).phase === 'leave',
  [KEDAMA]: (i) => (i as unknown as KedamaState).retreat === 'leave',
};

/** 種類ごとの、「捕まえた」で止まっている印（触られたあとの形） */
const isCaught: Record<string, (inner: Inner, now: number) => boolean> = {
  [STRING]: (i, now) => (i as unknown as ToyAgentState).toy.caughtUntil > now,
  [TAIL]: (i, now) => (i as unknown as ToyAgentState).toy.caughtUntil > now,
  [TEASER]: (i, now) => (i as unknown as ToyAgentState).toy.caughtUntil > now,
  [MOUSE]: (i, now) => (i as unknown as MouseAgentState).mouse.caughtUntil > now,
  [BIRD]: (i) => (i as unknown as BirdJointState).mode === 'caught',
  [BALL]: (i) => (i as unknown as BallState).phase === 'caught',
  [KEDAMA]: (i) => (i as unknown as KedamaState).phase === 'caught',
};

const sizeOf = (kind: string): number => PREY_KINDS.find((k) => k.id === kind)!.size.tablet;

/** 1 匹を出して、warm コマ進める。出ている（見える）形で返す */
function bring(kind: string, rand: Rand = seeded(4), warm = WARM_FRAMES[kind]) {
  const b = PREY_BEHAVIORS[kind];
  const size = sizeOf(kind);
  const s = b.create({ field, isTablet: true, scale: size, now: 0, rand });
  b.appear(s, field, 0, rand, size, FULL);
  let now = 0;
  for (let i = 0; i < warm; i += 1) {
    now += FRAME_MS;
    b.step(s, field, now, FRAME_MS / 1000, rand, size, FULL);
  }
  return { b, s, size, now, rand };
}

/** 去る動きを呼んでから、出きるまで進める。出きったコマの時刻（なければ null）と、途中の部品の様子を返す */
function runToDone(b: (typeof PREY_BEHAVIORS)[string], s: unknown, size: number, from: number, rand: Rand, maxSeconds = 40, each?: () => void) {
  let now = from;
  for (let i = 0; i < (maxSeconds * 1000) / FRAME_MS; i += 1) {
    now += FRAME_MS;
    const r = b.step(s, field, now, FRAME_MS / 1000, rand, size, FULL);
    each?.();
    if (r.done) return now;
  }
  return null;
}

/** かぶせた状態の鎖の、部品ごとの own（外から内へ） */
function ownsOf(state: unknown): Record<string, Record<string, unknown>> {
  const owns: Record<string, Record<string, unknown>> = {};
  let s = state;
  while (isModifiedState(s)) {
    owns[(s as ModifiedState).modifierId] = (s as ModifiedState).own as Record<string, unknown>;
    s = (s as ModifiedState).inner;
  }
  return owns;
}

const snapshot = (v: unknown): string => JSON.stringify(v);

describe('V4-BR3.4: 7 種類すべてが、去る動きを持つ', () => {
  it('V4-BR3.4: every kind in the table of behaviors (the wrapped one the world uses and the plain one under it) has a leave function', () => {
    expect(PREY_KIND_IDS).toHaveLength(7);
    for (const kind of PREY_KIND_IDS) {
      expect([kind, typeof PREY_BEHAVIORS[kind].leave]).toEqual([kind, 'function']);
      expect([kind, typeof PREY_BASE_BEHAVIORS[kind].leave]).toEqual([kind, 'function']);
    }
  });
});

describe('V4-BR3.7: 出ているとき、去り始める', () => {
  it.each(PREY_KIND_IDS)('V4-BR3.7: %s is out and not leaving; after leave it has started to leave, and no sound unless it is the bird', (kind) => {
    const { b, s, size, now, rand } = bring(kind);
    expect(b.isVisible(s)).toBe(true);
    const inner = innermostState(s) as Inner;
    expect(isLeaving[kind](inner, now)).toBe(false);
    const cue = b.leave!(s, field, now, rand, size);
    expect(isLeaving[kind](inner, now)).toBe(true);
    expect(cue).toBe(kind === BIRD ? 'flap' : null);
  });

  it.each(PREY_KIND_IDS)('V4-BR3.7: %s that was asked to leave goes out of the screen and finishes (done), without being touched', (kind) => {
    const { b, s, size, now, rand } = bring(kind);
    b.leave!(s, field, now, rand, size);
    const doneAt = runToDone(b, s, size, now, rand);
    expect(doneAt).not.toBeNull();
    expect(b.isOnScreen(s, field)).toBe(false);
  });

  it.each(PREY_KIND_IDS)('V4-BR3.7: %s finishes whatever the random numbers are (lowest 0, highest just under 1)', (kind) => {
    for (const r of [() => 0, () => 0.999999]) {
      const { b, s, size, now } = bring(kind, r);
      b.leave!(s, field, now, r, size);
      expect([kind, runToDone(b, s, size, now, r) !== null]).toEqual([kind, true]);
    }
  });
});

describe('V4-BR3.7: すでに去っている・捕まっているとき、何もしない', () => {
  it.each(PREY_KIND_IDS)('V4-BR3.7: %s that is already leaving is left as it is by a second leave (no state change, no sound)', (kind) => {
    const { b, s, size, now, rand } = bring(kind);
    b.leave!(s, field, now, rand, size);
    const before = snapshot(innermostState(s));
    const cue = b.leave!(s, field, now + FRAME_MS, rand, size);
    expect(cue).toBeNull();
    expect(snapshot(innermostState(s))).toBe(before);
  });

  // けだまは、のぞいている間に触られると引っ込むだけで、去るように言われると戻ってこなくなる（下の別の試験）
  it.each(PREY_KIND_IDS.filter((k) => k !== KEDAMA))('V4-BR3.7: %s that is caught (stopped by a touch) is not changed by leave, and gives no sound', (kind) => {
    const { b, s, size, now, rand } = bring(kind);
    b.startle(s, { x: 5, y: 5 }, field, now, rand, size);
    const caughtAfter = isCaught[kind](innermostState(s) as Inner, now);
    const before = snapshot(innermostState(s));
    const cue = b.leave!(s, field, now + 1, rand, size);
    expect(cue).toBeNull();
    expect(snapshot(innermostState(s))).toBe(before);
    // 捕まったあと、今のとおり出きる（捕まえた → 逃げる → 出きった）。小鳥は、触られた形（捕まえた）のまま
    expect([kind, caughtAfter]).toEqual([kind, true]);
    expect(runToDone(b, s, size, now + 1, rand)).not.toBeNull();
  });

  it('V4-BR3.7: a kedama that goes back after a touch, asked to leave, gives no sound, finishes and does not peek again', () => {
    const { b, s, size, now, rand } = bring(KEDAMA);
    b.startle(s, { x: 5, y: 5 }, field, now, rand, size);
    expect(b.leave!(s, field, now + 1, rand, size)).toBeNull();
    const k = innermostState(s) as KedamaState;
    const phases = new Set<string>([k.phase]);
    expect(runToDone(b, s, size, now + 1, rand, 5, () => phases.add(k.phase))).not.toBeNull();
    expect([...phases]).toEqual(['sink', 'offstage']);
  });

  it.each(PREY_KIND_IDS)('V4-BR3.7: %s that is not out (waiting off the screen) is not started by leave', (kind) => {
    const b = PREY_BEHAVIORS[kind];
    const rand = seeded(2);
    const s = b.create({ field, isTablet: true, scale: sizeOf(kind), now: 0, rand });
    const inner = innermostState(s) as Inner;
    b.leave!(s, field, 100, rand, sizeOf(kind));
    expect([kind, b.isVisible(s) && b.isOnScreen(s, field)]).toEqual([kind, false]);
    expect([kind, isLeaving[kind](inner, 100)]).toEqual([kind, false]);
  });
});

describe('V4-BR2.8: 去る途中で触られても、今のとおり', () => {
  it.each(PREY_KIND_IDS.filter((k) => k !== BIRD && k !== KEDAMA))('V4-BR2.8: %s touched while leaving is caught for 0.4 seconds (the same as before), then goes out and finishes', (kind) => {
    const { b, s, size, now, rand } = bring(kind);
    b.leave!(s, field, now, rand, size);
    b.startle(s, { x: 5, y: 5 }, field, now + FRAME_MS, rand, size);
    expect([kind, isCaught[kind](innermostState(s) as Inner, now + FRAME_MS)]).toEqual([kind, true]);
    expect(runToDone(b, s, size, now + FRAME_MS, rand)).not.toBeNull();
  });

  it('V4-BR2.8: the kedama touched while it goes back to leave goes back faster, and finishes', () => {
    const { b, s, size, now, rand } = bring(KEDAMA);
    b.leave!(s, field, now, rand, size);
    b.startle(s, { x: 5, y: 5 }, field, now + FRAME_MS, rand, size);
    const k = innermostState(s) as KedamaState;
    expect([k.phase, k.retreat, k.moveSec]).toEqual(['sink', 'leave', 0.15]);
    expect(runToDone(b, s, size, now + FRAME_MS, rand, 5)).not.toBeNull();
  });

  it('V4-BR2.8: the bird that is already flying away is not stopped by a touch (it was so before), and finishes', () => {
    const { b, s, size, now, rand } = bring(BIRD);
    b.leave!(s, field, now, rand, size);
    expect(b.startle(s, { x: 5, y: 5 }, field, now + FRAME_MS, rand, size)).toBeNull();
    expect((innermostState(s) as BirdJointState).mode).toBe('flee');
    expect(runToDone(b, s, size, now + FRAME_MS, rand)).not.toBeNull();
  });
});

describe('V4-BR3.2: 小鳥の去る動き', () => {
  const birdAt = (x: number, y: number, mode: BirdJointState['mode'], extra: Partial<BirdJointState> = {}) => {
    const rand = seeded(8);
    const s = PREY_BEHAVIORS[BIRD].create({ field, isTablet: true, scale: sizeOf(BIRD), now: 0, rand }) as BirdJointState;
    Object.assign(s, { mode, x, y, heading: 0, dir: 1, restUntil: 1e9, entering: false, act: 'peck' as const, ...extra });
    return s;
  };

  it('V4-BR3.2: the state after leave is the same as after a touch near the centre (react): flee, the start time and the act are fixed in the same way', () => {
    const a = birdAt(center.x + 30, center.y + 40, 'rest');
    const b = birdAt(center.x + 30, center.y + 40, 'rest');
    const cueLeave = PREY_BEHAVIORS[BIRD].leave!(a, field, 5000, seeded(1), sizeOf(BIRD));
    const cueReact = PREY_BEHAVIORS[BIRD].react!(b, center, field, 5000, seeded(1), sizeOf(BIRD));
    expect(cueLeave).toBe('flap');
    expect(cueReact).toBe('flap');
    expect(a).toEqual(b);
    expect(a.mode).toBe('flee');
    expect(a.fleeStart).toBe(5000);
    expect(a.act).toBe('idle');
  });

  it('V4-BR3.2: it flies away from the centre of the world at the flee speed, wherever the bird is (even further than the distance a touch is noticed from)', () => {
    for (const [x, y] of [
      [900, 100],
      [100, 700],
      [center.x + 1, center.y - 300],
    ]) {
      const s = birdAt(x, y, 'hop', { hopFrom: { x, y }, hopTo: { x: x + 40, y }, hopStart: 0, hopEnd: 150 });
      expect(PREY_BEHAVIORS[BIRD].react!(birdAt(x, y, 'hop'), center, field, 5000, seeded(1), sizeOf(BIRD))).toBeNull(); // 触られたときの気づく範囲の外
      expect(PREY_BEHAVIORS[BIRD].leave!(s, field, 5000, seeded(1), sizeOf(BIRD))).toBe('flap');
      const d = Math.hypot(x - center.x, y - center.y);
      expect(s.vx).toBeCloseTo(((x - center.x) / d) * 900, 6);
      expect(s.vy).toBeCloseTo(((y - center.y) / d) * 900, 6);
    }
  });

  it('V4-BR3.2: a bird that is caught, flying, or off the screen is not changed by leave and gives no sound', () => {
    for (const mode of ['caught', 'flee', 'away'] as const) {
      const s = birdAt(300, 300, mode, { caughtUntil: 9e9, caughtFrom: { x: 0, y: 0 } });
      const before = snapshot(s);
      expect([mode, PREY_BEHAVIORS[BIRD].leave!(s, field, 5000, seeded(1), sizeOf(BIRD))]).toEqual([mode, null]);
      expect(snapshot(s)).toBe(before);
    }
  });

  it('V4-BR3.2: the plain bird under the joints cannot be called from the world alone: the leave of the joint bird calls the inside one (the inside one has the leave too)', () => {
    expect(typeof PREY_BASE_BEHAVIORS[BIRD].leave).toBe('function');
    const s = birdAt(center.x, center.y - 10, 'rest');
    expect(PREY_BASE_BEHAVIORS[BIRD].leave!(s, field, 100, seeded(1), sizeOf(BIRD))).toBe('flap');
    expect(s.mode).toBe('flee');
  });
});

describe('V4-BR3.3: 猫じゃらしの去る動き', () => {
  it('V4-BR3.3: every phase but retract and hidden goes to retract, without the stop of being caught and without a sound', () => {
    for (const phase of ['pause', 'dart', 'wiggle', 'extend'] as const) {
      const { b, s, size, now, rand } = bring(TEASER);
      const toy = (s as ToyAgentState).toy;
      toy.teaser!.phase = phase;
      expect([phase, b.leave!(s, field, now, rand, size)]).toEqual([phase, null]);
      expect([phase, toy.teaser!.phase]).toEqual([phase, 'retract']);
      expect(toy.caughtUntil).toBe(0);
    }
  });

  it('V4-BR3.3: a teaser that is hidden stays hidden, one that is retracting keeps retracting (nothing changes)', () => {
    for (const phase of ['hidden', 'retract'] as const) {
      const { b, s, size, now, rand } = bring(TEASER);
      const toy = (s as ToyAgentState).toy;
      toy.teaser!.phase = phase;
      const before = snapshot(toy);
      expect(b.leave!(s, field, now, rand, size)).toBeNull();
      expect(snapshot(toy)).toBe(before);
    }
  });

  it('V4-BR3.3: it retracts at once (without waiting for a stop), and is done when it has gone into the holder', () => {
    const { b, s, size, now, rand } = bring(TEASER);
    b.leave!(s, field, now, rand, size);
    const doneAt = runToDone(b, s, size, now, rand, 10);
    expect(doneAt).not.toBeNull();
    expect(doneAt! - now).toBeLessThan(1500); // 引っ込む速さ 1800 点 / 秒
    expect((s as ToyAgentState).toy.teaser!.phase).toBe('hidden');
  });
});

describe('V4-BR3.7: 紐・しっぽ・ネズミ・ボール・けだま', () => {
  it('V4-BR3.7: the string and the tail run away from the centre of the world at the touch speed, with no stop of being caught', () => {
    for (const kind of [STRING, TAIL]) {
      const { b, s, size, now, rand } = bring(kind);
      const toy = (innermostState(s) as ToyAgentState).toy;
      const head = toy.points[0];
      b.leave!(s, field, now, rand, size);
      expect(toy.caughtUntil).toBe(0);
      expect(toy.startledUntil).toBe(now + 320);
      expect(Math.hypot(toy.vel.x, toy.vel.y)).toBeCloseTo(900, 6);
      expect(toy.vel.x * (head.x - center.x) + toy.vel.y * (head.y - center.y)).toBeGreaterThan(0); // 真ん中から離れる向き
    }
  });

  it('V4-BR3.7: the string and the tail that are going out already (the head is outside, after it came in), or hidden, are not changed', () => {
    for (const kind of [STRING, TAIL]) {
      const { b, s, size, now, rand } = bring(kind);
      const toy = (innermostState(s) as ToyAgentState).toy;
      toy.travel!.hasBeenInside = true;
      toy.points[0].x = -300;
      toy.points[0].y = 100;
      const outBefore = snapshot(toy);
      expect(b.leave!(s, field, now, rand, size)).toBeNull();
      expect(snapshot(toy)).toBe(outBefore);
      toy.travel!.visible = false;
      expect(b.leave!(s, field, now, rand, size)).toBeNull();
      expect(snapshot(toy)).toBe(outBefore.replace('"visible":true', '"visible":false'));
    }
  });

  it('V4-BR3.7: a string that has just appeared (not yet inside the screen) goes out without crossing the screen, and finishes in a moment', () => {
    const b = PREY_BEHAVIORS[STRING];
    const rand = seeded(6);
    const size = sizeOf(STRING);
    const s = b.create({ field, isTablet: true, scale: size, now: 0, rand });
    b.appear(s, field, 0, rand, size, FULL);
    b.leave!(s, field, 0, rand, size);
    let onScreenFrames = 0;
    const doneAt = runToDone(b, s, size, 0, rand, 5, () => {
      if (b.isOnScreen(s, field)) onScreenFrames += 1;
    });
    expect(doneAt).not.toBeNull();
    expect(doneAt!).toBeLessThan(2000);
    expect(onScreenFrames).toBe(0);
  });

  it('V4-BR3.7: the mouse that runs or stops goes into the leave mode (the same as when its time comes) and leaves by the near side; one already leaving or caught is not changed', () => {
    for (const mode of ['run', 'stop'] as const) {
      const { b, s, size, now, rand } = bring(MOUSE);
      const mouse = (innermostState(s) as MouseAgentState).mouse;
      mouse.mode = mode;
      mouse.x = 200;
      mouse.y = 300;
      b.leave!(s, field, now, rand, size);
      expect([mode, mouse.mode]).toEqual([mode, 'leave']);
      expect(mouse.vx).toBeLessThan(0); // 近い（左の）端へ
      expect(mouse.modeUntil).toBe(Number.POSITIVE_INFINITY);
    }
    for (const mode of ['leave', 'flee'] as const) {
      const { b, s, size, now, rand } = bring(MOUSE);
      const mouse = (innermostState(s) as MouseAgentState).mouse;
      mouse.mode = mode;
      const before = snapshot(mouse);
      b.leave!(s, field, now, rand, size);
      expect(snapshot(mouse)).toBe(before);
    }
  });

  it('V4-BR3.7: the ball that enters or bounces goes into the leave phase; one that is caught, flying away, or leaving already is not changed', () => {
    for (const phase of ['enter', 'bounce'] as const) {
      const { b, s, size, now, rand } = bring(BALL);
      const ball = innermostState(s) as BallState;
      ball.phase = phase;
      b.leave!(s, field, now, rand, size);
      expect([phase, ball.phase]).toEqual([phase, 'leave']);
    }
    for (const phase of ['caught', 'flee', 'leave', 'offstage'] as const) {
      const { b, s, size, now, rand } = bring(BALL);
      const ball = innermostState(s) as BallState;
      ball.phase = phase;
      const before = snapshot(ball);
      b.leave!(s, field, now, rand, size);
      expect([phase, snapshot(ball)]).toEqual([phase, before]);
    }
  });

  it('V4-BR3.7: the kedama that peeks goes back behind the edge (hidden one too); one that is passing, caught, flying away, or off is not changed', () => {
    for (const phase of ['rise', 'look'] as const) {
      const { b, s, size, now, rand } = bring(KEDAMA);
      const k = innermostState(s) as KedamaState;
      k.phase = phase;
      b.leave!(s, field, now, rand, size);
      expect([phase, k.phase, k.retreat]).toEqual([phase, 'sink', 'leave']);
    }
    for (const phase of ['sink', 'hide'] as const) {
      const { b, s, size, now, rand } = bring(KEDAMA);
      const k = innermostState(s) as KedamaState;
      k.phase = phase;
      b.leave!(s, field, now, rand, size);
      expect([phase, k.phase, k.retreat]).toEqual([phase, phase, 'leave']);
    }
    for (const phase of ['pass', 'caught', 'flee', 'offstage'] as const) {
      const { b, s, size, now, rand } = bring(KEDAMA);
      const k = innermostState(s) as KedamaState;
      k.phase = phase;
      const before = snapshot(k);
      b.leave!(s, field, now, rand, size);
      expect([phase, snapshot(k)]).toEqual([phase, before]);
    }
  });

  it('V4-BR3.7: a ball and a kedama given a time that is not a number are not changed (the guard of the numbers)', () => {
    for (const kind of [BALL, KEDAMA]) {
      const { b, s, size, rand } = bring(kind);
      const before = snapshot(innermostState(s));
      expect([kind, b.leave!(s, field, Number.NaN, rand, size)]).toEqual([kind, null]);
      expect(snapshot(innermostState(s))).toBe(before);
    }
  });
});

describe('V4-BR3.5: 去らせる印のあと、顔を出さずに去る（隠れる見込みに必ず入る乱数でも）', () => {
  it.each([TAIL, MOUSE])('V4-BR3.5: %s that was asked to leave never goes into hiding, even with the random number that always makes it hide, and finishes', (kind) => {
    const rand = () => 0; // 隠れる見込み（0.6）に必ず入る
    const { b, s, size, now } = bring(kind, rand);
    b.leave!(s, field, now, rand, size);
    const peek = ownsOf(s).peek;
    const phases = new Set<unknown>();
    const doneAt = runToDone(b, s, size, now, rand, 40, () => phases.add(peek.phase));
    expect(doneAt).not.toBeNull();
    expect([...phases]).toEqual(['off']);
  });

  it.each([TAIL, MOUSE])('V4-BR3.5: for contrast, %s that was not asked to leave does go into hiding with the same random number', (kind) => {
    const rand = () => 0;
    const { b, s, size, now } = bring(kind, rand);
    const peek = ownsOf(s).peek;
    const phases = new Set<unknown>();
    runToDone(b, s, size, now, rand, 40, () => phases.add(peek.phase));
    expect(phases.has('hidden')).toBe(true);
  });
});

describe('V4-BR3.1・BR1.6: 順番の世界で、時間切れに、小鳥だけが音（羽ばたき）を返す', () => {
  /** 1 つの段（種類 kind・2 匹・1 秒・間 0）を、時間切れのコマまで進め、そのコマの合図を返す */
  function cuesAtTimeout(kind: string): SoundCue[] {
    const rand = seeded(5);
    const w = createSequenceWorld({ steps: [step(0, kind, { count: 2, displaySeconds: 1, intervalSec: 0, spreadSec: 0 })], field, isTablet: true, now: 0, rand });
    let now = 0;
    for (let i = 0; i < 3_000; i += 1) {
      now += FRAME_MS;
      const before = w.sequenceCursor!.phase;
      const cues = stepFrame(w, field, now, rand);
      if (before === 'counting' && w.sequenceCursor!.phase === 'draining') return cues;
    }
    throw new Error('no timeout');
  }

  it('V4-BR3.2: with 2 birds out at the time out, the cues are two flaps of the bird', () => {
    expect(cuesAtTimeout(BIRD).filter((c) => c.cue === 'flap')).toEqual([
      { kind: BIRD, cue: 'flap' },
      { kind: BIRD, cue: 'flap' },
    ]);
  });

  it.each([TEASER, BALL, MOUSE])('V4-BR3.3: the leave of %s gives no sound of its own (no flap)', (kind) => {
    expect(cuesAtTimeout(kind).some((c) => c.cue === 'flap')).toBe(false);
  });
});
