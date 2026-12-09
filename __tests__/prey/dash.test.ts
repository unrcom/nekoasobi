import { BALL_NOTE_BASE, ballBehavior, type BallState } from '../../src/prey/behaviors/ball';
import { dashModifier, readDashParams, validateDashParams, type DashState } from '../../src/prey/behaviors/dash';
import { KEDAMA_NOTE_BASE, kedamaBehavior, type KedamaState } from '../../src/prey/behaviors/kedama';
import type { ModifiedState } from '../../src/prey/types';
import { DASH_USE, DT, FIELD, FULL, STEP_MS, ctxOf, makeNotes, seeded, seq, wrapped } from '../helpers/preyRig';

const ball = (extra: Record<string, unknown> = {}) => wrapped(ballBehavior, [DASH_USE(BALL_NOTE_BASE, extra)], 'ball');

/** 宙ではずんでいる玉に、走り出す部品をかぶせた獲物（動き回っている形）。 */
function dashingBall(extra: Record<string, unknown> = {}, x = 400, y = 300) {
  const m = ball(extra);
  const s = m.create(ctxOf()) as ModifiedState;
  Object.assign(s.inner as BallState, { phase: 'bounce', x, y, vx: 250, vy: 0, leaveAt: Number.POSITIVE_INFINITY });
  return { m, s, own: s.own as DashState, inner: s.inner as BallState };
}

function advance(m: ReturnType<typeof ball>, s: ModifiedState, seconds: number, start: number, rand = seeded(3)) {
  let now = start;
  let done = 0;
  for (let i = 0; i < Math.round(seconds * 60); i += 1) {
    now += STEP_MS;
    if (m.step(s, FIELD, now, DT, rand, 1, FULL).done) done += 1;
  }
  return { now, done };
}

describe('BR5.1: 止まり始める時', () => {
  test('出る → enter の間は動き回っていないので止まらない。動き回り始めたとき、止まる時刻 ＝ その時刻 ＋ 初めの待ち', () => {
    const m = ball({ firstWaitSec: [2, 2] });
    const s = m.create(ctxOf()) as ModifiedState;
    const own = s.own as DashState;
    m.appear(s, FIELD, 0, seq(0, 0, 0, 0, 0), 1, FULL);
    expect((s.inner as BallState).phase).toBe('enter');
    expect(own.nextStopAt).toBeNull();
    let now = 0;
    let roamStart = -1;
    for (let i = 0; i < 600; i += 1) {
      now += STEP_MS;
      m.step(s, FIELD, now, DT, seq(0.9), 1, FULL);
      expect(own.phase).toBe('normal');
      if (roamStart < 0 && (s.inner as BallState).phase === 'bounce') {
        roamStart = now;
        expect(own.nextStopAt).toBeCloseTo(now + 2000, 3);
        break;
      }
    }
    expect(roamStart).toBeGreaterThan(0);
  });

  test('決めた時刻の前には止まらない。時刻を過ぎて、床ではずんだコマで、見込み 1 なら止まる（宙では止まらない）', () => {
    const { m, s, own } = dashingBall({ firstWaitSec: [1, 1] });
    own.wasRoaming = true;
    own.nextStopAt = 5000;
    let now = 0;
    for (let i = 0; i < 200; i += 1) {
      now += STEP_MS;
      m.step(s, FIELD, now, DT, seeded(2), 1, FULL);
      if (now < 5000) expect(own.phase).toBe('normal');
    }
    // 5000 ミリ秒を過ぎたあと、止まっていたら、玉は床の上にいる（床ではずんだコマで止まる）
    let stopped = false;
    for (let i = 0; i < 60 * 30 && !stopped; i += 1) {
      now += STEP_MS;
      m.step(s, FIELD, now, DT, seeded(2), 1, FULL);
      if (own.phase === 'stop') {
        stopped = true;
        expect(now).toBeGreaterThanOrEqual(5000);
        expect((s.inner as BallState).y + 28).toBeGreaterThan(FIELD.height - 40); // 床の上
      }
    }
    expect(stopped).toBe(true);
  });

  test('見込みに外れたら、止まる時刻を「次の待ち」だけ先に延ばす（見込み 0 なら、止まらない）', () => {
    const { m, s, own, inner } = dashingBall({ prob: 0, nextWaitSec: [4, 4] });
    own.wasRoaming = true;
    own.nextStopAt = 0;
    Object.assign(inner, { y: 1000 - 28 - 1, vy: 300 });
    m.step(s, FIELD, 100, DT, seq(0.5), 1, FULL);
    expect(own.phase).toBe('normal');
    expect(own.nextStopAt).toBeCloseTo(100 + 4000, 3);
  });

  test('出ていく（leave）・逃げる間は、動き回っていないので止まらない', () => {
    const { m, s, own, inner } = dashingBall();
    inner.phase = 'leave';
    own.nextStopAt = 0;
    own.wasRoaming = true;
    let now = 0;
    for (let i = 0; i < 30; i += 1) {
      now += STEP_MS;
      m.step(s, FIELD, now, DT, seq(0), 1, FULL);
      expect(own.phase).toBe('normal');
    }
  });
});

describe('BR5.2: 止まる（位置も向きも変わらず、中の時計も止まる）', () => {
  function stopped() {
    const r = dashingBall();
    r.own.phase = 'stop';
    r.own.phaseStartedAt = 1000;
    r.own.stopUntil = 3000;
    r.own.wasRoaming = true;
    return r;
  }

  test('止まっている間は、位置・速さが変わらず、中の動きを進めない', () => {
    const { m, s, inner } = stopped();
    const before = { x: inner.x, y: inner.y, vx: inner.vx, vy: inner.vy };
    let now = 1000;
    for (let i = 0; i < 60; i += 1) {
      now += STEP_MS;
      expect(m.step(s, FIELD, now, DT, seeded(1), 1, FULL)).toEqual({ cue: null, done: false });
    }
    expect({ x: inner.x, y: inner.y, vx: inner.vx, vy: inner.vy }).toEqual(before);
  });

  test('timeOffset ＝ pausedMs ＋（stop なら、今の時刻 − 止まり始めた時刻）。止まり終えたコマで戻らない', () => {
    const { own } = stopped();
    own.pausedMs = 700;
    expect(dashModifier.timeOffset?.(own, 1500)).toBe(700 + 500);
    // 止まり終えて dash になったあと：足した分だけ。差は変わらない（連続）
    own.phase = 'normal';
    own.pausedMs = 700 + 2000;
    own.phaseStartedAt = null;
    expect(dashModifier.timeOffset?.(own, 3000)).toBe(2700);
  });

  test('止まる長さが過ぎたら、止まっていた長さを合計に足して、走り出す（dash）', () => {
    const { m, s, own } = stopped();
    m.step(s, FIELD, 3000 + 1, DT, seeded(1), 1, FULL);
    expect(own.pausedMs).toBeGreaterThanOrEqual(2000);
    expect(own.phase).toBe('dash');
  });

  test('止まったあとに当てても、中の 0.4 秒は 0.4 秒のまま（止まっていた分を引いた時計で伝える）', () => {
    const { m, s, own, inner } = stopped();
    m.step(s, FIELD, 3001, DT, seeded(1), 1, FULL); // 走り出す
    m.startle(s, { x: 450, y: 300 }, FIELD, 3100, seeded(1), 1);
    expect(inner.phase).toBe('caught');
    expect(inner.caughtUntil - (3100 - own.pausedMs)).toBeCloseTo(400, 3);
    // 世界の時刻で 0.4 秒たつと、逃げ始める
    let now = 3100;
    for (let i = 0; i < 40; i += 1) {
      now += STEP_MS;
      m.step(s, FIELD, now, DT, seeded(1), 1, FULL);
    }
    expect(inner.phase).toBe('flee');
  });

  test('出る（appear）のとき、止まっていた長さの合計を 0 に戻す。2 回目に出ても、ボールが出ていくまで 10〜16 秒', () => {
    const { m, s, own, inner } = stopped();
    own.pausedMs = 8000;
    m.appear(s, FIELD, 20_000, seq(0, 0.5, 0.5, 0.5, 0.5), 1, FULL);
    expect(own.pausedMs).toBe(0);
    expect(own.phase).toBe('normal');
    expect(inner.leaveAt - 20_000).toBeGreaterThanOrEqual(10_000);
    expect(inner.leaveAt - 20_000).toBeLessThanOrEqual(16_000);
  });
});

describe('BR5.3: 急に走り出す（2.5 倍から 1 秒で 1 倍に戻る）', () => {
  function startDash() {
    const r = dashingBall({}, 100, 300);
    r.own.phase = 'stop';
    r.own.phaseStartedAt = 0;
    r.own.stopUntil = 1000;
    r.own.wasRoaming = true;
    return r;
  }

  test('走り出した直後の 1 コマの動きが、同じ状態から倍率 1 で動かした長さの 2.5 倍', () => {
    const { m, s, inner } = startDash();
    const x0 = inner.x;
    const baseline = { ...inner };
    ballBehavior.step(baseline, FIELD, 1001, DT, seeded(1), 1);
    m.step(s, FIELD, 1001, DT, seeded(1), 1, FULL);
    const ratio = (inner.x - x0) / (baseline.x - x0);
    expect(ratio).toBeGreaterThan(2.3);
    expect(ratio).toBeLessThan(2.7);
  });

  test('1 秒後に倍率 1 になって normal に戻り、次に止まる時刻が決まる', () => {
    const { m, s, own } = startDash();
    let now = 1000;
    for (let i = 0; i < 80; i += 1) {
      now += STEP_MS;
      m.step(s, FIELD, now, DT, seq(0.9), 1, FULL);
    }
    expect(own.phase === 'normal' || own.phase === 'stop').toBe(true);
    expect(own.nextStopAt === null || own.nextStopAt > 1000).toBe(true);
  });
});

describe('BR5.4: 走り出しをやめる時', () => {
  test('走り出しの途中に、中の動きが動き回らなくなったら（出ていく）、倍率が残らず normal に戻る', () => {
    const { m, s, own, inner } = dashingBall();
    own.phase = 'dash';
    own.phaseStartedAt = 0;
    own.wasRoaming = true;
    inner.phase = 'leave';
    m.step(s, FIELD, 100, DT, seeded(1), 1, FULL);
    expect(own.phase).toBe('normal');
  });

  test('止まっている最中に当てると、止めを解いて、0.4 秒止まってから逃げる', () => {
    const { m, s, own, inner } = dashingBall();
    own.phase = 'stop';
    own.phaseStartedAt = 1000;
    own.stopUntil = 3000;
    m.startle(s, { x: 450, y: 300 }, FIELD, 1500, seeded(1), 1);
    expect(own.phase).toBe('normal');
    expect(own.pausedMs).toBe(500);
    expect(inner.phase).toBe('caught');
  });
});

describe('BR3.6: 部品の時計は実際の時刻（速さの倍率で変わらない）', () => {
  test('止まる長さは 1〜3 秒。進める時間が 2 倍のコマでも、止まる長さは変わらない', () => {
    for (const factor of [1, 2]) {
      const { m, s, own, inner } = dashingBall({ firstWaitSec: [0, 0] });
      own.wasRoaming = true;
      own.nextStopAt = 0;
      Object.assign(inner, { y: 1000 - 28 - 1, vy: 300 });
      m.step(s, FIELD, 100, DT * factor, seq(0, 0), 1, FULL);
      expect(own.phase).toBe('stop');
      expect((own.stopUntil as number) - 100).toBeGreaterThanOrEqual(1000);
      expect((own.stopUntil as number) - 100).toBeLessThanOrEqual(3000);
    }
  });
});

describe('BR3.7: 部品が使う働き（requires）と数の確かめ', () => {
  test('requires は roaming・stopPoint。足りない動きにかぶせると、種類・部品・働きの名前入りのまちがい', () => {
    expect(dashModifier.requires).toEqual(['roaming', 'stopPoint']);
    const lacking = { ...ballBehavior, stopPoint: undefined } as never;
    expect(() => wrapped(lacking, [DASH_USE(40)], 'ball')).toThrow(/ball.*dash.*stopPoint/);
  });

  test('数のまちがい（見込み 1.5・長さが負・倍率 0.5）を、まとめて返す', () => {
    const errors = validateDashParams({ prob: 1.5, firstWaitSec: [-1, 2], nextWaitSec: [4, 8], dashFactor: 0.5 });
    expect(errors).toHaveLength(3);
    expect(errors.join('\n')).toMatch(/prob/);
    expect(errors.join('\n')).toMatch(/firstWaitSec/);
    expect(errors.join('\n')).toMatch(/dashFactor/);
    expect(validateDashParams({ prob: 1, firstWaitSec: [2, 5], nextWaitSec: [4, 8] })).toEqual([]);
    expect(readDashParams({ prob: 0.6 }).dashFactor).toBe(2.5);
  });
});

describe('T-N5: 走り出す部品の範囲の外の値（進める時間・今の時刻）', () => {
  test('進める時間 −1・NaN・Infinity は 0 として扱い、ログは 1 回。今の時刻が数でないとき、状態を変えない', () => {
    const notes = makeNotes();
    const { m, s, own, inner } = dashingBall();
    own.notes = notes;
    inner.notes = notes;
    const x = inner.x;
    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY]) m.step(s, FIELD, 100, bad, seeded(1), 1, FULL);
    expect(inner.x).toBe(x);
    expect(notes.codes[0]).toBe(BALL_NOTE_BASE + 1);
    expect(notes.count).toBe(1);
    m.step(s, FIELD, Number.NaN, DT, seeded(1), 1, FULL);
    expect(inner.x).toBe(x);
    expect(notes.codes.slice(0, notes.count)).toContain(BALL_NOTE_BASE + 2);
  });
});

describe('BR5.5: けだまの止まるのによい時（roam）', () => {
  test('けだまに走り出す部品をかぶせても、roam の間だけ止まる。入る（enter）の間は止まらない', () => {
    const m = wrapped(kedamaBehavior, [DASH_USE(KEDAMA_NOTE_BASE, { firstWaitSec: [0, 0] })], 'kedama');
    const s = m.create(ctxOf()) as ModifiedState;
    const own = s.own as DashState;
    m.appear(s, FIELD, 0, seeded(5), 1, FULL);
    let now = 0;
    let stoppedIn = '';
    for (let i = 0; i < 60 * 12; i += 1) {
      now += STEP_MS;
      m.step(s, FIELD, now, DT, seeded(i + 1), 1, FULL);
      if (own.phase === 'stop') {
        stoppedIn = (s.inner as KedamaState).phase;
        break;
      }
    }
    expect(stoppedIn).toBe('roam');
  });
});

describe('V4-BR3.6: 走り出す部品の去る動き（止まっている間は止まりをやめて、中の去る動きに任せる）', () => {
  /** 中の去る動きの呼ばれ方（受け取った時刻と体の大きさ）を残す、ボールの動き。 */
  function spyBall(cue: string | null = null) {
    const calls: { now: number; bodySize: number | undefined }[] = [];
    const inside = {
      ...ballBehavior,
      leave: (_state: unknown, _field: unknown, now: number, _rand: unknown, bodySize?: number) => {
        calls.push({ now, bodySize });
        return cue;
      },
    };
    const m = wrapped(inside as never, [DASH_USE(BALL_NOTE_BASE)], 'ball');
    const s = m.create(ctxOf()) as ModifiedState;
    return { m, s, own: s.own as DashState, calls };
  }

  test('V4-BR3.6: while stopped, the stop is ended, the time of the stop is added to pausedMs, and the inside leave gets the time of the inside clock (now − pausedMs)', () => {
    const { m, s, own, calls } = spyBall('tick');
    Object.assign(own, { phase: 'stop', phaseStartedAt: 1000, stopUntil: 5000, pausedMs: 300, nextStopAt: 9000 });
    expect(m.leave!(s, FIELD, 2500, seeded(1), 1.5)).toBe('tick');
    expect(own.phase).toBe('normal');
    expect(own.phaseStartedAt).toBeNull();
    expect(own.stopUntil).toBeNull();
    expect(own.pausedMs).toBe(300 + 1500);
    expect(own.nextStopAt).toBeNull();
    expect(calls).toEqual([{ now: 2500 - 1800, bodySize: 1.5 }]);
  });

  test('V4-BR3.6: while running (dash), the run goes on: the phase and its start time stay, and the inside leave is called with the inside clock', () => {
    const { m, s, own, calls } = spyBall();
    Object.assign(own, { phase: 'dash', phaseStartedAt: 1000, pausedMs: 200 });
    m.leave!(s, FIELD, 1500, seeded(1), 1);
    expect(own.phase).toBe('dash');
    expect(own.phaseStartedAt).toBe(1000);
    expect(own.pausedMs).toBe(200);
    expect(calls).toEqual([{ now: 1300, bodySize: 1 }]);
  });

  test('V4-BR3.6: in the normal phase it only clears the next stop time, and passes the leave inside', () => {
    const { m, s, own, calls } = spyBall();
    own.nextStopAt = 7000;
    m.leave!(s, FIELD, 1500, seeded(1), 1);
    expect(own.phase).toBe('normal');
    expect(own.nextStopAt).toBeNull();
    expect(own.pausedMs).toBe(0);
    expect(calls).toHaveLength(1);
  });

  test('V4-BR3.6: a time that is not a number changes nothing and the inside is not called (the log of the number is made once)', () => {
    const notes = makeNotes();
    const { m, s, own, calls } = spyBall();
    own.notes = notes;
    Object.assign(own, { phase: 'stop', phaseStartedAt: 1000, stopUntil: 5000 });
    const before = JSON.stringify(own);
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) expect(m.leave!(s, FIELD, bad, seeded(1), 1)).toBeNull();
    expect(calls).toHaveLength(0);
    expect(JSON.stringify({ ...own, notes: null })).toBe(JSON.stringify({ ...JSON.parse(before), notes: null }));
    expect(notes.codes[0]).toBe(BALL_NOTE_BASE + 2);
  });

  test('V4-BR3.4: an inside with no leave is not a failure: the stop is ended and the answer is null', () => {
    const bare = wrapped({ ...ballBehavior, leave: undefined } as never, [DASH_USE(BALL_NOTE_BASE)], 'ball');
    const s = bare.create(ctxOf()) as ModifiedState;
    const own = s.own as DashState;
    Object.assign(own, { phase: 'stop', phaseStartedAt: 1000, stopUntil: 5000 });
    expect(bare.leave!(s, FIELD, 2000, seeded(1), 1)).toBeNull();
    expect(own.phase).toBe('normal');
    expect(own.pausedMs).toBe(1000);
  });

  test('V4-BR3.6: a ball that was stopped when asked to leave goes out and finishes, and is not stopped again on the way (with the chance of stopping 1)', () => {
    const { m, s, own, inner } = dashingBall({ prob: 1, firstWaitSec: [0, 0], nextWaitSec: [0, 0] });
    own.wasRoaming = true;
    Object.assign(own, { phase: 'stop', phaseStartedAt: 0, stopUntil: 60_000, nextStopAt: 0 });
    m.leave!(s, FIELD, 1000, seeded(1), 1);
    expect(inner.phase).toBe('leave');
    let now = 1000;
    let done = 0;
    let stoppedAgain = false;
    for (let i = 0; i < 60 * 30 && done === 0; i += 1) {
      now += STEP_MS;
      if (m.step(s, FIELD, now, DT, seeded(i + 1), 1, FULL).done) done += 1;
      if (own.phase === 'stop') stoppedAgain = true;
    }
    expect(done).toBe(1);
    expect(stoppedAgain).toBe(false);
  });

  test('V4-BR3.6: the kedama (peek inside, dash outside) that is stopped is asked to leave: the stop ends and the kedama goes into its leave phase through the peek', () => {
    const m = wrapped(kedamaBehavior, [{ id: 'peek', params: { hideProb: 0.6, hideSec: [1, 2.5], staySec: [0.8, 2], peeks: [1, 3], comeOutProb: 0.35, noteBase: KEDAMA_NOTE_BASE } }, DASH_USE(KEDAMA_NOTE_BASE)], 'kedama');
    const s = m.create(ctxOf()) as ModifiedState;
    const own = s.own as DashState;
    const kedama = ((s.inner as ModifiedState).inner as KedamaState);
    Object.assign(kedama, { phase: 'roam', center: { x: 400, y: 500 } });
    Object.assign(own, { phase: 'stop', phaseStartedAt: 100, stopUntil: 9000 });
    m.leave!(s, FIELD, 600, seeded(1), 1);
    expect(own.phase).toBe('normal');
    expect(own.pausedMs).toBe(500);
    expect(kedama.phase).toBe('leave');
  });
});
