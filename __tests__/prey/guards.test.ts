import { innermostState } from '../../src/prey/behaviors/modifiers';
import { drawStill } from '../../src/prey/engine/drawStill';
import { drawWorld } from '../../src/prey/engine/drawWorld';
import { createWarned, warnedOf, warnOnce } from '../../src/prey/engine/guards';
import { createWorld, pointWorld, setBoredMultiplier, setPreviewScales, stepWorld, touchWorld, visibleRectOf } from '../../src/prey/engine/world';
import { PREY_KIND_IDS, PREY_RENDERERS } from '../../src/prey/kinds';
import type { PreySpawnSpec, World } from '../../src/prey/types';
import { evenly, specsOf } from '../helpers/preyCounts';

const tablet = { width: 1024, height: 768 };
const half = () => 0.5;
type Call = { name: string; args: unknown[] };
const callsOf = (picture: unknown): Call[] => (picture as { __calls: Call[] }).__calls;

/** 範囲の外・ふぞろいな値（T-S6） */
const ODD: unknown[] = [undefined, null, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 'x', {}, [], () => 0, Symbol('s')];

beforeEach(() => {
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

function outWorld(counts: Record<string, number> = { string: 1, mouse: 1 }): World {
  const w = createWorld({ specs: specsOf(counts), field: tablet, isTablet: true, now: 0, rand: half });
  stepWorld(w, tablet, 16, half);
  return w;
}

describe('知らない背景 (T-S2, SD4)', () => {
  it.each([undefined, null, 'sepia', 3, ''])('T-S2: draws %p with the dark palette (ground and contrast on the dark side), in drawWorld and in drawStill, without throwing', (bad) => {
    const world = outWorld();
    const seen: string[] = [];
    for (const kind of Object.keys(PREY_RENDERERS)) {
      jest.spyOn(PREY_RENDERERS, kind).mockImplementation((_c, _s, ctx) => {
        seen.push(ctx.contrast);
      });
    }
    const picture = drawWorld(world, bad, 100, tablet);
    expect(callsOf(picture).find((c) => c.name === 'drawRect')!.args[1]).toEqual({ paintColor: '#14161A' });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((c) => c === '#111111')).toBe(true);
    jest.restoreAllMocks();
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const still = drawStill({ kindId: 'string', boxWidth: 358, boxHeight: 160, background: bad, sizeScale: 1 });
    expect(callsOf(still).find((c) => c.name === 'drawRect')!.args[1]).toEqual({ paintColor: '#14161A' });
  });

  it("T-S2: 'dark' and 'light' use their own palettes", () => {
    const world = outWorld();
    expect(callsOf(drawWorld(world, 'dark', 100, tablet)).find((c) => c.name === 'drawRect')!.args[1]).toEqual({ paintColor: '#14161A' });
    expect(callsOf(drawWorld(world, 'light', 100, tablet)).find((c) => c.name === 'drawRect')!.args[1]).toEqual({ paintColor: '#D9DCE0' });
  });
});

describe('使えない広さ (T-S3, SD5)', () => {
  const preview = (box: unknown) => ({ boxWidth: (box as number[])[0], boxHeight: (box as number[])[1], motionVariant: 'full' as const });
  it.each([
    [[0, 100]],
    [[100, 0]],
    [[-5, 100]],
    [[Number.NaN, 100]],
    [[100, Number.POSITIVE_INFINITY]],
    [[undefined, 100]],
  ])('T-S3: a preview box %p makes a world with no prey; step, touch and draw three times do not throw, and drawing is empty', (box) => {
    const w = createWorld({ specs: specsOf(evenly(5)), field: tablet, isTablet: true, now: 0, rand: half, preview: preview(box) });
    expect(w.agents).toHaveLength(0);
    expect(w.field).toEqual({ width: 0, height: 0 });
    expect(w.previewMode).toBe(true);
    for (let i = 1; i <= 3; i += 1) {
      expect(() => stepWorld(w, tablet, i * 16, half)).not.toThrow();
      expect(touchWorld(w, { x: 1, y: 1 }, tablet, i * 16, half)).toEqual({ hit: false, cues: [], hitKinds: [] });
      expect(callsOf(drawWorld(w, 'dark', i * 16, tablet))).toEqual([]);
    }
  });

  it('T-S3: a play world given a width of 0 keeps the prey where they are, and moves again when a usable size comes', () => {
    const w = outWorld({ mouse: 1 });
    const mouse = (innermostState(w.agents[0].state) as { mouse: { x: number; y: number } }).mouse;
    stepWorld(w, tablet, 32, half);
    const at = { x: mouse.x, y: mouse.y };
    const field = w.field;
    for (const bad of [{ width: 0, height: 768 }, { width: 1024, height: -1 }, { width: Number.NaN, height: 5 }, undefined, null]) {
      expect(() => stepWorld(w, bad as never, 48, half)).not.toThrow();
      expect({ x: mouse.x, y: mouse.y }).toEqual(at);
      expect(w.field).toBe(field); // 世界の広さを書きかえない
      expect(w.lastNow).toBe(32); // 前のコマの時刻も書きかえない
    }
    stepWorld(w, tablet, 64, half);
    expect({ x: mouse.x, y: mouse.y }).not.toEqual(at);
  });

  it('T-S3: drawStill gives the mistaken value (null) for a box that cannot be used', () => {
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, undefined, 'x']) {
      expect(drawStill({ kindId: 'string', boxWidth: bad as number, boxHeight: 160, background: 'dark', sizeScale: 1 })).toBeNull();
    }
  });
});

describe('飽きの倍率 (T-S4, SD6)', () => {
  it.each([
    [2, 1.5],
    [1, 1],
    [1, 2],
  ])('T-S4: writes %p and %p as they are', (speed, size) => {
    const w = outWorld();
    setBoredMultiplier(w, speed, size);
    expect(w.boredMultiplier).toEqual({ speed, size });
  });

  it.each([0, -1, 0.3, Number.NaN, Number.POSITIVE_INFINITY, 'x', undefined, null])('T-S4: makes %p into 1, and everything stays finite', (bad) => {
    const w = outWorld({ string: 1, mouse: 1, teaser: 1 });
    setBoredMultiplier(w, bad as number, bad as number);
    // 無限は「有限でない」ので 1。0.3 や 0 は 1 より小さいので 1
    expect(w.boredMultiplier).toEqual({ speed: 1, size: 1 });
    for (let i = 3; i < 20; i += 1) stepWorld(w, tablet, i * 16, half);
    touchWorld(w, { x: 400, y: 300 }, tablet, 400, half);
    const rect = visibleRectOf(tablet, w.boredMultiplier.size);
    expect(Object.values(rect).every(Number.isFinite)).toBe(true);
    expect(Number.isFinite(w.pointer!.x) && Number.isFinite(w.pointer!.y)).toBe(true);
    const texts = JSON.stringify(w.agents.map((a) => a.state));
    expect(texts).not.toContain('null,"y"'); // NaN は JSON で null になる。位置に入っていない
    expect(texts).not.toContain('NaN');
  });

  it('T-S4: a preview world keeps 1 and 1 even if other values are written', () => {
    const w = createWorld({
      specs: specsOf({ string: 1 }),
      field: tablet,
      isTablet: true,
      now: 0,
      rand: half,
      preview: { boxWidth: 358, boxHeight: 160, motionVariant: 'full' },
    });
    setBoredMultiplier(w, 2, 1.5);
    expect(w.boredMultiplier).toEqual({ speed: 1, size: 1 });
  });
});

describe('ふぞろいな値 (T-S6, SD2・SD7)', () => {
  const spec = (over: Record<string, unknown>): PreySpawnSpec => ({ kindId: 'string', count: 1, intervalSec: 0, spreadSec: 0, sizeScale: 1, speedScale: 1, ...over }) as PreySpawnSpec;

  it.each(ODD.map((v, i) => [i, v]))('T-S6: the operations do not throw for the odd value #%i in the time, the point, the size and the multipliers', (_i, odd) => {
    const w = outWorld({ string: 1, tail: 1, teaser: 1, mouse: 1, bird: 1 });
    const bad = odd as never;
    const preview = createWorld({ specs: specsOf({ string: 1 }), field: tablet, isTablet: true, now: 0, rand: half, preview: { boxWidth: 358, boxHeight: 160, motionVariant: 'full' } });
    for (const target of [w, preview]) {
      expect(() => stepWorld(target, tablet, bad, half)).not.toThrow();
      expect(() => stepWorld(target, bad, 100, half)).not.toThrow();
      expect(() => touchWorld(target, bad, tablet, 100, half)).not.toThrow();
      expect(() => touchWorld(target, { x: bad, y: 1 }, tablet, 100, half)).not.toThrow();
      expect(() => touchWorld(target, { x: 1, y: bad }, tablet, bad, half)).not.toThrow();
      expect(() => touchWorld(target, { x: 1, y: 1 }, bad, 100, half)).not.toThrow();
      expect(() => pointWorld(target, bad, 100, tablet)).not.toThrow();
      expect(() => pointWorld(target, { x: 1, y: 1 }, bad, tablet)).not.toThrow();
      expect(() => pointWorld(target, { x: 1, y: 1 }, 100, bad)).not.toThrow();
      expect(() => drawWorld(target, bad, 100, tablet)).not.toThrow();
      expect(() => drawWorld(target, 'dark', bad, tablet)).not.toThrow();
      expect(() => drawWorld(target, 'dark', 100, bad)).not.toThrow();
      expect(() => setBoredMultiplier(target, bad, bad)).not.toThrow();
      expect(() => setPreviewScales(target, 'string', bad, bad)).not.toThrow();
      expect(() => drawStill({ kindId: bad, boxWidth: bad, boxHeight: bad, background: bad, sizeScale: bad })).not.toThrow();
    }
    // 出し方の値もふぞろいでも、世界を作るときに投げない
    expect(() => createWorld({ specs: [spec({ count: bad, intervalSec: bad, spreadSec: bad, sizeScale: bad, speedScale: bad })], field: tablet, isTablet: true, now: 0, rand: half })).not.toThrow();
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, 'x', undefined, null])('T-S6: a time or a point of %p changes nothing in the state of the world', (bad) => {
    const w = outWorld({ string: 1, mouse: 1 });
    const before = JSON.stringify({ agents: w.agents, pointer: w.pointer, lastNow: w.lastNow, boost: w.touchBoostUntil, ripples: w.ripples });
    const snapshot = () => JSON.stringify({ agents: w.agents, pointer: w.pointer, lastNow: w.lastNow, boost: w.touchBoostUntil, ripples: w.ripples });
    stepWorld(w, tablet, bad as never, half);
    touchWorld(w, { x: 100, y: 100 }, tablet, bad as never, half);
    touchWorld(w, { x: bad as number, y: 100 }, tablet, 100, half);
    touchWorld(w, bad as never, tablet, 100, half);
    pointWorld(w, { x: bad as number, y: 1 }, 100, tablet);
    pointWorld(w, { x: 1, y: 1 }, bad as never, tablet);
    expect(snapshot()).toBe(before);
  });
});

// U2（獲物の順番）が足した警告の印：省略できる形で、文字どおりに書いた世界（印を持たない）でも落ちない（NFR5.2）
describe('V4-NFR5.2: 新しい警告の印は、印を持たない世界でも落ちない', () => {
  const NEW_CAUSES = ['skipped', 'noPool', 'capped', 'noLeave'] as const;

  /** 文字どおりに書いた世界（U2 より前の試験と同じ形。新しい印も、warned もない） */
  const literalWorld = (): World => ({
    agents: [],
    ripples: [],
    lastNow: 0,
    pointer: null,
    boredMultiplier: { speed: 1, size: 1 },
    touchBoostUntil: 0,
  });

  it('V4-NFR5.2: createWarned makes every new mark false, and the old marks are still there', () => {
    const warned = createWarned();
    for (const cause of NEW_CAUSES) expect(warned[cause]).toBe(false);
    expect([warned.background, warned.size, warned.bored, warned.input]).toEqual([false, false, false, false]);
    expect(warned.boundTo).toBeNull();
  });

  it.each(NEW_CAUSES)('V4-NFR5.2: the cause %s warns once per world, and makes its own text only the first time', (cause) => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const make = jest.fn(() => `[prey] ${cause}`);
    const w = { ...literalWorld(), warned: createWarned() };
    for (let i = 0; i < 50; i += 1) warnOnce(w, cause, make);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(make).toHaveBeenCalledTimes(1);
    expect(w.warned[cause]).toBe(true);
    // 別の原因は、別に 1 回
    const other = NEW_CAUSES.find((c) => c !== cause)!;
    warnOnce(w, other, () => '[prey] other');
    expect(warn).toHaveBeenCalledTimes(2);
    // 別の世界は、もう 1 回
    warnOnce({ ...literalWorld(), warned: createWarned() }, cause, make);
    expect(warn).toHaveBeenCalledTimes(3);
  });

  it.each(NEW_CAUSES)('V4-NFR5.2: a world with no warned at all, and a world whose warned has no new marks, warn once for %s and do not throw', (cause) => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const bare = literalWorld();
    expect(() => warnOnce(bare, cause, () => '[prey] bare')).not.toThrow();
    warnOnce(bare, cause, () => '[prey] bare');
    expect(warn).toHaveBeenCalledTimes(1);
    expect(warnedOf(bare)[cause]).toBe(true);

    const { skipped, noPool, capped, noLeave, ...oldMarks } = createWarned();
    void [skipped, noPool, capped, noLeave];
    const old: World = { ...literalWorld(), warned: oldMarks };
    expect(() => warnOnce(old, cause, () => '[prey] old')).not.toThrow();
    warnOnce(old, cause, () => '[prey] old');
    expect(warn).toHaveBeenCalledTimes(2);
  });
});
