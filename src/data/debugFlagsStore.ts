/**
 * 確かめ用の表示（コマ数・カメラの状態）を出すかどうかの、端末内保存（v0.2 ループバック 1）。
 * これまでのビルド時の環境変数（EXPO_PUBLIC_CAMERA_PROBE・EXPO_PUBLIC_FPS_METER）に代わり、
 * ホーム画面の版表示を3秒以内に7回タップする隠し操作でオン・オフを切り替える（src/ui/HiddenDebugToggle.tsx）。
 * 初期値はオフ。遊びの設定（`src/settings/`）とは別の関心事（開発者向け）なので、別のキーに保存する。
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import type { KeyValueStorage } from '../settings/keyValueStorage';

export const DEBUG_FLAGS_STORAGE_KEY = 'nekoui.debugFlags.v1';

export type DebugFlags = {
  /** 遊び画面にコマ数・カメラの状態を出すか（既定はオフ）。 */
  cameraDebugOn: boolean;
};

export const DEFAULT_DEBUG_FLAGS: DebugFlags = Object.freeze({ cameraDebugOn: false });

/** 保存されていた値を確かめ、正しくない項目は初期値に戻す。 */
export function parseDebugFlags(raw: unknown): DebugFlags {
  const v = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    cameraDebugOn: typeof v.cameraDebugOn === 'boolean' ? v.cameraDebugOn : DEFAULT_DEBUG_FLAGS.cameraDebugOn,
  };
}

export type DebugFlagsStore = {
  load(): Promise<DebugFlags>;
  save(flags: DebugFlags): Promise<void>;
};

export function createDebugFlagsStore(storage: KeyValueStorage = AsyncStorage): DebugFlagsStore {
  return {
    async load() {
      let raw: string | null;
      try {
        raw = await storage.getItem(DEBUG_FLAGS_STORAGE_KEY);
      } catch (error) {
        console.warn('[debugFlags] could not read debug flags, using defaults', error);
        return { ...DEFAULT_DEBUG_FLAGS };
      }
      if (raw === null) return { ...DEFAULT_DEBUG_FLAGS };
      try {
        return parseDebugFlags(JSON.parse(raw));
      } catch (error) {
        console.warn('[debugFlags] stored debug flags were not valid JSON, using defaults', error);
        return { ...DEFAULT_DEBUG_FLAGS };
      }
    },

    async save(flags) {
      await storage.setItem(DEBUG_FLAGS_STORAGE_KEY, JSON.stringify(parseDebugFlags(flags)));
    },
  };
}
