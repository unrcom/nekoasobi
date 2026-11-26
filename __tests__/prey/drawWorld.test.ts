import { PREY_RENDERERS } from '../../src/prey/kinds';
import { colorOf, drawWorld } from '../../src/prey/engine/drawWorld';
import { createWorld, stepWorld, touchWorld } from '../../src/prey/engine/world';
import { toyPalette } from '../../src/prey/kinds/palette';
import { evenly, specsOf } from '../helpers/preyCounts';

const field = { width: 1024, height: 768 };

afterEach(() => jest.restoreAllMocks());

describe('drawWorld (FR3.1, FR4.3)', () => {
  it('draws every visible prey and the ripples of a busy world into one picture', () => {
    const rand = () => 0.5;
    const world = createWorld({ specs: specsOf(evenly(30)), field, isTablet: true, now: 0, rand });
    for (let now = 16; now < 10_000; now += 16) stepWorld(world, field, now, rand);
    touchWorld(world, { x: 512, y: 384 }, field, 10_000, rand);
    const renderers = Object.keys(PREY_RENDERERS).map((kind) => jest.spyOn(PREY_RENDERERS, kind));
    expect(drawWorld(world, 'dark', 10_100, field)).toEqual({ __picture: true });
    expect(renderers.some((r) => r.mock.calls.length > 0)).toBe(true);
  });

  // 重ねて描く表示（Overlay）をなくしたので、skipKinds の引数もなくなった（D8）。同じ形で、待っている獲物は描かないことを確かめる
  it('does not draw a prey that is still waiting, and draws it once it is out (BR1.6)', () => {
    const rand = () => 0.5;
    const world = createWorld({ specs: specsOf(evenly(5)), field, isTablet: true, now: 0, rand });
    const teaser = jest.spyOn(PREY_RENDERERS, 'teaser');
    drawWorld(world, 'dark', 0, field);
    expect(teaser).not.toHaveBeenCalled();
    stepWorld(world, field, 0, rand); // 1 コマ進めて、獲物を出す
    drawWorld(world, 'dark', 0, field);
    expect(teaser).toHaveBeenCalled();
  });

  it('takes the colors from the palette of the current background', () => {
    expect(colorOf(0, toyPalette('dark'))).toBe(toyPalette('dark').toys[0]);
    expect(colorOf(2, toyPalette('light'))).toBe(toyPalette('light').toys[2]);
    expect(colorOf(5, toyPalette('light'))).toBe(toyPalette('light').toys[2]);
    expect(colorOf('mouse', toyPalette('light'))).toBe(toyPalette('light').mouse);
  });
});

type Call = { name: string; args: unknown[] };
const callsOf = (picture: unknown): Call[] => (picture as { __calls: Call[] }).__calls;

/** 獲物が 1 匹出ている世界（出し方は間 0 秒）。 */
function outWorld(kindId = 'string'): ReturnType<typeof createWorld> {
  const rand = () => 0.5;
  const world = createWorld({ specs: specsOf({ [kindId]: 1 }), field, isTablet: true, now: 0, rand });
  stepWorld(world, field, 0, rand);
  return world;
}

describe('地の色・切り取り・反対の色 (BR7.6, BR7.7)', () => {
  it.each([
    ['dark', '#14161A'],
    ['light', '#D9DCE0'],
  ])('BR7.6: paints the whole field with the ground color of the %s palette, first, and clips to it', (background, ground) => {
    const calls = callsOf(drawWorld(outWorld(), background, 0, field));
    const rect = calls.find((c) => c.name === 'drawRect')!;
    expect(rect.args[0]).toEqual({ x: 0, y: 0, width: 1024, height: 768 });
    expect(rect.args[1]).toEqual({ paintColor: ground });
    const names = calls.map((c) => c.name);
    expect(names.indexOf('drawRect')).toBeLessThan(names.indexOf('drawPath')); // 獲物より先に塗る
    expect(names.indexOf('clipRect')).toBeGreaterThan(names.indexOf('drawRect'));
    expect(calls.find((c) => c.name === 'clipRect')!.args[0]).toEqual({ x: 0, y: 0, width: 1024, height: 768 });
  });

  it('BR7.6: a background that is not dark or light draws with the dark palette, and does not throw', () => {
    for (const bad of [undefined, null, 'sepia', 3]) {
      const calls = callsOf(drawWorld(outWorld(), bad, 0, field));
      expect(calls.find((c) => c.name === 'drawRect')!.args[1]).toEqual({ paintColor: '#14161A' });
    }
  });

  it('BR7.6: the whole rect is painted and clipped before the zoom, and the body is drawn inside the zoom', () => {
    const world = outWorld();
    world.boredMultiplier = { speed: 1, size: 1.5 };
    const names = callsOf(drawWorld(world, 'dark', 0, field)).map((c) => c.name);
    const zoom = names.indexOf('scale');
    expect(zoom).toBeGreaterThan(-1);
    expect(names.indexOf('drawRect')).toBeLessThan(zoom); // 地の塗りは、拡大の前（拡大の間も、四角の全部が塗られる）
    expect(names.indexOf('clipRect')).toBeLessThan(zoom); // 世界の外に置いた体は、拡大の前に切られる
    expect(names.indexOf('drawPath')).toBeGreaterThan(zoom);
  });

  it('BR7.7: hands the contrast color, the touched time and the body size to every renderer, whatever the kind', () => {
    for (const [background, contrast] of [
      ['dark', '#111111'],
      ['light', '#F5F5F5'],
    ] as const) {
      const world = createWorld({ specs: specsOf(evenly(5)), field, isTablet: true, now: 0, rand: () => 0.5 });
      stepWorld(world, field, 0, () => 0.5);
      const seen: { kind: string; contrast: string; touchedAt: number | null; bodySize: number }[] = [];
      for (const kind of Object.keys(PREY_RENDERERS)) {
        jest.spyOn(PREY_RENDERERS, kind).mockImplementation((_canvas, _state, ctx) => {
          seen.push({ kind, contrast: ctx.contrast, touchedAt: ctx.touchedAt, bodySize: ctx.bodySize });
        });
      }
      world.agents.find((a) => a.kind === 'mouse')!.lastTouchedAt = 777;
      drawWorld(world, background, 100, field);
      expect(seen.length).toBeGreaterThanOrEqual(2);
      for (const s of seen) {
        expect(s.contrast).toBe(contrast);
        const agent = world.agents.find((a) => a.kind === s.kind)!;
        expect(s.bodySize).toBe(agent.baseSize * agent.sizeScale);
        expect(s.touchedAt).toBe(s.kind === 'mouse' ? 777 : null);
      }
      jest.restoreAllMocks();
    }
  });

  it('BR7.6: draws nothing when the field cannot be used, and does not throw', () => {
    const world = outWorld();
    for (const bad of [{ width: 0, height: 768 }, { width: -1, height: 5 }, { width: Number.NaN, height: 5 }]) {
      expect(callsOf(drawWorld(world, 'dark', 0, bad))).toEqual([]);
    }
  });
});
