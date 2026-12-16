/**
 * 本物の部品を作って、組み立てに渡す（アプリを起こす所。`createAppServices` を呼ぶ）。**本物の動きは、実機では未確認**（Build and Test）。
 * 端末の保存（AsyncStorage）を読むのは、U7 では**このファイル 1 つだけ**（`keys`＝保存のキーの一覧は、U3 の `createAsyncStorageAdapter()` が
 * `getAllKeys` を持たないため、ここで作る。C-S2。UT-17 の例外の 1 つ）。接続先が足りない・https でないときは `SupabaseConfigError` を投げる（呼び手が画面にする）。
 * Google のクライアント ID は、iOS は `EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID`（iPhone・iPad 用。認証の画面と PKCE）、Android は `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` から読む
 * （窓口の選び方は `chooseGoogleWindow`。U2）。ないときは `google` を渡さない。**未確認**：渡し方（`app.json` か環境変数か）は、引き継ぎの「`app.json` の直し」で決まる。
 */
import AsyncStorage from '@react-native-async-storage/async-storage';

import { createExpoCipher, createExpoIdPort, createNetInfoPort, createSecureStoreKeyStore, systemClock, systemTimer } from '../account/adapters';
import { createAccountSystem } from '../account';
import { createAccountLogPort } from '../account/logPort';
import type { GoogleWindow } from '../account/providers';
import { createNativeAppleWindow, createNativeCrypto, createNativeGoogleWebWindow, createNativeGoogleWindow } from '../account/providers';
import { createDebugFlagsStore } from '../data/debugFlagsStore';
import { readSupabaseConfig } from '../data/supabase';
import { PREY_KINDS } from '../prey/kinds';
import { createAsyncStorageAdapter, createPaddedStore, createSettingsStore } from '../settings';
import { createLogSink } from '../shell/logSink';
import { appVersionLabel } from '../ui/appVersion';
import { readDeviceCameraPermission } from '../ui/cameraPermissionSource';
import { createAppServices, type AppServices } from './assemble';

export type Env = Record<string, string | undefined>;

/**
 * Google の窓口を選ぶ（U2。BR1.1・BR1.2・BR1.6）：
 * - iOS：システムの認証の画面と PKCE（iPhone・iPad 用のクライアント ID。nonce を付ける）。`EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID` がない・形が違うときは、窓口を作らない
 *   （頼まれたら `invalid_request`。`availableProviders()` に Google は出るが、押しても何も始まらない）
 * - Android：今の部品の窓口（nonce の口がない。この版では Android を出さない。呼び手が nonce なしで止める）。`EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` がないときは作らない
 */
export function chooseGoogleWindow(
  env: Env,
  platform: 'ios' | 'android',
  web: { crypto: ReturnType<typeof createNativeCrypto> },
): GoogleWindow | undefined {
  const webClientId = env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID?.trim();
  const iosClientId = env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID?.trim();
  if (platform === 'ios') {
    if (!iosClientId) return undefined;
    return (
      createNativeGoogleWebWindow({ iosClientId, crypto: web.crypto, fetch: (input, init) => fetch(input, init), timer: systemTimer, clock: systemClock }) ?? undefined
    );
  }
  return webClientId ? createNativeGoogleWindow({ webClientId, ...(iosClientId ? { iosClientId } : {}) }) : undefined;
}

export function createDefaultAppServices(env: Env, platform: 'ios' | 'android'): AppServices {
  const config = readSupabaseConfig(env);
  const net = createNetInfoPort();
  const accountLog = createAccountLogPort(undefined, () => systemClock.now());
  const crypto = createNativeCrypto();
  const google = chooseGoogleWindow(env, platform, { crypto });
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
      crypto,
      ids: createExpoIdPort(),
      clock: systemClock,
      timer: systemTimer,
      net,
      ...(platform === 'ios' ? { apple: createNativeAppleWindow() } : {}),
      ...(google ? { google } : {}),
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
