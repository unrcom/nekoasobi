import { birdHopBehavior, birdPose, type BirdState } from '../../src/prey/behaviors/birdHop';
import { BIRD_MOTION, BIRD_SIZE } from '../../src/prey/kinds/birdJoint';
import { PREY_KIND_IDS } from '../../src/prey/kinds';
import type { World } from '../../src/prey/types';
import { createWorld, stepWorld, touchWorld } from '../../src/prey/engine/world';
import { MOTION } from '../../src/prey/behaviors/toyMotion';
import { evenly, specsOf } from '../helpers/preyCounts';

const tablet = { width: 1024, height: 768 };
const phone = { width: 390, height: 844 };
const STEP_MS = 16;
const bird = birdHopBehavior(BIRD_MOTION);
/** いつも真ん中の値を返す乱数（向きを振らない・範囲の真ん中を選ぶ） */
const middle = () => 0.5;

/** 画面の真ん中で止まっている（次のフレームで跳ねる）小鳥を作る。 */
function restingBird(at = { x: 512, y: 384 }, heading = 0, now = 0): BirdState {
  const state = bird.create({ field: tablet, isTablet: true, scale: BIRD_SIZE.tablet, now, rand: middle });
  Object.assign(state, { mode: 'rest', x: at.x, y: at.y, heading, restUntil: now, entering: false });
  return state;
}

/** from から ms だけ、1 フレームずつ進める。返した合図を集める。 */
function run(state: BirdState, field: typeof tablet, from: number, ms: number, rand: () => number = middle) {
  const cues: string[] = [];
  let now = from;
  for (let t = 0; t < ms; t += STEP_MS) {
    now += STEP_MS;
    const { cue } = bird.step(state, field, now, STEP_MS / 1000, rand);
    if (cue) cues.push(cue);
  }
  return { now, cues };
}

describe('小鳥 (FR2.1〜FR2.8)', () => {
  it('is one of the kinds, with its numbers in the definition and the phone scale (FR1.4, FR2.7, FR2.8)', () => {
    expect(PREY_KIND_IDS).toContain('bird');
    expect(BIRD_MOTION).toMatchObject({ hopLength: 40, hopMs: 150, restMs: [300, 900], noticeRadius: 150, fleeSpeed: 900, edgeTurn: 40 });
    expect(BIRD_SIZE.phone).toBeLessThan(BIRD_SIZE.tablet);
    const p = createWorld({ specs: specsOf(evenly(5)), field: phone, isTablet: false, now: 0, rand: middle });
    const t = createWorld({ specs: specsOf(evenly(5)), field: tablet, isTablet: true, now: 0, rand: middle });
    const sizeOf = (w: World) => (w.agents.find((a) => a.kind === 'bird')!.state as BirdState).size;
    expect(sizeOf(p)).toBe(BIRD_SIZE.phone);
    expect(sizeOf(t)).toBe(BIRD_SIZE.tablet);
  });

  it('hops 40 pt in 0.15 s, then rests 0.3 to 0.9 s, with a hop sound (FR2.1, FR2.6)', () => {
    const state = restingBird();
    const first = bird.step(state, tablet, 16, 0.016, middle);
    expect(first.cue).toBe('hop');
    expect(state.mode).toBe('hop');
    // 跳ねの途中は浮いていて、0.15 秒で着地する
    bird.step(state, tablet, 16 + 75, 0.016, middle);
    expect(birdPose(state, 16 + 75).lift).toBeCloseTo(1);
    bird.step(state, tablet, 16 + 150, 0.016, middle);
    expect(state.mode).toBe('rest');
    expect(Math.hypot(state.x - 512, state.y - 384)).toBeCloseTo(40);
    expect(state.restUntil - (16 + 150)).toBe(600);

    // 止まる時間は 0.3〜0.9 秒の中から選ぶ
    for (const r of [0, 0.999]) {
      const s = restingBird();
      bird.step(s, tablet, 16, 0.016, middle);
      bird.step(s, tablet, 200, 0.016, () => r);
      expect(s.restUntil - 200).toBeGreaterThanOrEqual(300);
      expect(s.restUntil - 200).toBeLessThanOrEqual(900);
    }
  });

  it('flees from a touch within 150 pt, but not from one farther away (FR2.2)', () => {
    const near = restingBird();
    expect(bird.react!(near, { x: 512 + 149, y: 384 }, tablet, 0, middle)).toBe('flap');
    expect(near.mode).toBe('flee');

    const far = restingBird();
    expect(bird.react!(far, { x: 512 + 151, y: 384 }, tablet, 0, middle)).toBeNull();
    expect(far.mode).toBe('rest');
  });

  it('is caught for 0.4 s when the touch hits it, then flees with a flap (FR2.2, FR4.2)', () => {
    const w = createWorld({ specs: specsOf(evenly(5)), field: tablet, isTablet: true, now: 0, rand: middle });
    stepWorld(w, tablet, 0, middle); // 1 コマ進めて、獲物を出す（待っている獲物には当たらない）
    const state = w.agents.find((a) => a.kind === 'bird')!.state as BirdState;
    Object.assign(state, restingBird({ x: 300, y: 300 }, 0, 1_000));
    const result = touchWorld(w, { x: 310, y: 300 }, tablet, 1_000, middle);
    expect(result.hit).toBe(true);
    expect(w.ripples).toHaveLength(1);
    expect(state.mode).toBe('caught');
    expect(state.caughtUntil).toBe(1_000 + MOTION.catchMs);

    const { cues } = run(state, tablet, 1_000, MOTION.catchMs - 20);
    expect(state.mode).toBe('caught');
    expect(state.x).toBe(300);
    expect(cues).toEqual([]);
    const after = run(state, tablet, 1_000 + MOTION.catchMs - 20, 40);
    expect(after.cues).toEqual(['flap']);
    expect(state.mode).toBe('flee');
    // 触れた位置（右）から離れる向き（左）へ逃げる
    expect(state.vx).toBeLessThan(0);
  });

  it('flies away from the touch at 900 pt/s and leaves the screen (FR2.3)', () => {
    const state = restingBird({ x: 400, y: 400 });
    bird.react!(state, { x: 400 - 60, y: 400 - 80 }, tablet, 0, middle);
    expect(Math.hypot(state.vx, state.vy)).toBeCloseTo(900);
    // 触れた位置（左上）から離れる向き（右下）
    expect(state.vx).toBeCloseTo(900 * 0.6);
    expect(state.vy).toBeCloseTo(900 * 0.8);
    const x0 = state.x;
    bird.step(state, tablet, 100, 0.1, middle);
    expect(state.x - x0).toBeCloseTo(54);
    run(state, tablet, 100, 2_000);
    expect(state.mode).toBe('away');
    expect(bird.isVisible(state)).toBe(false);
    expect(bird.isOnScreen(state, tablet)).toBe(false);
  });

  it('walks sideways mostly: without the climb chance it hops straight to the side it faces', () => {
    for (const heading of [0, Math.PI, 0.6, Math.PI - 0.6]) {
      const s = restingBird({ x: 512, y: 384 }, heading);
      bird.step(s, tablet, 16, 0.016, middle);
      expect(s.hopTo.y).toBeCloseTo(384);
      expect(s.hopTo.x - 512).toBeCloseTo(Math.cos(heading) >= 0 ? 40 : -40);
    }
  });

  it('now and then goes diagonally for 2 to 4 hops toward the side it faces, up or down at random', () => {
    for (const [pick, sign] of [[0.1, -1], [0.9, 1]] as const) {
      const s = restingBird({ x: 300, y: 384 }, 0);
      const rises: number[] = [];
      let now = 0;
      // 斜めを始める見込みに入る値 → 回数（真ん中の 3 回）→ 上か下か
      const first = [0, 0.5, pick];
      let n = 0;
      const rand = () => (n < first.length ? first[n++] : 0.5);
      for (let i = 0; i < 4; i += 1) {
        now = Math.max(now + STEP_MS, s.restUntil);
        const from = { x: s.x, y: s.y };
        bird.step(s, tablet, now, 0.016, rand);
        rises.push(s.hopTo.y - from.y);
        expect(s.hopTo.x).toBeGreaterThan(from.x);
        now += BIRD_MOTION.hopMs;
        bird.step(s, tablet, now, 0.016, middle);
      }
      for (const rise of rises.slice(0, 3)) expect(rise).toBeCloseTo(sign * 40 * Math.SQRT1_2);
      expect(rises[3]).toBeCloseTo(0);
    }
  });

  it('over a long walk, most hops are sideways; the diagonal ones are about one in ten, both up and down', () => {
    let x = 7;
    const rand = () => (x = (x * 16807) % 2147483647) / 2147483647;
    const s = restingBird({ x: 512, y: 600 }, 0);
    let now = 0;
    let up = 0;
    let down = 0;
    const hops = 4000;
    for (let i = 0; i < hops; i += 1) {
      now = Math.max(now + STEP_MS, s.restUntil);
      bird.step(s, tablet, now, 0.016, rand);
      const rise = s.hopTo.y - s.hopFrom.y;
      if (rise < -1e-6) up += 1;
      else if (rise > 1e-6) down += 1;
      now += BIRD_MOTION.hopMs;
      bird.step(s, tablet, now, 0.016, rand);
    }
    expect((up + down) / hops).toBeGreaterThan(0.05);
    expect((up + down) / hops).toBeLessThan(0.16);
    expect(up).toBeGreaterThan(hops * 0.02);
    expect(down).toBeGreaterThan(hops * 0.02);
  });

  it('turns around at 40 pt from a screen edge while walking (FR2.4)', () => {
    // 左の端の近くで、左を向いて止まっている
    const left = restingBird({ x: 60, y: 384 }, Math.PI);
    bird.step(left, tablet, 16, 0.016, middle);
    expect(left.hopTo.x).toBeCloseTo(100);
    expect(left.dir).toBe(1);

    // 下の端の近くで、斜め下へ跳ねている途中（スマートフォンの画面）：上へ折り返し、続きの斜めも上向きになる
    const bottom = restingBird({ x: 200, y: phone.height - 50 });
    Object.assign(bottom, { climbLeft: 3, climbDir: 1 });
    bird.step(bottom, phone, 16, 0.016, middle);
    expect(bottom.hopTo.y).toBeCloseTo(phone.height - 50 - 40 * Math.sin(Math.PI / 4));
    expect(bottom.climbDir).toBe(-1);

    // 1 分歩き回っても、端から 40 点より外へは出ない
    const walker = restingBird({ x: 100, y: 100 }, Math.PI * 1.25);
    let x = 0.13;
    const wobble = () => (x = (x * 9301 + 49297) % 233280) / 233280;
    let now = 0;
    for (let i = 0; i < 3_750; i += 1) {
      now += STEP_MS;
      bird.step(walker, tablet, now, STEP_MS / 1000, wobble);
      expect(walker.x).toBeGreaterThanOrEqual(40 - 1e-9);
      expect(walker.x).toBeLessThanOrEqual(tablet.width - 40 + 1e-9);
      expect(walker.y).toBeGreaterThanOrEqual(40 - 1e-9);
      expect(walker.y).toBeLessThanOrEqual(tablet.height - 40 + 1e-9);
    }
  });

  it.each([0, 0.999])('finishes (done) when it has fled off-screen, then walks back in from an edge when it appears again (FR2.5, rand %p)', (r) => {
    const state = restingBird({ x: 980, y: 384 });
    bird.react!(state, { x: 900, y: 384 }, tablet, 0, middle);
    let now = 0;
    let done = false;
    while (state.mode === 'flee') {
      now += STEP_MS;
      done = bird.step(state, tablet, now, STEP_MS / 1000, () => r).done;
    }
    // 画面の外へ出きったら、出きった（次に出る時刻は世界が決める。待ちの長さは world.test.ts の BR1.3 で確かめる）
    expect(done).toBe(true);
    expect(state.mode).toBe('away');
    expect(bird.isVisible(state)).toBe(false);
    // 出る時刻になったら（appear）端に立ち、跳ねて画面に入ってくる
    bird.appear(state, tablet, now, () => r);
    let seenAt: number | null = null;
    for (let t = now; t < now + 3_000; t += STEP_MS) {
      bird.step(state, tablet, t, STEP_MS / 1000, () => r);
      if (seenAt === null && bird.isOnScreen(state, tablet)) seenAt = t;
    }
    expect(seenAt).not.toBeNull();
    expect(['hop', 'rest']).toContain(state.mode);
  });

  it.each([
    ['tablet', tablet],
    ['phone', phone],
    ['landscape phone', { width: 800, height: 400 }],
  ])('never gets lost outside the screen while coming in: 2000 entrances all end up inside (%s)', (_name, field) => {
    let seed = 7;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) % 4294967296;
      return seed / 4294967296;
    };
    let lost = 0;
    for (let n = 0; n < 2000; n += 1) {
      const state = bird.create({ field, isTablet: false, scale: BIRD_SIZE.phone, now: 0, rand });
      bird.appear(state, field, 0, rand);
      for (let t = 0; t < 40_000; t += STEP_MS) bird.step(state, field, t + STEP_MS, STEP_MS / 1000, rand);
      const outside = state.x < 0 || state.x > field.width || state.y < 0 || state.y > field.height;
      if (outside || state.entering) lost += 1;
    }
    expect(lost).toBe(0);
  });

  it('comes in from an edge when the world tells it to appear (BR1.6)', () => {
    const state = bird.create({ field: tablet, isTablet: true, scale: 1.6, now: 0, rand: middle });
    expect(bird.isVisible(state)).toBe(false);
    bird.appear(state, tablet, 100, middle);
    bird.step(state, tablet, 116, 0.016, middle);
    expect(bird.isVisible(state)).toBe(true);
  });

  it('ignores touches while it is away, and does not lengthen the catch (edge cases)', () => {
    const away = bird.create({ field: tablet, isTablet: true, scale: 1.6, now: 0, rand: middle });
    expect(bird.distanceTo(away, { x: 0, y: 0 })).toBe(Number.POSITIVE_INFINITY);
    expect(bird.react!(away, { x: away.x, y: away.y }, tablet, 0, middle)).toBeNull();
    expect(away.mode).toBe('away');

    const caught = restingBird();
    bird.startle(caught, { x: 512, y: 384 }, tablet, 1_000, middle);
    bird.startle(caught, { x: 512, y: 384 }, tablet, 1_200, middle);
    expect(caught.caughtUntil).toBe(1_000 + MOTION.catchMs);
    // 真上に触れられたときも、どこかへ逃げる
    run(caught, tablet, 1_000, 500);
    expect(Math.hypot(caught.vx, caught.vy)).toBeCloseTo(900);
  });
});

describe('V4-BR3.2: 小鳥の位置の動き（birdHop）の去る動き', () => {
  const centre = { x: 512, y: 384 };

  it('V4-BR3.2: a bird that hops or rests flies away from the centre of the world at the flee speed and flaps, wherever it is (react would not notice a finger so far away)', () => {
    for (const mode of ['hop', 'rest'] as const) {
      const state = restingBird({ x: 900, y: 100 });
      state.mode = mode;
      expect(bird.react!(restingBird({ x: 900, y: 100 }), centre, tablet, 0, middle)).toBeNull();
      expect([mode, bird.leave!(state, tablet, 0, middle)]).toEqual([mode, 'flap']);
      expect(state.mode).toBe('flee');
      const d = Math.hypot(900 - centre.x, 100 - centre.y);
      expect(state.vx).toBeCloseTo(((900 - centre.x) / d) * 900, 6);
      expect(state.vy).toBeCloseTo(((100 - centre.y) / d) * 900, 6);
      expect(state.dir).toBe(1);
    }
  });

  it('V4-BR3.2: a bird just at the centre still flies off (in the walking direction), not with a speed of 0', () => {
    const state = restingBird(centre, Math.PI);
    expect(bird.leave!(state, tablet, 0, middle)).toBe('flap');
    expect(Math.hypot(state.vx, state.vy)).toBeCloseTo(900);
    expect(state.vx).toBeLessThan(0);
  });

  it('V4-BR3.2: a bird that is away, caught or flying is not changed and gives no sound', () => {
    for (const mode of ['away', 'caught', 'flee'] as const) {
      const state = restingBird({ x: 300, y: 300 });
      Object.assign(state, { mode, vx: 5, vy: 6, caughtUntil: 99_999 });
      const before = { ...state };
      expect([mode, bird.leave!(state, tablet, 0, middle)]).toEqual([mode, null]);
      expect(state).toEqual(before);
    }
  });

  it('V4-BR3.2: a bird that was told to leave goes out of the screen and is done once (no catch is made)', () => {
    const state = restingBird({ x: 300, y: 300 });
    bird.leave!(state, tablet, 0, middle);
    let done = 0;
    let now = 0;
    for (let t = 0; t < 5_000 && done === 0; t += STEP_MS) {
      now += STEP_MS;
      if (bird.step(state, tablet, now, STEP_MS / 1000, middle).done) done += 1;
    }
    expect(done).toBe(1);
    expect(state.mode).toBe('away');
  });

  it('V4-BR3.2: the body size handed to leave is kept', () => {
    const state = restingBird();
    bird.leave!(state, tablet, 0, middle, 2.2);
    expect(state.size).toBe(2.2);
  });
});
