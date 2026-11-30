import { createWorld, stepWorld, touchWorld } from '../../src/prey/engine/world';
import { PREY_KIND_IDS, preyKindOf } from '../../src/prey/kinds';
import type { PreySpawnSpec, World } from '../../src/prey/types';

const tablet = { width: 1024, height: 768 };
const rand = () => 0.5;

let warn: jest.SpyInstance;
beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

/** 範囲の中の値の出し方（string）。上書きしたい値だけ渡す。 */
function spec(over: Record<string, unknown> = {}): PreySpawnSpec {
  return { kindId: 'string', count: 2, intervalSec: 5, spreadSec: 2, sizeScale: 1.5, speedScale: 0.8, ...over } as PreySpawnSpec;
}

const make = (specs: unknown): World => createWorld({ specs: specs as PreySpawnSpec[], field: tablet, isTablet: true, now: 0, rand });

describe('出し方の確かめ (BR2.1〜BR2.5, BR6.5)', () => {
  it('BR2.1〜BR2.3: keeps values in range as they are, and leaves no warning', () => {
    const w = make([spec()]);
    expect(w.agents).toHaveLength(2);
    for (const a of w.agents) {
      expect([a.intervalSec, a.spreadSec, a.sizeScale, a.speedScale]).toEqual([5, 2, 1.5, 0.8]);
    }
    expect(warn).not.toHaveBeenCalled();
  });

  it('BR2.1: puts the count in 0 to 20 as a whole number, and makes no prey for 0', () => {
    expect(make([spec({ count: -1 })]).agents).toHaveLength(0);
    expect(make([spec({ count: 0 })]).agents).toHaveLength(0);
    expect(make([spec({ count: 21 })]).agents).toHaveLength(20);
    expect(make([spec({ count: 2.7 })]).agents).toHaveLength(2);
    expect(make([spec({ count: 20 })]).agents).toHaveLength(20);
  });

  it('BR2.2: puts the interval in 0 to 60 s, and the spread in 0 to the interval', () => {
    const lows = make([spec({ intervalSec: -1, spreadSec: -1 })]).agents[0];
    expect([lows.intervalSec, lows.spreadSec]).toEqual([0, 0]);
    const high = make([spec({ intervalSec: 61, spreadSec: 100 })]).agents[0];
    expect([high.intervalSec, high.spreadSec]).toEqual([60, 60]);
    const wide = make([spec({ intervalSec: 10, spreadSec: 20 })]).agents[0];
    expect([wide.intervalSec, wide.spreadSec]).toEqual([10, 10]);
    const edge = make([spec({ intervalSec: 60, spreadSec: 60 })]).agents[0];
    expect([edge.intervalSec, edge.spreadSec]).toEqual([60, 60]);
  });

  it('BR2.3: puts the size and the speed in 0.5 to 2', () => {
    const low = make([spec({ sizeScale: 0.1, speedScale: 0 })]).agents[0];
    expect([low.sizeScale, low.speedScale]).toEqual([0.5, 0.5]);
    const high = make([spec({ sizeScale: 3, speedScale: 100 })]).agents[0];
    expect([high.sizeScale, high.speedScale]).toEqual([2, 2]);
    const edge = make([spec({ sizeScale: 0.5, speedScale: 2 })]).agents[0];
    expect([edge.sizeScale, edge.speedScale]).toEqual([0.5, 2]);
  });

  it('BR2.4: replaces a value that is not a number with the first value of the kind (1 prey, 1.5 s ± 1 s, size and speed 1)', () => {
    const def = preyKindOf('string')!;
    for (const bad of [undefined, null, Number.NaN, Number.POSITIVE_INFINITY, 'x', {}]) {
      const w = make([spec({ count: bad, intervalSec: bad, spreadSec: bad, sizeScale: bad, speedScale: bad })]);
      expect(w.agents).toHaveLength(def.defaultCount);
      const a = w.agents[0];
      expect([a.intervalSec, a.spreadSec, a.sizeScale, a.speedScale]).toEqual([def.defaultIntervalSec, def.defaultSpreadSec, 1, 1]);
    }
  });

  it('BR2.5: skips an unknown kind and a repeated kind, leaves a warning, and does not throw', () => {
    const w = make([spec({ kindId: 'snake' }), spec({ kindId: 'tail', count: 1 }), spec({ kindId: 'tail', count: 5 }), spec({ kindId: 7 }), null]);
    expect(w.agents.map((a) => a.kind)).toEqual(['tail']);
    expect(warn.mock.calls.map((c) => String(c[0])).join('\n')).toContain('snake');
    expect(warn.mock.calls.length).toBeGreaterThanOrEqual(4);
  });

  it('BR2.5: makes a world with no prey when there is no spec, or the specs are not a list, and it can be stepped, touched and drawn', () => {
    for (const specs of [[], undefined, null, 'x', 5, {}]) {
      const w = make(specs);
      expect(w.agents).toHaveLength(0);
      expect(() => stepWorld(w, tablet, 100, rand)).not.toThrow();
      expect(touchWorld(w, { x: 1, y: 1 }, tablet, 200, rand)).toEqual({ hit: false, cues: [], hitKinds: [] });
    }
  });

  it('BR6.5: a play world uses the full motion; a base request is turned into full and leaves a warning', () => {
    createWorld({ specs: [spec()], field: tablet, isTablet: true, now: 0, rand, motionVariant: 'full' });
    expect(warn).not.toHaveBeenCalled();
    const w = createWorld({ specs: [spec()], field: tablet, isTablet: true, now: 0, rand, motionVariant: 'base' });
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.calls[0][0])).toContain('motionVariant');
    expect(w.agents).toHaveLength(2);
  });

  it('BR2.5: gives ids from 0 in a row, in the order of the kind list, whatever the order of the specs', () => {
    const specs = [...PREY_KIND_IDS].reverse().map((kindId) => spec({ kindId, count: 2 }));
    const w = make(specs);
    expect(w.agents.map((a) => a.id)).toEqual([...Array(PREY_KIND_IDS.length * 2).keys()]);
    expect(w.agents.map((a) => a.kind)).toEqual(PREY_KIND_IDS.flatMap((k) => [k, k]));
  });

  it('BR2.1〜BR2.4: leaves one warning for each value it corrected, with the kind, the value it got and what it did, and no more', () => {
    make([spec({ count: 25, intervalSec: 'x', spreadSec: 1, sizeScale: 9 })]);
    const lines = warn.mock.calls.map((c) => String(c[0]));
    expect(lines).toHaveLength(3); // count・intervalSec・sizeScale
    expect(lines.some((l) => l.includes('string') && l.includes('count') && l.includes('25'))).toBe(true);
    expect(lines.some((l) => l.includes('intervalSec') && l.includes('"x"'))).toBe(true);
    expect(lines.some((l) => l.includes('sizeScale') && l.includes('9'))).toBe(true);
    // 関数・オブジェクトも、文を作るときに投げない
    expect(() => make([spec({ count: () => 1, intervalSec: { a: 1 }, spreadSec: Symbol('s') })])).not.toThrow();
  });
});
