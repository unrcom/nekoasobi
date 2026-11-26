/**
 * 歩く骨組み（結合の見本）。遊びの画面が渡す出し方（playSpecs）→ 世界を作る → 進める（呼び戻しなし）→ 触る → 描く、が
 * 今の 5 種類で、通しで動くこと。画面（PlayField.tsx）は、これと同じ呼び方をしている。
 */
import type { ToyAgentState } from '../../src/prey/behaviors/strand';
import { drawWorld } from '../../src/prey/engine/drawWorld';
import { createWorld, stepWorld, touchWorld } from '../../src/prey/engine/world';
import { PREY_COLORS, PREY_RENDERERS } from '../../src/prey/kinds';
import { toyPalette } from '../../src/prey/kinds/palette';
import type { World } from '../../src/prey/types';
import { specsOfCounts } from '../../src/ui/playSpecs';
import { evenly } from '../helpers/preyCounts';

const tablet = { width: 1024, height: 768 };
const STEP_MS = 16;

function seeded(seed = 7) {
  let x = seed;
  return () => {
    x = (x * 16807) % 2147483647;
    return x / 2147483647;
  };
}

function run(world: World, from: number, ms: number, rand: () => number): number {
  let now = from;
  for (let t = 0; t < ms; t += STEP_MS) {
    now += STEP_MS;
    stepWorld(world, tablet, now, rand);
  }
  return now;
}

afterEach(() => jest.restoreAllMocks());

describe('歩く骨組み：出し方から、通しで動く (FR3.4, FR5.3)', () => {
  it('runs the five kinds from the play specs through create, step, touch and draw, without throwing', () => {
    const rand = seeded(3);
    // 描き方は、Skia の代わりの部品（テスト用）が持たない道具を使うことがあるので、呼ばれることだけ見て、中は動かさない
    const renderers = Object.keys(PREY_RENDERERS).map((kind) => jest.spyOn(PREY_RENDERERS, kind).mockImplementation(() => undefined));
    const world = createWorld({ specs: specsOfCounts(evenly(30)), field: tablet, isTablet: true, now: 0, rand });
    expect(world.agents).toHaveLength(30);
    expect(world.agents.every((a) => a.phase === 'waiting')).toBe(true);
    let now = 0;
    for (let i = 0; i < 20; i += 1) {
      now = run(world, now, 1_000, rand);
      touchWorld(world, { x: 100 + i * 40, y: 300 }, tablet, now, rand);
      expect(drawWorld(world, toyPalette('dark'), now, [], tablet)).toEqual({ __picture: true });
    }
    expect(world.agents.some((a) => a.phase === 'out')).toBe(true);
    expect(renderers.some((r) => r.mock.calls.length > 0)).toBe(true);
  });

  it('puts out a prey with a long interval at the time the world decided, and not before (FR3.4)', () => {
    // ネズミは初めの値で 12 秒 ± 5 秒。最初の待ちは 0〜12 秒（乱数が 0.5 なら 6 秒）
    const rand = () => 0.5;
    const world = createWorld({ specs: specsOfCounts({ mouse: 1 }), field: tablet, isTablet: true, now: 0, rand });
    const mouse = world.agents[0];
    expect(mouse.nextAppearAt).toBe(6_000);
    stepWorld(world, tablet, 5_984, rand);
    expect(mouse.phase).toBe('waiting');
    stepWorld(world, tablet, 6_000, rand);
    expect(mouse.phase).toBe('out');
  });

  it('adds one ripple and reports a hit when a prey that is out is touched (FR4.2, FR4.3)', () => {
    const rand = () => 0; // どの獲物も、最初のコマで出る
    const world = createWorld({ specs: specsOfCounts(evenly(5)), field: tablet, isTablet: true, now: 0, rand });
    const now = run(world, 0, 1_000, rand);
    const teaser = world.agents.find((a) => a.kind === 'teaser')!;
    expect(teaser.phase).toBe('out'); // じゃらしは、触られるまで自分からは出ていかない
    const tip = { ...(teaser.state as ToyAgentState).toy.points[0] };
    const result = touchWorld(world, tip, tablet, now, rand);
    expect(result.hit).toBe(true);
    expect(result.hitKinds).toContain('teaser');
    expect(world.ripples).toHaveLength(1);
    expect(world.ripples[0]).toMatchObject({ x: tip.x, y: tip.y, start: now });
    expect(PREY_COLORS[result.hitKinds[0]]).toBe(world.ripples[0].color);
  });

  it('calls the renderers only for the prey that are out (a waiting prey is not drawn)', () => {
    const rand = () => 0;
    const world = createWorld({ specs: specsOfCounts(evenly(5)), field: tablet, isTablet: true, now: 0, rand });
    const spies = Object.keys(PREY_RENDERERS).map((kind) => jest.spyOn(PREY_RENDERERS, kind));
    drawWorld(world, toyPalette('dark'), 0, [], tablet);
    expect(spies.every((s) => s.mock.calls.length === 0)).toBe(true); // みな待っている
    const now = run(world, 0, 2_000, rand);
    drawWorld(world, toyPalette('dark'), now, [], tablet);
    expect(spies.some((s) => s.mock.calls.length > 0)).toBe(true);
  });

  it('moves the same way when the world is made again from the same settings with the same random numbers', () => {
    const make = () => createWorld({ specs: specsOfCounts(evenly(20)), field: tablet, isTablet: true, now: 0, rand: seeded(21) });
    const a = make();
    const b = make();
    const ra = seeded(22);
    const rb = seeded(22);
    run(a, 0, 20_000, ra);
    run(b, 0, 20_000, rb);
    expect(JSON.stringify(a.agents)).toBe(JSON.stringify(b.agents));
    expect(a.agents.some((x) => x.phase === 'out')).toBe(true);
  });
});
