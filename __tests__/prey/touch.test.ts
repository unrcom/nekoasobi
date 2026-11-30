import { innermostState } from '../../src/prey/behaviors/modifiers';
import type { MouseAgentState } from '../../src/prey/behaviors/mouse';
import { createWorld, pointWorld, stepWorld, toWorldPoint, touchWorld, visibleRectOf } from '../../src/prey/engine/world';
import { PREY_BEHAVIORS } from '../../src/prey/kinds';
import type { World } from '../../src/prey/types';

const tablet = { width: 1024, height: 768 };
const STEP_MS = 16;
const half = () => 0.5;

afterEach(() => jest.restoreAllMocks());

/** ネズミ 1 匹が出ていて、(x, y) でじっと止まっている世界。飽きてきたときの大きさの倍率は size。 */
function mouseAt(x: number, y: number, size: number): World {
  const w = createWorld({
    specs: [{ kindId: 'mouse', count: 1, intervalSec: 0, spreadSec: 0, sizeScale: 1, speedScale: 1 }],
    field: tablet,
    isTablet: true,
    now: 0,
    rand: half,
  });
  stepWorld(w, tablet, STEP_MS, half); // 出る
  const m = (innermostState(w.agents[0].state) as MouseAgentState).mouse;
  Object.assign(m, { x, y, vx: 0, vy: 0, mode: 'stop', modeUntil: 1e9, leaveAt: 1e9, hasBeenInside: true });
  w.boredMultiplier = { speed: 1, size };
  return w;
}

const centerOf = { x: tablet.width / 2, y: tablet.height / 2 };
/** 拡大 s のとき、世界の点が画面のどこに見えるか。 */
const onScreen = (q: { x: number; y: number }, s: number) => ({ x: centerOf.x + (q.x - centerOf.x) * s, y: centerOf.y + (q.y - centerOf.y) * s });

describe('触る・見えている広さ (BR3.5, BR4.5)', () => {
  it('BR3.5: with 1.5x zoom, touching the place where the prey looks to be hits it, and the ripple is put at the prey', () => {
    const w = mouseAt(600, 400, 1.5);
    const shown = onScreen({ x: 600, y: 400 }, 1.5);
    const result = touchWorld(w, shown, tablet, 1_000, half);
    expect(result.hit).toBe(true);
    expect(w.ripples).toHaveLength(1);
    expect(w.ripples[0].x).toBeCloseTo(600, 9);
    expect(w.ripples[0].y).toBeCloseTo(400, 9);
  });

  it('BR3.5: with 1.5x zoom, the point that was touched is not where the prey is hit, but where it is drawn', () => {
    // 世界の (850, 400) にいる。拡大なしなら (850, 400) を触れば当たるが、1.5 倍に拡大されているなら、見えている所を触らないと当たらない
    const zoomed = mouseAt(850, 400, 1.5);
    expect(touchWorld(zoomed, { x: 850, y: 400 }, tablet, 1_000, half).hit).toBe(false);
    expect(zoomed.ripples).toHaveLength(0);
    expect(touchWorld(zoomed, onScreen({ x: 850, y: 400 }, 1.5), tablet, 1_100, half).hit).toBe(true);

    const plain = mouseAt(850, 400, 1);
    expect(touchWorld(plain, { x: 850, y: 400 }, tablet, 1_000, half).hit).toBe(true);
  });

  it('BR3.5: with zoom 1 the touched point is used as it is, and the ripple is put there', () => {
    const w = mouseAt(300, 300, 1);
    expect(toWorldPoint({ x: 12, y: 34 }, tablet, 1)).toEqual({ x: 12, y: 34 });
    touchWorld(w, { x: 310, y: 305 }, tablet, 1_000, half);
    expect(w.ripples[0]).toMatchObject({ x: 310, y: 305 });
    expect(w.pointer).toEqual({ x: 310, y: 305, at: 1_000 });
  });

  it('BR3.5: a prey pushed out of sight by the zoom is only hit where it can be seen', () => {
    // 世界の (5, 384) は、1.5 倍の拡大で画面の左の外に出ている（見える範囲は x が 170.7 から）
    const zoomed = mouseAt(5, 384, 1.5);
    expect(touchWorld(zoomed, { x: 0, y: 384 }, tablet, 1_000, half).hit).toBe(false);
    expect(touchWorld(zoomed, { x: 5, y: 384 }, tablet, 1_100, half).hit).toBe(false);
    // 拡大なしなら、画面の端でも当たる
    expect(touchWorld(mouseAt(5, 384, 1), { x: 5, y: 384 }, tablet, 1_000, half).hit).toBe(true);
  });

  it('BR3.5: moving a finger is put back to the world point in the same way, when the field is given', () => {
    const w = mouseAt(600, 400, 1.5);
    pointWorld(w, { x: 944, y: 424 }, 7, tablet);
    expect(w.pointer!.x).toBeCloseTo(800, 9);
    expect(w.pointer!.y).toBeCloseTo(384 + (424 - 384) / 1.5, 9);
    pointWorld(w, { x: 944, y: 424 }, 8); // 広さを渡さなければ、そのまま
    expect(w.pointer).toEqual({ x: 944, y: 424, at: 8 });
  });

  it('BR4.5: with zoom 1 the visible rect is the world field, and with 1.5x it is the middle two thirds', () => {
    expect(visibleRectOf(tablet, 1)).toEqual({ left: 0, top: 0, width: 1024, height: 768 });
    const r = visibleRectOf(tablet, 1.5);
    expect(r.width).toBeCloseTo((1024 * 2) / 3, 9);
    expect(r.height).toBeCloseTo((768 * 2) / 3, 9);
    expect(r.left).toBeCloseTo((1024 - r.width) / 2, 9);
    expect(r.top).toBeCloseTo((768 - r.height) / 2, 9);
    // 画面の中心が真ん中
    expect(r.left + r.width / 2).toBeCloseTo(512, 9);
    expect(r.top + r.height / 2).toBeCloseTo(384, 9);
  });

  it('BR4.5: the world hands the visible rect, and the body size, to appear and step every frame', () => {
    const appear = jest.spyOn(PREY_BEHAVIORS.mouse, 'appear');
    const step = jest.spyOn(PREY_BEHAVIORS.mouse, 'step');
    const w = createWorld({
      specs: [{ kindId: 'mouse', count: 1, intervalSec: 0, spreadSec: 0, sizeScale: 1.5, speedScale: 1 }],
      field: tablet,
      isTablet: true,
      now: 0,
      rand: half,
    });
    w.boredMultiplier = { speed: 1, size: 1 };
    stepWorld(w, tablet, STEP_MS, half); // 出る
    expect(appear).toHaveBeenCalledTimes(1);
    expect(appear.mock.calls[0][4]).toBe(2 * 1.5); // 体の大きさ ＝ 基準の大きさ（タブレット 2）× 1.5
    expect(appear.mock.calls[0][5]).toEqual({ left: 0, top: 0, width: 1024, height: 768 });
    w.boredMultiplier = { speed: 1, size: 1.5 };
    stepWorld(w, tablet, 2 * STEP_MS, half);
    const visible = step.mock.calls[0][6]!;
    expect(visible.width).toBeCloseTo(682.666, 2);
    expect(visible.height).toBeCloseTo(512, 9);
    expect(step.mock.calls[0][5]).toBe(3);
  });

  it('BR3.5: touching a prey that is still waiting hits nothing, even where it will come in', () => {
    const w = createWorld({
      specs: [{ kindId: 'mouse', count: 1, intervalSec: 60, spreadSec: 0, sizeScale: 1, speedScale: 1 }],
      field: tablet,
      isTablet: true,
      now: 0,
      rand: half,
    });
    const m = (innermostState(w.agents[0].state) as MouseAgentState).mouse;
    Object.assign(m, { active: true, x: 500, y: 300 });
    expect(touchWorld(w, { x: 500, y: 300 }, tablet, 100, half)).toEqual({ hit: false, cues: [], hitKinds: [] });
  });
});
