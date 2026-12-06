/**
 * U6 本物の窓口（LC9。Step 26）：端末の部品を、`ports.ts` の型に合わせる。**本物の動きは、実機では未確認**（Build and Test の D0〜D8）。
 * 型が通ることと、純粋な部分（`utf8.ts`）のテストだけを確かめた。ネイティブの部品は、使うときまで読み込む（`require` を関数の中に置く。Jest では動かさない）。
 *
 * - 時計・タイマー：U6 のほかのコードは `Date`・`setTimeout` を直接使わない。ここだけ（TS8）
 * - 乱数（launchId）：`expo-crypto` の `randomUUID`（nonce・暗号の鍵の乱数は、`providers.ts` の `createNativeCrypto` と、下の暗号の窓口）
 * - 暗号（AES-GCM）：`expo-crypto` の `aesEncryptAsync`・`aesDecryptAsync`。鍵は 256 ビット（base64）。1 回ごとに新しい 12 バイトの初めの値（部品が作る）
 * - 鍵置き場：`expo-secure-store`。iOS は「最初に鍵を開けたあと・この端末だけ」（`AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY`。SD3）。
 *   `getItemAsync` は、鍵がない・戻らないとき null、読むこと自体の失敗は投げる（`ports.ts` の約束と同じ）。
 *   **Android の「控えから外す」は、アプリの設定（`app.json` の `expo-secure-store` の設定）で決まり、ここでは指定できない**（Build and Test の前の、`app.json` のまとめて直す作業で確かめる）
 * - 通信の有無：`@react-native-community/netinfo`。つながっていると言っても、決めるのは頼みの結果（TS9）
 */
import type { CipherPort, ClockPort, IdPort, KeyStorePort, NetPort, SealedBox, TimerPort } from './ports';
import { base64Encode, utf8Decode, utf8Encode } from './utf8';

export const systemClock: ClockPort = { now: () => Date.now() };

export const systemTimer: TimerPort = {
  after(ms, fn) {
    const handle = setTimeout(fn, ms);
    return () => clearTimeout(handle);
  },
};

/** launchId などの印（`expo-crypto` の V4 UUID。`Math.random` は使わない。TS3） */
export function createExpoIdPort(): IdPort {
  return {
    uuid() {
      const Crypto = require('expo-crypto') as typeof import('expo-crypto');
      return Crypto.randomUUID();
    },
  };
}

/** AES-GCM（256 ビット）。投げることがある（解けない・鍵が合わない・部品の失敗）。呼ぶ側（SessionStorage）が受ける */
export function createExpoCipher(): CipherPort {
  const load = () => require('expo-crypto') as typeof import('expo-crypto');
  return {
    async generateKey() {
      const Crypto = load();
      const key = await Crypto.AESEncryptionKey.generate(Crypto.AESKeySize.AES256);
      return key.encoded('base64');
    },
    async encrypt(keyBase64, plaintext): Promise<SealedBox> {
      const Crypto = load();
      const key = await Crypto.AESEncryptionKey.import(keyBase64, 'base64');
      const sealed = await Crypto.aesEncryptAsync(utf8Encode(plaintext), key);
      // `ciphertext` の `encoding: 'base64'` は、ネイティブ（iOS・Android）が読まない（読む名前は `outputFormat`）ので、バイト列で受けて、自分で base64 にする。
      // バイト列でなければ（部品の動きが変わったら）、文字でないものを保存に入れないよう、ここで投げる（Build and Test の BT-R0 で見つけた誤りの直し）
      const ciphertext = await sealed.ciphertext({ includeTag: true });
      if (!ArrayBuffer.isView(ciphertext)) throw new Error('expo-crypto ciphertext did not return bytes');
      const iv = await sealed.iv('base64');
      if (typeof iv !== 'string') throw new Error('expo-crypto iv did not return a string');
      return { iv, ct: base64Encode(ciphertext) };
    },
    async decrypt(keyBase64, box) {
      const Crypto = load();
      const key = await Crypto.AESEncryptionKey.import(keyBase64, 'base64');
      const sealed = Crypto.AESSealedData.fromParts(box.iv, box.ct, 16); // 暗号文に、確かめの印（16 バイト）が付いている
      const bytes = await Crypto.aesDecryptAsync(sealed, key); // 書きかえられた・壊れた値・違う鍵は、投げる（AES-GCM の確かめの失敗）
      return utf8Decode(bytes);
    },
  };
}

/** `expo-secure-store`（鍵だけを置く）。鍵がない・戻らないとき null。読むこと自体の失敗・書けない・消せないは投げる */
export function createSecureStoreKeyStore(): KeyStorePort {
  const load = () => require('expo-secure-store') as typeof import('expo-secure-store');
  const options = () => ({ keychainAccessible: load().AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY });
  return {
    get: (key) => load().getItemAsync(key, options()),
    set: (key, value) => load().setItemAsync(key, value, options()),
    delete: (key) => load().deleteItemAsync(key, options()),
  };
}

/** `NetInfo` の状態から、つながっているかを決める。はっきり false のときだけ「つながっていない」（確かめ中の null は、つながっているとみる） */
export function isOnlineState(state: { isConnected: boolean | null; isInternetReachable: boolean | null | undefined }): boolean {
  return state.isConnected === true && state.isInternetReachable !== false;
}

/**
 * 通信の有無。`subscribe` は、つながったとき（false → true）に呼ぶ。U7 の AppState が、`AccountService.onNetworkRestored()` と
 * `RecordSync.retry()` に結ぶ（通信が戻ったとき。BR2.4・BR3.3）
 */
export function createNetInfoPort(): NetPort & { subscribe(onRestored: () => void): () => void } {
  const load = () => (require('@react-native-community/netinfo') as typeof import('@react-native-community/netinfo')).default;
  return {
    async isOnline() {
      try {
        return isOnlineState(await load().fetch());
      } catch {
        return false; // 読めなければ、つながっていないとみる（送る前の確かめだけ。決めるのは頼みの結果）
      }
    },
    subscribe(onRestored) {
      let wasOnline: boolean | undefined;
      return load().addEventListener((state) => {
        const online = isOnlineState(state);
        if (online && wasOnline === false) onRestored();
        wasOnline = online;
      });
    },
  };
}
