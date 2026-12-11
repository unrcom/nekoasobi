/**
 * 毎コマのつなぎ（engine/frame.ts の stepFrame：順番の決め → 頼みを世界へ → 世界を進める）と、順番の 1 周（U2 の Step 6・7）。
 * 時刻と乱数は、引数で渡して決める（実際の時計・乱数は使わない）。1 コマは 16 ミリ秒（可変の試験もある）。
 */
import { stepFrame } from '../../src/prey/engine/frame';
import { drawWorld } from '../../src/prey/engine/drawWorld';
import { createSequenceWorld, createWorld, stepWorld } from '../../src/prey/engine/world';
import { PREY_BEHAVIORS, PREY_KIND_IDS, PREY_RENDERERS } from '../../src/prey/kinds';
import type { SequencePhase, SoundCue, World } from '../../src/prey/types';
import { seeded } from '../helpers/preyRig';
import { allKindSteps, step, stepsOf } from '../helpers/sequenceSteps';

const tablet = { width: 1024, height: 768 };
const half = () => 0.5;
const [STRING, , , MOUSE, , BALL, KEDAMA] = PREY_KIND_IDS;
const FRAME_MS = 16;

let warn: jest.SpyInstance;
let savedLeave: Record<string, unknown> = {};
beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  savedLeave = Object.fromEntries(PREY_KIND_IDS.map((k) => [k, (PREY_BEHAVIORS[k] as { leave?: unknown }).leave]));
});
afterEach(() => {
  for (const k of PREY_KIND_IDS) {
    const behavior = PREY_BEHAVIORS[k] as { leave?: unknown };
    if (savedLeave[k] === undefined) delete behavior.leave;
    else behavior.leave = savedLeave[k];
  }
  jest.restoreAllMocks();
});

type Snapshot = { phase: SequencePhase; position: number; out: number; kinds: string[] };
type Frame = { now: number; before: Snapshot; after: Snapshot; cues: SoundCue[] };

function snapshotOf(w: World): Snapshot {
  const out = w.agents.filter((a) => a.phase === 'out');
  return { phase: w.sequenceCursor!.phase, position: w.sequenceCursor!.position, out: out.length, kinds: [...new Set(out.map((a) => a.kind))] };
}

/** 1 コマずつ進める。frame ごとに、前と後の様子と合図を渡す。stop が true を返したら止める。 */
function simulate(w: World, frames: number, rand: () => number, onFrame: (f: Frame) => boolean | void, dtOf: (i: number) => number = () => FRAME_MS): number {
  let now = 0;
  for (let i = 0; i < frames; i += 1) {
    now += dtOf(i);
    const before = snapshotOf(w);
    const cues = stepFrame(w, tablet, now, rand);
    if (onFrame({ now, before, after: snapshotOf(w), cues }) === true) break;
  }
  return now;
}

const make = (steps: ReturnType<typeof step>[], rand = half): World => createSequenceWorld({ steps, field: tablet, isTablet: true, now: 0, rand });

describe('V4-BR1.1: 順番を 1 周する', () => {
  /**
   * 種類の並び（1 種類 1 段・2 匹・3 秒）を、最後のあとの最初の段が始まるまで回して、様子を集める。
   * 時刻は 8〜27 ミリ秒の可変の刻み、乱数は固定の種から。
   */
  function lap(kinds: readonly string[], seed: number, count = 2) {
    const rand = seeded(seed);
    const w = make(stepsOf(kinds, { count, displaySeconds: 3, intervalSec: 0, spreadSec: 0 }), rand);
    const started: number[] = [];
    let draining = 0;
    const mixed: string[] = [];
    const startedWhileOut: number[] = [];
    const wrongKind: string[] = [];
    let maxOut = 0;
    let drainStartedAt = 0;
    let longestDrain = 0;
    simulate(
      w,
      400_000,
      rand,
      (f) => {
        maxOut = Math.max(maxOut, f.after.out);
        // 時間切れ（draining）から、次の段が始まるまでの長さ（止まっていないことを見る）
        if (f.before.phase !== 'draining' && f.after.phase === 'draining') drainStartedAt = f.now;
        if (f.before.phase === 'draining' && f.after.phase !== 'draining') longestDrain = Math.max(longestDrain, f.now - drainStartedAt);
        if (f.after.kinds.length > 1) mixed.push(`${f.now}: ${f.after.kinds.join(',')}`);
        // 時間切れのあと（draining）は、前の段の種類が残る。それ以外は、いまの段の種類だけが出ている
        const expected = kinds[f.after.position];
        if (f.after.phase !== 'draining' && f.after.kinds.some((k) => k !== expected)) wrongKind.push(`${f.now}: ${f.after.kinds.join(',')}`);
        if (f.before.phase !== 'starting' && f.after.phase === 'starting') {
          started.push(f.after.position);
          if (f.before.out > 0) startedWhileOut.push(f.now); // 出ている獲物がいるのに、次の段を始めた
        }
        if (f.before.phase !== 'draining' && f.after.phase === 'draining') draining += 1;
        return started.length >= kinds.length + 1;
      },
      () => 8 + Math.floor(rand() * 20),
    );
    return { started, draining, mixed, startedWhileOut, wrongKind, maxOut, longestDrain };
  }

  it('V4-BR1.1: with the real motions of all 7 kinds (each one goes out by its own leave motion), the steps go 0 to 6 and come back to 0, without mixing kinds, never more than 5 out, never stuck', () => {
    for (const [seed, count] of [
      [11, 2],
      [12, 5],
      [13, 3],
    ] as const) {
      const r = lap(PREY_KIND_IDS, seed, count);
      expect(r.started).toEqual([0, 1, 2, 3, 4, 5, 6, 0]); // 最後のあとは、最初へ
      expect(r.draining).toBe(7); // 7 つの段が、それぞれ 1 回だけ時間切れ
      expect(r.mixed).toEqual([]);
      expect(r.wrongKind).toEqual([]);
      expect(r.startedWhileOut).toEqual([]);
      expect(r.maxOut).toBeLessThanOrEqual(5);
      expect(r.maxOut).toBe(count); // 匹数ぶん、同時に出ていた（空の確かめにしない）
      // 時間切れから次の段まで、止まらない（去る動きがなかったときは、顔出し・動き回りで最悪 40 秒ほどかかった。BR3.1）
      expect(r.longestDrain).toBeLessThan(15_000);
    }
  });

  it('V4-BR1.1: the same lap with the kinds that used to leave only by themselves (the string, tail, mouse, ball, kedama) in a different order, and the teaser and the bird in the middle', () => {
    const kinds = [KEDAMA, PREY_KIND_IDS[2], BALL, PREY_KIND_IDS[4], MOUSE, PREY_KIND_IDS[1], STRING];
    const r = lap(kinds, 21, 3);
    expect(r.started).toEqual([0, 1, 2, 3, 4, 5, 6, 0]);
    expect(r.draining).toBe(7);
    expect(r.mixed).toEqual([]);
    expect(r.startedWhileOut).toEqual([]);
    expect(r.longestDrain).toBeLessThan(15_000);
  });

  it('V4-BR1.1: with all 7 kinds in the list (each prey finishes at once, so only the order is looked at), the steps go 0 to 6 and come back to 0', () => {
    for (const k of PREY_KIND_IDS) jest.spyOn(PREY_BEHAVIORS[k], 'step').mockReturnValue({ cue: null, done: true });
    for (const seed of [5, 6]) {
      const r = lap(PREY_KIND_IDS, seed);
      expect(r.started).toEqual([0, 1, 2, 3, 4, 5, 6, 0]);
      expect(r.draining).toBe(7);
      expect(r.mixed).toEqual([]);
      expect(r.wrongKind).toEqual([]);
      expect(r.startedWhileOut).toEqual([]);
    }
  });

  it('V4-BR1.1: the check can see a mix: if two kinds were out together, they are listed (a plain check of the checker)', () => {
    const w = make(allKindSteps(1, 3, { intervalSec: 0, spreadSec: 0 }));
    w.agents[0].phase = 'out';
    w.agents[w.agents.length - 1].phase = 'out';
    expect(snapshotOf(w).kinds).toHaveLength(2);
  });
});

describe('V4-BR1.4: 見せる時間は、最初の 1 匹が出たコマから数える', () => {
  it('V4-BR1.4: the deadline is the time of the first prey plus the display seconds, not the time the step was begun, and the step times out in the first frame at or after it', () => {
    const w = make([step(0, STRING, { count: 2, intervalSec: 2, spreadSec: 0, displaySeconds: 3 })]); // 乱数 0.5 → 1 秒後に出る
    let activatedAt = -1;
    let countingAt = -1;
    let timeoutAt = -1;
    simulate(w, 5_000, half, (f) => {
      if (f.before.phase === 'idle' && f.after.phase === 'starting') activatedAt = f.now;
      if (f.before.phase === 'starting' && f.after.phase === 'counting') countingAt = f.now;
      if (f.before.phase === 'counting' && f.after.phase === 'draining') timeoutAt = f.now;
      return timeoutAt >= 0;
    });
    const shownAt = w.firstShownAt!;
    expect(shownAt).toBeGreaterThanOrEqual(activatedAt + 1000); // 間 2 秒 × 乱数 0.5
    expect(shownAt).toBeLessThan(activatedAt + 1000 + FRAME_MS);
    expect(countingAt).toBe(shownAt + FRAME_MS); // 出たコマの次のコマで、数え始めたと分かる
    expect(timeoutAt).toBeGreaterThanOrEqual(shownAt + 3000);
    expect(timeoutAt).toBeLessThan(shownAt + 3000 + FRAME_MS);
    expect(timeoutAt - activatedAt).toBeGreaterThan(3000 + 900); // 見せる時間より、出るまでの待ちの分だけ長い
  });

  it('V4-BR1.4: while no prey has shown (a long interval), the time is not counted: the step stays starting', () => {
    const w = make([step(0, STRING, { count: 1, intervalSec: 30, spreadSec: 0, displaySeconds: 5 })], () => 0.99);
    const phases = new Set<SequencePhase>();
    simulate(w, 1_500, () => 0.99, (f) => {
      phases.add(f.after.phase);
    }); // 24 秒。出る予定は 29.7 秒。見せる時間は 5 秒なので、数えていたら、とっくに時間切れになっている
    expect(phases).toEqual(new Set(['starting']));
    expect(w.firstShownAt).toBeNull();
  });
});

describe('V4-BR1.10: 同じ種類を 2 段入れた並び', () => {
  it('V4-BR1.10: the second step of the same kind brings the prey out again, after the first step has timed out and its prey have gone', () => {
    const rand = seeded(3);
    const w = make(stepsOf([STRING, STRING], { count: 2, displaySeconds: 3, intervalSec: 0, spreadSec: 0 }), rand);
    const appearsInStep: number[] = [0, 0];
    const prevOut = new Set<number>();
    const startedAt: number[] = [];
    simulate(
      w,
      400_000,
      rand,
      (f) => {
        if (f.before.phase !== 'starting' && f.after.phase === 'starting') startedAt.push(f.after.position);
        for (const a of w.agents) {
          const isOut = a.phase === 'out';
          if (isOut && !prevOut.has(a.id) && startedAt.length > 0) appearsInStep[Math.min(startedAt.length - 1, 1)] += 1;
          if (isOut) prevOut.add(a.id);
          else prevOut.delete(a.id);
        }
        return startedAt.length >= 3;
      },
      () => 16,
    );
    expect(startedAt).toEqual([0, 1, 0]);
    expect(appearsInStep[0]).toBeGreaterThan(0);
    expect(appearsInStep[1]).toBeGreaterThan(0); // 2 つめの段で、また出た
  });

  it('V4-BR1.10: a play with only one step goes round and round (time out, all gone, the same step again)', () => {
    const rand = seeded(9);
    const w = make([step(0, STRING, { count: 2, displaySeconds: 3, intervalSec: 0, spreadSec: 0 })], rand);
    let starts = 0;
    simulate(w, 400_000, rand, (f) => {
      if (f.before.phase !== 'starting' && f.after.phase === 'starting') {
        starts += 1;
        expect(f.after.position).toBe(0);
      }
      return starts >= 3;
    });
    expect(starts).toBe(3);
  });
});

describe('V4-BR1.7: 時間切れのあと、獲物は戻ってこない', () => {
  it('V4-BR1.7: after the time out no prey of that kind comes out again, until a step of the kind is begun again; while counting they come back as they finish', () => {
    // 出た獲物がすぐ出きる（step を「出きった」にする）ので、時間の間は何度も出る。時間切れのあとは、出ない
    jest.spyOn(PREY_BEHAVIORS[STRING], 'step').mockReturnValue({ cue: null, done: true });
    const w = make([step(0, STRING, { count: 3, displaySeconds: 3, intervalSec: 0, spreadSec: 0 }), step(1, MOUSE, { count: 1, displaySeconds: 3, intervalSec: 0, spreadSec: 0 })]);
    const prevOut = new Set<number>();
    let appearsWhileCounting = 0;
    let appearsAfterTimeout = 0;
    let timedOut = false;
    let mouseStarted = false;
    let quietAfterTimeout = true; // 時間切れのあと（次にこの種類の段が始まるまで）、この種類の獲物に出る予定が付いていない
    simulate(w, 2_000, half, (f) => {
      // 次に、この種類の段がまた始まったら、そこから先は戻ってきてよいので、数えない
      if (timedOut && f.before.phase !== 'starting' && f.after.phase === 'starting' && f.after.position === 0) return true;
      for (const a of w.agents) {
        if (a.kind !== STRING) continue;
        if (timedOut && a.nextAppearAt !== null) quietAfterTimeout = false;
        const isOut = a.phase === 'out';
        if (isOut && !prevOut.has(a.id)) {
          if (timedOut) appearsAfterTimeout += 1;
          else appearsWhileCounting += 1;
        }
        if (isOut) prevOut.add(a.id);
        else prevOut.delete(a.id);
      }
      if (f.before.phase === 'counting' && f.after.phase === 'draining') timedOut = true;
      if (f.after.position === 1 && f.after.phase !== 'draining') mouseStarted = true;
      return timedOut && mouseStarted && f.now > 12_000;
    });
    expect(appearsWhileCounting).toBeGreaterThan(20);
    expect(appearsAfterTimeout).toBe(0);
    expect(mouseStarted).toBe(true);
    expect(quietAfterTimeout).toBe(true);
  });
});

describe('V4-NFR1.5: どのコマでも、出ている数は 5 以下', () => {
  const cases: [string, ReturnType<typeof step>[]][] = [
    ['5 prey of every kind, interval 0', allKindSteps(5, 3, { intervalSec: 0, spreadSec: 0 })],
    ['a count of 9 (over 5), the same kind next to each other', stepsOf([STRING, STRING, BALL, BALL], { count: 9, displaySeconds: 2, intervalSec: 0, spreadSec: 0 })],
    ['3 prey of every kind with an interval and a spread', allKindSteps(3, 2, { intervalSec: 1, spreadSec: 1 })],
    ['a single step of 5 with no interval', [step(0, KEDAMA, { count: 5, displaySeconds: 3, intervalSec: 0, spreadSec: 0 })]],
    ['a count of 6 and 20 in a row with a spread larger than the interval', [step(0, MOUSE, { count: 6, intervalSec: 0.5, spreadSec: 2, displaySeconds: 2 }), step(1, STRING, { count: 20, displaySeconds: 2, intervalSec: 0, spreadSec: 0 })]],
  ];
  let reached = 0;

  it.each(cases)('V4-NFR1.5: %s: out is at most 5 in every frame of many laps with different random numbers and frame lengths', (_name, steps) => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const rand = seeded(seed);
      const w = make(steps, rand);
      let max = 0;
      let over = 0;
      simulate(
        w,
        3_500,
        rand,
        (f) => {
          max = Math.max(max, f.after.out);
          if (f.after.out > 5) over += 1;
        },
        () => 8 + Math.floor(rand() * 40),
      );
      expect(over).toBe(0);
      reached = Math.max(reached, max);
    }
  });

  it('V4-NFR1.5: the check is not empty: some prey of 5 were out at the same time in the runs above', () => {
    expect(reached).toBe(5);
  });
});

describe('V4-NFR1.4: 待っている獲物は、動かさず、描かない', () => {
  it('V4-NFR1.4: with 35 prey made and 5 out, the step and the drawing are called only for the prey that are out, and never for the kinds that are not shown', () => {
    const w = make(allKindSteps(5, 30, { intervalSec: 0, spreadSec: 0 }));
    expect(w.agents).toHaveLength(35);
    const stepSpies = Object.fromEntries(PREY_KIND_IDS.map((k) => [k, jest.spyOn(PREY_BEHAVIORS[k], 'step')]));
    const drawSpies = Object.fromEntries(PREY_KIND_IDS.map((k) => [k, jest.spyOn(PREY_RENDERERS, k)]));
    let expectedSteps = 0;
    let drawn = 0;
    let maxOut = 0;
    simulate(w, 200, half, (f) => {
      expectedSteps += f.before.out; // 出ている獲物だけが 1 回ずつ進む（出るコマは進めない）
      maxOut = Math.max(maxOut, f.after.out);
      const callsBefore = PREY_KIND_IDS.reduce((n, k) => n + drawSpies[k].mock.calls.length, 0);
      drawWorld(w, 'dark', f.now, tablet);
      const made = PREY_KIND_IDS.reduce((n, k) => n + drawSpies[k].mock.calls.length, 0) - callsBefore;
      expect(made).toBeLessThanOrEqual(f.after.out);
      drawn += made;
    });
    const stepCalls = PREY_KIND_IDS.reduce((n, k) => n + stepSpies[k].mock.calls.length, 0);
    expect(maxOut).toBe(5);
    expect(stepCalls).toBe(expectedSteps);
    expect(drawn).toBeGreaterThan(0);
    for (const k of PREY_KIND_IDS) {
      if (k === STRING) continue;
      expect([k, stepSpies[k].mock.calls.length, drawSpies[k].mock.calls.length]).toEqual([k, 0, 0]);
    }
    expect(stepSpies[STRING].mock.calls.length).toBeGreaterThan(0);
  });
});

describe('V4-BR1.14: 毎コマの組み合わせ', () => {
  it('V4-BR1.14: the cues the leave request gave come first, then the cues of the world step, in one list', () => {
    (PREY_BEHAVIORS[STRING] as { leave?: unknown }).leave = jest.fn(() => 'flap');
    jest.spyOn(PREY_BEHAVIORS[STRING], 'step').mockReturnValue({ cue: 'tick', done: false });
    const w = make([step(0, STRING, { count: 2, displaySeconds: 1, intervalSec: 0, spreadSec: 0 })]);
    let atTimeout: SoundCue[] | null = null;
    simulate(w, 500, half, (f) => {
      if (f.before.phase === 'counting' && f.after.phase === 'draining') {
        atTimeout = f.cues;
        return true;
      }
    });
    expect(atTimeout).toEqual([
      { kind: STRING, cue: 'flap' },
      { kind: STRING, cue: 'flap' },
      { kind: STRING, cue: 'tick' },
      { kind: STRING, cue: 'tick' },
    ]);
  });

  it('V4-BR1.14: a frame with no request returns the cues of the world step as they are (the same list the world made)', () => {
    jest.spyOn(PREY_BEHAVIORS[STRING], 'step').mockReturnValue({ cue: 'tick', done: false });
    const w = make([step(0, STRING, { count: 1, displaySeconds: 30, intervalSec: 0, spreadSec: 0 })]);
    const seen: SoundCue[][] = [];
    simulate(w, 20, half, (f) => {
      seen.push(f.cues);
    });
    expect(seen.some((c) => c.length === 1 && c[0].cue === 'tick')).toBe(true);
    expect(seen.every((c) => c.every((cue) => cue.cue === 'tick'))).toBe(true);
  });

  it('V4-BR1.14: a world with no order (made the present way) goes the same under stepFrame as under stepWorld', () => {
    const spec = [
      { kindId: STRING, count: 3, intervalSec: 1, spreadSec: 0.5, sizeScale: 1, speedScale: 1 },
      { kindId: MOUSE, count: 2, intervalSec: 1, spreadSec: 0.5, sizeScale: 1, speedScale: 1 },
    ];
    const a = createWorld({ specs: spec, field: tablet, isTablet: true, now: 0, rand: seeded(2) });
    const b = createWorld({ specs: spec, field: tablet, isTablet: true, now: 0, rand: seeded(2) });
    const ra = seeded(3);
    const rb = seeded(3);
    for (let i = 1; i <= 600; i += 1) {
      const cuesA = stepWorld(a, tablet, i * FRAME_MS, ra);
      const cuesB = stepFrame(b, tablet, i * FRAME_MS, rb);
      expect(cuesB).toEqual(cuesA);
    }
    expect(JSON.stringify(b)).toBe(JSON.stringify(a));
  });
});

describe('V4-BR1.12: 使えない段・使えない時刻', () => {
  it('V4-BR1.12: steps that are all unusable bring out nothing, keep the order at the start, and do not throw for many frames', () => {
    const w = make([step(0, 'dragon'), step(1, STRING, { count: 0 }), step(2, MOUSE, { displaySeconds: 0 })]);
    expect(() => simulate(w, 300, half, () => undefined)).not.toThrow();
    expect(w.agents.filter((a) => a.phase === 'out')).toHaveLength(0);
    expect(w.sequenceCursor).toEqual({ position: 0, phase: 'idle', deadlineAt: null });
  });

  it('V4-BR1.12: an unusable step in front is skipped and the next usable one is begun', () => {
    const w = make([step(0, 'dragon'), step(1, STRING, { count: 2, intervalSec: 0, spreadSec: 0 })]);
    simulate(w, 50, half, () => undefined);
    expect(w.sequenceCursor!.position).toBe(1);
    expect(w.agents.some((a) => a.phase === 'out')).toBe(true);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, 'x', undefined])('V4-BR1.13: a time of %p changes neither the order nor the prey, and does not throw', (bad) => {
    const w = make([step(0, STRING, { count: 2, intervalSec: 0, spreadSec: 0 })]);
    simulate(w, 30, half, () => undefined);
    const before = JSON.stringify({ cursor: w.sequenceCursor, agents: w.agents, first: w.firstShownAt });
    expect(() => stepFrame(w, tablet, bad as never, half)).not.toThrow();
    expect(JSON.stringify({ cursor: w.sequenceCursor, agents: w.agents, first: w.firstShownAt })).toBe(before);
  });
});

describe('V4-NFR6.3: 長い間のあとの 1 コマ', () => {
  it('V4-NFR6.3: after the app was away for a very long time, one frame moves the order by one phase only, and asks to leave once', () => {
    const w = make([step(0, STRING, { count: 2, displaySeconds: 5, intervalSec: 0, spreadSec: 0 }), step(1, MOUSE, { count: 1 })]);
    let now = 0;
    for (let i = 1; i <= 40; i += 1) {
      now = i * FRAME_MS;
      stepFrame(w, tablet, now, half);
    }
    expect(w.sequenceCursor!.phase).toBe('counting');
    now += 1e7; // 長い間
    stepFrame(w, tablet, now, half);
    expect(w.sequenceCursor!.phase).toBe('draining');
    expect(w.sequenceCursor!.position).toBe(0);
    const marked = w.agents.filter((a) => a.kind === STRING && a.leaveRequested === true).length;
    expect(marked).toBeGreaterThan(0);
  });
});
