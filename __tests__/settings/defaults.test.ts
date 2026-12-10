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
        // 0.4.0 U10：種類ごとの音の選び。初めは、PreyCatalog の初めの音（BR2.2）
        soundId: TEST_CATALOG[i].defaultSoundId,
      });
    });
  });

  it('U3-BR1.1: 並びは PreyCatalog の並び順どおり', () => {
    expect(defaults(TEST_CATALOG).preySetups.map((s) => s.kindId)).toEqual(TEST_CATALOG.map((k) => k.id));
  });

  it('U3-BR1.1: 遊びの設定の初めの値（上限 5 分・いなくなってから 30 秒・飽き 10 秒・音オン。背景は 0.3.1 から「白」）', () => {
    // U1（v0.4.0）：新しい項目 cameraOn（初め OFF）が足されたので、見込みに足した（BR8.2）。今の 5 つの値は変わらない
    expect(defaults(TEST_CATALOG).playPreferences).toEqual({
      playCapMinutes: 5,
      absentEndSeconds: 30,
      boredSeconds: 10,
      soundOn: true,
      background: 'light',
      cameraOn: false,
    });
  });

  it('U3-BR1.2: 名前でなく id で決まるので、id だけを変えた一覧でも、同じ形の初めの値になる', () => {
    const renamed = defaults(RENAMED_CATALOG);
    const original = defaults(TEST_CATALOG);
    expect(renamed.preySetups.map(({ kindId, ...rest }) => rest)).toEqual(original.preySetups.map(({ kindId, ...rest }) => rest));
    expect(renamed.preySetups.map((s) => s.kindId)).toEqual(RENAMED_CATALOG.map((k) => k.id));
  });

  it('U3-BR1.2: 範囲の外の初めの間（70 秒）は 30 秒に、ばらつきは間より長くならない（刻みにも合わせる）', () => {
    expect(defaultPreySetup({ id: 'x', defaultIntervalSec: 70, defaultSpreadSec: 80, defaultSoundId: 'tail' })).toMatchObject({ intervalSec: 30, spreadSec: 30 });
    expect(defaultPreySetup({ id: 'x', defaultIntervalSec: 1.3, defaultSpreadSec: 2, defaultSoundId: 'tail' })).toMatchObject({ intervalSec: 1.5, spreadSec: 1.5 });
    expect(defaultPreySetup({ id: 'x', defaultIntervalSec: 0, defaultSpreadSec: 3, defaultSoundId: 'tail' })).toMatchObject({ intervalSec: 0, spreadSec: 0 });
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
    const real = PREY_KINDS.map((k) => ({ id: k.id, defaultIntervalSec: k.defaultIntervalSec, defaultSpreadSec: k.defaultSpreadSec, defaultSoundId: k.defaultSoundId }));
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

describe('V4 初めの値：順番・カメラ・回数・印（BR4.9・BR6.1・BR5.1・BR5.2。FD-Q3・FD-Q5）', () => {
  it('V4-BR4.9: 初めの値の順番は、7 種類をカタログの並びの順に 1 段ずつ（各 1 匹・30 秒）。1 周は 210 秒', () => {
    const d = defaults(TEST_CATALOG);
    expect(d.preyOrder).toEqual(TEST_CATALOG.map((k) => ({ kindId: k.id, count: 1, displaySeconds: 30 })));
    expect(d.preyOrder.reduce((sum, s) => sum + s.displaySeconds, 0)).toBe(210);
  });

  it('V4-BR4.9: 初めの値は、順番・カメラ・回数・印を全部持つ（回数 0・印「まだ決めていない」・カメラ OFF）', () => {
    const d = defaults(TEST_CATALOG);
    expect(d.cameraInvitation).toEqual({ playCount: 0, legacyCameraUserMark: 'unmarked' });
    expect(d.playPreferences.cameraOn).toBe(false);
    expect(Object.keys(d).sort()).toEqual(['cameraInvitation', 'playPreferences', 'preyOrder', 'preySetups']);
  });

  it('V4-BR4.9: 呼ぶたびに新しい値を返す（順番・回数と印を書きかえても、次の呼び出しは変わらない）', () => {
    const a = defaults(TEST_CATALOG);
    (a.preyOrder as unknown as { count: number }[])[0].count = 5;
    (a.preyOrder as unknown as unknown[]).length = 0;
    (a.cameraInvitation as { playCount: number }).playCount = 40;
    (a.playPreferences as { cameraOn: boolean }).cameraOn = true;
    const b = defaults(TEST_CATALOG);
    expect(b.preyOrder).toHaveLength(7);
    expect(b.preyOrder[0].count).toBe(1);
    expect(b.cameraInvitation.playCount).toBe(0);
    expect(b.playPreferences.cameraOn).toBe(false);
  });

  it('V4-BR4.9: 一覧が空なら、初めの順番も空（投げない）。回数・印・カメラは初めの値のまま', () => {
    const d = defaults([]);
    expect(d.preyOrder).toEqual([]);
    expect(d.cameraInvitation.playCount).toBe(0);
    expect(d.playPreferences.cameraOn).toBe(false);
  });

  it('V4-BR4.9: 本物の PreyCatalog（今の 7 種類）でも、初めの順番は 7 段・決まりの範囲に収まる', () => {
    const real = PREY_KINDS.map((k) => ({ id: k.id, defaultIntervalSec: k.defaultIntervalSec, defaultSpreadSec: k.defaultSpreadSec, defaultSoundId: k.defaultSoundId }));
    const d = defaults(real);
    expect(d.preyOrder.map((s) => s.kindId)).toEqual(PREY_KINDS.map((k) => k.id));
    for (const s of d.preyOrder) expect([s.count, s.displaySeconds]).toEqual([1, 30]);
  });

  it('V4-BR1.1: 初めの順番の段の数は 14 以下で、段の種類はすべて種類ごとの設定にある', () => {
    const d = defaults(TEST_CATALOG);
    expect(d.preyOrder.length).toBeLessThanOrEqual(14);
    const ids = d.preySetups.map((s) => s.kindId);
    for (const s of d.preyOrder) expect(ids).toContain(s.kindId);
  });

  it('V4-BR6.1: カメラは初め OFF（遊びの設定の初めの値）。ほかの 5 つの値は変わらない', () => {
    const p = defaultPlayPreferences();
    expect(p.cameraOn).toBe(false);
    expect(p).toMatchObject({ playCapMinutes: 5, absentEndSeconds: 30, boredSeconds: 10, soundOn: true, background: 'light' });
  });

  it('V4-BR6.1: 呼ぶたびに新しい値を返す（カメラを ON に書きかえても、次の呼び出しは OFF）', () => {
    const a = defaultPlayPreferences();
    (a as { cameraOn: boolean }).cameraOn = true;
    expect(defaultPlayPreferences().cameraOn).toBe(false);
  });

  it('V4-BR6.1: カメラの初めの値は、真偽の値で（undefined でも null でもない）、初めの設定の中に 1 つだけある', () => {
    const d = defaults(TEST_CATALOG);
    expect(typeof d.playPreferences.cameraOn).toBe('boolean');
    expect(Object.keys(d.playPreferences).filter((k) => k.toLowerCase().includes('camera'))).toEqual(['cameraOn']);
  });

  it('V4-BR5.1: 初めの回数は 0（範囲 0〜99,999 の中）。回数は端末に 1 つで、初めの設定に 1 つだけある', () => {
    const d = defaults(TEST_CATALOG);
    expect(d.cameraInvitation.playCount).toBe(0);
    expect(Object.keys(d.cameraInvitation).filter((k) => k === 'playCount')).toHaveLength(1);
  });

  it('V4-BR5.2: 初めの印は「まだ決めていない」（unmarked）。初めから「そう」「そうでない」にはなっていない', () => {
    const mark = defaults(TEST_CATALOG).cameraInvitation.legacyCameraUserMark;
    expect(mark).toBe('unmarked');
    expect(['legacy', 'new']).not.toContain(mark);
  });
});
