import { drawStill } from '../../src/prey/engine/drawStill';
import { drawWorld } from '../../src/prey/engine/drawWorld';
import * as guards from '../../src/prey/engine/guards';
import { createWorld, previewKindLabel, setBoredMultiplier, setPreviewScales, stepWorld, touchWorld } from '../../src/prey/engine/world';
import { PREY_KIND_IDS } from '../../src/prey/kinds';
import type { World } from '../../src/prey/types';
import { specsOf } from '../helpers/preyCounts';

const tablet = { width: 1024, height: 768 };
const half = () => 0.5;

let warn: jest.SpyInstance;
beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

function newWorld(): World {
  const w = createWorld({ specs: specsOf({ string: 1, mouse: 1 }), field: tablet, isTablet: true, now: 0, rand: half });
  stepWorld(w, tablet, 16, half);
  warn.mockClear();
  return w;
}

describe('警告は世界ごと・原因ごとに 1 回 (T-S5, SD3)', () => {
  it('T-S5: the same cause for 100 frames leaves one warning', () => {
    const w = newWorld();
    for (let i = 0; i < 100; i += 1) {
      drawWorld(w, 'sepia', 100 + i, tablet); // 知らない背景
      setBoredMultiplier(w, 0, 0); // 飽きの倍率
      stepWorld(w, { width: 0, height: 0 }, 200 + i, half); // 使えない広さ
      stepWorld(w, tablet, Number.NaN, half); // 数でない時刻
    }
    expect(warn).toHaveBeenCalledTimes(4); // 4 つの原因に 1 回ずつ
  });

  it('T-S5: a different cause leaves its own warning once, in order of arrival', () => {
    const w = newWorld();
    drawWorld(w, 'sepia', 100, tablet);
    expect(warn).toHaveBeenCalledTimes(1);
    setBoredMultiplier(w, -1, 1);
    expect(warn).toHaveBeenCalledTimes(2);
    touchWorld(w, { x: Number.NaN, y: 1 }, tablet, 100, half);
    expect(warn).toHaveBeenCalledTimes(3);
    drawWorld(w, 'sepia', 101, tablet);
    setBoredMultiplier(w, -1, 1);
    touchWorld(w, { x: Number.NaN, y: 1 }, tablet, 101, half);
    expect(warn).toHaveBeenCalledTimes(3); // 同じ原因は、もう出ない
    expect(w.warned).toMatchObject({ background: true, bored: true, input: true, size: false });
  });

  it('T-S5: a world made again warns once more for the same cause', () => {
    const first = newWorld();
    drawWorld(first, 'sepia', 100, tablet);
    drawWorld(first, 'sepia', 101, tablet);
    expect(warn).toHaveBeenCalledTimes(1);
    const second = newWorld(); // 作り直した世界（newWorld は、警告の数を 0 に戻す）
    drawWorld(second, 'sepia', 100, tablet);
    expect(warn).toHaveBeenCalledTimes(1);
    // 遊びの世界と見本の世界は、互いに影響しない
    const preview = createWorld({ specs: specsOf({ string: 1 }), field: tablet, isTablet: true, now: 0, rand: half, preview: { boxWidth: 358, boxHeight: 160, motionVariant: 'full' } });
    warn.mockClear();
    drawWorld(preview, 'sepia', 100, tablet);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('T-S5: the text has only the kind or the name of the value, the value it got and what it did, and no object contents', () => {
    const w = newWorld();
    drawWorld(w, 'sepia', 100, tablet);
    setBoredMultiplier(w, 0, Number.NaN);
    stepWorld(w, tablet, Number.NaN, half);
    const lines = warn.mock.calls.map((c) => String(c[0]));
    expect(lines[0]).toContain('"sepia"');
    expect(lines[1]).toContain('速さ=0');
    expect(lines[1]).toContain('大きさ=NaN');
    expect(lines[2]).toContain('now=NaN');
    // 世界を作るときの警告：種類の id・値の名前・受け取った値・直した値
    warn.mockClear();
    createWorld({ specs: [{ kindId: 'string', count: 99, intervalSec: 1, spreadSec: 1, sizeScale: 1, speedScale: 1 }], field: tablet, isTablet: true, now: 0, rand: half });
    expect(String(warn.mock.calls[0][0])).toBe('[prey] string count: 受け取った値=99 → 20 に収めた');
  });

  it('T-S5: a value that is a function, an object or a Symbol does not throw when the text is made, and shows only the type', () => {
    const odd: unknown[] = [() => 1, { secret: 'x'.repeat(50) }, Symbol('s'), 'y'.repeat(40)];
    const lines: string[] = [];
    for (const v of odd) {
      const fresh = newWorld();
      expect(() => setBoredMultiplier(fresh, v as number, v as number)).not.toThrow();
      expect(() => drawWorld(fresh, v, 100, tablet)).not.toThrow();
      expect(() => stepWorld(fresh, tablet, v as number, half)).not.toThrow();
      lines.push(...warn.mock.calls.map((c) => String(c[0])));
    }
    const text = lines.join('\n');
    expect(text).toContain('function');
    expect(text).toContain('object');
    expect(text).toContain('symbol');
    expect(text).not.toContain('secret');
    expect(text).not.toContain('y'.repeat(40));
  });

  it('T-S5: after the mark is set, the text is not made again (warnOnce does not call the text maker, so show is not called)', () => {
    const w = newWorld();
    const make = jest.fn(() => 'text');
    for (let i = 0; i < 50; i += 1) guards.warnOnce(w, 'bored', make);
    expect(make).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledTimes(1);
    // 世界の操作も、同じ原因なら 1 回で、印が付いたあとは警告の数が増えない
    drawWorld(w, 'sepia', 100, tablet);
    const after = warn.mock.calls.length;
    for (let i = 0; i < 50; i += 1) drawWorld(w, 'sepia', 101 + i, tablet);
    expect(warn.mock.calls.length).toBe(after);
  });

  it('T-S5: drawWorld warns once per world, and drawStill warns every time it is called', () => {
    const w = newWorld();
    for (let i = 0; i < 3; i += 1) drawWorld(w, 'sepia', 100 + i, tablet);
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockClear();
    for (let i = 0; i < 3; i += 1) drawStill({ kindId: 'string', boxWidth: 358, boxHeight: 160, background: 'sepia', sizeScale: 1 });
    expect(warn).toHaveBeenCalledTimes(3);
    warn.mockClear();
    for (let i = 0; i < 3; i += 1) drawStill({ kindId: 'string', boxWidth: 0, boxHeight: 160, background: 'dark', sizeScale: 1 });
    expect(warn).toHaveBeenCalledTimes(3);
  });
});

/** 見本の世界（短い辺 320 の四角）。 */
function previewWorld(kindId = 'string'): World {
  return createWorld({
    specs: specsOf({ [kindId]: 1 }),
    field: { width: 0, height: 0 },
    isTablet: true,
    now: 0,
    rand: half,
    preview: { boxWidth: 358, boxHeight: 160, motionVariant: 'full' },
  });
}

const STRANGE_KIND_IDS: unknown[] = ['x'.repeat(300), '<script>\n記号 %s ${1+1}', 12, undefined, null, {}];

describe('setPreviewScales の警告の頭は、種類の一覧にある id か unknown だけ (U1 の R-07。NFR11.2)', () => {
  it('R-07: previewKindLabel returns the id for a kind of the list and unknown for anything else', () => {
    for (const id of PREY_KIND_IDS) expect(previewKindLabel(id)).toBe(id);
    for (const strange of STRANGE_KIND_IDS) expect(previewKindLabel(strange)).toBe('unknown');
    expect(PREY_KIND_IDS).toContain('ball'); // 新しい種類は、一覧を直接見るので、そのまま通る
    expect(previewKindLabel('kedama')).toBe('kedama');
  });

  it('R-07: in a play world, a strange kind id never reaches the line; the head is unknown', () => {
    for (const strange of STRANGE_KIND_IDS) {
      const w = newWorld();
      setPreviewScales(w, strange as string, 1, 1);
      expect(warn).toHaveBeenCalledTimes(1);
      const line = String(warn.mock.calls[0][0]);
      expect(line).toContain('unknown');
      expect(line).not.toContain('xxxxxxxxxx');
      expect(line).not.toContain('<script>');
      warn.mockClear();
    }
  });

  it('R-07: in a preview world, a strange kind id and a value that is not a number leave unknown at the head', () => {
    for (const strange of STRANGE_KIND_IDS) {
      const w = previewWorld();
      warn.mockClear();
      setPreviewScales(w, strange as string, Number.NaN, 'fast' as unknown as number);
      expect(warn).toHaveBeenCalled();
      for (const call of warn.mock.calls) {
        const line = String(call[0]);
        expect(line).toContain('unknown');
        expect(line).not.toContain('xxxxxxxxxx');
        expect(line).not.toContain('<script>');
      }
    }
  });

  it('R-07: a kind of the list keeps its id at the head, and the value is still fixed (a kind that is not in the world: nothing is changed)', () => {
    const w = previewWorld('ball');
    warn.mockClear();
    setPreviewScales(w, 'ball', Number.NaN, 5);
    const lines = warn.mock.calls.map((c) => String(c[0]));
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) expect(line).toContain('ball');
    // 世界にいる獲物の倍率は、収めた値（NaN → 1・5 → 2）
    expect(w.agents[0].sizeScale).toBe(1);
    expect(w.agents[0].speedScale).toBe(2);
  });
});
