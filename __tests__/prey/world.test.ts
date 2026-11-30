import { innermostState } from '../../src/prey/behaviors/modifiers';
import type { MouseAgentState } from '../../src/prey/behaviors/mouse';
import type { ToyAgentState } from '../../src/prey/behaviors/strand';
import { PREY_BEHAVIORS, PREY_COLORS, PREY_KIND_IDS } from '../../src/prey/kinds';
import type { Agent, World } from '../../src/prey/types';
import { createWorld, isAnythingOnScreen, stepWorld, touchWorld } from '../../src/prey/engine/world';
import { MOTION, travelSpeedOf } from '../../src/prey/behaviors/toyMotion';
import { evenly, specsOf } from '../helpers/preyCounts';

const tablet = { width: 1024, height: 768 };
const phone = { width: 390, height: 844 };
const STEP_MS = 16;

function seeded(seed = 7) {
  let x = seed;
  return () => {
    x = (x * 16807) % 2147483647;
    return x / 2147483647;
  };
}

const ofKind = (world: World, kind: string) => world.agents.filter((a) => a.kind === kind);
const toyOf = (a: Agent) => (innermostState(a.state) as ToyAgentState).toy;
const mouseOf = (a: Agent) => (innermostState(a.state) as MouseAgentState).mouse;

/** now から ms だけ進める。毎フレーム check を呼ぶ。 */
function run(world: World, field: typeof tablet, from: number, ms: number, rand: () => number, check?: (now: number) => void): number {
  let now = from;
  for (let t = 0; t < ms; t += STEP_MS) {
    now += STEP_MS;
    stepWorld(world, field, now, rand);
    check?.(now);
  }
  return now;
}

describe('獲物の世界 (FR1.1〜FR1.3, FR4.2〜FR4.5)', () => {
  it('creates the current four kinds with the current MOTION values, on a tablet and on a phone (FR1.2, FR1.3)', () => {
    const w = createWorld({ specs: specsOf(evenly(PREY_KIND_IDS.length)), field: tablet, isTablet: true, now: 0, rand: seeded() });
    expect(new Set(w.agents.map((a) => a.kind))).toEqual(new Set(PREY_KIND_IDS));
    const string = toyOf(ofKind(w, 'string')[0]);
    const tail = toyOf(ofKind(w, 'tail')[0]);
    const teaser = toyOf(ofKind(w, 'teaser')[0]);
    expect([string.width, string.segLen, travelSpeedOf(string)]).toEqual([12, 24, MOTION.travelSpeed * MOTION.stringSpeedFactor]);
    expect([tail.width, tail.segLen, travelSpeedOf(tail)]).toEqual([32, 18, MOTION.travelSpeed]);
    expect(teaser.width).toBe(5);
    expect(mouseOf(ofKind(w, 'mouse')[0]).size).toBe(MOTION.mouseScale);

    const p = createWorld({ specs: specsOf(evenly(5)), field: phone, isTablet: false, now: 0, rand: seeded() });
    expect(toyOf(ofKind(p, 'string')[0]).width).toBeCloseTo(12 * MOTION.phoneToyScale);
    expect(toyOf(ofKind(p, 'tail')[0]).segLen).toBeCloseTo(18 * MOTION.phoneToyScale);
    expect(mouseOf(ofKind(p, 'mouse')[0]).size).toBe(MOTION.phoneMouseScale);
  });

  it.each([30, 50])('moves a world of %i prey, each with its own kind of behavior (FR1.1)', (count) => {
    const rand = seeded(count);
    const w = createWorld({ specs: specsOf(evenly(count)), field: tablet, isTablet: true, now: 0, rand });
    expect(w.agents).toHaveLength(count);
    const before = w.agents.map((a) => JSON.stringify(a.state));
    run(w, tablet, 0, 3_000, rand);
    // 紐・しっぽ・猫じゃらしは自分の点を、ネズミは自分の位置を動かしている（別々の状態を持つ）
    const moved = w.agents.filter((a, i) => JSON.stringify(a.state) !== before[i]);
    expect(moved.length).toBeGreaterThan(count / 2);
    expect(ofKind(w, 'teaser').every((a) => toyOf(a).teaser !== undefined)).toBe(true);
    expect(ofKind(w, 'mouse').every((a) => typeof mouseOf(a).stride === 'number')).toBe(true);
  });

  it('stops a touched prey for 0.4 s, adds one ripple and reports a hit for the catch sound (FR4.2, FR4.3, FR4.4)', () => {
    const rand = () => 0.5;
    const w = createWorld({ specs: specsOf(evenly(5)), field: tablet, isTablet: true, now: 0, rand });
    const teaserAgent = ofKind(w, 'teaser')[0];
    const teaser = toyOf(teaserAgent);
    const touchAt = run(w, tablet, 0, 1_000, rand); // 1 秒進めて、獲物を出す（待っている獲物には当たらない）
    const tip = { ...teaser.points[0] };

    const result = touchWorld(w, tip, tablet, touchAt, rand);
    expect(result.hit).toBe(true);
    expect(teaser.caughtUntil).toBe(touchAt + MOTION.catchMs);
    expect(w.ripples).toEqual([{ x: tip.x, y: tip.y, start: touchAt, color: PREY_COLORS.teaser }]);

    // 0.4 秒の間はその場で止まり、過ぎたら引っ込み始める（FR6.3 の速さ 1.5 倍の影響を受けない
    // 速度を見るため、ここでは触ったことによる touchBoostUntil をリセットする）
    w.lastNow = touchAt;
    w.touchBoostUntil = 0;
    let now = run(w, tablet, touchAt, 384, rand);
    expect(teaser.points[0]).toEqual(tip);
    now = run(w, tablet, now, 200, rand);
    expect(teaser.teaser!.phase).toBe('retract');
    expect(teaser.points[0]).not.toEqual(tip);

    // 波紋は広がり終わったら消える
    run(w, tablet, now, 1_200, rand);
    expect(w.ripples).toHaveLength(0);
  });

  it('boosts the travel speed by 1.5x for 3 seconds after a touch, regardless of the camera (FR6.3)', () => {
    const rand = () => 0.5;
    const w = createWorld({ specs: specsOf(evenly(5)), field: tablet, isTablet: true, now: 0, rand });
    expect(w.touchBoostUntil).toBe(0);
    stepWorld(w, tablet, 0, rand); // 1 コマ進めて、獲物を出す

    touchWorld(w, { x: 5, y: 5 }, tablet, 1_000, rand); // 何もない所でも、触ったことには変わりない
    expect(w.touchBoostUntil).toBe(1_000 + 3_000);

    // 速さの倍率が dt に乗る。lastNow を直接合わせ、dt=1秒ちょうどのときの速度上昇を確かめる
    w.lastNow = 1_000;
    const before = JSON.stringify(w.agents.map((a) => a.state));
    const after = createWorld({ specs: specsOf(evenly(5)), field: tablet, isTablet: true, now: 0, rand });
    stepWorld(after, tablet, 0, rand);
    after.lastNow = 1_000;
    after.touchBoostUntil = 0; // ブーストなしの対照群
    stepWorld(w, tablet, 2_000, rand); // dt = 1.5 秒ぶん進む（1秒 × 1.5倍）
    stepWorld(after, tablet, 2_000, rand); // dt = 1 秒ぶん進む
    expect(JSON.stringify(w.agents.map((a) => a.state))).not.toBe(before);
    expect(JSON.stringify(w.agents.map((a) => a.state))).not.toBe(JSON.stringify(after.agents.map((a) => a.state)));
  });

  it('reports the kind of a touched prey in hitKinds, for per-kind hit counts (FR5.3)', () => {
    const rand = () => 0.5;
    const w = createWorld({ specs: specsOf(evenly(5)), field: tablet, isTablet: true, now: 0, rand });
    const teaserAgent = ofKind(w, 'teaser')[0];
    const touchAt = run(w, tablet, 0, 1_000, rand);
    const tip = { ...toyOf(teaserAgent).points[0] };

    const result = touchWorld(w, tip, tablet, touchAt, rand);
    expect(result.hitKinds).toEqual(['teaser']);
  });

  it('does nothing when the touch is where no prey is (FR4.2)', () => {
    const rand = () => 0.5;
    const w = createWorld({ specs: specsOf(evenly(5)), field: tablet, isTablet: true, now: 0, rand });
    stepWorld(w, tablet, 0, rand); // 1 コマ進めて、獲物を出す
    const before = JSON.stringify(w.agents);
    const result = touchWorld(w, { x: 5, y: 5 }, tablet, 1_000, rand);
    expect(result).toEqual({ hit: false, cues: [], hitKinds: [] });
    expect(w.ripples).toHaveLength(0);
    expect(JSON.stringify(w.agents)).toBe(before);
  });

  it('does not lengthen the stop when a caught prey is touched again', () => {
    const rand = () => 0.5;
    const w = createWorld({ specs: specsOf(evenly(5)), field: tablet, isTablet: true, now: 0, rand });
    const teaser = toyOf(ofKind(w, 'teaser')[0]);
    const touchAt = run(w, tablet, 0, 1_000, rand);
    const tip = { ...teaser.points[0] };
    touchWorld(w, tip, tablet, touchAt, rand);
    touchWorld(w, tip, tablet, touchAt + 200, rand);
    expect(teaser.caughtUntil).toBe(touchAt + MOTION.catchMs);
    expect(w.ripples).toHaveLength(2);
  });

  it.each([
    [5, tablet, true],
    [30, tablet, true],
    [30, phone, false],
  ] as const)('BR1.1・BR1.6: does not call a waiting prey back while the screen is empty, and puts it out at its own time (all %i prey wait up to 60 s)', (count, field, isTablet) => {
    const rand = seeded(count);
    const w = createWorld({ specs: specsOf(evenly(count), 60, 0), field, isTablet, now: 0, rand });
    expect(w.agents.every((a) => a.phase === 'waiting' && a.nextAppearAt !== null && a.nextAppearAt >= 0 && a.nextAppearAt <= 60_000)).toBe(true);
    const first = Math.min(...w.agents.map((a) => a.nextAppearAt!));
    const last = Math.max(...w.agents.map((a) => a.nextAppearAt!));
    // 出る時刻の前は、画面が空いたままでも、だれも出てこない（時刻は飛ばして進める）
    for (let now = 1_000; now < first; now += 1_000) {
      stepWorld(w, field, now, rand);
      expect(isAnythingOnScreen(w, field)).toBe(false);
      expect(w.agents.every((a) => a.phase === 'waiting')).toBe(true);
    }
    // 出る時刻になった獲物は、その時刻（以降の最初のコマ）で出る
    stepWorld(w, field, first, rand);
    expect(w.agents.filter((a) => a.phase === 'out').length).toBeGreaterThanOrEqual(1);
    stepWorld(w, field, last, rand);
    expect(w.agents.every((a) => a.phase === 'out')).toBe(true);
  });

  it.each([5, 50])('BR1.2: a prey that has fully left is put back to waiting, and nothing is out for the whole time while %i prey are all waiting', (count) => {
    const rand = seeded(count + 1);
    const w = createWorld({ specs: specsOf(evenly(count), 60, 0), field: tablet, isTablet: true, now: 0, rand });
    // 出る時刻がいちばん遅い獲物の時刻まで、時刻を大きく飛ばして進める。その間に画面に見える獲物は、出た分だけ
    const last = Math.max(...w.agents.map((a) => a.nextAppearAt!));
    stepWorld(w, tablet, last, rand);
    const out = w.agents.filter((a) => a.phase === 'out');
    expect(out).toHaveLength(count);
    // 出ている獲物は、出きるまで out のまま。出きったら waiting に戻り、そのとき見えていない
    let backAt: number | null = null;
    run(w, tablet, last, 60_000, rand, (now) => {
      if (backAt === null && w.agents.some((a) => a.phase === 'waiting')) {
        backAt = now;
        const back = w.agents.find((a) => a.phase === 'waiting')!;
        expect(PREY_BEHAVIORS[back.kind].isOnScreen(back.state, tablet)).toBe(false);
        expect(back.nextAppearAt!).toBeGreaterThan(now);
      }
    });
    expect(backAt).not.toBeNull();
  });

  it('uses the behavior of each kind from the kind list', () => {
    expect(Object.keys(PREY_BEHAVIORS)).toEqual([...PREY_KIND_IDS]);
  });
});
