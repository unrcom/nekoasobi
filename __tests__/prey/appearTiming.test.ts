import { innermostState } from '../../src/prey/behaviors/modifiers';
import type { ToyAgentState } from '../../src/prey/behaviors/strand';
import { createWorld, stepWorld, touchWorld } from '../../src/prey/engine/world';
import { PREY_BASE_BEHAVIORS, PREY_BEHAVIORS, PREY_KINDS, preyKindOf } from '../../src/prey/kinds';
import type { Agent, PreySpawnSpec, World } from '../../src/prey/types';

const tablet = { width: 1024, height: 768 };
const phone = { width: 412, height: 915 };
const STEP_MS = 16;

function seeded(seed = 7) {
  let x = seed;
  return () => {
    x = (x * 16807) % 2147483647;
    return x / 2147483647;
  };
}

function spec(kindId: string, intervalSec: number, spreadSec: number, count = 1, speedScale = 1): PreySpawnSpec {
  return { kindId, count, intervalSec, spreadSec, sizeScale: 1, speedScale };
}

/** 1 匹の世界を作る。 */
function oneWorld(kindId: string, intervalSec: number, spreadSec: number, rand: () => number, field = tablet): World {
  return createWorld({ specs: [spec(kindId, intervalSec, spreadSec)], field, isTablet: true, now: 0, rand });
}

/** 紐が、体ごと画面の外に出きった形にする（次に進めると「出きった」を知らせる） */
function forceStringLeave(agent: Agent): void {
  const toy = (innermostState(agent.state) as ToyAgentState).toy;
  toy.travel!.hasBeenInside = true;
  toy.startledUntil = 0;
  toy.points.forEach((p) => {
    p.x = -5_000;
    p.y = -5_000;
  });
}

/** 紐を、出る時刻まで時刻を飛ばして出し、体ごと外に出きらせて、待ちに戻す。次の待ち（ミリ秒）を返す */
function cycleOnce(w: World, rand: () => number, now: number): { now: number; wait: number } {
  const a = w.agents[0];
  let t = a.nextAppearAt!;
  stepWorld(w, tablet, t, rand); // 出る
  forceStringLeave(a);
  t += STEP_MS;
  stepWorld(w, tablet, t, rand); // 出きった
  expect(a.phase).toBe('waiting');
  return { now: t, wait: a.nextAppearAt! - t };
}

describe('出てくる時刻 (FR3.4, FR5.3)', () => {
  it('BR1.1・BR1.2・BR1.6: waits exactly the interval after it has fully left, and appears at the first frame at or after that time', () => {
    const rand = seeded(3);
    const w = oneWorld('string', 30, 0, rand);
    const a = w.agents[0];
    expect(a.phase).toBe('waiting');
    // 最初の待ちは 0〜30 秒の中。出る時刻まで、1 秒おきに進めても出てこない
    const firstAt = a.nextAppearAt!;
    for (let t = 1_000; t < firstAt; t += 1_000) {
      stepWorld(w, tablet, t, rand);
      expect(a.phase).toBe('waiting');
    }
    stepWorld(w, tablet, firstAt, rand);
    expect(a.phase).toBe('out');
    // 画面の外へ出きったら、そのときから 30 秒を数える
    forceStringLeave(a);
    const leftAt = firstAt + STEP_MS;
    stepWorld(w, tablet, leftAt, rand);
    expect(a.phase).toBe('waiting');
    expect(a.nextAppearAt).toBe(leftAt + 30_000);
    stepWorld(w, tablet, leftAt + 29_999, rand);
    expect(a.phase).toBe('waiting');
    stepWorld(w, tablet, leftAt + 30_000, rand);
    expect(a.phase).toBe('out');
  });

  it('BR1.1・BR1.6: every kind waiting with an empty screen do not appear before their time, and appear in the next frame when the clock jumps', () => {
    const specs = PREY_KINDS.map((k) => spec(k.id, 30, 0));
    const w = createWorld({ specs, field: tablet, isTablet: true, now: 0, rand: () => 0.5 });
    expect(w.agents).toHaveLength(PREY_KINDS.length);
    expect(w.agents.every((a) => a.nextAppearAt === 15_000)).toBe(true);
    stepWorld(w, tablet, 14_999, () => 0.5);
    expect(w.agents.every((a) => a.phase === 'waiting')).toBe(true);
    // アプリが後ろに回って時刻が大きく飛んだ。出る時刻を過ぎていれば、次のコマで出る
    stepWorld(w, tablet, 1_000_000, () => 0.5);
    expect(w.agents.every((a) => a.phase === 'out')).toBe(true);
  });

  it('BR1.6: does not appear while the clock goes back, and appears when the time comes', () => {
    const w = oneWorld('mouse', 30, 0, () => 0.5);
    stepWorld(w, tablet, 14_000, () => 0.5);
    stepWorld(w, tablet, 100, () => 0.5);
    stepWorld(w, tablet, 10_000, () => 0.5);
    expect(w.agents[0].phase).toBe('waiting');
    stepWorld(w, tablet, 15_000, () => 0.5);
    expect(w.agents[0].phase).toBe('out');
  });

  it('BR1.3・BR1.5: with interval 12 s and spread 5 s, 1000 waits are always 7 to 17 s, and they really vary', () => {
    const rand = seeded(11);
    const w = oneWorld('string', 12, 5, rand);
    let now = 0;
    const waits: number[] = [];
    for (let i = 0; i < 1_000; i += 1) {
      const r = cycleOnce(w, rand, now);
      now = r.now;
      waits.push(r.wait);
    }
    expect(Math.min(...waits)).toBeGreaterThanOrEqual(7_000);
    expect(Math.max(...waits)).toBeLessThanOrEqual(17_000);
    expect(Math.min(...waits)).toBeLessThan(8_000);
    expect(Math.max(...waits)).toBeGreaterThan(16_000);
  });

  it('BR1.3: with spread 0 the wait is exactly the interval, and with interval 0 it appears in the next frame', () => {
    const rand = seeded(5);
    const exact = oneWorld('string', 4.5, 0, rand);
    expect(cycleOnce(exact, rand, 0).wait).toBe(4_500);
    expect(cycleOnce(exact, rand, 0).wait).toBe(4_500);

    const immediate = oneWorld('string', 0, 0, rand);
    const a = immediate.agents[0];
    expect(a.nextAppearAt).toBe(0);
    stepWorld(immediate, tablet, STEP_MS, rand); // 最初のコマで出る
    expect(a.phase).toBe('out');
    forceStringLeave(a);
    stepWorld(immediate, tablet, 2 * STEP_MS, rand); // 出きった
    expect(a.phase).toBe('waiting');
    stepWorld(immediate, tablet, 3 * STEP_MS, rand); // 次のコマで、また出る
    expect(a.phase).toBe('out');
  });

  it('BR1.5: two prey of one kind decide their waits separately', () => {
    const rand = seeded(9);
    const w = createWorld({ specs: [spec('string', 12, 5, 2)], field: tablet, isTablet: true, now: 0, rand });
    expect(w.agents).toHaveLength(2);
    expect(w.agents[0].nextAppearAt).not.toBe(w.agents[1].nextAppearAt);
    stepWorld(w, tablet, Math.max(...w.agents.map((a) => a.nextAppearAt!)), rand);
    w.agents.forEach(forceStringLeave);
    const leftAt = Math.max(...w.agents.map((a) => a.nextAppearAt ?? 0)) + STEP_MS;
    stepWorld(w, tablet, leftAt, rand);
    expect(w.agents.every((a) => a.phase === 'waiting')).toBe(true);
    expect(w.agents[0].nextAppearAt).not.toBe(w.agents[1].nextAppearAt);
  });

  it.each([
    ['teaser', 4.5, 0],
    ['mouse', 12, 5],
    ['bird', 3.5, 1.5],
  ])('BR1.4: a %s starts waiting, and its first wait is between 0 and the interval', (kindId, interval, spread) => {
    for (const r of [0, 0.5, 0.999]) {
      const w = oneWorld(kindId, interval, spread, () => r);
      const a = w.agents[0];
      expect(a.phase).toBe('waiting');
      expect(a.nextAppearAt).toBeGreaterThanOrEqual(0);
      expect(a.nextAppearAt).toBeLessThanOrEqual(interval * 1_000);
    }
    // 間 0 秒は最初のコマで出る。間 30 秒（最大）でも、最初の待ちは 30 秒を超えない
    expect(oneWorld(kindId, 0, 0, () => 0.999).agents[0].nextAppearAt).toBe(0);
    expect(oneWorld(kindId, 30, 0, () => 0.999).agents[0].nextAppearAt).toBeLessThanOrEqual(30_000);
  });

  it('BR1.7: speed 2x, the bored multiplier and the speed boost after a touch do not change the waits', () => {
    const rand = seeded(2);
    const slow = createWorld({ specs: [spec('string', 12, 5, 1, 1)], field: tablet, isTablet: true, now: 0, rand: seeded(2) });
    const fast = createWorld({ specs: [spec('string', 12, 5, 1, 2)], field: tablet, isTablet: true, now: 0, rand: seeded(2) });
    expect(fast.agents[0].nextAppearAt).toBe(slow.agents[0].nextAppearAt);

    // 飽きてきた・触ったあとでも、出きったあとの待ちは「間」のまま（ばらつき 0）
    const w = oneWorld('string', 12, 0, rand);
    w.boredMultiplier = { speed: 2, size: 1.5 };
    touchWorld(w, { x: 5, y: 5 }, tablet, 0, rand);
    expect(w.touchBoostUntil).toBeGreaterThan(0);
    expect(cycleOnce(w, rand, 0).wait).toBe(12_000);
  });

  it('BR1.2・FR5.3: a string comes in again and again, and spends about as much of a minute on a phone screen as it did', () => {
    // 何度も入り直す（6000 コマ＝96 秒で 2 回以上）
    const rand = seeded(13);
    const w = createWorld({
      specs: [spec('string', preyDefault('string').interval, preyDefault('string').spread)],
      field: phone,
      isTablet: false,
      now: 0,
      rand,
    });
    let appeared = 0;
    let wasOut = false;
    for (let i = 1; i <= 6_000; i += 1) {
      stepWorld(w, phone, i * STEP_MS, rand);
      const out = w.agents[0].phase === 'out';
      if (out && !wasOut) appeared += 1;
      wasOut = out;
    }
    expect(appeared).toBeGreaterThanOrEqual(2);

    // 1 分のうち、しっぽは 3 割、紐は 4 分の 1 より長く画面に出ている（スマートフォンの縦長の画面。前と同じ割合）
    for (const seed of [1, 2, 3, 4, 5]) {
      const r2 = seeded(seed + 100);
      const world = createWorld({
        specs: ['string', 'tail'].map((id) => spec(id, preyDefault(id).interval, preyDefault(id).spread)),
        field: phone,
        isTablet: false,
        now: 0,
        rand: r2,
      });
      const frames = 60_000 / STEP_MS;
      const onScreen = world.agents.map(() => 0);
      for (let i = 1; i <= frames; i += 1) {
        stepWorld(world, phone, i * STEP_MS, r2);
        world.agents.forEach((a, k) => {
          if (a.phase === 'out' && PREY_BEHAVIORS[a.kind].isOnScreen(a.state, phone)) onScreen[k] += 1;
        });
      }
      expect(onScreen[0] / frames).toBeGreaterThan(0.25); // 紐
      expect(onScreen[1] / frames).toBeGreaterThan(0.3); // しっぽ
    }
  });

  // かぶせる前の動き（baseMotion）で確かめる：部品（隠れて顔を出す・止まって走り出す）は、出きったを遅らせる・隠れるので、別に U2 のテストで確かめる
  it.each(['string', 'tail', 'teaser', 'mouse'])('BR1.2: a %s tells the world it is done only after it has fully left, and not before', (kindId) => {
    const b = PREY_BASE_BEHAVIORS[kindId];
    const rand = seeded(17);
    const state = b.create({ field: tablet, isTablet: true, scale: preyKindOf(kindId)!.size.tablet, now: 0, rand });
    expect(b.isVisible(state)).toBe(false); // 画面の外で待っている形
    b.appear(state, tablet, 0, rand);
    let now = 0;
    let doneAt: number | null = null;
    let touched = false;
    for (let i = 0; i < 20_000 && doneAt === null; i += 1) {
      now += STEP_MS;
      // じゃらしは、触られるまで自分からは出ていかない（出きるのは引っ込みきったとき）
      if (kindId === 'teaser' && !touched && now > 2_000) {
        touched = true;
        const p = (innermostState(state) as ToyAgentState).toy.points[0];
        b.startle(state, { x: p.x - 5, y: p.y }, tablet, now, rand);
      }
      const result = b.step(state, tablet, now, STEP_MS / 1000, rand);
      if (result.done) doneAt = now;
      else expect(b.isVisible(state) || kindId === 'mouse').toBe(true); // 出きる前は、見えている形（ネズミは active のまま）
    }
    expect(doneAt).not.toBeNull();
    expect(b.isVisible(state)).toBe(false);
    expect(b.isOnScreen(state, tablet)).toBe(false);
  });

  // 実際に配る形（紐＝dash・しっぽ＝peek・ネズミ＝peek＋dash の部品をかぶせた動き）を、世界を通して見る（レビュー R-04）
  it.each(['string', 'tail', 'mouse', 'ball', 'kedama'])('BR1.2: a %s with its modifiers is out of the screen when the world sees it done, and it comes back', (kindId) => {
    const rand = seeded(23);
    const w = createWorld({ specs: [spec(kindId, 0, 0)], field: tablet, isTablet: true, now: 0, rand });
    const a = w.agents[0];
    let prev = a.phase;
    let appeared = 0;
    let left = 0;
    let now = 0;
    for (let i = 0; i < 60 * 150; i += 1) {
      now += STEP_MS;
      stepWorld(w, tablet, now, rand);
      if (prev === 'waiting' && a.phase === 'out') appeared += 1;
      if (prev === 'out' && a.phase === 'waiting') {
        left += 1;
        expect(PREY_BEHAVIORS[kindId].isOnScreen(a.state, tablet)).toBe(false); // 世界が「出きった」と見たとき、体ごと外にいる
      }
      prev = a.phase;
    }
    expect(appeared).toBeGreaterThanOrEqual(1);
    expect(left).toBeGreaterThanOrEqual(1);
  });
});

/** 種類の初めの間とばらつき（秒）。 */
function preyDefault(kindId: string): { interval: number; spread: number } {
  const def = preyKindOf(kindId)!;
  return { interval: def.defaultIntervalSec, spread: def.defaultSpreadSec };
}
