import { innermostState } from '../../src/prey/behaviors/modifiers';
import type { BirdJointState } from '../../src/prey/behaviors/birdJoint';
import { applyModifiers, isModifiedState, probe } from '../../src/prey/behaviors/modifiers';
import type { ToyAgentState } from '../../src/prey/behaviors/strand';
import { drawStill } from '../../src/prey/engine/drawStill';
import { drawWorld } from '../../src/prey/engine/drawWorld';
import { createWorld, pointWorld, setPreviewScales, stepWorld, touchWorld } from '../../src/prey/engine/world';
import { PREY_BASE_BEHAVIORS, PREY_BEHAVIORS, PREY_KIND_IDS, PREY_KINDS } from '../../src/prey/kinds';
import type { Agent, BehaviorWithExtras, PreviewSpec, PreySpawnSpec, World } from '../../src/prey/types';

const STEP_MS = 16;
const half = () => 0.5;
/** 見本の世界を作るとき、渡す広さは使われない（わざと違う値を渡す） */
const ignored = { width: 5, height: 5 };

function spec(kindId: string, sizeScale = 1, speedScale = 1): PreySpawnSpec {
  return { kindId, count: 1, intervalSec: 12, spreadSec: 5, sizeScale, speedScale };
}

function previewWorld(kindId: string, preview: PreviewSpec, sizeScale = 1, speedScale = 1): World {
  return createWorld({ specs: [spec(kindId, sizeScale, speedScale)], field: ignored, isTablet: true, now: 0, rand: half, preview });
}

const SMALL: PreviewSpec = { boxWidth: 358, boxHeight: 160, motionVariant: 'full' };

function run(world: World, from: number, frames: number): number {
  let now = from;
  for (let i = 0; i < frames; i += 1) {
    now += STEP_MS;
    stepWorld(world, ignored, now, half);
  }
  return now;
}

function forceStringLeave(agent: Agent): void {
  const toy = (innermostState(agent.state) as ToyAgentState).toy;
  toy.travel!.hasBeenInside = true;
  toy.startledUntil = 0;
  toy.points.forEach((p) => {
    p.x = -5_000;
    p.y = -5_000;
  });
}

let warn: jest.SpyInstance;
beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('見本の世界 (BR6.1〜BR6.6)', () => {
  it('BR6.1: a prey of the preview comes out at the first frame, and again at the next frame after it has left', () => {
    const w = previewWorld('string', SMALL);
    const a = w.agents[0];
    expect(a.phase).toBe('waiting');
    expect(a.nextAppearAt).toBe(0); // 間（12 秒）を待たない
    stepWorld(w, ignored, STEP_MS, half);
    expect(a.phase).toBe('out');
    forceStringLeave(a);
    stepWorld(w, ignored, 2 * STEP_MS, half); // 出きった
    expect(a.phase).toBe('waiting');
    expect(a.nextAppearAt).toBe(2 * STEP_MS);
    stepWorld(w, ignored, 3 * STEP_MS, half); // 次のコマで、また出る
    expect(a.phase).toBe('out');
  });

  it('BR6.2: touching a preview changes nothing: no hit, no ripple, no finger position, no touch boost, no touched time', () => {
    const w = previewWorld('mouse', SMALL);
    run(w, 0, 60);
    const m = (innermostState(w.agents[0].state) as { mouse: { x: number; y: number } }).mouse;
    const before = JSON.stringify(w.agents);
    const result = touchWorld(w, { x: m.x, y: m.y }, ignored, 2_000, half);
    expect(result).toEqual({ hit: false, cues: [], hitKinds: [] });
    pointWorld(w, { x: 3, y: 4 }, 2_100, ignored);
    expect(w.ripples).toHaveLength(0);
    expect(w.pointer).toBeNull();
    expect(w.touchBoostUntil).toBe(0);
    expect(w.agents[0].lastTouchedAt).toBeNull();
    expect(JSON.stringify(w.agents)).toBe(before);
  });

  it('BR6.4: the world is 320 pt on the short side, and the scale is the short side of the box divided by 320', () => {
    const square = previewWorld('string', { boxWidth: 44, boxHeight: 44, motionVariant: 'full' });
    expect(square.field).toEqual({ width: 320, height: 320 });
    expect(square.previewScale).toBeCloseTo(0.1375, 9);
    expect(square.previewMode).toBe(true);
    const wide = previewWorld('string', SMALL);
    expect(wide.field).toEqual({ width: 716, height: 320 });
    expect(wide.previewScale).toBeCloseTo(0.5, 9);
    // 遊びの世界は、縮めない
    const play = createWorld({ specs: [spec('string')], field: { width: 1024, height: 768 }, isTablet: true, now: 0, rand: half });
    expect(play.previewMode).toBe(false);
    expect(play.previewScale).toBe(1);
  });

  it('BR6.4: a preview uses its own 320 pt world even when 44 x 44 is handed to step and draw', () => {
    const w = previewWorld('mouse', { boxWidth: 44, boxHeight: 44, motionVariant: 'full' });
    const step = jest.spyOn(PREY_BEHAVIORS.mouse, 'step');
    run(w, 0, 3);
    expect(step).toHaveBeenCalled();
    expect(step.mock.calls[0][1]).toEqual({ width: 320, height: 320 });
    expect(step.mock.calls[0][6]).toEqual({ left: 0, top: 0, width: 320, height: 320 }); // 見えている広さも、320 × 320
    // 描くときも、渡された広さでなく 320 × 320 を地の色で塗り、その四角で切る。まず見本の四角に縮める
    const picture = drawWorld(w, 'dark', 100, { width: 44, height: 44 }) as unknown as { __calls: { name: string; args: unknown[] }[] };
    const names = picture.__calls.map((c) => c.name);
    expect(names.indexOf('scale')).toBeLessThan(names.indexOf('drawRect'));
    const scale = picture.__calls.find((c) => c.name === 'scale')!;
    expect(scale.args[0]).toBeCloseTo(0.1375, 9);
    const ground = picture.__calls.find((c) => c.name === 'drawRect')!;
    expect(ground.args[0]).toEqual({ x: 0, y: 0, width: 320, height: 320 });
  });

  it('BR6.3・BR2.3: setPreviewScales takes the new size and speed from the next frame, where the prey is (it does not come in again)', () => {
    const w = previewWorld('string', SMALL, 1, 1);
    run(w, 0, 20);
    const a = w.agents[0];
    const toy = (innermostState(a.state) as ToyAgentState).toy;
    const head = { ...toy.points[0] };
    const width = toy.width;
    setPreviewScales(w, 'string', 2, 2);
    expect([a.sizeScale, a.speedScale]).toEqual([2, 2]);
    const hitRadius = PREY_BEHAVIORS.string.touchArea(a.state, a.baseSize * a.sizeScale).radius;
    stepWorld(w, ignored, 21 * STEP_MS, half);
    expect(toy.width).toBeCloseTo(2 * width, 9); // 体の太さ・長さ
    expect(hitRadius).toBeGreaterThanOrEqual(2 * 36 - 1e-9); // 当たる範囲（下限の 36 も 2 倍）
    expect(a.phase).toBe('out');
    expect(Math.hypot(toy.points[0].x - head.x, toy.points[0].y - head.y)).toBeLessThan(100); // 今いる所から続く
    // 範囲の外・数でない値は収める
    setPreviewScales(w, 'string', 9, Number.NaN);
    expect([a.sizeScale, a.speedScale]).toEqual([2, 1]);
    setPreviewScales(w, 'string', 0.1, 0.1);
    expect([a.sizeScale, a.speedScale]).toEqual([0.5, 0.5]);
  });

  it('BR2.6: a play world does not take new scales, and leaves a warning', () => {
    const play = createWorld({ specs: [spec('string')], field: { width: 1024, height: 768 }, isTablet: true, now: 0, rand: half });
    setPreviewScales(play, 'string', 2, 2);
    expect([play.agents[0].sizeScale, play.agents[0].speedScale]).toEqual([1, 1]);
    expect(warn).toHaveBeenCalled();
    expect(String(warn.mock.calls[0][0])).toContain('string');
  });

  it('BR6.5: a base preview does not wear the modifiers, a full preview does, and a play world is always full', () => {
    const kind = PREY_KINDS.find((k) => k.id === 'string')!;
    const originalMotion = kind.motion;
    const originalTable = PREY_BEHAVIORS.string;
    try {
      // 種類の動きに、試しの部品をかぶせた形にして、かぶせる前の動き（baseMotion）と見分ける
      const worn = applyModifiers(kind.baseMotion as BehaviorWithExtras, [{ id: 'probe', params: {} }], { probe }, 'string');
      kind.motion = worn as unknown as typeof kind.motion;
      PREY_BEHAVIORS.string = worn as unknown as typeof originalTable;

      const full = previewWorld('string', SMALL);
      const base = previewWorld('string', { ...SMALL, motionVariant: 'base' });
      expect(full.motionVariant).toBe('full');
      expect(base.motionVariant).toBe('base');
      expect(isModifiedState(full.agents[0].state)).toBe(true);
      expect(isModifiedState(base.agents[0].state)).toBe(false);
      const baseStep = jest.spyOn(PREY_BASE_BEHAVIORS.string, 'step');
      run(base, 0, 3);
      expect(baseStep).toHaveBeenCalled();

      // 遊びの世界に base が来たら、full にして警告を残す
      const play = createWorld({ specs: [spec('string')], field: { width: 1024, height: 768 }, isTablet: true, now: 0, rand: half, motionVariant: 'base' });
      expect(play.motionVariant).toBe('full');
      expect(isModifiedState(play.agents[0].state)).toBe(true);
      expect(warn).toHaveBeenCalled();
    } finally {
      kind.motion = originalMotion;
      PREY_BEHAVIORS.string = originalTable;
    }
  });

  it.each([...PREY_KIND_IDS])('BR6.6: draws a still picture of %s, with the ground and the clip, without keeping a state', (kindId) => {
    const picture = drawStill({ kindId, boxWidth: 358, boxHeight: 160, background: 'dark', sizeScale: 1 }) as unknown as {
      __picture: boolean;
      __calls: { name: string; args: unknown[] }[];
    };
    expect(picture.__picture).toBe(true);
    const names = picture.__calls.map((c) => c.name);
    expect(names[0]).toBe('save');
    expect(names).toContain('drawRect'); // 地を塗る
    expect(names).toContain('clipRect'); // 世界の広さで切る
    expect(names.filter((n) => n.startsWith('draw') && n !== 'drawRect').length).toBeGreaterThanOrEqual(1); // 獲物の体も描かれた
    // 毎回作る：同じ指定で 2 回描いても、同じ絵になる
    const again = drawStill({ kindId, boxWidth: 358, boxHeight: 160, background: 'dark', sizeScale: 1 }) as unknown as { __calls: unknown[] };
    expect(JSON.stringify(again.__calls)).toBe(JSON.stringify(picture.__calls));
  });

  it('BR6.6: the body of a still picture is a whole body in the middle of the world, facing right', () => {
    for (const kind of PREY_KINDS) {
      const state = kind.stillPose({ bodySize: kind.size.phone, field: { width: 716, height: 320 } }) as unknown as {
        mouse?: { x: number; y: number; dir: number };
        toy?: { points: { x: number; y: number }[] };
        x?: number;
        y?: number;
        dir?: number;
        center?: { x: number; y: number };
        tail?: { x: number; y: number }[];
      };
      if (kind.id === 'ball') {
        // はねるボール：玉の中心が世界の真ん中（BR6.7）
        expect([state.x, state.y]).toEqual([358, 160]);
      } else if (kind.id === 'kedama') {
        // けだま：玉と尻尾の点がすべて世界の中・尻尾は玉の下へまっすぐ（BR6.7）
        expect(state.center!.x).toBe(358);
        for (const p of [state.center!, ...state.tail!]) {
          expect(p.x).toBeGreaterThanOrEqual(0);
          expect(p.x).toBeLessThanOrEqual(716);
          expect(p.y).toBeGreaterThanOrEqual(0);
          expect(p.y).toBeLessThanOrEqual(320);
        }
      } else if (state.mouse) expect([state.mouse.x, state.mouse.y, state.mouse.dir]).toEqual([358, 160, 1]);
      else if (state.toy) {
        const xs = state.toy.points.map((p) => p.x);
        // 体の頭（先）は右、世界の幅の中に収まる
        expect(Math.max(...xs)).toBeCloseTo(xs[0], 6);
        expect(Math.max(...xs)).toBeLessThanOrEqual(716);
        expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
      } else {
        const bird = state as unknown as BirdJointState;
        expect([bird.x, bird.y, bird.dir]).toEqual([358, 160, 1]);
      }
    }
  });

  it('BR6.6: a kind with no still pose, an unknown kind, and a box that cannot be used give the mistaken value (null)', () => {
    expect(drawStill({ kindId: 'snake', boxWidth: 358, boxHeight: 160, background: 'dark', sizeScale: 1 })).toBeNull();
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(drawStill({ kindId: 'string', boxWidth: bad, boxHeight: 160, background: 'dark', sizeScale: 1 })).toBeNull();
    }
    const kind = PREY_KINDS[0];
    const original = kind.stillPose;
    try {
      (kind as { stillPose: unknown }).stillPose = undefined;
      expect(drawStill({ kindId: kind.id, boxWidth: 358, boxHeight: 160, background: 'dark', sizeScale: 1 })).toBeNull();
    } finally {
      kind.stillPose = original;
    }
  });
});
