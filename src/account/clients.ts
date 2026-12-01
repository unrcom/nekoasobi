/**
 * U6 Supabase のクライアント 2 つ（LC9・SD2・TS2）。**接続先は引数で受け取る**（`.env`・環境変数を、ここでは読まない。
 * 読むのは、組み立て（U7）の `readSupabaseConfig` だけ）。
 *
 * - 認証用（authClient）：匿名のサインイン・ID のしるしでのサインイン・つなぐ・セッションを新しくする・つながりを読む。
 *   `autoRefreshToken: false`・`persistSession: true`・`detectSessionInUrl: false`。`storage` は、ログインの値の置き場（SD1。暗号）。
 *   自分では更新しない。更新するのは、SessionGate が頼むときだけ
 * - データ用（dataClient）：記録の表・U5 の操作（rpc）・functions。`accessToken` の関数で作る（呼ぶたびに、SessionGate が渡した
 *   今のアクセスの鍵を返す）。Auth の機能は持たない（使うと supabase-js が投げる）。クライアントの中で鍵を新しくする道がなく、
 *   失敗してセッションを消す道もない。鍵がないときは、頼みを送らずに投げる（公開の鍵だけで頼みを送らない）
 * - 接続先は `https://` だけ（NFR3.1）。そうでなければ、クライアントを作らずに投げる
 */
import { createClient } from '@supabase/supabase-js';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { SupabaseConfig } from '../data/supabase';
import type { AccountLogPort } from './logPort';
import type { FetchLike } from './ports';
import type { SessionStorage } from './sessionStorage';

/** 認証用クライアントが、ログインの値に使うキー（置き場の中では 1 つだけ。保存のキーそのものではない） */
export const AUTH_STORAGE_KEY = 'nekoui.auth';

export class ClientConfigError extends Error {
  constructor() {
    super('invalid Supabase config');
    this.name = 'ClientConfigError';
  }
}

function assertConfig(config: SupabaseConfig): void {
  if (!/^https:\/\//i.test(config.url) || config.anonKey.trim() === '') throw new ClientConfigError();
}

/** auth-js の `storage` の形（約束を返す置き場） */
export type AuthStorageAdapter = {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
};

/** `createAuthStorageAdapter` の戻り：置き場と、「セッションを見せる間」の開け方 */
export type AuthStorageControl = {
  adapter: AuthStorageAdapter;
  /**
   * `fn` を走らせる間だけ、認証用クライアントに、保存のセッションを見せる（終わったら、失敗しても閉じる。重なってもよい）。
   * **見せていない間、`getItem` は null を返す**：supabase-js は、クライアントを作った直後に、自分で `getSession` を呼ぶ
   * （`onAuthStateChange` の登録で `INITIAL_SESSION` を出すため）。残りが 90 秒より短いセッションが見えていると、
   * `autoRefreshToken: false` でも、その呼び出しが更新の頼みを送ってしまう（本物の supabase-js で確かめた。UT-09）。
   * セッションを使う呼び出し（つなぐ・つながりを読む）は、SessionGate が `fresh` を確かめたあと、この間の中で行う（SD2 の守り 4）
   */
  showSession<T>(fn: () => Promise<T>): Promise<T>;
};

/**
 * ログインの値の置き場（SD1）を、auth-js の `storage` の形にする。
 * - `getItem`：見せる間だけ。`session` なら値。`none` なら null。**`unavailable` は投げる**（null と読ませない）。見せない間は null
 * - `setItem`：書けなければ投げて、クライアントに「保存できなかった」と知らせる（SD1。「はじめる」の最中なら pending に倒れる）
 * - `removeItem`：**消してよい間の外は、消さず、無視して、警告を 1 つ**（SD2 の守り 1。auth-js が、失敗したときに自分で消すのを止める）
 * ログインの値のキー以外（PKCE の確かめ用の値など）は、メモリだけに置く（保存しない）
 */
export function createAuthStorageAdapter(session: SessionStorage, log: AccountLogPort): AuthStorageControl {
  const memory = new Map<string, string>();
  let shown = 0;
  const adapter: AuthStorageAdapter = {
    async getItem(key) {
      if (key !== AUTH_STORAGE_KEY) return memory.get(key) ?? null;
      if (shown === 0) return null; // 見せていない間：クライアントが自分で更新を始めない
      const read = await session.read();
      if (read.status === 'session') return read.value;
      if (read.status === 'none') return null;
      throw new Error(`session_unavailable:${read.reason}`);
    },
    async setItem(key, value) {
      if (key !== AUTH_STORAGE_KEY) {
        memory.set(key, value);
        return;
      }
      const written = await session.write(value);
      if (!written.ok) throw new Error(`session_write_failed:${written.cause}`);
    },
    async removeItem(key) {
      if (key !== AUTH_STORAGE_KEY) {
        memory.delete(key);
        return;
      }
      const cleared = await session.clear('auth_client');
      if (!cleared.ok && cleared.reason === 'not_allowed') {
        log.emitWhileFailing('session_unavailable', 'auth_remove_ignored', { reason: 'auth_remove_ignored' });
      }
    },
  };
  return {
    adapter,
    async showSession(fn) {
      shown += 1;
      try {
        return await fn();
      } finally {
        shown -= 1;
      }
    },
  };
}

export function createAuthClient(
  config: SupabaseConfig,
  deps: { storage: AuthStorageAdapter; fetch: FetchLike },
): SupabaseClient {
  assertConfig(config);
  return createClient(config.url, config.anonKey, {
    auth: {
      storage: deps.storage,
      storageKey: AUTH_STORAGE_KEY,
      autoRefreshToken: false,
      persistSession: true,
      detectSessionInUrl: false,
    },
    global: { fetch: deps.fetch as typeof fetch },
  });
}

/** 使えるアクセスの鍵がないまま、頼みを送ろうとした（頼みは送らない。型のある失敗 `no_usable_session`） */
export class NoUsableSessionError extends Error {
  constructor() {
    super('no_usable_session');
    this.name = 'NoUsableSessionError';
  }
}

export function createDataClient(
  config: SupabaseConfig,
  deps: {
    /** SessionGate が渡した、今のアクセスの鍵。鍵がなければ空の文字（supabase-js が、公開の鍵に置きかえるので、下の包みで止める） */
    accessToken: () => Promise<string>;
    fetch: FetchLike;
  },
): SupabaseClient {
  assertConfig(config);
  // 鍵がない（空）・公開の鍵だけのときは、頼みを送らない。supabase-js は、鍵が空だと公開の鍵を `Authorization` に入れるため、ここで止める
  const guarded: FetchLike = async (input, init) => {
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    const bearer = (headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '').trim();
    if (bearer === '' || bearer === config.anonKey) throw new NoUsableSessionError();
    return deps.fetch(input, init);
  };
  return createClient(config.url, config.anonKey, {
    accessToken: deps.accessToken,
    global: { fetch: guarded as typeof fetch },
  });
}
