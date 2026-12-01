/**
 * 「Android の写し」の偽物の保存（U6 の UT-43d。計画の Step 3 (e)）。
 * 本物の AsyncStorage 2.2.0 の Android の動き（`node_modules/@react-native-async-storage/async-storage/android/src/main/java/com/reactnativecommunity/asyncstorage/`）を、
 * 読んだソースのとおりに写したもの。版が変わったら、行を読み直すまで使わない。
 *
 * 動き：
 *  A1  SQLite の 1 つの表。キーごとに独立した行（`AsyncStorageModule.java:94-160` の multiGet は、キーを `IN (…)` で引く）
 *  A2  読みの例外（DB が開けない・カーソルの失敗）は、multiGet 全体の失敗として投げる（`:104`・`:139-141`）。**行は消えない・表から抜けない**
 *      （iOS の `manifest` のような、メモリの表がない）。次の読みは、同じ行を読み直して、値を返す
 *  A3  書き込みは、取引の中で行う。失敗しても、ほかの行は変わらない（`:168-225`）
 *  A4  値の長さの境目はない（iOS の 1,024 文字の境目に当たる動きがない）
 */
import type { KeyValueStorage } from '../../../src/settings/keyValueStorage';

export type AndroidLikeStorage = KeyValueStorage & {
  calls: Array<{ op: 'getItem' | 'setItem' | 'removeItem'; key: string; length?: number }>;
  faults: {
    /** このキーの次の読みを、1 回だけ失敗させる（行は変わらない） */
    failNextGet(key: string): void;
    /** このキーの次の書き込みを、1 回だけ失敗させる（行は変わらない） */
    failNextSet(key: string): void;
  };
  rows(): Record<string, string>;
};

export function androidLikeStorage(): AndroidLikeStorage {
  const rows = new Map<string, string>();
  const getFailures = new Map<string, number>();
  const setFailures = new Map<string, number>();
  const calls: AndroidLikeStorage['calls'] = [];

  const take = (map: Map<string, number>, key: string): boolean => {
    const n = map.get(key) ?? 0;
    if (n <= 0) return false;
    map.set(key, n - 1);
    return true;
  };

  return {
    calls,
    faults: {
      failNextGet: (key) => getFailures.set(key, (getFailures.get(key) ?? 0) + 1),
      failNextSet: (key) => setFailures.set(key, (setFailures.get(key) ?? 0) + 1),
    },
    rows: () => Object.fromEntries(rows),
    async getItem(key) {
      calls.push({ op: 'getItem', key });
      if (take(getFailures, key)) throw new Error('db read failed'); // A2：行は変えない
      return rows.get(key) ?? null;
    },
    async setItem(key, value) {
      calls.push({ op: 'setItem', key, length: value.length });
      if (take(setFailures, key)) throw new Error('db write failed'); // A3
      rows.set(key, value);
    },
    async removeItem(key) {
      calls.push({ op: 'removeItem', key });
      rows.delete(key);
    },
  };
}
