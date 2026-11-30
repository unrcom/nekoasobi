import { scaleDownTo50, splitEvenly, toPreyCounts, totalOf, totalOfCounts } from '../../src/settings/countMath';
import { defaults } from '../../src/settings/defaults';
import type { DeviceSettings } from '../../src/settings/types';
import { countsOf, selectedTotal, TEST_CATALOG } from '../helpers/settingsHarness';

function withCounts(counts: number[], selected?: boolean[]): DeviceSettings {
  const base = defaults(TEST_CATALOG);
  return {
    ...base,
    preySetups: base.preySetups.map((s, i) => ({ ...s, count: counts[i], selected: selected ? selected[i] : true })),
  };
}

const IDS = TEST_CATALOG.map((k) => k.id);

describe('U3 数の計算（LC2。BR6.1〜BR6.4・WF4）', () => {
  it('U3-BR6.1: 合計が 50 以下なら、同じ設定をそのまま返す（変えない）', () => {
    const s = withCounts([8, 7, 7, 7, 7, 7, 7]);
    const r = scaleDownTo50(s);
    expect(r.settings).toBe(s);
    expect(r.overflowTrimmed).toBe(false);
  });

  it('U3-BR6.2: 例 1（v0.2 の 5 種類を 10 匹ずつ＋新しい 2 種類を 1 匹ずつ）は 10・10・10・9・9・1・1 になる', () => {
    const r = scaleDownTo50(withCounts([10, 10, 10, 10, 10, 1, 1]));
    expect(Object.values(countsOf(r.settings))).toEqual([10, 10, 10, 9, 9, 1, 1]);
    expect(selectedTotal(r.settings)).toBe(50);
    expect(r.overflowTrimmed).toBe(false);
  });

  it('U3-BR6.3: 例 3（7 種類を 10 匹ずつ＝70 匹）は、紐 8・ほか 7 匹になる（余りが同じなら並び順の先）', () => {
    const r = scaleDownTo50(withCounts([10, 10, 10, 10, 10, 10, 10]));
    expect(Object.values(countsOf(r.settings))).toEqual([8, 7, 7, 7, 7, 7, 7]);
  });

  it('U3-BR6.3: 7 種類とも 20 匹（140）は、紐 8・ほか 7 匹（商 7・余り 20 がどれも同じ）', () => {
    const r = scaleDownTo50(withCounts([20, 20, 20, 20, 20, 20, 20]));
    expect(Object.values(countsOf(r.settings))).toEqual([8, 7, 7, 7, 7, 7, 7]);
    expect(selectedTotal(r.settings)).toBe(50);
  });

  it('U3-BR6.4: 1 匹に上げた分で 50 を超えるとき（20 匹 4 種類＋1 匹 3 種類）は、余りの小さい順・並び順の後ろから 1 匹ずつ減らして 50 にする', () => {
    const r = scaleDownTo50(withCounts([20, 20, 20, 20, 1, 1, 1]));
    expect(Object.values(countsOf(r.settings))).toEqual([12, 12, 12, 11, 1, 1, 1]);
    expect(selectedTotal(r.settings)).toBe(50);
    expect(r.overflowTrimmed).toBe(true);
  });

  it('U3-BR6.1: 「✓」なしの獲物の数には触らず、合計にも入れない', () => {
    const s = withCounts([20, 20, 20, 20, 20, 20, 20], [true, true, true, false, false, false, false]);
    // 「✓」の合計は 60。減らす対象は 3 つだけ
    const r = scaleDownTo50(s);
    const counts = countsOf(r.settings);
    expect([counts.string, counts.tail, counts.teaser].reduce((a, b) => a + b, 0)).toBe(50);
    expect([counts.mouse, counts.bird, counts.ball, counts.kedama]).toEqual([20, 20, 20, 20]);
  });

  it('U3-BR6.1: 元の設定を書きかえない', () => {
    const s = withCounts([10, 10, 10, 10, 10, 10, 10]);
    const before = JSON.stringify(s);
    scaleDownTo50(s);
    expect(JSON.stringify(s)).toBe(before);
  });

  it('U3-BR6.4: 数え上げ（4,096 通り）で、合計 50 を超える入力は、必ず合計 50・1 匹以上。1 匹に上げた分で超えない入力では、「数 × 50 ÷ 合計」から 1 匹以内', () => {
    const levels = [1, 6, 14, 20];
    let checked = 0;
    for (let code = 0; code < 4 ** 6; code += 1) {
      const counts = [0, 0, 0, 0, 0, 0].map((_, i) => levels[Math.floor(code / 4 ** i) % 4]);
      counts.push(levels[(code * 7) % 4]);
      const s = withCounts(counts);
      const total = counts.reduce((a, b) => a + b, 0);
      if (total <= 50) continue;
      checked += 1;
      const r = scaleDownTo50(s);
      const out = Object.values(countsOf(r.settings));
      expect(out.reduce((a, b) => a + b, 0)).toBe(50);
      out.forEach((n, i) => {
        expect(n).toBeGreaterThanOrEqual(1);
        const ideal = (counts[i] * 50) / total;
        // 1 匹以内は、もとの数の和が 50 以下のとき（BR6.3）に保証される。1 匹に上げた分で超えて BR6.4 で減らしたときは保証しない
        if (!r.overflowTrimmed && ideal >= 1) expect(Math.abs(n - ideal)).toBeLessThan(1 + 1e-9);
      });
    }
    expect(checked).toBeGreaterThan(1000);
  });

  it('U3-T13: 同じ入力から、何度走らせても同じ答えで、乱数と時計を使わない', () => {
    const random = jest.spyOn(Math, 'random');
    const now = jest.spyOn(Date, 'now');
    const s = withCounts([13, 9, 20, 4, 17, 2, 11]);
    const a = scaleDownTo50(s);
    const b = scaleDownTo50(s);
    expect(a).toEqual(b);
    expect(random).not.toHaveBeenCalled();
    expect(now).not.toHaveBeenCalled();
    random.mockRestore();
    now.mockRestore();
  });

  it('U3-T13: 合計は整数だけで、小数が出ない（どの獲物の数も整数）', () => {
    const r = scaleDownTo50(withCounts([13, 9, 20, 4, 17, 2, 11]));
    for (const s of r.settings.preySetups) expect(Number.isInteger(s.count)).toBe(true);
  });

  it('U3-BR2.1: totalOf は「✓」の獲物の数だけを足す', () => {
    expect(totalOf(withCounts([3, 4, 5, 6, 7, 8, 9], [true, false, true, false, true, false, true]))).toBe(3 + 5 + 7 + 9);
  });
});

describe('U3 数の計算：v0.1 の合計の分け方など（今の mix.ts と同じ答え）', () => {
  it('U3-BR10.2: splitEvenly は、同じ数ずつ分け、割り切れない分は並び順の先から 1 匹ずつ足す', () => {
    expect(splitEvenly(15, IDS.slice(0, 5)).map((x) => x.count)).toEqual([3, 3, 3, 3, 3]);
    expect(splitEvenly(12, IDS.slice(0, 5)).map((x) => x.count)).toEqual([3, 3, 2, 2, 2]);
    expect(splitEvenly(12, IDS.slice(0, 5)).map((x) => x.kind)).toEqual(IDS.slice(0, 5));
  });

  it('U3-BR10.2: splitEvenly は、0・負・NaN・一覧が空でも投げず、0 を返す', () => {
    expect(splitEvenly(0, IDS.slice(0, 5)).every((x) => x.count === 0)).toBe(true);
    expect(splitEvenly(-3, IDS.slice(0, 5)).every((x) => x.count === 0)).toBe(true);
    expect(splitEvenly(Number.NaN, IDS.slice(0, 5)).every((x) => x.count === 0)).toBe(true);
    expect(splitEvenly(10, [])).toEqual([]);
  });

  it('U3-BR10.2: toPreyCounts と totalOfCounts は、種類の id → 匹数 の形で合計する（一覧にない種類は数えない）', () => {
    const counts = toPreyCounts([
      { kind: 'string', count: 2 },
      { kind: 'tail', count: 3 },
      { kind: 'other', count: 9 },
    ]);
    expect(counts).toEqual({ string: 2, tail: 3, other: 9 });
    expect(totalOfCounts(counts, ['string', 'tail'])).toBe(5);
    expect(totalOfCounts({ string: -4, tail: 2.7 }, ['string', 'tail'])).toBe(2);
  });
});
