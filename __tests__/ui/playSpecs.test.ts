/**
 * UT-24: ・B7 の仮のつなぎ（NFR10.4）：U3 の設定（`DeviceSettings`）から、今の遊びの画面が読む値を作る `playSettingsOf`。
 * 遊びの画面は、この値だけを読む。U8 が `toPlayInput` から作る形に置きかえるまでの渡し方。
 */
import { defaults } from '../../src/settings';
import type { DeviceSettings } from '../../src/settings';
import { playSettingsOf, specsOfCounts } from '../../src/ui/playSpecs';
import { TEST_CATALOG } from '../helpers/settingsHarness';

const base = defaults(TEST_CATALOG);
const withSetups = (pick: (kindId: string) => { selected: boolean; count: number }): DeviceSettings => ({
  ...base,
  preySetups: base.preySetups.map((s) => ({ ...s, ...pick(s.kindId) })),
});

describe('UT-24: playSettingsOf（U3 の設定 → 今の遊びの値）', () => {
  it('UT-24: 「✓」の種類だけが、その数で入る。✓のない種類と、0 匹の種類は入らない', () => {
    const settings = withSetups((id) => ({ selected: id !== 'bird', count: id === 'mouse' ? 3 : id === 'tail' ? 0 : 1 }));
    expect(playSettingsOf(settings).preyCounts).toEqual({ string: 1, teaser: 1, mouse: 3, ball: 1, kedama: 1 });
  });

  it('UT-24: 遊びの設定が、今の遊びの名前で出る（absentEndSeconds が idleSeconds。BR10.7）', () => {
    const settings: DeviceSettings = {
      ...base,
      playPreferences: { playCapMinutes: 'unlimited', absentEndSeconds: 120, boredSeconds: 60, soundOn: false, background: 'light' },
    };
    expect(playSettingsOf(settings)).toMatchObject({ idleSeconds: 120, playCapMinutes: 'unlimited', boredSeconds: 60, soundOn: false, background: 'light' });
  });

  it('UT-24: 初めの値は、v0.2 の遊びと同じ（30 秒・5 分・10 秒・音あり・暗い）。lookGraceSeconds は持たない（遊びの既定のまま）', () => {
    const result = playSettingsOf(base);
    expect(result).toMatchObject({ idleSeconds: 30, playCapMinutes: 5, boredSeconds: 10, soundOn: true, background: 'dark' });
    expect('lookGraceSeconds' in result).toBe(false);
  });

  it('UT-24: 世界に渡す出し方（specsOfCounts）は、一覧の順に、数が 1 匹以上の種類だけ', () => {
    const specs = specsOfCounts(playSettingsOf(withSetups((id) => ({ selected: id === 'mouse' || id === 'string', count: id === 'mouse' ? 2 : 1 }))).preyCounts);
    expect(specs.map((s) => [s.kindId, s.count])).toEqual([
      ['string', 1],
      ['mouse', 2],
    ]);
  });
});
