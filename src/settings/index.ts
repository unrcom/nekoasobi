/**
 * U3 端末の設定（画面のないコード）の外への約束。
 * 決まりの関数（純粋）：defaults・totalOf・check・apply・resetKind・applyPreset・toPlayInput・scaleDownTo50・decideStartupSettings
 * 保存の関数：createSettingsStore が返す loadSettings・saveSettings・upgradeFromV2・resetDeviceSettings
 * 共有の包み：createPaddedStore・padText（U6 も使う）
 */
export * from './constants';
export { scaleDownTo50, splitEvenly, toPreyCounts, totalOfCounts } from './countMath';
export { defaultPlayPreferences, defaultPreySetup, defaults } from './defaults';
export { createAsyncStorageAdapter } from './keyValueStorage';
export type { KeyValueStorage } from './keyValueStorage';
export { createLogPort } from './logPort';
export type { LogPort, LogSink } from './logPort';
export { createPaddedStore, padText } from './paddedStore';
export type { PaddedStore } from './paddedStore';
export { apply, applyPreset, check, resetKind, toPlayInput, totalOf } from './rules';
export { decideStartupSettings, isSettingsHandoverComplete, NO_LEGACY_OUTCOME } from './startup';
export { createSettingsStore } from './store';
export type { CreateSettingsStoreOptions, SettingsStore } from './store';
export type * from './types';
