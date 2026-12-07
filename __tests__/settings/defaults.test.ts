import { defaultPlayPreferences, defaultPreySetup, defaults } from '../../src/settings/defaults';
import { PREY_KINDS } from '../../src/prey/kinds';
import { RENAMED_CATALOG, TEST_CATALOG } from '../helpers/settingsHarness';

describe('U3 初めの値（BR1.1・BR1.2・BR9.1。FR6.1）', () => {
  it('U3-BR1.1: 7 種類がすべて「✓」・1 匹・PreyCatalog の間とばらつき・1 倍になる', () => {
    const d = defaults(TEST_CATALOG);
    expect(d.preySetups).toHaveLength(7);
    d.preySetups.forEach((s, i) => {
      expect(s).toEqual({
        kindId: TEST_CATALOG[i].id,
        selected: true,
        count: 1,
        intervalSec: TEST_CATALOG[i].defaultIntervalSec,
        spreadSec: TEST_CATALOG[i].defaultSpreadSec,
        sizeScale: 1,
        speedScale: 1,
      });
    });
  });

  it('U3-BR1.1: 並びは PreyCatalog の並び順どおり', () => {
    expect(defaults(TEST_CATALOG).preySetups.map((s) => s.kindId)).toEqual(TEST_CATALOG.map((k) => k.id));
  });

  it('U3-BR1.1: 遊びの設定の初めの値（上限 5 分・いなくなってから 30 秒・飽き 10 秒・音オン。背景は 0.3.1 から「白」）', () => {
    expect(defaults(TEST_CATALOG).playPreferences).toEqual({
      playCapMinutes: 5,
      absentEndSeconds: 30,
      boredSeconds: 10,
      soundOn: true,
      background: 'light',
    });
  });

  it('U3-BR1.2: 名前でなく id で決まるので、id だけを変えた一覧でも、同じ形の初めの値になる', () => {
    const renamed = defaults(RENAMED_CATALOG);
    const original = defaults(TEST_CATALOG);
    expect(renamed.preySetups.map(({ kindId, ...rest }) => rest)).toEqual(original.preySetups.map(({ kindId, ...rest }) => rest));
    expect(renamed.preySetups.map((s) => s.kindId)).toEqual(RENAMED_CATALOG.map((k) => k.id));
  });

  it('U3-BR1.2: 範囲の外の初めの間（70 秒）は 30 秒に、ばらつきは間より長くならない（刻みにも合わせる）', () => {
    expect(defaultPreySetup({ id: 'x', defaultIntervalSec: 70, defaultSpreadSec: 80 })).toMatchObject({ intervalSec: 30, spreadSec: 30 });
    expect(defaultPreySetup({ id: 'x', defaultIntervalSec: 1.3, defaultSpreadSec: 2 })).toMatchObject({ intervalSec: 1.5, spreadSec: 1.5 });
    expect(defaultPreySetup({ id: 'x', defaultIntervalSec: 0, defaultSpreadSec: 3 })).toMatchObject({ intervalSec: 0, spreadSec: 0 });
  });

  it('U3-BR9.1: 呼ぶたびに新しい値を返す（前の呼び出しの結果を書きかえても、次の呼び出しは変わらない）', () => {
    const a = defaults(TEST_CATALOG);
    (a.preySetups as unknown as { count: number }[])[0].count = 9;
    (a.playPreferences as { soundOn: boolean }).soundOn = false;
    const b = defaults(TEST_CATALOG);
    expect(b.preySetups[0].count).toBe(1);
    expect(b.playPreferences.soundOn).toBe(true);
    expect(defaultPlayPreferences()).toEqual(b.playPreferences);
  });

  it('U3-BR1.1: 本物の PreyCatalog（今の 7 種類）でも、「✓」・1 匹・ばらつきは間以下・刻みに合った初めの値になる', () => {
    const real = PREY_KINDS.map((k) => ({ id: k.id, defaultIntervalSec: k.defaultIntervalSec, defaultSpreadSec: k.defaultSpreadSec }));
    const d = defaults(real);
    expect(d.preySetups.map((s) => s.kindId)).toEqual(PREY_KINDS.map((k) => k.id));
    for (const s of d.preySetups) {
      expect(s.selected).toBe(true);
      expect(s.count).toBe(1);
      expect(s.spreadSec).toBeLessThanOrEqual(s.intervalSec);
      expect(Number.isInteger(s.intervalSec * 2)).toBe(true);
      expect(Number.isInteger(s.spreadSec * 2)).toBe(true);
    }
  });

  it('U3-BR1.1: 一覧が空なら、獲物の設定も空（投げない）', () => {
    expect(defaults([]).preySetups).toEqual([]);
  });
});
