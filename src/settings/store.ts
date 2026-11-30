/**
 * 設定の保存の関数（LC5。SD1〜SD3・SD6・SD7・SD12）。createSettingsStore が作る。
 *   loadSettings        読む（WF1）。投げない。読めなかったあとの null を信じない（R-07）
 *   saveSettings        整えて、1 回で書く（WF3）。投げない
 *   upgradeFromV2       v0.2 の設定を読み替える（WF5）。投げない。U6 が起動のはじめに呼ぶ
 *   resetDeviceSettings この端末で消したときに、初めの値に戻す（WF8）。投げない
 * 端末の保存は、そろえる包み（paddedStore）だけを通る。書き込みは、1 本の列（writeQueue）で 1 つずつ行う。
 * ログの出し口は 1 つ（logPort）。純粋な部品（LC1〜LC4）はログを出さない。
 */
import { LEGACY_SETTINGS_KEY_V1, SETTINGS_KEY_V2 } from './constants';
import { defaults } from './defaults';
import { convertLegacy } from './legacy';
import { createLogPort, type LogPort, type LogSink } from './logPort';
import type { KeyValueStorage } from './keyValueStorage';
import { createPaddedStore, type PaddedStore } from './paddedStore';
import { freshResult, normalizeSettings, parseStored, toStored, unreadableResult } from './reader';
import { createWriteQueue, type WriteResult } from './writeQueue';
import type { Catalog, DeviceSettings, SaveOutcome, SettingsReadResult, UpgradeOutcome } from './types';

export type SettingsStore = {
  loadSettings(): Promise<SettingsReadResult>;
  saveSettings(settings: DeviceSettings): Promise<SaveOutcome>;
  upgradeFromV2(): Promise<UpgradeOutcome>;
  resetDeviceSettings(): Promise<SaveOutcome>;
};

export type CreateSettingsStoreOptions = {
  /** ログの出し口（初めは console.warn） */
  logSink?: LogSink;
  /** 印の「いつから」に使う時計。渡さなければ 0（U3 は Date を使わない） */
  now?: () => number;
  /** U6 と共有するそろえる包み（Q-C の A）。渡すときは、同じログの出し口 log も渡す */
  padded?: PaddedStore;
  log?: LogPort;
};

function toWriteResult(result: Awaited<ReturnType<PaddedStore['write']>>): WriteResult {
  if (result.status === 'ok') return { ok: true };
  return { ok: false, error: result.status === 'failed' ? result.cause : result.reason };
}

export function createSettingsStore(
  storage: KeyValueStorage,
  catalog: Catalog,
  options: CreateSettingsStoreOptions = {},
): SettingsStore {
  const log = options.log ?? createLogPort(options.logSink);
  const padded = options.padded ?? createPaddedStore(storage, { log, now: options.now });
  const initial = () => defaults(catalog);

  const queue = createWriteQueue({
    write: async (settings) =>
      toWriteResult(await padded.write(SETTINGS_KEY_V2, JSON.stringify(toStored(settings)), { allowMarked: true })),
    remove: async () => toWriteResult(await padded.remove(SETTINGS_KEY_V2)),
    initial,
    log,
  });

  async function loadSettings(): Promise<SettingsReadResult> {
    try {
      let read = await padded.read(SETTINGS_KEY_V2);
      // 読む関数が失敗したときだけ、すぐ 1 回読み直す（SD7。多くて 2 回）
      if (read.status === 'failed' && read.reason === 'storage_failed') read = await padded.read(SETTINGS_KEY_V2);
      if (read.status === 'failed') {
        log.emit('read_failed', { cause: read.cause, reason: read.reason });
        return unreadableResult(catalog);
      }
      if (read.value === null) return freshResult(catalog); // 知らせなしの初めの値になるのは、この道だけ（BR9.1）
      const parsed = parseStored(read.value, catalog);
      if (parsed.badShape) log.emit('read_bad_shape');
      else if (parsed.result.repairedParts.length > 0) log.emit('repaired', { parts: parsed.result.repairedParts.join(',') });
      if (parsed.overflowTrimmed) log.emit('scale_overflow');
      return parsed.result;
    } catch {
      return unreadableResult(catalog);
    }
  }

  async function saveSettings(settings: DeviceSettings): Promise<SaveOutcome> {
    try {
      const normalized = normalizeSettings(settings, catalog);
      // 整えた所は、同じ所を何度も出さない（スライダーを動かし続けても 1 回）
      for (const part of normalized.repairedParts) log.emitOnce('save_normalized', part, { part });
      if (normalized.overflowTrimmed) log.emit('scale_overflow');
      return await queue.save(normalized.settings);
    } catch {
      return { ok: false, lastSaved: queue.lastSaved(), error: 'threw' };
    }
  }

  async function upgradeFromV2(): Promise<UpgradeOutcome> {
    try {
      const v1 = await padded.read(LEGACY_SETTINGS_KEY_V1);
      if (v1.status === 'failed') {
        log.emit('legacy_read_failed', { cause: v1.cause });
        return { result: 'legacy_unreadable', legacyRemoved: false };
      }
      if (v1.value === null) return { result: 'no_legacy', legacyRemoved: false };

      const conversion = convertLegacy(v1.value, catalog);
      if (conversion.result.repairedParts.length > 0 || conversion.result.status === 'unreadable') {
        log.emit('legacy_repaired', { status: conversion.result.status, parts: conversion.result.repairedParts.join(',') });
      }
      if (conversion.overflowTrimmed) log.emit('scale_overflow');

      // 新しいキーがすでにあれば、何も書かない（飼い主の設定を上書きしない。SD3）
      const v2 = await padded.read(SETTINGS_KEY_V2);
      if (v2.status === 'failed') {
        log.emit('upgrade_check_failed', { cause: v2.cause });
        // 新しいキーを確かめられなかった：読み替えた値は使えるが、保存を確かめられていないので、知らせを残す（R-07。R07-g）
        return { result: 'failed', readResult: { ...conversion.result, notice: true }, legacyRemoved: false };
      }
      if (v2.value !== null) return { result: 'already_converted', legacyRemoved: false };

      // 書き込みも、v1 の取り除き（書けたあとだけ）も、列を通る（置きかえない）
      const done = await queue.exclusive(async () => {
        const written = await padded.write(SETTINGS_KEY_V2, JSON.stringify(toStored(conversion.result.settings)), { allowMarked: true });
        if (written.status !== 'ok') return { written, removed: undefined };
        return { written, removed: await padded.remove(LEGACY_SETTINGS_KEY_V1) };
      });
      if (done.written.status !== 'ok') {
        log.emitWhileFailing('save_failed', 'upgrade', { cause: done.written.status === 'failed' ? done.written.cause : done.written.reason });
        return { result: 'failed', readResult: conversion.result, legacyRemoved: false };
      }
      queue.setLastSaved(conversion.result.settings);
      const legacyRemoved = done.removed?.status === 'ok';
      if (!legacyRemoved) log.emit('legacy_remove_failed'); // 取り除けなくても converted のまま（BR10.9）
      return { result: 'converted', readResult: conversion.result, legacyRemoved };
    } catch {
      return { result: 'legacy_unreadable', legacyRemoved: false };
    }
  }

  async function resetDeviceSettings(): Promise<SaveOutcome> {
    try {
      return await queue.reset();
    } catch {
      return { ok: false, lastSaved: initial(), error: 'threw' };
    }
  }

  return { loadSettings, saveSettings, upgradeFromV2, resetDeviceSettings };
}
