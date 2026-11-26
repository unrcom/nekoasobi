import type { BirdJointState } from '../../src/prey/behaviors/birdJoint';
import type { MouseAgentState } from '../../src/prey/behaviors/mouse';
import type { ToyAgentState } from '../../src/prey/behaviors/strand';
import { MOTION } from '../../src/prey/behaviors/toyMotion';
import { createWorld, stepWorld, touchWorld } from '../../src/prey/engine/world';
import { BIRD_SIZE } from '../../src/prey/kinds/bird';
import { PREY_BEHAVIORS, PREY_KIND_IDS, preyKindOf } from '../../src/prey/kinds';
import type { Agent, PreySpawnSpec, World } from '../../src/prey/types';

const tablet = { width: 1024, height: 768 };
const STEP_MS = 16;
const half = () => 0.5;

function spec(kindId: string, sizeScale: number, speedScale: number): PreySpawnSpec {
  return { kindId, count: 1, intervalSec: 0, spreadSec: 0, sizeScale, speedScale };
}

/** 間 0 秒の 1 匹の世界。作ったあと、最初のコマ（時刻 16）で出る。 */
function oneWorld(kindId: string, sizeScale = 1, speedScale = 1): World {
  return createWorld({ specs: [spec(kindId, sizeScale, speedScale)], field: tablet, isTablet: true, now: 0, rand: half });
}

/** 時刻 from から frames コマ進めて、最後の時刻を返す。 */
function run(world: World, from: number, frames: number, rand: () => number = half): number {
  let now = from;
  for (let i = 0; i < frames; i += 1) {
    now += STEP_MS;
    stepWorld(world, tablet, now, rand);
  }
  return now;
}

const mouseOf = (w: World) => (w.agents[0].state as MouseAgentState).mouse;

/** ネズミが 40 コマ（約 0.64 秒）で走った道のり。 */
function strideOf(world: World): number {
  run(world, 0, 41);
  return mouseOf(world).stride;
}

/** 体の大きさを当てた、当たる範囲の半径。 */
function radiusOf(a: Agent): number {
  return PREY_BEHAVIORS[a.kind].hitRadius(a.state, a.baseSize * a.sizeScale);
}

describe('大きさと速さの倍率 (FR5.5, FR5.6)', () => {
  it.each([...PREY_KIND_IDS])('BR3.1・BR3.2: with size 2x, the %s body and its hit radius are exactly 2x', (kindId) => {
    const one = oneWorld(kindId, 1).agents[0];
    const two = oneWorld(kindId, 2).agents[0];
    expect(two.baseSize * two.sizeScale).toBe(2 * one.baseSize);
    expect(radiusOf(two)).toBeCloseTo(2 * radiusOf(one), 9);
    if (kindId === 'string' || kindId === 'tail' || kindId === 'teaser') {
      const a = (one.state as ToyAgentState).toy;
      const b = (two.state as ToyAgentState).toy;
      expect(b.width).toBeCloseTo(2 * a.width, 9); // 太さ
      expect(b.segLen).toBeCloseTo(2 * a.segLen, 9); // 節の長さ（体の長さ）
    } else if (kindId === 'mouse') {
      expect(mouseOf({ agents: [two] } as World).size).toBeCloseTo(2 * mouseOf({ agents: [one] } as World).size, 9);
    } else {
      expect((two.state as BirdJointState).size).toBeCloseTo(2 * (one.state as BirdJointState).size, 9);
    }
  });

  it.each([...PREY_KIND_IDS])('BR3.1・BR3.2: with size 0.5x, the %s hit radius is half, and so is the lower limit of 36', (kindId) => {
    const one = oneWorld(kindId, 1).agents[0];
    const small = oneWorld(kindId, 0.5).agents[0];
    expect(radiusOf(small)).toBeCloseTo(0.5 * radiusOf(one), 9);
    if (kindId === 'string') expect(radiusOf(small)).toBe(18); // 36 の半分
  });

  it('BR3.3: size 2x does not change how far a prey goes in a second', () => {
    expect(strideOf(oneWorld('mouse', 2, 1))).toBeCloseTo(strideOf(oneWorld('mouse', 1, 1)), 6);
  });

  it('BR4.1: speed 2x doubles how far a prey goes, and 0.5x halves it', () => {
    const base = strideOf(oneWorld('mouse', 1, 1));
    expect(base).toBeGreaterThan(100);
    expect(strideOf(oneWorld('mouse', 1, 2))).toBeCloseTo(2 * base, 6);
    expect(strideOf(oneWorld('mouse', 1, 0.5))).toBeCloseTo(0.5 * base, 6);
  });

  it('BR4.1: speed 2x, bored 2x and touch 1.5x multiply to 6x', () => {
    const base = strideOf(oneWorld('mouse', 1, 1));
    const w = oneWorld('mouse', 1, 2);
    w.boredMultiplier = { speed: 2, size: 1 };
    touchWorld(w, { x: 5, y: 5 }, tablet, 0, half); // 何もない所でも、触ったことには変わりない（3 秒、1.5 倍）
    expect(strideOf(w)).toBeCloseTo(6 * base, 6);
  });

  it('BR4.2: the stop of a mouse and the 0.4 s catch do not change with the speed', () => {
    for (const speed of [0.5, 1, 2]) {
      const w = oneWorld('mouse', 1, speed);
      let now = run(w, 0, 100); // 出て、画面の中を走っている
      const m = mouseOf(w);
      // 走るのをやめて止まる長さは、乱数が 0 のとき 0.3 秒。速さによらない
      m.hasBeenInside = true;
      m.mode = 'run';
      m.modeUntil = now;
      now += STEP_MS;
      stepWorld(w, tablet, now, () => 0);
      expect(m.mode).toBe('stop');
      expect(m.modeUntil - now).toBe(300);
      // 触られて止まる長さは 0.4 秒
      const hit = touchWorld(w, { x: m.x, y: m.y }, tablet, now, half);
      expect(hit.hit).toBe(true);
      expect(m.caughtUntil - now).toBe(MOTION.catchMs);
    }
  });

  it('BR4.3: a bird hops faster with the speed, and rests as long as before', () => {
    const bird = PREY_BEHAVIORS.bird;
    const hopMsAt = (timeScale: number) => {
      const state = bird.create({ field: tablet, isTablet: true, scale: BIRD_SIZE.tablet, now: 0, rand: half }) as BirdJointState;
      Object.assign(state, { mode: 'rest', x: 512, y: 384, heading: 0, restUntil: 0, entering: false });
      bird.step(state, tablet, 100, 0.016, half, undefined, undefined, timeScale);
      expect(state.mode).toBe('hop');
      return state.hopEnd - state.hopStart;
    };
    expect(hopMsAt(1)).toBe(150);
    expect(hopMsAt(2)).toBe(75);
    expect(hopMsAt(0.5)).toBe(300);

    // 世界の中でも、速さ 2 倍の小鳥は、跳ねが 2 倍速い。着地したあとの止まる長さは同じ（0.3〜0.9 秒）
    const w = oneWorld('bird', 1, 2);
    run(w, 0, 1);
    const state = w.agents[0].state as BirdJointState;
    Object.assign(state, { mode: 'rest', x: 512, y: 384, heading: 0, restUntil: 0, entering: false });
    const now = run(w, 16, 1);
    expect(state.mode).toBe('hop');
    expect(state.hopEnd - state.hopStart).toBe(75);
    run(w, now, 8); // 着地する
    expect(state.mode).toBe('rest');
    expect(state.restUntil - state.hopEnd).toBeGreaterThanOrEqual(300);
    expect(state.restUntil - state.hopEnd).toBeLessThanOrEqual(900);
  });

  it('BR4.4: after a touch the speed is 1.5x for 3 seconds, even if nothing was hit, and 1x after that', () => {
    const w = oneWorld('mouse');
    const now0 = run(w, 0, 62); // 時刻 992。ネズミが走っている
    const m = mouseOf(w);
    const perFrame = (from: number) => {
      const before = m.stride;
      stepWorld(w, tablet, from + STEP_MS, half);
      return m.stride - before;
    };
    const normal = perFrame(now0);
    expect(normal).toBeCloseTo(MOTION.mouseRunSpeed * (STEP_MS / 1000), 6);
    touchWorld(w, { x: 5, y: 5 }, tablet, now0 + STEP_MS, half); // 当たらない所
    expect(perFrame(now0 + STEP_MS)).toBeCloseTo(1.5 * normal, 6);
    // 触ってから 3 秒を過ぎたら、1 倍に戻る
    const later = run(w, now0 + 2 * STEP_MS, 200); // 約 3.2 秒あと
    expect(later).toBeGreaterThan(now0 + 3_000 + STEP_MS);
    expect(perFrame(later)).toBeCloseTo(normal, 6);
  });

  it('BR3.1・BR6.3 の前提: a prey takes a new size from the next frame, where it is, because the size is handed over on every call', () => {
    const w = oneWorld('string', 1, 1);
    run(w, 0, 20);
    const a = w.agents[0];
    const toy = (a.state as ToyAgentState).toy;
    const head = { ...toy.points[0] };
    const width = toy.width;
    const radius = radiusOf(a);
    a.sizeScale = 2;
    stepWorld(w, tablet, 20 * STEP_MS + STEP_MS, half);
    expect(toy.width).toBeCloseTo(2 * width, 9);
    expect(radiusOf(a)).toBeCloseTo(2 * radius, 9);
    // 入り直さない：頭は、今いる所から 1 コマぶんだけ動いている
    expect(Math.hypot(toy.points[0].x - head.x, toy.points[0].y - head.y)).toBeLessThan(40);
  });

  it('BR3.1: the size of one kind does not change another kind', () => {
    const specs = [spec('string', 2, 1), spec('tail', 1, 1)];
    const w = createWorld({ specs, field: tablet, isTablet: true, now: 0, rand: half });
    const widthOf = (a: Agent) => (a.state as ToyAgentState).toy.width;
    expect(widthOf(w.agents[0])).toBe(2 * preyKindOf('string')!.size.tablet * 12);
    expect(widthOf(w.agents[1])).toBe(32);
  });
});
