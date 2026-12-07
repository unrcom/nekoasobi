/**
 * U3 のテストの助け：7 種類の試しの一覧（PreyCatalog の代わり）と、store を作る道具。
 * 種類の id は本物と同じ。初めの間とばらつきは、テストのために、種類ごとに違う値にしてある。
 */
import { createIosLikeStorage, type IosLikeStorage } from './iosLikeStorage';
import { defaults } from '../../src/settings/defaults';
import { createLogPort } from '../../src/settings/logPort';
import { createPaddedStore, type PaddedStore } from '../../src/settings/paddedStore';
import { createSettingsStore, type SettingsStore } from '../../src/settings/store';
import type { Catalog, DeviceSettings } from '../../src/settings/types';
import type { KeyValueStorage } from '../../src/settings/keyValueStorage';

export const TEST_CATALOG: Catalog = [
  { id: 'string', defaultIntervalSec: 3, defaultSpreadSec: 1 },
  { id: 'tail', defaultIntervalSec: 4, defaultSpreadSec: 1 },
  { id: 'teaser', defaultIntervalSec: 2, defaultSpreadSec: 0.5 },
  { id: 'mouse', defaultIntervalSec: 6, defaultSpreadSec: 2 },
  { id: 'bird', defaultIntervalSec: 5, defaultSpreadSec: 1.5 },
  { id: 'ball', defaultIntervalSec: 3, defaultSpreadSec: 1 },
  { id: 'kedama', defaultIntervalSec: 4, defaultSpreadSec: 1 },
];

/** id だけを変えた一覧（名前を変えても通ることの確かめ用）。並びと初めの間・ばらつきは同じ */
export const RENAMED_CATALOG: Catalog = TEST_CATALOG.map((k) => ({ ...k, id: `${k.id}-renamed` }));

export type Harness = {
  storage: IosLikeStorage;
  store: SettingsStore;
  padded: PaddedStore;
  logs: string[];
};

/** 保存の偽物と store を作る。storage を渡せば（起こし直したあとなど）、それを使う */
export function createHarness(options: { storage?: IosLikeStorage | KeyValueStorage; catalog?: Catalog } = {}): Harness {
  const storage = (options.storage ?? createIosLikeStorage()) as IosLikeStorage;
  const logs: string[] = [];
  const log = createLogPort((line) => logs.push(line));
  const padded = createPaddedStore(storage, { log });
  const store = createSettingsStore(storage, options.catalog ?? TEST_CATALOG, { log, padded });
  return { storage, store, padded, logs };
}

/** 保存の中身（`prey`・`play` のまとまり）の文字を作る。overrides で、種類ごとの値や遊びの値を変える */
export function storedText(
  overrides: { prey?: Record<string, Record<string, unknown>>; play?: Record<string, unknown> } = {},
  catalog: Catalog = TEST_CATALOG,
): string {
  const prey: Record<string, unknown> = {};
  for (const k of catalog) {
    prey[k.id] = {
      selected: true,
      count: 1,
      intervalSec: k.defaultIntervalSec,
      spreadSec: k.defaultSpreadSec,
      sizeScale: 1,
      speedScale: 1,
      ...(overrides.prey?.[k.id] ?? {}),
    };
  }
  return JSON.stringify({
    prey,
    play: { playCapMinutes: 5, absentEndSeconds: 30, boredSeconds: 10, soundOn: true, background: 'dark', ...(overrides.play ?? {}) },
  });
}

export function countsOf(settings: DeviceSettings): Record<string, number> {
  return Object.fromEntries(settings.preySetups.map((s) => [s.kindId, s.count]));
}

export function selectedOf(settings: DeviceSettings): Record<string, boolean> {
  return Object.fromEntries(settings.preySetups.map((s) => [s.kindId, s.selected]));
}

/** 「✓」の合計 */
export function selectedTotal(settings: DeviceSettings): number {
  return settings.preySetups.reduce((sum, s) => sum + (s.selected ? s.count : 0), 0);
}

/** 文字が最も長くなる、決まりを満たす設定（「✓」は 2 つで合計 40・7 種類とも間 30・ばらつき 30・2 倍・遊びは最長の値。間の最大は 0.3.1 で 60 から 30 に） */
export function longestSettings(): DeviceSettings {
  const base = defaults(TEST_CATALOG);
  return {
    preySetups: base.preySetups.map((s, i) => ({
      ...s,
      selected: i < 2,
      count: 20,
      intervalSec: 30,
      spreadSec: 30,
      sizeScale: 2,
      speedScale: 2,
    })),
    playPreferences: { playCapMinutes: 120, absentEndSeconds: 300, boredSeconds: 120, soundOn: false, background: 'light' },
  };
}

/** 文字が最も短い設定（初めの値。1 匹・間 0・ばらつき 0・0.5 倍）。縮むときの確かめ用 */
export function shortestSettings(): DeviceSettings {
  const base = defaults(TEST_CATALOG);
  return {
    preySetups: base.preySetups.map((s) => ({ ...s, count: 1, intervalSec: 0, spreadSec: 0, sizeScale: 0.5, speedScale: 0.5 })),
    playPreferences: { playCapMinutes: 1, absentEndSeconds: 30, boredSeconds: 10, soundOn: true, background: 'dark' },
  };
}

/** いちばん大きい設定（7 種類とも 20 匹・間 30・ばらつき 30・2 倍）の保存の文字（合計 140 なので、読むと 50 匹に減らされる） */
export function longestStoredText(): string {
  const prey: Record<string, Record<string, unknown>> = {};
  for (const k of TEST_CATALOG) prey[k.id] = { count: 20, intervalSec: 30, spreadSec: 30, sizeScale: 2, speedScale: 2 };
  return storedText({ prey, play: { playCapMinutes: 120, absentEndSeconds: 300, boredSeconds: 120 } });
}
