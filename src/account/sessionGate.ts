/**
 * U6 セッションの更新の窓口（SessionGate。LC5。SD2・NFR3.6・NFR5.7・NFR5.12）。ログインの値を新しくする道は、1 本。
 *
 * `ensureFresh(minRemainingMs)`：アクセスの鍵の残りが `minRemainingMs`（初めは 120 秒）より長ければ、通信せずに今の鍵を返す。短ければ、
 * 走っている更新があれば、その結果を待ち、なければ 1 つ始める（**1 度に 1 つ**。待っている呼び手全員に、同じ結果を返す）。結果が出たら
 * 走っている印を消す（**失敗の結果は覚えない**。次の呼び手が、また試せる）。結果は 5 つ：
 *   `fresh`（使える鍵がある）・`no_session`（セッションがない）・`gone`（決まった「アカウントがない」）・
 *   `ambiguous`（アカウントがないのか、ログインの情報が使えないのか分からない）・`transient`（一時のまちがい）
 * 更新は、認証用クライアントの `refreshSession({ refresh_token })` だけで行う（`getSession` などの、残りが 90 秒より短いと自分で更新を始める
 * 呼び出しは、使わない）。保存のセッションは、クライアントを通さず、ログインの値の置き場（SD1）から直接読む。
 * 状態を変えない（状態を書くのは AccountService だけ。BR1.1）。時計は渡されたものだけを使う。
 */
import type { AccountLogPort } from './logPort';
import { mapAuth } from './replyMapper';
import type { ClockPort } from './ports';
import { REFRESH_MARGIN_MS, REFRESH_SUPPRESSED_CODE } from './policy';
import type { SessionStorage } from './sessionStorage';

export type EnsureResult =
  | { type: 'fresh'; accessToken: string; userId: string; expiresAt: number }
  | { type: 'no_session' }
  | { type: 'gone' }
  | { type: 'ambiguous' }
  | { type: 'transient' };

/** `refreshSession` の形（本物の認証用クライアントの `auth` か、テストの偽物） */
export type AuthRefresher = {
  refreshSession(current: {
    refresh_token: string;
  }): Promise<{
    data: { session: { access_token: string; expires_at?: number; user?: { id?: string } } | null };
    error: { name?: string; status?: number; code?: string } | null;
  }>;
};

export type SessionGate = {
  ensureFresh(minRemainingMs?: number): Promise<EnsureResult>;
  /**
   * 認証用クライアントのセッションを使う呼び出し（つなぐ・つながりを読む・サインインのあとの読み）を、**`fresh` のときだけ**行う（SD2 の守り 4）。
   * `ensureFresh` が `fresh` なら、セッションを見せる間の中で `fn` を呼び、`{ type: 'used', value }` を返す。
   * `fresh` でなければ、`fn` を呼ばず、その結果（`no_session`・`gone`・`ambiguous`・`transient`）を返す（呼び手は、操作を `network` で返す）
   */
  runWithFresh<T>(fn: () => Promise<T>, minRemainingMs?: number): Promise<{ type: 'used'; value: T } | Exclude<EnsureResult, { type: 'fresh' }>>;
  /**
   * データ用クライアントの `accessToken` の関数に渡す：直近の `fresh` の鍵。なければ空の文字。
   * 空のときは、データ用クライアントの包み（`createDataClient`）が、頼みを送らずに `NoUsableSessionError` で止める（公開の鍵だけで頼みを送らない）
   */
  accessToken(): Promise<string>;
};

type Stored = { access_token: string; refresh_token: string; expires_at: number; user?: { id?: string } };

function parseStored(text: string): Stored | undefined {
  try {
    const raw = JSON.parse(text) as Partial<Stored> | null;
    if (
      raw &&
      typeof raw.access_token === 'string' &&
      typeof raw.refresh_token === 'string' &&
      typeof raw.expires_at === 'number'
    ) {
      return raw as Stored;
    }
  } catch {
    // 読めない
  }
  return undefined;
}

export function createSessionGate(options: {
  sessionStorage: SessionStorage;
  auth: AuthRefresher;
  /** セッションを見せる間を開ける（`createAuthStorageAdapter` の `showSession`）。更新の頼みのあいだも、これで見せる */
  showSession: <T>(fn: () => Promise<T>) => Promise<T>;
  clock: ClockPort;
  log: AccountLogPort;
}): SessionGate {
  const { sessionStorage, auth, showSession, clock, log } = options;
  let running: Promise<EnsureResult> | undefined;
  let lastToken: string | undefined;
  let lastExpiresAt = 0;

  const fresh = (stored: { access_token: string; expires_at: number; user?: { id?: string } }): EnsureResult => {
    lastToken = stored.access_token;
    lastExpiresAt = stored.expires_at;
    return { type: 'fresh', accessToken: stored.access_token, userId: stored.user?.id ?? '', expiresAt: stored.expires_at };
  };

  const refresh = async (minRemainingMs: number): Promise<EnsureResult> => {
    const read = await sessionStorage.read();
    if (read.status === 'unavailable') return { type: 'transient' };
    if (read.status === 'none') return { type: 'no_session' };
    const stored = parseStored(read.value);
    if (!stored) return { type: 'no_session' };
    if (stored.expires_at * 1000 - clock.now() > minRemainingMs) return fresh(stored); // 期限が長い：通信しない

    let reply: Awaited<ReturnType<AuthRefresher['refreshSession']>>;
    try {
      // 更新の頼みのあいだは、保存のセッションを**見せない**：`refreshSession` は、中で先に `getSession` と同じ読み（`__loadSession`）をし、
      // 残りが 90 秒より短いセッションが見えると、そこで 1 回更新してから、渡した更新の値でもう 1 回更新してしまう（2 回目は、
      // 包みが止める）。見せなければ、渡した更新の値の 1 回だけになる（本物の supabase-js で確かめた。UT-09）。
      // 新しいセッションの保存（`setItem`）は、見せていなくても、通る
      reply = await auth.refreshSession({ refresh_token: stored.refresh_token });
    } catch (e) {
      log.emitWhileFailing('refresh_transient', 'threw', { cause: e instanceof Error ? e.name : typeof e });
      return { type: 'transient' };
    }
    if (!reply.error && reply.data.session) {
      log.clearFailing('refresh_transient');
      const session = reply.data.session;
      return fresh({
        access_token: session.access_token,
        expires_at: session.expires_at ?? 0,
        user: session.user,
      });
    }
    const error = reply.error ?? { name: 'AuthSessionMissingError' };
    // 包みが作った返事（499。更新の送り直しを止めた）は、一時のまちがい。セッションは消さない
    if (error.code === REFRESH_SUPPRESSED_CODE) {
      log.emitWhileFailing('refresh_transient', 'suppressed', { reason: 'suppressed' });
      return { type: 'transient' };
    }
    if (error.name === 'AuthSessionMissingError') return { type: 'no_session' };
    const mapped = mapAuth('refresh', { type: 'error', status: error.status, code: error.code });
    if (mapped.warn) log.emitOnce('unexpected_reply', `auth:${mapped.warn.status ?? ''}`, { kind: 'auth', status: mapped.warn.status });
    if (mapped.type === 'gone') return { type: 'gone' };
    if (mapped.type === 'ambiguous') return { type: 'ambiguous' };
    log.emitWhileFailing('refresh_transient', 'transient', { status: error.status });
    return { type: 'transient' }; // 一時のまちがい・ほかの種類は、何も変えない側に倒す
  };

  const self: SessionGate = {
    ensureFresh(minRemainingMs = REFRESH_MARGIN_MS) {
      running ??= refresh(minRemainingMs).finally(() => {
        running = undefined; // 失敗の結果は覚えない
      });
      return running;
    },
    async runWithFresh(fn, minRemainingMs) {
      const ensured = await self.ensureFresh(minRemainingMs);
      if (ensured.type !== 'fresh') return ensured;
      return { type: 'used', value: await showSession(fn) };
    },
    async accessToken() {
      // 期限が切れた鍵は渡さない（使える鍵がないときは、空の文字）
      return lastToken !== undefined && clock.now() < lastExpiresAt * 1000 ? lastToken : '';
    },
  };
  return self;
}
