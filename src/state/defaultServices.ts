/**
 * 本物の部品を作って、組み立てに渡す（アプリを起こす所。`createAppServices` を呼ぶ）。**本物の動きは、実機では未確認**（Build and Test）。
 * 端末の保存（AsyncStorage）を読むのは、U7 では**このファイル 1 つだけ**（`keys`＝保存のキーの一覧は、U3 の `createAsyncStorageAdapter()` が
 * `getAllKeys` を持たないため、ここで作る。C-S2。UT-17 の例外の 1 つ）。接続先が足りない・https でないときは `SupabaseConfigError` を投げる（呼び手が画面にする）。
 * Google のクライアント ID は、`EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`（と、iOS の `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`）から読む。**未確認**：
 * 渡し方（`app.json` か環境変数か）は、引き継ぎの「`app.json` の直し」で決まる。ないときは `google` を渡さず、`availableProviders()` に出ない。
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { createExpoCipher, createExpoIdPort, createNetInfoPort, createSecureStoreKeyStore, systemClock, systemTimer } from '../account/adapters';
import { createAccountSystem } from '../account';
import { createAccountLogPort } from '../account/logPort';
import { createNativeAppleWindow, createNativeCrypto, createNativeGoogleWindow } from '../account/providers';
import { createDebugFlagsStore } from '../data/debugFlagsStore';
import { readSupabaseConfig } from '../data/supabase';
import { PREY_KINDS } from '../prey/kinds';
import { createAsyncStorageAdapter, createPaddedStore, createSettingsStore } from '../settings';
import { createLogSink } from '../shell/logSink';
import { appVersionLabel } from '../ui/appVersion';
import { readDeviceCameraPermission } from '../ui/cameraPermissionSource';
import { createAppServices, type AppServices } from './assemble';

export type Env = Record<string, string | undefined>;

export function createDefaultAppServices(env: Env, platform: 'ios' | 'android'): AppServices {
  const config = readSupabaseConfig(env);
  const net = createNetInfoPort();
  const accountLog = createAccountLogPort(undefined, () => systemClock.now());
  const webClientId = env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim();
  const iosClientId = env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim();
  return createAppServices({
    platform,
    catalog: PREY_KINDS,
    storage: createAsyncStorageAdapter(),
    keys: { getAllKeys: () => AsyncStorage.getAllKeys() },
    supabaseUrl: config.url,
    account: {
      config,
      platform,
      keyStore: createSecureStoreKeyStore(),
      cipher: createExpoCipher(),
      crypto: createNativeCrypto(),
      ids: createExpoIdPort(),
      clock: systemClock,
      timer: systemTimer,
      net,
      ...(platform === 'ios' ? { apple: createNativeAppleWindow() } : {}),
      ...(webClientId ? { google: createNativeGoogleWindow({ webClientId, ...(iosClientId ? { iosClientId } : {}) }) } : {}),
      log: accountLog,
    },
    debugFlags: createDebugFlagsStore(),
    net,
    // 許可の状態を、聞かずに読む口（見分けの部品は、呼ばれたときだけ読み込む。U4）
    cameraPermission: () => readDeviceCameraPermission(),
    page: {
      openPage: async (url) => {
        const WebBrowser = require('expo-web-browser') as typeof import('expo-web-browser');
        await WebBrowser.openBrowserAsync(url);
      },
      isOnline: () => net.isOnline(),
    },
    log: createLogSink(),
    versionLabel: appVersionLabel(),
    factories: {
      createPaddedStore: (storage) => createPaddedStore(storage, { log: accountLog, now: () => systemClock.now() }),
      createSettingsStore: (storage, catalog, options) => createSettingsStore(storage, catalog, { padded: options.padded, log: accountLog }),
      createAccountSystem,
    },
  });
}
