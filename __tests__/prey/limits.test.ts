import { innermostState } from '../../src/prey/behaviors/modifiers';
import type { MouseAgentState } from '../../src/prey/behaviors/mouse';
import { drawWorld } from '../../src/prey/engine/drawWorld';
import { createWorld, stepWorld, touchWorld } from '../../src/prey/engine/world';
import { PREY_KINDS } from '../../src/prey/kinds';
import type { PreySpawnSpec } from '../../src/prey/types';

const tablet = { width: 1024, height: 768 };
const half = () => 0.5;

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('獲物と波紋の上限 (T-S7, SD8)', () => {
  it('T-S7: more than (the number of kinds × 20) prey are put in as that many, and step and draw do not throw', () => {
    const specs: PreySpawnSpec[] = PREY_KINDS.map((k) => ({ kindId: k.id, count: 500, intervalSec: 0, spreadSec: 0, sizeScale: 1, speedScale: 1 }));
    // 種類の数 × 20 匹。U1 は 5 種類で 100 匹、U2 のあと 7 種類で 140 匹
    const limit = PREY_KINDS.length * 20;
    const w = createWorld({ specs, field: tablet, isTablet: true, now: 0, rand: half });
    expect(w.agents).toHaveLength(limit);
    expect(limit).toBe(140);
    for (let i = 1; i <= 30; i += 1) {
      expect(() => stepWorld(w, tablet, i * 16, half)).not.toThrow();
      expect(() => drawWorld(w, 'dark', i * 16, tablet)).not.toThrow();
    }
    // 同じ種類を何回渡しても、重ならない（初めのものだけ）
    const twice = createWorld({ specs: [...specs, ...specs], field: tablet, isTablet: true, now: 0, rand: half });
    expect(twice.agents).toHaveLength(limit);
  });

  it('T-S7: touching 100 times in a row leaves no ripples 2 seconds later', () => {
    const w = createWorld({
      specs: [{ kindId: 'mouse', count: 1, intervalSec: 0, spreadSec: 0, sizeScale: 1, speedScale: 1 }],
      field: tablet,
      isTablet: true,
      now: 0,
      rand: half,
    });
    stepWorld(w, tablet, 16, half);
    const m = (innermostState(w.agents[0].state) as MouseAgentState).mouse;
    Object.assign(m, { x: 500, y: 400, vx: 0, vy: 0, mode: 'stop', modeUntil: 1e9, leaveAt: 1e9, hasBeenInside: true });
    let now = 16;
    for (let i = 0; i < 100; i += 1) {
      now += 16;
      touchWorld(w, { x: 500, y: 400 }, tablet, now, half);
    }
    expect(w.ripples.length).toBeGreaterThan(0);
    expect(w.ripples.length).toBeLessThanOrEqual(100);
    stepWorld(w, tablet, now + 2_000, half);
    expect(w.ripples).toHaveLength(0);
  });

  it('T-S7: the speed boost after a touch does not stack: many touches only push the end to 3 seconds after the last one', () => {
    const w = createWorld({
      specs: [{ kindId: 'string', count: 1, intervalSec: 0, spreadSec: 0, sizeScale: 1, speedScale: 1 }],
      field: tablet,
      isTablet: true,
      now: 0,
      rand: half,
    });
    for (let i = 1; i <= 200; i += 1) touchWorld(w, { x: 5, y: 5 }, tablet, i * 10, half);
    expect(w.touchBoostUntil).toBe(2_000 + 3_000);
    // 3 秒を過ぎたら 1 倍に戻る（掛け算で増え続けない）
    const before = w.lastNow;
    stepWorld(w, tablet, 5_001, half);
    expect(w.touchBoostUntil).toBe(5_000);
    expect(w.lastNow).toBeGreaterThan(before);
  });
});
