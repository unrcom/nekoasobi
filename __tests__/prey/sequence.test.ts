/**
 * 順番の決め（engine/sequence.ts。U2 の Step 4・5）。時刻・世界の様子は、すべて引数で渡す（実際の時計・乱数は使わない）。
 * 決まりの番号は rules.md の BR1.x。品質の要件は NFR1.2（読む回数）・NFR1.3（同じ物を返す）・NFR6.3（落ちない・1 コマ 1 局面）。
 */
import { createSequenceCursor, decideSequence } from '../../src/prey/engine/sequence';
import { PREY_KIND_IDS } from '../../src/prey/kinds';
import type { PlayStep } from '../../src/settings/types';
import type { SequenceCursor, SequencePhase, SequenceView } from '../../src/prey/types';
import { step } from '../helpers/sequenceSteps';

const [STRING, TAIL, TEASER, MOUSE, BIRD, BALL, KEDAMA] = PREY_KIND_IDS;

/** 世界の様子（入れ物のある種類は、7 種類すべて） */
const viewOf = (extra: Partial<SequenceView> = {}): SequenceView => ({ firstShownAt: null, outCount: 0, pooledKinds: PREY_KIND_IDS, ...extra });

const cursorOf = (phase: SequencePhase, position = 0, deadlineAt: number | null = null): SequenceCursor => ({ position, phase, deadlineAt });

const STEPS = [step(0, STRING, { count: 3, displaySeconds: 10 }), step(1, MOUSE, { count: 1, displaySeconds: 20 }), step(2, BALL, { count: 5, displaySeconds: 30 })];

afterEach(() => jest.restoreAllMocks());

describe('V4-BR1.2: 遊びを始めるたびに、位置 0 の段から', () => {
  it('V4-BR1.2: the first state is position 0, idle, with no deadline, and the first frame starts the step at position 0', () => {
    const state = createSequenceCursor();
    expect(state).toEqual({ position: 0, phase: 'idle', deadlineAt: null });
    const d = decideSequence(state, STEPS, 1000, viewOf());
    expect(d.state).toEqual({ position: 0, phase: 'starting', deadlineAt: null });
    expect(d.request).toEqual({ type: 'activate', step: STEPS[0] });
    expect(d.skipped).toBe(0);
  });

  it('V4-BR1.2: every call makes a new state, and one play does not carry its position to the next play', () => {
    const first = createSequenceCursor();
    const second = createSequenceCursor();
    expect(second).not.toBe(first);
    // 前の遊びで、段 2 の counting まで進めた状態があっても、新しい遊びの状態は、位置 0 の idle
    const advanced: SequenceCursor = { position: 2, phase: 'counting', deadlineAt: 99_000 };
    expect(advanced).not.toEqual(createSequenceCursor());
    expect(decideSequence(createSequenceCursor(), STEPS, 0, viewOf()).request).toEqual({ type: 'activate', step: STEPS[0] });
  });

  it('V4-BR1.2: when the first step cannot be used, the first frame starts the first usable step instead of position 0', () => {
    const steps = [step(0, STRING, { count: 0 }), step(1, MOUSE)];
    const d = decideSequence(createSequenceCursor(), steps, 0, viewOf());
    expect(d.state.position).toBe(1);
    expect(d.request).toEqual({ type: 'activate', step: steps[1] });
  });
});

describe('V4-BR1.4: 見せる時間は、最初の 1 匹が出たコマから数える', () => {
  it('V4-BR1.4: starting does not count time while no prey has shown (the state is the same object, no request), even a very long time later', () => {
    const state = cursorOf('starting', 0);
    for (const now of [0, 5_000, 1e9]) {
      const d = decideSequence(state, STEPS, now, viewOf({ firstShownAt: null }));
      expect(d.state).toBe(state);
      expect(d.request).toBeNull();
    }
  });

  it('V4-BR1.4: when the first prey shows at a time, the deadline is that time plus the display seconds times 1000', () => {
    const d = decideSequence(cursorOf('starting', 0), STEPS, 7_000, viewOf({ firstShownAt: 6_500 }));
    expect(d.state).toEqual({ position: 0, phase: 'counting', deadlineAt: 16_500 }); // 6,500 + 10 × 1000
    expect(d.request).toBeNull();
    const second = decideSequence(cursorOf('starting', 1), STEPS, 7_000, viewOf({ firstShownAt: 6_500 }));
    expect(second.state.deadlineAt).toBe(26_500); // 段 1 は 20 秒
  });

  it('V4-BR1.4: the deadline is counted from the time of the first prey, not from the time of the frame that noticed it', () => {
    const early = decideSequence(cursorOf('starting', 0), STEPS, 6_500, viewOf({ firstShownAt: 6_500 }));
    const late = decideSequence(cursorOf('starting', 0), STEPS, 9_999, viewOf({ firstShownAt: 6_500 }));
    expect(late.state.deadlineAt).toBe(early.state.deadlineAt);
  });

  it('V4-BR1.4: a time that is not a number in the view counts as not shown yet', () => {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, undefined as unknown as null]) {
      const state = cursorOf('starting', 0);
      const d = decideSequence(state, STEPS, 100, viewOf({ firstShownAt: bad }));
      expect(d.state).toBe(state);
    }
  });
});

describe('V4-BR1.6: 時間切れで、去らせる頼みを 1 回だけ出す', () => {
  const counting = cursorOf('counting', 1, 20_000);

  it('V4-BR1.6: before the deadline nothing changes, and at the exact deadline and after it the step times out with one leave request', () => {
    const before = decideSequence(counting, STEPS, 19_999, viewOf());
    expect(before.state).toBe(counting);
    expect(before.request).toBeNull();
    for (const now of [20_000, 20_001, 90_000]) {
      const d = decideSequence(counting, STEPS, now, viewOf());
      expect(d.state).toEqual({ position: 1, phase: 'draining', deadlineAt: null });
      expect(d.request).toEqual({ type: 'leave', kindId: MOUSE });
    }
  });

  it('V4-BR1.6: the leave request is made once for a step, however many frames go by while draining', () => {
    let state: SequenceCursor = counting;
    const requests: unknown[] = [];
    for (let now = 19_000; now <= 40_000; now += 16) {
      const d = decideSequence(state, STEPS, now, viewOf({ outCount: 2 }));
      state = d.state;
      if (d.request !== null) requests.push(d.request);
    }
    expect(requests).toEqual([{ type: 'leave', kindId: MOUSE }]);
    expect(state.phase).toBe('draining');
  });

  it('V4-BR1.6: a time that goes back does not time out early (it only makes the timeout later)', () => {
    const d = decideSequence(counting, STEPS, 5_000, viewOf());
    expect(d.state).toBe(counting);
    expect(d.request).toBeNull();
    const later = decideSequence(counting, STEPS, 20_000, viewOf());
    expect(later.request).not.toBeNull();
  });
});

describe('V4-BR1.8: 出ている獲物が 0 匹になったら、次の段を始める', () => {
  const draining = cursorOf('draining', 0);

  it('V4-BR1.8: while some prey are out (even one that was touched and stopped) it keeps draining, and at 0 it starts the next position', () => {
    for (const outCount of [1, 2, 5]) {
      const d = decideSequence(draining, STEPS, 50_000, viewOf({ outCount }));
      expect(d.state).toBe(draining);
      expect(d.request).toBeNull();
    }
    const next = decideSequence(draining, STEPS, 50_000, viewOf({ outCount: 0 }));
    expect(next.state).toEqual({ position: 1, phase: 'starting', deadlineAt: null });
    expect(next.request).toEqual({ type: 'activate', step: STEPS[1] });
  });

  it('V4-BR1.8: the next step is asked to begin with that step\'s own count and display seconds', () => {
    const d = decideSequence(cursorOf('draining', 1), STEPS, 50_000, viewOf());
    expect(d.request).toEqual({ type: 'activate', step: expect.objectContaining({ kindId: BALL, count: 5, displaySeconds: 30 }) });
  });

  it('V4-BR1.8: a count of prey out that is below 0 counts as none out (it still goes on, and does not throw)', () => {
    const d = decideSequence(draining, STEPS, 50_000, viewOf({ outCount: -1 }));
    expect(d.state.phase).toBe('starting');
  });
});

describe('V4-BR1.9: 最後の段のあとは、最初の段に戻る', () => {
  it('V4-BR1.9: after the last step the next position is 0', () => {
    const d = decideSequence(cursorOf('draining', 2), STEPS, 0, viewOf());
    expect(d.state.position).toBe(0);
    expect(d.request).toEqual({ type: 'activate', step: STEPS[0] });
  });

  it('V4-BR1.9: a whole lap through the three steps comes back to position 0 and starts the first step again', () => {
    let state = createSequenceCursor();
    const started: number[] = [];
    let now = 0;
    let firstShownAt: number | null = null;
    for (let i = 0; i < 4_000 && started.length < 4; i += 1) {
      now += 100;
      const out = state.phase === 'draining' ? 0 : 1;
      const d = decideSequence(state, STEPS, now, viewOf({ firstShownAt, outCount: out }));
      state = d.state;
      if (d.request?.type === 'activate') {
        started.push(state.position);
        firstShownAt = null;
      } else if (state.phase === 'starting') {
        firstShownAt = now; // 出た（次のコマで counting に入る）
      }
    }
    expect(started).toEqual([0, 1, 2, 0]);
  });
});

describe('V4-BR1.10: 同じ種類が続いても、段が 1 つでも、同じように動く', () => {
  it('V4-BR1.10: two steps of the same kind next to each other wait for 0 prey, then the second starts with its own values', () => {
    const steps = [step(0, BALL, { count: 2, displaySeconds: 10 }), step(1, BALL, { count: 4, displaySeconds: 25 })];
    const waiting = decideSequence(cursorOf('draining', 0), steps, 0, viewOf({ outCount: 1 }));
    expect(waiting.request).toBeNull();
    const d = decideSequence(cursorOf('draining', 0), steps, 0, viewOf({ outCount: 0 }));
    expect(d.state.position).toBe(1);
    expect(d.request).toEqual({ type: 'activate', step: expect.objectContaining({ kindId: BALL, count: 4, displaySeconds: 25 }) });
  });

  it('V4-BR1.10: a single step starts itself again after it times out and its prey are gone', () => {
    const steps = [step(0, TAIL, { count: 3 })];
    const d = decideSequence(cursorOf('draining', 0), steps, 0, viewOf({ outCount: 0 }));
    expect(d.state).toEqual({ position: 0, phase: 'starting', deadlineAt: null });
    expect(d.request).toEqual({ type: 'activate', step: steps[0] });
    expect(d.skipped).toBe(0);
  });

  it('V4-BR1.10: with one step, the time-out asks to leave the kind of that same step', () => {
    const steps = [step(0, KEDAMA)];
    const d = decideSequence(cursorOf('counting', 0, 1000), steps, 1000, viewOf());
    expect(d.request).toEqual({ type: 'leave', kindId: KEDAMA });
  });
});

describe('V4-BR1.11: 順番が空でも、落ちず、何も頼まない', () => {
  it.each(['idle', 'starting', 'counting', 'draining'] as const)('V4-BR1.11: with no steps, a %s state is not changed and nothing is requested', (phase) => {
    const state = cursorOf(phase, 0, phase === 'counting' ? 0 : null);
    const d = decideSequence(state, [], 100, viewOf({ firstShownAt: 50, outCount: 0 }));
    expect(d.state).toBe(state);
    expect(d.request).toBeNull();
    expect(d.skipped).toBe(0);
  });

  it('V4-BR1.11: steps that are not an array (the wrong thing handed over) do not throw and request nothing', () => {
    for (const bad of [undefined, null, 'x', 5, {}]) {
      const state = createSequenceCursor();
      expect(() => decideSequence(state, bad as never, 0, viewOf())).not.toThrow();
      expect(decideSequence(state, bad as never, 0, viewOf()).request).toBeNull();
    }
  });
});

describe('V4-BR1.12: 使えない段は飛ばす', () => {
  const usable = step(9, STRING);

  it.each([
    ['a kind without a pool', step(0, 'dragon')],
    ['a count of 0', step(0, MOUSE, { count: 0 })],
    ['a count that is not a whole number', step(0, MOUSE, { count: 2.5 })],
    ['a count that is not a number', step(0, MOUSE, { count: Number.NaN })],
    ['a count that is a string', step(0, MOUSE, { count: '3' as unknown as number })],
    ['display seconds of 0', step(0, MOUSE, { displaySeconds: 0 })],
    ['negative display seconds', step(0, MOUSE, { displaySeconds: -5 })],
    ['display seconds that are not finite', step(0, MOUSE, { displaySeconds: Number.POSITIVE_INFINITY })],
    ['display seconds that are NaN', step(0, MOUSE, { displaySeconds: Number.NaN })],
  ])('V4-BR1.12: %s is skipped, the next usable step starts, and the number skipped is told', (_name, bad) => {
    const steps = [bad, usable];
    const d = decideSequence(createSequenceCursor(), steps, 0, viewOf());
    expect(d.state.position).toBe(1);
    expect(d.request).toEqual({ type: 'activate', step: usable });
    expect(d.skipped).toBe(1);
  });

  it('V4-BR1.12: a kind that is not in the list of pooled kinds is skipped even when its numbers are good', () => {
    const steps = [step(0, MOUSE), step(1, BIRD)];
    const d = decideSequence(createSequenceCursor(), steps, 0, viewOf({ pooledKinds: [BIRD] }));
    expect(d.state.position).toBe(1);
    expect(d.skipped).toBe(1);
  });

  it('V4-BR1.12: steps are skipped on the way to the next step too, and a skip can wrap around the end of the steps', () => {
    const steps = [step(0, STRING), step(1, MOUSE, { count: 0 }), step(2, BALL, { count: 0 })];
    const d = decideSequence(cursorOf('draining', 0), steps, 0, viewOf());
    expect(d.state.position).toBe(0); // 1 と 2 を飛ばして、最初へ戻る
    expect(d.skipped).toBe(2);
    expect(d.request).toEqual({ type: 'activate', step: steps[0] });
  });

  it('V4-BR1.12: when every step is skipped nothing is requested and the state is not changed (the number told is the steps looked at)', () => {
    const steps = [step(0, 'dragon'), step(1, MOUSE, { count: 0 }), step(2, BALL, { displaySeconds: 0 })];
    for (const phase of ['idle', 'draining'] as const) {
      const state = cursorOf(phase, 1);
      const d = decideSequence(state, steps, 0, viewOf());
      expect(d.state).toBe(state);
      expect(d.request).toBeNull();
      expect(d.skipped).toBe(3);
    }
  });

  it('V4-BR1.12: a step that is not an object (null, a number) is skipped and does not throw', () => {
    const steps = [null, 7, step(2, TEASER)] as unknown as PlayStep[];
    const d = decideSequence(createSequenceCursor(), steps, 0, viewOf());
    expect(d.state.position).toBe(2);
    expect(d.skipped).toBe(2);
  });

  it('V4-BR1.12: decideSequence does not warn by itself (it is pure; the caller leaves the warning)', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    decideSequence(createSequenceCursor(), [step(0, 'dragon')], 0, viewOf());
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('V4-BR1.13: 順番の決めは純粋', () => {
  it('V4-BR1.13: the same input gives the same answer, and the inputs are not changed (all of them are frozen)', () => {
    const steps = Object.freeze(STEPS.map((s) => Object.freeze({ ...s })));
    const cases: [SequenceCursor, SequenceView][] = [
      [cursorOf('idle'), viewOf()],
      [cursorOf('starting'), viewOf({ firstShownAt: 100 })],
      [cursorOf('counting', 1, 500), viewOf()],
      [cursorOf('draining', 2), viewOf()],
    ];
    for (const [state, view] of cases) {
      Object.freeze(state);
      Object.freeze(view);
      const a = decideSequence(state, steps, 600, view);
      const b = decideSequence(state, steps, 600, view);
      expect(b).toEqual(a);
    }
  });

  it('V4-BR1.13: it does not read the clock or the random number', () => {
    const now = jest.spyOn(Date, 'now');
    const random = jest.spyOn(Math, 'random');
    const timers = jest.spyOn(globalThis, 'setTimeout');
    for (const phase of ['idle', 'starting', 'counting', 'draining'] as const) {
      decideSequence(cursorOf(phase, 0, 0), STEPS, 5, viewOf({ firstShownAt: 1 }));
    }
    expect(now).not.toHaveBeenCalled();
    expect(random).not.toHaveBeenCalled();
    expect(timers).not.toHaveBeenCalled();
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 'x', undefined, null])(
    'V4-BR1.13: a time of %p changes nothing in any phase and requests nothing',
    (bad) => {
      for (const phase of ['idle', 'starting', 'counting', 'draining'] as const) {
        const state = cursorOf(phase, 0, 0);
        const d = decideSequence(state, STEPS, bad as number, viewOf({ firstShownAt: 1, outCount: 0 }));
        expect(d.state).toBe(state);
        expect(d.request).toBeNull();
        expect(d.skipped).toBe(0);
      }
    },
  );
});

describe('V4-NFR6.3: 長い間のあとの 1 コマで、進む局面は 1 つだけ', () => {
  it('V4-NFR6.3: after a very long gap, a counting state moves only to draining, then the next frame to starting, then counting', () => {
    const huge = 1e12;
    const first = decideSequence(cursorOf('counting', 0, 1_000), STEPS, huge, viewOf());
    expect(first.state.phase).toBe('draining');
    const second = decideSequence(first.state, STEPS, huge, viewOf({ outCount: 0 }));
    expect(second.state.phase).toBe('starting');
    expect(second.request?.type).toBe('activate');
    const third = decideSequence(second.state, STEPS, huge, viewOf({ firstShownAt: 5 }));
    expect(third.state.phase).toBe('counting');
    expect(third.request).toBeNull();
    // この 3 コマで、「去らせる」は 1 回、「始める」は 1 回
    expect([first.request?.type, second.request?.type, third.request?.type]).toEqual(['leave', 'activate', undefined]);
  });

  it('V4-NFR6.3: a position that is outside the steps (a state that does not fit the steps) does not throw and changes nothing', () => {
    for (const phase of ['starting', 'counting'] as const) {
      const state = cursorOf(phase, 99, 0);
      const d = decideSequence(state, STEPS, 100, viewOf({ firstShownAt: 1 }));
      expect(d.state).toBe(state);
      expect(d.request).toBeNull();
    }
  });

  it('V4-NFR6.3: a counting state with no deadline (not a number) does not time out', () => {
    const state: SequenceCursor = { position: 0, phase: 'counting', deadlineAt: null };
    expect(decideSequence(state, STEPS, 1e9, viewOf()).state).toBe(state);
  });
});

/** 段の並びを、段の読み取りの回数を数える仕掛けで包む（番号で読んだ回数。length は数えない） */
function countingSteps(steps: readonly PlayStep[]): { proxy: readonly PlayStep[]; reads: () => number } {
  let reads = 0;
  const proxy = new Proxy(steps as PlayStep[], {
    get(target, prop, receiver) {
      if (typeof prop === 'string' && /^\d+$/.test(prop)) reads += 1;
      return Reflect.get(target, prop, receiver);
    },
  });
  return { proxy, reads: () => reads };
}

describe('V4-NFR1.2: 1 回の呼びで、段を段の数より多く読まない', () => {
  const fourteen = (make: (i: number) => PlayStep): PlayStep[] => Array.from({ length: 14 }, (_, i) => make(i));

  it.each(['idle', 'starting', 'counting', 'draining'] as const)('V4-NFR1.2: in the %s phase, even when all 14 steps are unusable, a call reads at most 14 steps', (phase) => {
    const bad = fourteen((i) => step(i, 'dragon'));
    const { proxy, reads } = countingSteps(bad);
    decideSequence(cursorOf(phase, 3, 0), proxy, 10, viewOf({ firstShownAt: 1, outCount: 0 }));
    expect(reads()).toBeLessThanOrEqual(14);
  });

  it('V4-NFR1.2: the steps are looked through only when a step begins (idle and draining at 0), and one frame without a change reads at most 1 step', () => {
    const good = fourteen((i) => step(i, STRING));
    for (const [phase, view] of [
      ['starting', viewOf({ firstShownAt: null })],
      ['counting', viewOf()],
      ['draining', viewOf({ outCount: 3 })],
    ] as const) {
      const { proxy, reads } = countingSteps(good);
      decideSequence(cursorOf(phase, 5, 1e12), proxy, 10, view);
      expect(reads()).toBeLessThanOrEqual(1);
    }
    const idle = countingSteps(good);
    decideSequence(cursorOf('idle'), idle.proxy, 0, viewOf());
    expect(idle.reads()).toBe(1); // 先頭が使えるので、1 つ読んで止まる
  });

  it('V4-NFR1.2: when the steps are skipped, the number read is the number looked at (no loop inside a loop)', () => {
    const steps = fourteen((i) => (i < 9 ? step(i, 'dragon') : step(i, STRING)));
    const { proxy, reads } = countingSteps(steps);
    const d = decideSequence(cursorOf('idle'), proxy, 0, viewOf());
    expect(d.skipped).toBe(9);
    expect(reads()).toBe(10); // 飛ばした 9 つ ＋ 始めた 1 つ
  });
});

describe('V4-NFR1.3: 変わらないコマで、同じ状態の物と、共用の「頼みなし」を返す', () => {
  it('V4-NFR1.3: frames with no change give back the same state object and a null request, again and again', () => {
    const cases: [SequenceCursor, SequenceView, number][] = [
      [cursorOf('starting', 1), viewOf({ firstShownAt: null }), 1_000],
      [cursorOf('counting', 1, 20_000), viewOf(), 19_000],
      [cursorOf('draining', 1), viewOf({ outCount: 2 }), 30_000],
    ];
    for (const [state, view, now] of cases) {
      for (let i = 0; i < 5; i += 1) {
        const d = decideSequence(state, STEPS, now + i, view);
        expect(d.state).toBe(state);
        expect(d.request).toBeNull();
      }
    }
  });

  it('V4-NFR1.3: a frame that does change gives a new state object (the state in hand is never rewritten in place)', () => {
    const state = cursorOf('counting', 1, 20_000);
    const d = decideSequence(state, STEPS, 20_000, viewOf());
    expect(d.state).not.toBe(state);
    expect(state).toEqual({ position: 1, phase: 'counting', deadlineAt: 20_000 });
  });
});
