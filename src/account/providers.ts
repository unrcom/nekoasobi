/**
 * U6 Apple・Google のサインインの窓口（LC9。TS4・SD13・BR4.1・BR4.5）。しるし・印・nonce は、この窓口が返す `ProviderCredential` の中だけ。
 *
 * - **Apple**：nonce を、そのたびに新しく作る（安全な乱数 32 バイト。`Math.random` は使わない。TS3・NFR3.4）。Apple の画面には、元の値の SHA-256（16 進）を渡し、
 *   元の値は、Auth と U5 の頼みに渡すため、`credential.nonce` に持つ。乱数・ハッシュが投げたら、Apple の画面を開く前に止める（`server_error`）
 * - **Google（iOS）**（1.0.0 の U2。BR1.1〜BR1.3）：Apple と同じ作り方で nonce を付ける（元の値は `credential.nonce`、Google には SHA-256 の 16 進だけ）。
 *   窓口は、システムの認証の画面（`expo-web-browser` の `openAuthSessionAsync`）と認証の道（PKCE）で、iPhone・iPad 用のクライアント ID を使う
 *   （`createGoogleWebWindow`）。受け取ったしるしの nonce が渡した SHA-256 と違う・ないときは、使わずに捨てる（読むだけ。信用はしない。確かめるのはサーバー）
 * - **Google（Android）**：今の部品の窓口の道を残す（この版は Android を出さない。BR1.6）。この部品には nonce の口がないので、nonce のないしるしを返し、
 *   呼び手（`accountService`）が、何も送らずに止める（BR1.9）
 * - Android で Apple を頼まれたら `invalid_request`（BR4.1）。サインインをやめたら `cancelled`（BR4.5）
 *
 * 本物の部品（`expo-apple-authentication`・`expo-web-browser`・`@react-native-google-signin/google-signin`・`expo-crypto`）の包みは、下の `createNative*`。
 * ネイティブの部品なので、Jest では動かさない（テストは、型の受け口 `AppleWindow`・`GoogleWindow`・`CryptoPort` と、`createGoogleWebWindow` の受け口に偽物を渡す）。
 * **本物の動きは、実機で未確認**。部品は使うときまで読み込む（`require` を関数の中に置く）。
 * Google のしるし・nonce・code・合言葉・state は、その操作の中の変数にだけ置く。結果・状態・ログ・保存に入れない（BR1.7）。
 */
import { utf8Decode } from './utf8';
import { createTimeoutFetch } from './timeoutFetch';
import type { ClockPort, CryptoPort, FetchLike, ProviderCredential, ProviderSignInResult, ProvidersPort, TimerPort } from './ports';
import type { Provider } from './types';

export type { CryptoPort };

/** Apple の画面の窓口。`nonceDigest` は、元の nonce の SHA-256（16 進） */
export type AppleWindow = {
  signIn(nonceDigest: string): Promise<{ type: 'ok'; identityToken: string; authorizationCode: string } | { type: 'cancelled' } | { type: 'failed' }>;
};

/**
 * Google の画面の窓口。`nonceDigest` は、元の nonce の SHA-256（16 進）。Google の画面には、この値だけを渡す。
 * nonce の口がない窓口（Android の今の部品）は、この値を使わない
 */
export type GoogleWindow = {
  signIn(nonceDigest: string): Promise<{ type: 'ok'; idToken: string } | { type: 'cancelled' } | { type: 'failed' }>;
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
        if (deps.platform === 'android') {
          // Android：今の部品の道を残す（BR1.6）。nonce の口がないので、nonce なしのしるしを返す（呼び手が止める。BR1.9）
          const legacy = await deps.google.signIn('');
          if (legacy.type === 'cancelled') return { type: 'cancelled' };
          if (legacy.type !== 'ok' || !legacy.idToken) return { type: 'failed', kind: 'server_error' };
          return { type: 'ok', credential: { provider: 'google', idToken: legacy.idToken } };
        }
        // iOS：Apple と同じ作り方で nonce を付ける（BR1.1）。乱数・ハッシュが投げたら、Google の画面を開く前に止める
        const nonce = await deps.crypto.randomHex(NONCE_BYTES);
        const digest = await deps.crypto.sha256Hex(nonce);
        const result = await deps.google.signIn(digest);
        if (result.type === 'cancelled') return { type: 'cancelled' };
        if (result.type !== 'ok' || !result.idToken) return { type: 'failed', kind: 'server_error' };
        // しるしの nonce が、渡した digest と違う・ない：使わずに捨てる（BR1.3）。読むだけ（署名は見ない。確かめるのはサーバー）
        if (readIdTokenNonce(result.idToken) !== digest) return { type: 'failed', kind: 'server_error' };
        return { type: 'ok', credential: { provider: 'google', idToken: result.idToken, nonce } };
      } catch {
        return { type: 'failed', kind: 'server_error' }; // 部品が投げても、投げ返さない（種類だけ。メッセージは持たない）
      }
    },
  };
}

// ---- しるしの nonce を読む（純粋。署名は見ない。BR1.3） ----

const B64URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** base64url の文字を、バイト列にする（`atob` は実行環境の版によって、ないことがあるので使わない）。形が違えば null */
export function base64UrlDecode(text: string): Uint8Array | null {
  const clean = text.replace(/=+$/, '');
  if (clean.length % 4 === 1) return null;
  const out: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (let i = 0; i < clean.length; i += 1) {
    const value = B64URL.indexOf(clean[i]);
    if (value < 0) return null;
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out.push((buffer >> bits) & 0xff);
      buffer &= (1 << bits) - 1;
    }
  }
  return Uint8Array.from(out);
}

/** ID のしるし（JWT）の、nonce の値。読めない・文字でないときは undefined（署名は見ない） */
export function readIdTokenNonce(idToken: string): string | undefined {
  const parts = idToken.split('.');
  if (parts.length < 2) return undefined;
  const bytes = base64UrlDecode(parts[1]);
  if (!bytes) return undefined;
  try {
    const payload = JSON.parse(utf8Decode(bytes)) as { nonce?: unknown } | null;
    return payload && typeof payload.nonce === 'string' ? payload.nonce : undefined;
  } catch {
    return undefined;
  }
}

// ---- iOS の Google：システムの認証の画面と PKCE（BR1.2） ----

const GOOGLE_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
/** しるしに換える頼みの打ち切り（BR1.2：10 秒以内に返らなければ失敗） */
export const GOOGLE_EXCHANGE_TIMEOUT_MS = 10_000;
const STATE_BYTES = 16;
const VERIFIER_BYTES = 32; // 16 進で 64 文字（PKCE の合言葉は 43〜128 文字）

/** システムの認証の画面（`expo-web-browser` の `openAuthSessionAsync` の窓口） */
export type AuthSessionPort = {
  open(url: string, redirectUrl: string): Promise<{ type: 'success'; url: string } | { type: 'cancel' } | { type: 'failed' }>;
};

export type GoogleWebWindowDeps = {
  /** iPhone・iPad 用の Google のクライアント ID */
  iosClientId: string;
  /** 戻り先（Google の iOS 用の戻りの住所。`googleRedirectUriFor` で作る。app.json の Google の部品の設定の iosUrlScheme と同じ綴り） */
  redirectUri: string;
  crypto: CryptoPort;
  authSession: AuthSessionPort;
  fetch: FetchLike;
  timer: TimerPort;
  clock: ClockPort;
};

/**
 * Google の iOS 用のクライアント ID（`<数字>-<文字>.apps.googleusercontent.com`）から、戻り先を作る
 * （`com.googleusercontent.apps.<数字>-<文字>:/oauth2redirect/google`）。形が違えば null（窓口を作らない）
 */
export function googleRedirectUriFor(iosClientId: string): string | null {
  const m = /^([0-9]+-[a-z0-9]+)\.apps\.googleusercontent\.com$/i.exec(iosClientId.trim());
  return m ? `com.googleusercontent.apps.${m[1]}:/oauth2redirect/google` : null;
}

function queryOf(url: string): Record<string, string> | null {
  const q = url.indexOf('?');
  if (q < 0) return {};
  const hash = url.indexOf('#', q);
  const out: Record<string, string> = {};
  for (const pair of url.slice(q + 1, hash < 0 ? undefined : hash).split('&')) {
    if (pair === '') continue;
    const eq = pair.indexOf('=');
    const rawKey = eq < 0 ? pair : pair.slice(0, eq);
    const rawValue = eq < 0 ? '' : pair.slice(eq + 1);
    try {
      out[decodeURIComponent(rawKey)] = decodeURIComponent(rawValue.replace(/\+/g, ' '));
    } catch {
      return null; // 形が違う
    }
  }
  return out;
}

/**
 * iOS の Google の窓口（BR1.2）：認証の画面を開き、戻りの `state` を見て、code と合言葉（code_verifier）を 10 秒以内にしるしに換える。
 * 乱数・チャレンジの計算が投げたら、画面を開く前に止める。しるし・code・合言葉・state は、この中の変数だけ（ログ・結果に出さない。BR1.7）
 */
export function createGoogleWebWindow(deps: GoogleWebWindowDeps): GoogleWindow {
  const timedFetch = createTimeoutFetch({ fetch: deps.fetch, timer: deps.timer, clock: deps.clock, timeoutMs: GOOGLE_EXCHANGE_TIMEOUT_MS });
  return {
    async signIn(nonceDigest) {
      try {
        // 1 回ごとに新しい state・合言葉を作る（失敗したら、画面を開く前に止める）
        const state = await deps.crypto.randomHex(STATE_BYTES);
        const codeVerifier = await deps.crypto.randomHex(VERIFIER_BYTES);
        const challenge = await deps.crypto.sha256Base64Url(codeVerifier);
        const params: [string, string][] = [
          ['client_id', deps.iosClientId],
          ['redirect_uri', deps.redirectUri],
          ['response_type', 'code'],
          ['scope', 'openid email'],
          ['code_challenge', challenge],
          ['code_challenge_method', 'S256'],
          ['state', state],
          ['nonce', nonceDigest],
          ['prompt', 'select_account'],
        ];
        const url = `${GOOGLE_AUTH_URL}?${params.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&')}`;

        const session = await deps.authSession.open(url, deps.redirectUri);
        if (session.type === 'cancel') return { type: 'cancelled' };
        if (session.type !== 'success') return { type: 'failed' };

        const query = queryOf(session.url);
        if (!query) return { type: 'failed' };
        if (query.state !== state) return { type: 'failed' }; // この 1 回の頼みの答えでない
        if (!query.code) return query.error === 'access_denied' ? { type: 'cancelled' } : { type: 'failed' };

        const body = [
          ['client_id', deps.iosClientId],
          ['code', query.code],
          ['code_verifier', codeVerifier],
          ['redirect_uri', deps.redirectUri],
          ['grant_type', 'authorization_code'],
        ]
          .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
          .join('&');
        const response = await timedFetch(GOOGLE_TOKEN_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
          body,
        });
        if (!response.ok) return { type: 'failed' };
        const json = (await response.json()) as { id_token?: unknown } | null;
        if (!json || typeof json.id_token !== 'string' || json.id_token === '') return { type: 'failed' }; // 形が違う返事
        return { type: 'ok', idToken: json.id_token };
      } catch {
        return { type: 'failed' }; // 乱数・通信・打ち切り：種類だけ。メッセージは持たない
      }
    },
  };
}

// ---- 本物の部品の包み（ネイティブ。Jest では動かさない。実機で未確認） ----

/** `expo-crypto`：安全な乱数・SHA-256（16 進・base64url） */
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
    async sha256Base64Url(text) {
      const Crypto = require('expo-crypto') as typeof import('expo-crypto');
      const b64 = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, text, { encoding: Crypto.CryptoEncoding.BASE64 });
      return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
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

/** `expo-web-browser` の認証用の画面（iOS は ASWebAuthenticationSession）。やめたとき・閉じたときは `cancel`・`dismiss` で返る */
export function createNativeAuthSession(): AuthSessionPort {
  return {
    async open(url, redirectUrl) {
      const WebBrowser = require('expo-web-browser') as typeof import('expo-web-browser');
      try {
        const result = await WebBrowser.openAuthSessionAsync(url, redirectUrl);
        if (result.type === 'success') return { type: 'success', url: result.url };
        if (result.type === 'cancel' || result.type === 'dismiss') return { type: 'cancel' };
        return { type: 'failed' };
      } catch {
        return { type: 'failed' };
      }
    },
  };
}

/**
 * iOS の Google の窓口の、本物の組み立て（`defaultServices.ts` が使う）。iPhone・iPad 用のクライアント ID の形が違えば、null（窓口を作らない。
 * 呼び手が、頼まれたら `invalid_request`。BR1.6）
 */
export function createNativeGoogleWebWindow(config: { iosClientId: string; crypto: CryptoPort; fetch: FetchLike; timer: TimerPort; clock: ClockPort }): GoogleWindow | null {
  const redirectUri = googleRedirectUriFor(config.iosClientId);
  if (!redirectUri) return null;
  return createGoogleWebWindow({
    iosClientId: config.iosClientId.trim(),
    redirectUri,
    crypto: config.crypto,
    authSession: createNativeAuthSession(),
    fetch: config.fetch,
    timer: config.timer,
    clock: config.clock,
  });
}

/**
 * `@react-native-google-signin/google-signin`（17.0.0。nonce の口がない）。Android の今の道（BR1.6）。クライアント ID は、組み立て（Step 26）が `.env` から読んで渡す
 * （`configure` は、起動の初めに 1 回）。やめたときは、結果の `type` が `cancelled`。nonce の口がないので、`nonceDigest` は使わない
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
