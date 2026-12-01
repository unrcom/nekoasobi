/**
 * U6 Apple・Google のサインインの窓口（LC9。TS4・SD13・BR4.1・BR4.5）。しるし・印・nonce は、この窓口が返す `ProviderCredential` の中だけ。
 *
 * - **Apple**：nonce を、そのたびに新しく作る（安全な乱数 32 バイト。`Math.random` は使わない。TS3・NFR3.4）。Apple の画面には、元の値の SHA-256（16 進）を渡し、
 *   元の値は、Auth と U5 の頼みに渡すため、`credential.nonce` に持つ。乱数・ハッシュが投げたら、Apple の画面を開く前に止める（`server_error`）
 * - **Google**：nonce を付けない（本人の決め 2026-12-01。無料の部品に口がなく、Supabase 側で Google だけ確かめを切った。`nfr-design-carryover.md` の「Google の nonce」。
 *   v1.0 の一般公開の前に見直す）
 * - Android で Apple を頼まれたら `invalid_request`（BR4.1）。サインインをやめたら `cancelled`（BR4.5）
 *
 * 本物の部品（`expo-apple-authentication`・`@react-native-google-signin/google-signin`・`expo-crypto`）の包みは、下の `createNative*`。
 * ネイティブの部品なので、Jest では動かさない（テストは、型の受け口 `AppleWindow`・`GoogleWindow`・`CryptoPort` に偽物を渡す）。
 * **本物の動きは、実機で未確認（Build and Test の D6）**。部品は使うときまで読み込む（`require` を関数の中に置く）。
 */
import type { CryptoPort, ProviderCredential, ProviderSignInResult, ProvidersPort } from './ports';
import type { Provider } from './types';

export type { CryptoPort };

/** Apple の画面の窓口。`nonceDigest` は、元の nonce の SHA-256（16 進） */
export type AppleWindow = {
  signIn(nonceDigest: string): Promise<{ type: 'ok'; identityToken: string; authorizationCode: string } | { type: 'cancelled' } | { type: 'failed' }>;
};

/** Google の画面の窓口 */
export type GoogleWindow = {
  signIn(): Promise<{ type: 'ok'; idToken: string } | { type: 'cancelled' } | { type: 'failed' }>;
};

export type ProvidersDeps = {
  platform: 'ios' | 'android';
  crypto: CryptoPort;
  apple?: AppleWindow;
  google?: GoogleWindow;
};

const NONCE_BYTES = 32;

export function createProviders(deps: ProvidersDeps): ProvidersPort {
  return {
    async signIn(provider: Provider): Promise<ProviderSignInResult> {
      try {
        if (provider === 'apple') {
          if (deps.platform !== 'ios' || !deps.apple) return { type: 'failed', kind: 'invalid_request' }; // BR4.1
          // 乱数・ハッシュが投げたら、Apple の画面を開く前に止める（サーバーには何も送っていない）
          const nonce = await deps.crypto.randomHex(NONCE_BYTES);
          const digest = await deps.crypto.sha256Hex(nonce);
          const result = await deps.apple.signIn(digest);
          if (result.type === 'cancelled') return { type: 'cancelled' };
          if (result.type !== 'ok' || !result.identityToken || !result.authorizationCode) return { type: 'failed', kind: 'server_error' };
          const credential: ProviderCredential = {
            provider: 'apple',
            idToken: result.identityToken,
            nonce,
            authorizationCode: result.authorizationCode,
          };
          return { type: 'ok', credential };
        }
        if (!deps.google) return { type: 'failed', kind: 'invalid_request' };
        const result = await deps.google.signIn();
        if (result.type === 'cancelled') return { type: 'cancelled' };
        if (result.type !== 'ok' || !result.idToken) return { type: 'failed', kind: 'server_error' };
        return { type: 'ok', credential: { provider: 'google', idToken: result.idToken } };
      } catch {
        return { type: 'failed', kind: 'server_error' }; // 部品が投げても、投げ返さない（種類だけ。メッセージは持たない）
      }
    },
  };
}

// ---- 本物の部品の包み（ネイティブ。Jest では動かさない。実機で未確認） ----

/** `expo-crypto`：安全な乱数・SHA-256（16 進） */
export function createNativeCrypto(): CryptoPort {
  return {
    async randomHex(bytes) {
      const Crypto = require('expo-crypto') as typeof import('expo-crypto');
      const raw = await Crypto.getRandomBytesAsync(bytes);
      return Array.from(raw, (b) => b.toString(16).padStart(2, '0')).join('');
    },
    async sha256Hex(text) {
      const Crypto = require('expo-crypto') as typeof import('expo-crypto');
      return Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text);
    },
  };
}

/** `expo-apple-authentication`（iOS だけ）。やめたときは `ERR_REQUEST_CANCELED` で拒まれる */
export function createNativeAppleWindow(): AppleWindow {
  return {
    async signIn(nonceDigest) {
      const Apple = require('expo-apple-authentication') as typeof import('expo-apple-authentication');
      try {
        const credential = await Apple.signInAsync({
          requestedScopes: [Apple.AppleAuthenticationScope.EMAIL],
          nonce: nonceDigest,
        });
        if (!credential.identityToken || !credential.authorizationCode) return { type: 'failed' };
        return { type: 'ok', identityToken: credential.identityToken, authorizationCode: credential.authorizationCode };
      } catch (e) {
        if ((e as { code?: string } | null)?.code === 'ERR_REQUEST_CANCELED') return { type: 'cancelled' };
        return { type: 'failed' };
      }
    },
  };
}

/**
 * `@react-native-google-signin/google-signin`（17.0.0。nonce の口がない）。クライアント ID は、組み立て（Step 26）が `.env` から読んで渡す
 * （`configure` は、起動の初めに 1 回）。やめたときは、結果の `type` が `cancelled`
 */
export function createNativeGoogleWindow(config: { webClientId: string; iosClientId?: string }): GoogleWindow {
  let configured = false;
  return {
    async signIn() {
      const { GoogleSignin } = require('@react-native-google-signin/google-signin') as typeof import('@react-native-google-signin/google-signin');
      try {
        if (!configured) {
          GoogleSignin.configure({ webClientId: config.webClientId, iosClientId: config.iosClientId });
          configured = true;
        }
        await GoogleSignin.hasPlayServices();
        const response = await GoogleSignin.signIn();
        if (response.type === 'cancelled') return { type: 'cancelled' };
        if (response.type !== 'success' || !response.data.idToken) return { type: 'failed' };
        return { type: 'ok', idToken: response.data.idToken };
      } catch {
        return { type: 'failed' };
      }
    },
  };
}
