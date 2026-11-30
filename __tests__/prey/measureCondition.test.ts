/**
 * 滑らかさの測りの条件（NFR2.5・U2-LD6）。ふだん（git に記録する値）は null で、配るビルドに測りの一時の値が残らない。
 */
import { MEASURE_CONDITION, measureLine, measureSpecs, type MeasureCondition } from '../../src/prey/measureCondition';
import { createWorld } from '../../src/prey/engine/world';

const H: MeasureCondition = {
  counts: { string: 7, tail: 7, teaser: 7, mouse: 7, bird: 6, ball: 6, kedama: 10 },
  sizeScale: 2,
  speedScale: 2,
  intervalSec: 0,
  varianceSec: 0,
};

describe('U2-LD6: MEASURE_CONDITION', () => {
  it('U2-LD6: git に記録する値は null（配るビルドの前の確かめ。G10）', () => {
    expect(MEASURE_CONDITION).toBeNull();
  });

  it('U2-LD6: H の値は、7 種類・合計 50 匹・大きさと速さ 2 倍・間とばらつき 0 秒で、世界のふつうの入口から渡る', () => {
    const specs = measureSpecs(H);
    expect(specs.map((s) => s.kindId)).toEqual(['string', 'tail', 'teaser', 'mouse', 'bird', 'ball', 'kedama']);
    expect(specs.reduce((n, s) => n + s.count, 0)).toBe(50);
    for (const s of specs) expect([s.sizeScale, s.speedScale, s.intervalSec, s.spreadSec]).toEqual([2, 2, 0, 0]);
    const w = createWorld({ specs, field: { width: 1024, height: 768 }, isTablet: true, now: 0, rand: () => 0.5 });
    expect(w.agents).toHaveLength(50);
    expect(w.agents.every((a) => a.sizeScale === 2 && a.speedScale === 2)).toBe(true);
  });

  it('U2-LD6: D の値（間とばらつきが null）は、種類ごとの初めの値（BR6.4 など）を使う', () => {
    const specs = measureSpecs({ ...H, intervalSec: null, varianceSec: null });
    const ball = specs.find((s) => s.kindId === 'ball')!;
    const kedama = specs.find((s) => s.kindId === 'kedama')!;
    expect([ball.intervalSec, ball.spreadSec]).toEqual([6, 2.5]);
    expect([kedama.intervalSec, kedama.spreadSec]).toEqual([3, 1.5]);
  });

  it('U2-LD6: 0 匹の種類・一覧にない種類・数でない数は入れない。測りの記録に写す 1 行（世界が受け取った値）が作れる', () => {
    const specs = measureSpecs({ ...H, counts: { ball: 0, snake: 3, kedama: Number.NaN, mouse: 2 } as Record<string, number> });
    expect(specs.map((s) => s.kindId)).toEqual(['mouse']);
    expect(measureLine(specs)).toContain('mouse×2');
    expect(measureLine(measureSpecs(H))).toContain('kedama×10(間0±0秒・大きさ2・速さ2)');
  });
});
