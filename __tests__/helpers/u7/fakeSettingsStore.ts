/**
 * U7 のテストの助け：U3 の SettingsStore の偽物（LC11）。
 * 保存を止めて手で終わらせる（`holdNextSave`）・失敗させる（`failNextSave`）。呼んだ順を `order` に記録する（起動の順の確かめ）。
 * 投げない（U3 の約束と同じ）。本物の保存・包みには触れない。
 */
import { defaults, NO_LEGACY_OUTCOME } from '../../../src/settings';
import type { Catalog, DeviceSettings, SaveOutcome, SettingsReadResult, SettingsStore, UpgradeOutcome } from '../../../src/settings';
import { TEST_CATALOG } from '../settingsHarness';

export type FakeSettingsStore = SettingsStore & {
  /** 呼んだ順（`load`・`save`・`upgrade`・`reset`） */
  order: string[];
  saved: DeviceSettings[];
  counts: { load: number; save: number; upgrade: number; reset: number };
  /** 次の `loadSettings` の答え（既定は、初めの値の `fresh`） */
  setRead(result: Partial<SettingsReadResult>): void;
  setUpgrade(outcome: UpgradeOutcome): void;
  /** 次の `saveSettings` を止める。`finish` を呼ぶと、その結果で終わる（既定は成功） */
  holdNextSave(): { finish(outcome?: Partial<SaveOutcome>): void };
  /** 次の `saveSettings` を、書けなかった結果で終わらせる */
  failNextSave(error?: string): void;
  /** `resetDeviceSettings` の次の n 回を失敗させる */
  failResets(times: number): void;
  holdNextLoad(): { finish(): void };
};

export function createFakeSettingsStore(options: { catalog?: Catalog } = {}): FakeSettingsStore {
  const catalog = options.catalog ?? TEST_CATALOG;
  const order: string[] = [];
  const saved: DeviceSettings[] = [];
  const counts = { load: 0, save: 0, upgrade: 0, reset: 0 };
  let read: SettingsReadResult = { status: 'fresh', settings: defaults(catalog), notice: false, repairedParts: [] };
  let upgrade: UpgradeOutcome = NO_LEGACY_OUTCOME;
  let lastSaved: DeviceSettings | undefined;
  let holdPromise: Promise<Partial<SaveOutcome>> | undefined;
  let failSave: string | undefined;
  let resetFailures = 0;
  let loadHold: Promise<void> | undefined;

  const store: FakeSettingsStore = {
    order,
    saved,
    counts,
    setRead(result) {
      read = { ...read, ...result };
    },
    setUpgrade(outcome) {
      upgrade = outcome;
    },
    holdNextSave() {
      let release: (o: Partial<SaveOutcome>) => void = () => undefined;
      const gate = new Promise<Partial<SaveOutcome>>((resolve) => {
        release = resolve;
      });
      holdPromise = gate;
      return { finish: (outcome = {}) => release(outcome) };
    },
    failNextSave(error = 'save_failed') {
      failSave = error;
    },
    failResets(times) {
      resetFailures = times;
    },
    holdNextLoad() {
      let release: () => void = () => undefined;
      loadHold = new Promise<void>((resolve) => {
        release = resolve;
      });
      return { finish: () => release() };
    },
    async loadSettings() {
      order.push('load');
      counts.load += 1;
      const wait = loadHold;
      loadHold = undefined;
      if (wait) await wait;
      return read;
    },
    async saveSettings(settings) {
      order.push('save');
      counts.save += 1;
      if (failSave !== undefined) {
        const error = failSave;
        failSave = undefined;
        return { ok: false, lastSaved, error };
      }
      const wait = holdPromise;
      holdPromise = undefined;
      const outcome = wait ? await wait : {};
      if (outcome.ok === false) return { ok: false, lastSaved, error: outcome.error ?? 'save_failed' };
      saved.push(settings);
      lastSaved = settings;
      return { ok: true, lastSaved: settings };
    },
    async upgradeFromV2() {
      order.push('upgrade');
      counts.upgrade += 1;
      return upgrade;
    },
    async resetDeviceSettings() {
      order.push('reset');
      counts.reset += 1;
      if (resetFailures > 0) {
        resetFailures -= 1;
        return { ok: false, error: 'reset_failed' };
      }
      lastSaved = defaults(catalog);
      return { ok: true, lastSaved };
    },
  };
  return store;
}
