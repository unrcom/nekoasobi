/**
 * 順番の世界の入口（engine/world.ts の createSequenceWorld・activateStep・leaveStep・sequenceViewOf と、stepCore の 2 か所の変更。U2 の Step 6・7）。
 * 時刻と乱数は、すべて引数で渡す。去る動き（leave）は、7 種類にまだ無いので、試験が置く偽物で確かめる（あとで本物ができても、置いた物が使われる）。
 */
import { activateStep, createSequenceWorld, createWorld, leaveStep, sequenceViewOf, STEP_STAGGER_MS, stepWorld, touchWorld } from '../../src/prey/engine/world';
import { PREY_BEHAVIORS, PREY_KIND_IDS } from '../../src/prey/kinds';
import type { Agent, World } from '../../src/prey/types';
import { seq } from '../helpers/preyRig';
import { allKindSteps, step } from '../helpers/sequenceSteps';

const tablet = { width: 1024, height: 768 };
const half = () => 0.5;
const [STRING, TAIL, , MOUSE, , BALL] = PREY_KIND_IDS;

let warn: jest.SpyInstance;
let savedLeave: Record<string, unknown> = {};
beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  savedLeave = Object.fromEntries(PREY_KIND_IDS.map((k) => [k, (PREY_BEHAVIORS[k] as { leave?: unknown }).leave]));
});
afterEach(() => {
  // 試験が置いた偽の leave を戻す（本物があれば本物へ、なければ消す）
  for (const k of PREY_KIND_IDS) {
    const behavior = PREY_BEHAVIORS[k] as { leave?: unknown };
    if (savedLeave[k] === undefined) delete behavior.leave;
    else behavior.leave = savedLeave[k];
  }
  jest.restoreAllMocks();
});

function build(steps: ReturnType<typeof step>[], rand = half): World {
  return createSequenceWorld({ steps, field: tablet, isTablet: true, now: 0, rand });
}
const ofKind = (w: World, kind: string): Agent[] => w.agents.filter((a) => a.kind === kind);
const setLeave = (kind: string, impl: (...args: never[]) => string | null): jest.Mock => {
  const mock = jest.fn(impl);
  (PREY_BEHAVIORS[kind] as { leave?: unknown }).leave = mock;
  return mock;
};
const removeLeave = (kind: string): void => {
  delete (PREY_BEHAVIORS[kind] as { leave?: unknown }).leave;
};

/** 間 0 の段を始めて、出る予定の獲物を全部出す（i 番目は、now ＋ i × `STEP_STAGGER_MS` に出る。同じコマに重ねない）。 */
function bringOut(w: World, kind: string, count: number, now: number): void {
  activateStep(w, step(0, kind, { count }), now, half);
  for (let i = 0; i < count; i += 1) stepWorld(w, tablet, now + i * STEP_STAGGER_MS, half);
}

describe('V4-BR2.1: 入れ物の数は、種類ごとの最大の匹数', () => {
  it('V4-BR2.1: makes as many prey of a kind as the biggest count of that kind (1 to 5), in the order of the list of kinds, and none for a kind not in the order', () => {
    const w = build([step(0, MOUSE, { count: 3 }), step(1, STRING, { count: 2 }), step(2, STRING, { count: 4 }), step(3, MOUSE, { count: 1 })]);
    expect(ofKind(w, STRING)).toHaveLength(4);
    expect(ofKind(w, MOUSE)).toHaveLength(3);
    expect(w.agents).toHaveLength(7);
    expect(w.pooledKinds).toEqual([STRING, MOUSE]); // 種類の一覧の順
    expect(w.agents.map((a) => a.kind)).toEqual([STRING, STRING, STRING, STRING, MOUSE, MOUSE, MOUSE]);
    expect(w.agents.map((a) => a.id)).toEqual([0, 1, 2, 3, 4, 5, 6]);
  });

  it('V4-BR2.1: every prey starts waiting with no appearing time and no leave mark, and the world starts with no first-shown time, at idle position 0', () => {
    const w = build(allKindSteps(5, 30));
    expect(w.agents).toHaveLength(35); // 7 種類 × 5 匹
    for (const a of w.agents) {
      expect(a.phase).toBe('waiting');
      expect(a.nextAppearAt).toBeNull();
      expect(a.leaveRequested).toBe(false);
    }
    expect(w.firstShownAt).toBeNull();
    expect(w.sequenceCursor).toEqual({ position: 0, phase: 'idle', deadlineAt: null });
    expect(w.previewMode).toBe(false);
    expect(w.motionVariant).toBe('full');
  });

  it('V4-BR2.1: a kind whose steps all have a count that cannot be used, a kind that is unknown, and steps that are not objects make no prey', () => {
    const w = build([step(0, TAIL, { count: 0 }), step(1, BALL, { count: 2.5 }), step(2, 'dragon'), null as never, step(4, STRING, { count: 1 })]);
    expect(w.pooledKinds).toEqual([STRING]);
    expect(w.agents).toHaveLength(1);
  });

  it('V4-BR2.1: the pool is made once, so the world keeps the same number of prey after steps and a whole play', () => {
    const w = build([step(0, STRING, { count: 3, intervalSec: 0, spreadSec: 0, displaySeconds: 1 })]);
    for (let i = 1; i <= 200; i += 1) stepWorld(w, tablet, i * 16, half);
    activateStep(w, step(0, STRING, { count: 3 }), 4_000, half);
    expect(w.agents).toHaveLength(3);
  });

  it('V4-BR2.1: the world keeps its own copy of the steps (changing the steps handed in later does not reach the world)', () => {
    const steps = [step(0, STRING, { count: 2 })];
    const w = build(steps);
    steps[0].count = 5;
    steps.push(step(1, MOUSE));
    expect(w.sequenceSteps).toEqual([step(0, STRING, { count: 2 })]);
  });
});

describe('V4-BR1.11: 段が 0 でも、落ちない', () => {
  it.each([[[]], [undefined], [null], ['x'], [5]])('V4-BR1.11: steps of %p make a world with no prey, and stepping it does not throw', (bad) => {
    const w = build(bad as never);
    expect(w.agents).toHaveLength(0);
    expect(w.pooledKinds).toEqual([]);
    expect(w.sequenceSteps).toEqual([]);
    for (let i = 1; i <= 5; i += 1) expect(() => stepWorld(w, tablet, i * 16, half)).not.toThrow();
    expect(() => sequenceViewOf(w)).not.toThrow();
    expect(sequenceViewOf(w).outCount).toBe(0);
  });

  it('V4-BR1.11: a value that is not an array is warned, and an empty array is not', () => {
    build([]);
    expect(warn).not.toHaveBeenCalled();
    build(undefined as never);
    expect(warn).not.toHaveBeenCalled(); // 渡されなかった（undefined）は、段が 0 と同じ
    build('x' as never);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('V4-BR2.2: 種類ごとの 4 つの設定は、その種類の最初の段から取る', () => {
  it('V4-BR2.2: the interval, spread, size and speed of the first step of a kind are used for all its prey, not those of a later step', () => {
    const w = build([
      step(0, STRING, { count: 2, intervalSec: 4, spreadSec: 1.5, sizeScale: 1.5, speedScale: 0.8 }),
      step(1, STRING, { count: 3, intervalSec: 9, spreadSec: 2, sizeScale: 1, speedScale: 1 }),
    ]);
    expect(ofKind(w, STRING)).toHaveLength(3);
    for (const a of ofKind(w, STRING)) expect([a.intervalSec, a.spreadSec, a.sizeScale, a.speedScale]).toEqual([4, 1.5, 1.5, 0.8]);
  });

  it('V4-BR2.2: values outside the range are fixed the way the present world fixes them, with a warning (interval 30 at most, scale 0.5 to 2)', () => {
    const w = build([step(0, MOUSE, { intervalSec: 99, spreadSec: 99, sizeScale: 9, speedScale: 0.1 })]);
    const a = ofKind(w, MOUSE)[0];
    expect([a.intervalSec, a.spreadSec, a.sizeScale, a.speedScale]).toEqual([30, 30, 2, 0.5]);
    expect(warn).toHaveBeenCalled();
  });

  it('V4-BR2.2: a value that is not a number falls back to the first value of the kind (it does not throw)', () => {
    const w = build([step(0, BALL, { intervalSec: Number.NaN, sizeScale: undefined as never })]);
    const a = ofKind(w, BALL)[0];
    expect(Number.isFinite(a.intervalSec)).toBe(true);
    expect(a.sizeScale).toBe(1);
  });
});

describe('V4-BR2.3: 段を始める（activateStep）', () => {
  const steps = [step(0, STRING, { count: 2, intervalSec: 10 }), step(1, STRING, { count: 4 }), step(2, MOUSE, { count: 3, intervalSec: 6 })];

  it('V4-BR2.3: gives the first "count" prey of the kind an appearing time of now plus the interval times 1000 times the random number, and no time to the rest', () => {
    const w = build(steps);
    activateStep(w, steps[0], 1000, seq(0.2, 0.4));
    const string = ofKind(w, STRING);
    expect(string.map((a) => a.nextAppearAt)).toEqual([1000 + 10 * 1000 * 0.2, 1000 + 10 * 1000 * 0.4, null, null]);
  });

  it('V4-BR2.3: does not touch the prey of the other kinds', () => {
    const w = build(steps);
    for (const a of ofKind(w, MOUSE)) {
      a.nextAppearAt = 555;
      a.leaveRequested = true;
    }
    activateStep(w, steps[0], 1000, half);
    for (const a of ofKind(w, MOUSE)) expect([a.nextAppearAt, a.leaveRequested, a.phase]).toEqual([555, true, 'waiting']);
  });

  it('V4-BR2.3: takes the leave mark off every prey of the kind, empties the first-shown time, and uses one random number per prey that is scheduled', () => {
    const w = build(steps);
    for (const a of ofKind(w, STRING)) a.leaveRequested = true;
    w.firstShownAt = 123;
    const rand = jest.fn(half);
    activateStep(w, steps[0], 1000, rand);
    expect(ofKind(w, STRING).every((a) => a.leaveRequested === false)).toBe(true);
    expect(w.firstShownAt).toBeNull();
    expect(rand).toHaveBeenCalledTimes(2);
  });

  it('V4-BR2.3: a step that is shown again (the same kind twice) schedules new times for it, and drops the ones left from the step before', () => {
    const w = build(steps);
    activateStep(w, steps[1], 1000, half); // 4 匹
    expect(ofKind(w, STRING).every((a) => a.nextAppearAt !== null)).toBe(true);
    activateStep(w, steps[0], 9000, half); // 2 匹
    expect(ofKind(w, STRING).map((a) => a.nextAppearAt !== null)).toEqual([true, true, false, false]);
    expect(ofKind(w, STRING)[0].nextAppearAt).toBe(9000 + 10 * 1000 * 0.5);
  });

  it('V4-BR2.3: a count above the number of prey made does not throw and schedules the prey there are', () => {
    const w = build([step(0, STRING, { count: 2 })]);
    expect(() => activateStep(w, step(0, STRING, { count: 4 }), 100, half)).not.toThrow();
    expect(ofKind(w, STRING).every((a) => a.nextAppearAt !== null)).toBe(true);
  });

  it('V4-BR2.3: a kind with no prey made changes nothing in the world and leaves one warning', () => {
    const w = build(steps);
    const snapshot = () => JSON.stringify({ agents: w.agents, firstShownAt: w.firstShownAt });
    const before = snapshot();
    activateStep(w, step(0, BALL, { count: 2 }), 100, half);
    activateStep(w, step(0, BALL, { count: 2 }), 101, half);
    expect(snapshot()).toBe(before);
    expect(w.warned!.noPool).toBe(true);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, 'x', undefined])('V4-BR2.3: a time of %p changes no prey and no first-shown time', (bad) => {
    const w = build(steps);
    w.firstShownAt = 42;
    activateStep(w, steps[0], bad as never, half);
    expect(w.agents.every((a) => a.nextAppearAt === null)).toBe(true);
    expect(w.firstShownAt).toBe(42);
  });

  it('V4-BR2.3: a preview world is not touched (the order is not used there)', () => {
    const p = createWorld({
      specs: [{ kindId: STRING, count: 2, intervalSec: 1, spreadSec: 0, sizeScale: 1, speedScale: 1 }],
      field: tablet,
      isTablet: true,
      now: 0,
      rand: half,
      preview: { boxWidth: 358, boxHeight: 160, motionVariant: 'full' },
    });
    const before = p.agents.map((a) => a.nextAppearAt);
    activateStep(p, step(0, STRING, { count: 1 }), 5000, half);
    expect(p.agents.map((a) => a.nextAppearAt)).toEqual(before);
  });
});

describe('段の始めの出る時刻をずらす（build 37。本人の指示：「間」が 0 でも、5 匹を同じコマに出さない）', () => {
  const times = (w: World) => ofKind(w, STRING).map((a) => a.nextAppearAt);

  it('STEP_STAGGER_MS は 200 ミリ秒', () => {
    expect(STEP_STAGGER_MS).toBe(200);
  });

  it('「間」0：i 番目は、いま ＋ i × 200 ミリ秒（乱数に関わらない）', () => {
    for (const rand of [() => 0, half, () => 0.999]) {
      const w = build([step(0, STRING, { count: 5, intervalSec: 0, spreadSec: 0 })]);
      activateStep(w, step(0, STRING, { count: 5 }), 1000, rand);
      expect(times(w)).toEqual([1000, 1200, 1400, 1600, 1800]);
    }
  });

  it('「間」が大きいときは、今までと同じ（いま ＋ 間 × 1000 × 乱数）。1 匹目は、いつも今までと同じ', () => {
    const w = build([step(0, STRING, { count: 5, intervalSec: 10, spreadSec: 0 })]);
    activateStep(w, step(0, STRING, { count: 5 }), 1000, half);
    expect(times(w)).toEqual([6000, 6000, 6000, 6000, 6000]);
    activateStep(w, step(0, STRING, { count: 5 }), 1000, () => 0);
    expect(times(w)).toEqual([1000, 1200, 1400, 1600, 1800]); // 乱数が小さくて重なるところだけ、ずれる
  });

  it('「間」が小さいとき（0.3 秒）：予定は、乱数の時刻と i × 200 ミリ秒の大きい方', () => {
    const w = build([step(0, STRING, { count: 3, intervalSec: 0.3, spreadSec: 0 })]);
    activateStep(w, step(0, STRING, { count: 3 }), 0, half); // 乱数の時刻は 150
    expect(times(w)).toEqual([150, 200, 400]);
  });

  it('匹数が 5 未満・余りの獲物：予定を付けない獲物は、今までと同じく空のまま。匹数 1 は、ずらさない', () => {
    const w = build([step(0, STRING, { count: 5, intervalSec: 0, spreadSec: 0 })]);
    activateStep(w, step(0, STRING, { count: 2 }), 0, half);
    expect(times(w)).toEqual([0, 200, null, null, null]);
    activateStep(w, step(0, STRING, { count: 1 }), 0, half);
    expect(times(w)).toEqual([0, null, null, null, null]);
  });

  it('1 コマに出る獲物は、1 匹まで（「間」0・5 匹。16 ミリ秒刻みで進めても）', () => {
    const w = build([step(0, STRING, { count: 5, intervalSec: 0, spreadSec: 0 })]);
    activateStep(w, step(0, STRING, { count: 5 }), 0, half);
    let out = 0;
    for (let now = 0; now <= 1000; now += 16) {
      stepWorld(w, tablet, now, half);
      const outNow = w.agents.filter((a) => a.phase === 'out').length;
      expect(outNow - out).toBeLessThanOrEqual(1);
      out = outNow;
    }
    expect(out).toBe(5);
  });

  it('出て行ったあとの出直しは、今までと同じ（間 ± ばらつき。「間」0 なら、すぐ）', () => {
    jest.spyOn(PREY_BEHAVIORS[STRING], 'step').mockReturnValue({ cue: null, done: true });
    const w = build([step(0, STRING, { count: 2, intervalSec: 0, spreadSec: 0 })]);
    activateStep(w, step(0, STRING, { count: 2 }), 0, half);
    stepWorld(w, tablet, 0, half); // 1 匹目が出て、すぐ出きる
    stepWorld(w, tablet, 100, half);
    expect(w.agents[0].nextAppearAt).toBe(100); // いま ＋ 0（ずらさない）
  });
});

describe('V4-NFR1.5: 匹数は 5 に収める', () => {
  it('V4-NFR1.5: a count of 6, 9 or 20 makes 5 prey and schedules 5, and shows no more than 5 at once', () => {
    for (const count of [6, 9, 20]) {
      const w = build([step(0, STRING, { count, intervalSec: 0, spreadSec: 0 })]);
      expect(w.agents).toHaveLength(5);
      activateStep(w, step(0, STRING, { count }), 0, half);
      expect(w.agents.filter((a) => a.nextAppearAt !== null)).toHaveLength(5);
      stepWorld(w, tablet, 16, half);
      expect(w.agents.filter((a) => a.phase === 'out')).toHaveLength(1); // 同じコマには、1 匹だけ（i 番目は、i × `STEP_STAGGER_MS` あと）
      stepWorld(w, tablet, 4 * STEP_STAGGER_MS, half);
      expect(w.agents.filter((a) => a.phase === 'out')).toHaveLength(5);
    }
  });

  it('V4-NFR1.5: a count of exactly 5 is not fixed and does not warn, and a count of 6 is and does', () => {
    build([step(0, STRING, { count: 5 })]);
    expect(warn).not.toHaveBeenCalled();
    build([step(0, STRING, { count: 6 })]);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

describe('V4-BR2.4: 去らせる（leaveStep）', () => {
  const steps = [step(0, STRING, { count: 3, intervalSec: 10 }), step(1, MOUSE, { count: 2 })];

  it('V4-BR2.4: cancels the appearing time of the prey that are waiting, and does not call a leave motion for them', () => {
    const leave = setLeave(STRING, () => 'flap');
    const w = build(steps);
    activateStep(w, steps[0], 0, half); // 3 匹とも、5 秒後に出る予定
    expect(ofKind(w, STRING).every((a) => a.nextAppearAt === 5000)).toBe(true);
    const cues = leaveStep(w, STRING, tablet, 100, half);
    expect(ofKind(w, STRING).every((a) => a.nextAppearAt === null)).toBe(true);
    expect(leave).not.toHaveBeenCalled();
    expect(cues).toEqual([]);
  });

  it('V4-BR2.4: marks the prey that are out, calls the leave motion for each with the state, the field, the time, the random number and the body size, and gathers the cues', () => {
    let n = 0;
    const leave = setLeave(STRING, () => (n++ === 1 ? null : 'flap'));
    const w = build([step(0, STRING, { count: 3, intervalSec: 0, spreadSec: 0 })]);
    bringOut(w, STRING, 3, 100);
    const rand = half;
    const cues = leaveStep(w, STRING, tablet, 200, rand);
    expect(leave).toHaveBeenCalledTimes(3);
    for (const a of w.agents) {
      expect(a.leaveRequested).toBe(true);
      expect(leave).toHaveBeenCalledWith(a.state, tablet, 200, rand, a.baseSize * a.sizeScale);
    }
    // 返らなかった（null）1 匹の合図は、集めない
    expect(cues).toEqual([
      { kind: STRING, cue: 'flap' },
      { kind: STRING, cue: 'flap' },
    ]);
  });

  it('V4-BR2.4: some out and some waiting in the same kind: waiting ones are cancelled and out ones are marked, and the other kinds are not touched', () => {
    const leave = setLeave(STRING, () => null);
    const mouseLeave = setLeave(MOUSE, () => 'x');
    const w = build([step(0, STRING, { count: 3, intervalSec: 0, spreadSec: 0 }), step(1, MOUSE, { count: 2 })]);
    bringOut(w, STRING, 2, 100); // 2 匹だけ出る
    const [out1, out2, waiting] = ofKind(w, STRING);
    waiting.nextAppearAt = 9999; // 待っている 1 匹の予定
    for (const m of ofKind(w, MOUSE)) m.nextAppearAt = 7777;
    leaveStep(w, STRING, tablet, 200, half);
    expect([out1.leaveRequested, out2.leaveRequested, waiting.leaveRequested]).toEqual([true, true, false]);
    expect(waiting.nextAppearAt).toBeNull();
    expect(leave).toHaveBeenCalledTimes(2);
    expect(mouseLeave).not.toHaveBeenCalled();
    for (const m of ofKind(w, MOUSE)) expect([m.nextAppearAt, m.leaveRequested]).toEqual([7777, false]);
  });

  it('V4-BR2.4: a kind that has no leave motion is skipped without throwing, and its out prey are still marked', () => {
    removeLeave(STRING);
    const w = build([step(0, STRING, { count: 2, intervalSec: 0, spreadSec: 0 })]);
    bringOut(w, STRING, 2, 100);
    let cues: unknown;
    expect(() => {
      cues = leaveStep(w, STRING, tablet, 200, half);
    }).not.toThrow();
    expect(cues).toEqual([]);
    expect(w.agents.every((a) => a.leaveRequested === true)).toBe(true);
  });

  it('V4-BR2.4: a field that cannot be used keeps the leave motion from being called, but still cancels the times and marks the prey', () => {
    const leave = setLeave(STRING, () => 'flap');
    const w = build([step(0, STRING, { count: 3, intervalSec: 0, spreadSec: 0 })]);
    bringOut(w, STRING, 2, 100);
    ofKind(w, STRING)[2].nextAppearAt = 5000;
    const cues = leaveStep(w, STRING, { width: 0, height: 0 }, 200, half);
    expect(leave).not.toHaveBeenCalled();
    expect(cues).toEqual([]);
    expect(ofKind(w, STRING).map((a) => a.leaveRequested)).toEqual([true, true, false]);
    expect(ofKind(w, STRING)[2].nextAppearAt).toBeNull();
  });

  it.each([Number.NaN, 'x', undefined])('V4-BR2.4: a time of %p changes nothing and gives no cue', (bad) => {
    const leave = setLeave(STRING, () => 'flap');
    const w = build([step(0, STRING, { count: 2, intervalSec: 0, spreadSec: 0 })]);
    bringOut(w, STRING, 2, 100);
    expect(leaveStep(w, STRING, tablet, bad as never, half)).toEqual([]);
    expect(leave).not.toHaveBeenCalled();
    expect(w.agents.every((a) => a.leaveRequested === false)).toBe(true);
  });

  it('V4-BR2.4: a kind with no prey made gives no cue and does not throw', () => {
    const w = build(steps);
    expect(leaveStep(w, BALL, tablet, 100, half)).toEqual([]);
  });
});

describe('V4-BR2.5: 去らせる印のある獲物は、出きっても戻らない', () => {
  /** 出ている獲物の step を、すぐ「出きった」にする（出る・出きる以外の動きに頼らない） */
  const finishEvery = (): jest.SpyInstance => jest.spyOn(PREY_BEHAVIORS[STRING], 'step').mockReturnValue({ cue: null, done: true });

  it('V4-BR2.5: a prey with the leave mark that finishes goes back to waiting with no appearing time', () => {
    const w = build([step(0, STRING, { count: 2, intervalSec: 3, spreadSec: 1 })]);
    activateStep(w, step(0, STRING, { count: 2, intervalSec: 3 }), 0, () => 0);
    stepWorld(w, tablet, STEP_STAGGER_MS, half); // 出る（2 匹目は、1 匹目のあと `STEP_STAGGER_MS`）
    expect(w.agents.every((a) => a.phase === 'out')).toBe(true);
    ofKind(w, STRING).forEach((a) => (a.leaveRequested = true));
    finishEvery();
    stepWorld(w, tablet, 32, half);
    for (const a of w.agents) expect([a.phase, a.nextAppearAt]).toEqual(['waiting', null]);
  });

  it('V4-BR2.5: a prey without the mark that finishes gets the next time as it does today: now plus the interval plus or minus the spread', () => {
    const w = build([step(0, STRING, { count: 1, intervalSec: 3, spreadSec: 1 })]);
    activateStep(w, step(0, STRING, { count: 1 }), 0, () => 0);
    stepWorld(w, tablet, 16, half);
    finishEvery();
    stepWorld(w, tablet, 32, seq(0.75)); // 間 3 ＋ ばらつき 1 ×（2 × 0.75 − 1）＝ 3.5 秒
    expect(w.agents[0].nextAppearAt).toBe(32 + 3.5 * 1000);
  });

  it('V4-BR2.5: only the marked prey go quiet, the others of the same kind keep coming back', () => {
    const w = build([step(0, STRING, { count: 2, intervalSec: 0, spreadSec: 0 })]);
    bringOut(w, STRING, 2, 100);
    w.agents[0].leaveRequested = true;
    finishEvery();
    stepWorld(w, tablet, 200, half);
    expect(w.agents[0].nextAppearAt).toBeNull();
    expect(w.agents[1].nextAppearAt).toBe(200); // 間 0・ばらつき 0 なので、いま
  });

  it('V4-BR2.5: after a new step begins, the mark is off and the prey come back again (the step after is not held back by an old mark)', () => {
    const w = build([step(0, STRING, { count: 1, intervalSec: 0, spreadSec: 0 })]);
    bringOut(w, STRING, 1, 100);
    leaveStep(w, STRING, tablet, 110, half);
    finishEvery();
    stepWorld(w, tablet, 120, half);
    expect(w.agents[0].nextAppearAt).toBeNull();
    jest.restoreAllMocks();
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    activateStep(w, step(0, STRING, { count: 1 }), 130, half);
    expect(w.agents[0].leaveRequested).toBe(false);
    stepWorld(w, tablet, 140, half);
    expect(w.agents[0].phase).toBe('out');
  });
});

describe('V4-BR2.6: 最初の 1 匹が出た時刻を覚える', () => {
  it('V4-BR2.6: writes the time of the frame in which the first prey appears, and does not write it again for the prey that appear after', () => {
    const w = build([step(0, STRING, { count: 3, intervalSec: 10, spreadSec: 0 })]);
    activateStep(w, step(0, STRING, { count: 3, intervalSec: 10 }), 0, seq(0.1, 0.5, 0.9)); // 1 秒・5 秒・9 秒
    expect(w.firstShownAt).toBeNull();
    for (let now = 16; now < 1000; now += 16) stepWorld(w, tablet, now, half);
    expect(w.firstShownAt).toBeNull(); // まだ誰も出ていない
    stepWorld(w, tablet, 1000, half);
    expect(w.firstShownAt).toBe(1000);
    const everOut = new Set<number>([0]);
    for (let now = 1016; now <= 9200; now += 16) {
      stepWorld(w, tablet, now, half);
      for (const a of w.agents) if (a.phase === 'out') everOut.add(a.id);
    }
    expect(everOut.size).toBe(3); // 5 秒・9 秒の獲物も出た。それでも、最初の時刻のまま
    expect(w.firstShownAt).toBe(1000);
  });

  it('V4-BR2.6: a new step empties it, and the next first prey writes the new time', () => {
    const w = build([step(0, STRING, { count: 1, intervalSec: 0, spreadSec: 0 })]);
    bringOut(w, STRING, 1, 100);
    expect(w.firstShownAt).toBe(100);
    leaveStep(w, STRING, tablet, 150, half);
    ofKind(w, STRING)[0].phase = 'waiting';
    activateStep(w, step(0, STRING, { count: 1 }), 5000, half);
    expect(w.firstShownAt).toBeNull();
    stepWorld(w, tablet, 5016, half);
    expect(w.firstShownAt).toBe(5016);
  });

  it('V4-BR2.6: a world that is not an order world (the present way, a preview, a world written by hand) does not get the field', () => {
    const play = createWorld({ specs: [{ kindId: STRING, count: 2, intervalSec: 0, spreadSec: 0, sizeScale: 1, speedScale: 1 }], field: tablet, isTablet: true, now: 0, rand: half });
    const preview = createWorld({
      specs: [{ kindId: STRING, count: 2, intervalSec: 0, spreadSec: 0, sizeScale: 1, speedScale: 1 }],
      field: tablet,
      isTablet: true,
      now: 0,
      rand: half,
      preview: { boxWidth: 358, boxHeight: 160, motionVariant: 'full' },
    });
    for (const w of [play, preview]) {
      for (let i = 1; i <= 100; i += 1) stepWorld(w, tablet, i * 16, half);
      expect(w.agents.some((a) => a.phase === 'out')).toBe(true);
      expect('firstShownAt' in w).toBe(false);
    }
  });
});

describe('V4-BR2.8: 見本の世界と今の入口の世界は、変わらない', () => {
  const spec = { kindId: STRING, count: 3, intervalSec: 1, spreadSec: 0.5, sizeScale: 1, speedScale: 1 };

  it('V4-BR2.8: the world of the present entrance has no new field, and its prey have no leave mark, after 600 frames, even when they finish and come back', () => {
    const w = createWorld({ specs: [spec, { ...spec, kindId: MOUSE }], field: tablet, isTablet: true, now: 0, rand: seq(0.3, 0.6, 0.9) });
    const keys = Object.keys(w).sort();
    for (let i = 1; i <= 600; i += 1) stepWorld(w, tablet, i * 16, seq(0.3, 0.6, 0.9));
    expect(Object.keys(w).sort()).toEqual(keys);
    expect(keys).not.toEqual(expect.arrayContaining(['firstShownAt']));
    for (const a of w.agents) expect('leaveRequested' in a).toBe(false);
    expect(w.sequenceCursor).toBeUndefined();
    expect(w.pooledKinds).toBeUndefined();
  });

  it('V4-BR2.8: a prey of the present entrance that finishes gets its next appearing time (it is not held back as a marked prey is)', () => {
    const w = createWorld({ specs: [{ ...spec, count: 1 }], field: tablet, isTablet: true, now: 0, rand: half });
    let comeBack = 0;
    let wasOut = false;
    for (let i = 1; i <= 6000 && comeBack < 2; i += 1) {
      stepWorld(w, tablet, i * 16, half);
      const a = w.agents[0];
      if (a.phase === 'out') wasOut = true;
      else if (wasOut) {
        expect(a.nextAppearAt).not.toBeNull();
        wasOut = false;
        comeBack += 1;
      }
    }
    expect(comeBack).toBe(2);
  });

  it('V4-BR2.8: touching still stops and startles a prey that is leaving (the leave mark does not change what a touch does)', () => {
    const w = build([step(0, STRING, { count: 1, intervalSec: 0, spreadSec: 0 })]);
    bringOut(w, STRING, 1, 100);
    for (let now = 116; now < 600; now += 16) stepWorld(w, tablet, now, half);
    leaveStep(w, STRING, tablet, 600, half);
    const a = w.agents[0];
    expect(a.leaveRequested).toBe(true);
    const before = a.lastTouchedAt;
    // 当たる所を探して触る（獲物の今触れる所の最初の点）
    const area = PREY_BEHAVIORS[STRING].touchArea(a.state, a.baseSize * a.sizeScale);
    expect(area.points.length).toBeGreaterThan(0);
    const result = touchWorld(w, area.points[0], tablet, 616, half);
    expect(result.hit).toBe(true);
    expect(a.lastTouchedAt).toBe(616);
    expect(a.lastTouchedAt).not.toBe(before);
    expect(a.leaveRequested).toBe(true); // 印は残る
  });
});

describe('V4-BR2.7: 世界の様子（sequenceViewOf）', () => {
  it('V4-BR2.7: tells the first-shown time, the number of prey that are out (a prey that is stopped after a touch counts as out too) and the pooled kinds', () => {
    const w = build([step(0, STRING, { count: 3, intervalSec: 0, spreadSec: 0 }), step(1, MOUSE, { count: 1 })]);
    expect(sequenceViewOf(w)).toEqual({ firstShownAt: null, outCount: 0, pooledKinds: [STRING, MOUSE] });
    bringOut(w, STRING, 3, 100);
    expect(sequenceViewOf(w)).toEqual({ firstShownAt: 100, outCount: 3, pooledKinds: [STRING, MOUSE] });
    w.agents[0].phase = 'waiting';
    expect(sequenceViewOf(w).outCount).toBe(2);
  });

  it('V4-BR2.7: writes into the same object every frame (it is not made again), and the object is the one kept in the world', () => {
    const w = build([step(0, STRING, { count: 2, intervalSec: 0, spreadSec: 0 })]);
    const first = sequenceViewOf(w);
    bringOut(w, STRING, 2, 100);
    const second = sequenceViewOf(w);
    expect(second).toBe(first);
    expect(second).toBe(w.sequenceView);
    expect(second.outCount).toBe(2);
  });

  it('V4-BR2.7: when the view is frozen (a shared value does that) it is replaced by a new object, and a world with no view gets one; neither throws', () => {
    const w = build([step(0, STRING, { count: 2 })]);
    const old = w.sequenceView!;
    Object.freeze(old);
    let view: ReturnType<typeof sequenceViewOf> | undefined;
    expect(() => {
      view = sequenceViewOf(w);
    }).not.toThrow();
    expect(view).not.toBe(old);
    expect(view).toBe(w.sequenceView);
    const literal: World = { agents: [], ripples: [], lastNow: 0, pointer: null, boredMultiplier: { speed: 1, size: 1 }, touchBoostUntil: 0 };
    expect(sequenceViewOf(literal)).toEqual({ firstShownAt: null, outCount: 0, pooledKinds: [] });
  });
});
