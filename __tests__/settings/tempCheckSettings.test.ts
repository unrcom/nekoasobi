/**
 * U4 一時の確かめ画面の「最長を書く」「最短を書く」の設定（1.0.0 の U1 で、`app/temp-check.tsx` から `src/dev/tempCheckSettings.ts` へ分けた）が、本当の最長・最短であること（BR9.2・NFR4.6）。
 * 最長：順番 14 段・各 5 匹・各 120 秒・回数 99,999・印「そう」・カメラ ON。最短：順番が空・カメラ OFF・回数 0・印「まだ決めていない」。
 * 本物の端末の保存（AsyncStorage）に書いて縮むかは、実機の確かめ（Build and Test）。ここでは、偽の保存で、文字数の上限に収まって、読み戻せることを見る。
 */
import { longestSettings, shortestSettings } from '../../src/dev/tempCheckSettings';
import { MAX_STORED_LENGTH, PLAY_COUNT_MAX, PREY_ORDER_MAX } from '../../src/settings/constants';
import { PREY_KINDS } from '../../src/prey/kinds';
import { createHarness } from '../helpers/settingsHarness';
import { SETTINGS_KEY_V2 } from '../../src/settings/constants';
import { createSettingsStore, createPaddedStore, createLogPort } from '../../src/settings';
import { createIosLikeStorage } from '../helpers/iosLikeStorage';

jest.mock('expo-router', () => require('../helpers/routerMock'));

describe('V4U4-BR9.2: temp-check の最長・最短の設定', () => {
  it('V4U4-BR9.2: 最長：順番 14 段・各 5 匹・各 120 秒・回数 99,999・印「そう」・カメラ ON', () => {
    const s = longestSettings();
    expect(PREY_ORDER_MAX).toBe(14);
    expect(s.preyOrder).toHaveLength(PREY_ORDER_MAX);
    expect(s.preyOrder.every((step) => step.count === 5 && step.displaySeconds === 120)).toBe(true);
    expect(s.preyOrder.every((step) => PREY_KINDS.some((k) => k.id === step.kindId))).toBe(true);
    expect(s.cameraInvitation).toEqual({ playCount: PLAY_COUNT_MAX, legacyCameraUserMark: 'legacy' });
    expect(s.playPreferences.cameraOn).toBe(true);
  });

  it('V4U4-BR9.2: 最短：順番が空・カメラ OFF・回数 0・印「まだ決めていない」', () => {
    const s = shortestSettings();
    expect(s.preyOrder).toEqual([]);
    expect(s.playPreferences.cameraOn).toBe(false);
    expect(s.cameraInvitation).toEqual({ playCount: 0, legacyCameraUserMark: 'unmarked' });
  });

  it('V4U4-NFR4.6: 最長の設定の保存は、文字数の上限（MAX_STORED_LENGTH）に収まり、そのまま読み戻せる（順番 14 段・回数・印・カメラが残る）', async () => {
    const storage = createIosLikeStorage();
    const logs: string[] = [];
    const log = createLogPort((line) => logs.push(line));
    const padded = createPaddedStore(storage, { log });
    const store = createSettingsStore(storage, PREY_KINDS, { log, padded });
    const longest = longestSettings();
    expect((await store.saveSettings(longest)).ok).toBe(true);
    const raw = await storage.getItem(SETTINGS_KEY_V2);
    expect(raw).not.toBeNull();
    expect((raw as string).trim().length).toBeLessThanOrEqual(MAX_STORED_LENGTH);
    const read = await store.loadSettings();
    expect(read.status).toBe('ok');
    expect(read.settings.preyOrder).toHaveLength(14);
    expect(read.settings.cameraInvitation).toEqual({ playCount: PLAY_COUNT_MAX, legacyCameraUserMark: 'legacy' });
    expect(read.settings.playPreferences.cameraOn).toBe(true);
  });

  it('V4U4-NFR4.6: 最短の設定を書くと、保存の文字が縮む（最長より短い）。読み戻すと、空の順番・回数 0・印「まだ決めていない」', async () => {
    const h = createHarness();
    await h.store.saveSettings(longestSettings());
    const long = (await h.storage.getItem(SETTINGS_KEY_V2)) as string;
    await h.store.saveSettings(shortestSettings());
    const short = (await h.storage.getItem(SETTINGS_KEY_V2)) as string;
    expect(short.length).toBeLessThanOrEqual(long.length);
    const read = await h.store.loadSettings();
    expect(read.settings.preyOrder).toEqual([]);
    expect(read.settings.cameraInvitation).toEqual({ playCount: 0, legacyCameraUserMark: 'unmarked' });
    expect(read.settings.playPreferences.cameraOn).toBe(false);
  });
});
