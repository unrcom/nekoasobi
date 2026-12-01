/**
 * U6 30 秒の打ち切り（TimeoutFetch。LC9。SD10・TS5・NFR5.12）と、更新の頼みの包み（SD2 の守り 2）。
 *
 * - 1 回の頼みごとに、30 秒で打ち切る（`AbortController`。時計・タイマーは渡されたものだけ）。打ち切った頼みは、失敗で終わる（`network`）。
 *   **打ち切ったあとに届いた返事は、捨てる**（あとから状態を変えない）。この包みは、頼みを送り直さない
 * - 認証用クライアントだけ（`guardRefresh: true`）：auth-js は、更新が送り直しの対象の失敗（つながらない・500〜504 など）になると、
 *   自分で同じ更新の値の頼み（`/token?grant_type=refresh_token`）を 200・400・800 ミリ秒…と送り直す
 *   （`GoTrueClient.js:4018-4048`）。そこで、**同じ更新の値につき、最初の頼みが始まってから 30 秒の間は、頼みを 1 つだけ送る**：
 *   - 走っている間に来た同じ値の頼み → 走っている頼みの結果を共有する（同時の更新を 2 つ走らせない）
 *   - 1 つ目が終わったあと、30 秒のうちに来た同じ値の頼み（auth-js の送り直し）→ **送らず**、作った返事（HTTP 499・
 *     `nekoui_refresh_suppressed`）を返す。499 は auth-js の送り直しの対象の外で、本文が JSON なので `AuthApiError` になり、送り直さない
 *   - 30 秒を過ぎた同じ値の頼み・別の値の頼み → 新しい 1 つ目として通す
 *   作った返事のほかは、auth-js に何も隠さず、何も足さない
 * 通信・保存・ログに、返事の本文を持ち出さない。
 */
import type { ClockPort, FetchLike, TimerPort } from './ports';
import { REFRESH_SUPPRESSED_CODE, REFRESH_SUPPRESSED_STATUS, REFRESH_SUPPRESS_WINDOW_MS, REQUEST_TIMEOUT_MS } from './policy';

export type TimeoutFetchOptions = {
  fetch: FetchLike;
  timer: TimerPort;
  clock: ClockPort;
  /** 認証用クライアントだけ true（更新の頼みを、同じ値につき 1 つに絞る） */
  guardRefresh?: boolean;
  timeoutMs?: number;
  suppressWindowMs?: number;
};

function timeoutError(): Error {
  return Object.assign(new Error('request timed out'), { name: 'TimeoutError' });
}

function urlOf(input: string | URL | Request): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.toString();
  return input.url;
}

/** 更新の頼み（`/token?grant_type=refresh_token`）の、更新の値を取り出す。更新の頼みでなければ undefined */
function refreshTokenOf(input: string | URL | Request, init?: RequestInit): string | undefined {
  const url = urlOf(input);
  if (!url.includes('/token') || !url.includes('grant_type=refresh_token')) return undefined;
  try {
    const body = JSON.parse(String(init?.body)) as { refresh_token?: unknown };
    return typeof body.refresh_token === 'string' ? body.refresh_token : undefined;
  } catch {
    return undefined;
  }
}

function suppressedResponse(): Response {
  return new Response(JSON.stringify({ error_code: REFRESH_SUPPRESSED_CODE, msg: 'refresh request suppressed by the app' }), {
    status: REFRESH_SUPPRESSED_STATUS,
    headers: { 'Content-Type': 'application/json' },
  });
}

export function createTimeoutFetch(options: TimeoutFetchOptions): FetchLike {
  const { timer, clock } = options;
  const timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  const windowMs = options.suppressWindowMs ?? REFRESH_SUPPRESS_WINDOW_MS;
  /** 更新の値 → 最初の頼み（始めた時刻と、走っている間の結果） */
  const refreshes = new Map<string, { startedAt: number; base?: Promise<Response> }>();

  /** 1 回の頼みを、30 秒で打ち切って送る */
  const send: FetchLike = (input, init) =>
    new Promise<Response>((resolve, reject) => {
      const controller = new AbortController();
      let settled = false;
      const cancelTimer = timer.after(timeoutMs, () => {
        if (settled) return;
        settled = true;
        controller.abort();
        reject(timeoutError()); // 打ち切り：失敗で終わる。あとから届く返事は、捨てる
      });
      const outer = init?.signal;
      if (outer) {
        if (outer.aborted) controller.abort();
        else outer.addEventListener('abort', () => controller.abort(), { once: true });
      }
      let started: Promise<Response>;
      try {
        started = options.fetch(input, { ...init, signal: controller.signal });
      } catch (e) {
        cancelTimer();
        settled = true;
        reject(e);
        return;
      }
      started.then(
        (response) => {
          if (settled) return; // 打ち切ったあとの返事は、捨てる
          settled = true;
          cancelTimer();
          resolve(response);
        },
        (error) => {
          if (settled) return;
          settled = true;
          cancelTimer();
          reject(error);
        },
      );
    });

  if (!options.guardRefresh) return send;

  return (input, init) => {
    const token = refreshTokenOf(input, init);
    if (token === undefined) return send(input, init);
    const now = clock.now();
    for (const [key, entry] of refreshes) if (now - entry.startedAt >= windowMs && !entry.base) refreshes.delete(key);
    const existing = refreshes.get(token);
    if (existing && now - existing.startedAt < windowMs) {
      // 走っている間：結果を共有する。終わったあとの 30 秒の間：送らず、作った返事を返す
      if (existing.base) return existing.base.then((r) => r.clone());
      return Promise.resolve(suppressedResponse());
    }
    const entry: { startedAt: number; base?: Promise<Response> } = { startedAt: now };
    const base = send(input, init);
    entry.base = base;
    refreshes.set(token, entry);
    const finish = () => {
      entry.base = undefined;
    };
    base.then(finish, finish);
    // 本文は 1 度しか読めないので、元の返事は読まずに置き、呼び手ごとに複製を渡す
    return base.then((r) => r.clone());
  };
}
