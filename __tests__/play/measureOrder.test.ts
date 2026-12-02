/**
 * U8-PT-14（NFR2.6）：測りの道（`MEASURE_CONDITION` → `measureSpecs`）で作った出し方の並びと、画面の道（設定 → `toPlayInput`）で作った並びが同じ。
 * 同じ種類・同じ数・間とばらつきは種類の初めの値・大きさと速さは 1 のとき、2 つの並びは（種類の順も数も）同じになる。
 */
import { PREY_KINDS } from '../../src/prey/kinds';
import { measureSpecs, type MeasureCondition } from '../../src/prey/measureCondition';
import { defaults, toPlayInput } from '../../src/settings';
import { TEST_CATALOG } from '../helpers/settingsHarness';

describe('U8-PT-14: 測りの道と画面の道で、出し方の並びが同じ', () => {
  it('U8-PT-14: 種類ごとの数が同じなら、measureSpecs と toPlayInput の並びが同じ（種類の順・数・間・ばらつき・倍率）', () => {
    const counts: Record<string, number> = { string: 1, tail: 2, teaser: 0, mouse: 3, bird: 1 };
    const condition: MeasureCondition = { counts, sizeScale: 1, speedScale: 1, intervalSec: null, varianceSec: null };
    const base = defaults(TEST_CATALOG);
    // 画面の道の設定は、間・ばらつきを種類の初めの値、大きさと速さを 1 にする（測りの道の「null なら初めの値」と同じ条件）
    const kindOf = (id: string) => PREY_KINDS.find((k) => k.id === id)!;
    const settings = {
      ...base,
      preySetups: base.preySetups.map((s) => ({
        ...s,
        selected: (counts[s.kindId] ?? 0) > 0,
        count: counts[s.kindId] || s.count,
        intervalSec: kindOf(s.kindId).defaultIntervalSec,
        spreadSec: kindOf(s.kindId).defaultSpreadSec,
        sizeScale: 1,
        speedScale: 1,
      })),
    };
    const fromScreen = toPlayInput(settings).items;
    const fromMeasure = measureSpecs(condition);
    expect(fromMeasure.map((s) => s.kindId)).toEqual(fromScreen.map((s) => s.kindId));
    expect(fromMeasure.map((s) => s.count)).toEqual(fromScreen.map((s) => s.count));
    expect(fromMeasure).toEqual(fromScreen);
    // 種類の一覧の順（PREY_KINDS）に出る
    const order = PREY_KINDS.map((k) => k.id).filter((id) => (counts[id] ?? 0) > 0);
    expect(fromScreen.map((s) => s.kindId)).toEqual(order);
  });
});
