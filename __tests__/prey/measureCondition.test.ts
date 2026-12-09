/**
 * 滑らかさの測りの条件（NFR2.5・U2-LD6）。ふだん（git に記録する値）は null で、配るビルドに測りの一時の値が残らない。
 */
import { MEASURE_CONDITION, measureEntranceOf, measureLine, measureSequence, measureSpecs, type MeasureCondition } from '../../src/prey/measureCondition';
import { createSequenceWorld, createWorld } from '../../src/prey/engine/world';
import { PREY_KINDS, PREY_KIND_IDS } from '../../src/prey/kinds';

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

/** NFR1 の条件：7 種類 × 5 匹 × 30 秒・大きさ 2.0・速さ 2.0（段の並びで書く。`counts` は使わない） */
const NFR1: MeasureCondition = {
  counts: {},
  sizeScale: 2,
  speedScale: 2,
  intervalSec: null,
  varianceSec: null,
  steps: PREY_KIND_IDS.map((kindId) => ({ kindId, count: 5, displaySeconds: 30 })),
};

describe('V4-BR4.5: 測りの条件を段の並びで書ける（U2）', () => {
  it('V4-BR4.5: NFR1 の条件（7 種類 × 5 匹 × 30 秒・大きさ 2.0・速さ 2.0）が書け、種類の一覧の順・位置 0 から・倍率が全部の種類に当たる', () => {
    const { steps } = measureSequence(NFR1);
    expect(steps.map((s) => s.kindId)).toEqual([...PREY_KIND_IDS]);
    expect(steps.map((s) => s.position)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    for (const s of steps) expect([s.count, s.displaySeconds, s.sizeScale, s.speedScale]).toEqual([5, 30, 2, 2]);
  });

  it('V4-BR4.5: 間・ばらつきは、条件が null なら種類の初めの値。数があればその値（全部の種類）', () => {
    const byDefault = measureSequence(NFR1).steps;
    for (const kind of PREY_KINDS) {
      const s = byDefault.find((x) => x.kindId === kind.id)!;
      expect([s.intervalSec, s.spreadSec]).toEqual([kind.defaultIntervalSec, kind.defaultSpreadSec]);
    }
    const zero = measureSequence({ ...NFR1, intervalSec: 0, varianceSec: 0 }).steps;
    expect(zero.every((s) => s.intervalSec === 0 && s.spreadSec === 0)).toBe(true);
  });

  it('V4-BR4.5: `steps` がない（今の形）なら、今のまま：古い入口の出し方になり、順番の写しは作らない', () => {
    const entrance = measureEntranceOf(H);
    expect(entrance.sequence).toBeNull();
    expect(entrance.specs).toEqual(measureSpecs(H));
  });

  it('V4-BR4.5: `steps` があれば順番の写しになり、出し方（counts）は使わない。`steps` が空の並びなら、段が 0 の写し', () => {
    const entrance = measureEntranceOf({ ...H, steps: [{ kindId: 'ball', count: 3, displaySeconds: 10 }] });
    expect(entrance.specs).toBeNull();
    expect(entrance.sequence?.steps).toHaveLength(1);
    expect(entrance.sequence?.steps[0]).toMatchObject({ kindId: 'ball', count: 3, displaySeconds: 10, sizeScale: 2, speedScale: 2 });
    const empty = measureEntranceOf({ ...H, steps: [] });
    expect(empty.sequence).toEqual({ steps: [] });
  });

  it('V4-BR4.5: 一覧にない種類の段は入れず、位置は振り直す。匹数・見せる時間は、使えない値でもそのまま渡す（世界の順番の決めが飛ばす）', () => {
    const { steps } = measureSequence({
      ...NFR1,
      steps: [
        { kindId: 'snake', count: 5, displaySeconds: 30 },
        { kindId: 'ball', count: 6, displaySeconds: 30 },
        { kindId: 'mouse', count: 0, displaySeconds: -1 },
      ],
    });
    expect(steps.map((s) => [s.position, s.kindId, s.count, s.displaySeconds])).toEqual([
      [0, 'ball', 6, 30],
      [1, 'mouse', 0, -1],
    ]);
  });

  it('V4-BR4.5: 順番の世界に渡せる：NFR1 の条件で、種類ごとに 5 匹の入れ物（合計 35）ができる。匹数 6 の段は 5 に収まる', () => {
    const w = createSequenceWorld({ steps: measureSequence(NFR1).steps, field: { width: 1024, height: 768 }, isTablet: true, now: 0, rand: () => 0.5 });
    expect(w.agents).toHaveLength(35);
    expect(w.agents.every((a) => a.sizeScale === 2 && a.speedScale === 2)).toBe(true);
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const capped = createSequenceWorld({ steps: measureSequence({ ...NFR1, steps: [{ kindId: 'ball', count: 6, displaySeconds: 30 }] }).steps, field: { width: 1024, height: 768 }, isTablet: true, now: 0, rand: () => 0.5 });
    expect(capped.agents).toHaveLength(5);
    warn.mockRestore();
  });

  it('V4-BR4.5: 条件の文に段の並びが出る（種類×匹数・見せる秒・倍率）。出し方の文は、今のまま', () => {
    const line = measureLine(measureSequence(NFR1));
    expect(line).toContain('順番 7 段');
    for (const id of PREY_KIND_IDS) expect(line).toContain(`${id}×5・30秒`);
    expect(line).toContain('大きさ2・速さ2');
    expect(measureLine(measureSequence({ ...NFR1, steps: [] }))).toContain('順番 0 段');
    expect(measureLine(measureSpecs(H))).toContain('世界が受け取った値: string×7');
    expect(measureLine(measureSpecs(H))).not.toContain('順番');
  });

  it('V4-BR4.5: 配るときの値は null のまま（測りの条件の入口が増えても、値は入っていない）', () => {
    expect(MEASURE_CONDITION).toBeNull();
  });
});
