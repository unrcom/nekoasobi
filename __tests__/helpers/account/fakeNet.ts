/**
 * U6 のテストの助け：通信の偽物（`fetch` の偽物）と、セッションの JSON の作り方（LC10）。
 * 本物のサーバーには届かない：接続先は、予約された名前（`.invalid`。名前が引けない）だけ。呼んだ頼みを順に記録する。
 */
import type { FetchLike } from '../../../src/account/ports';

export const FAKE_ORIGIN = 'https://u6-test.invalid';
export const FAKE_CONFIG = { url: FAKE_ORIGIN, anonKey: 'test-anon-key-not-real' };

export type RecordedRequest = {
  url: string;
  method: string;
  body: string | undefined;
  headers: Record<string, string>;
};

/** 偽の返事の作り方：Response を返す・投げる（つながらない）・返さない（`hang`。打ち切られるまで） */
export type FakeHandler = (request: RecordedRequest, count: number) => Response | Error | 'hang' | Promise<Response | Error | 'hang'>;

export type FakeNet = {
  fetch: FetchLike;
  requests: RecordedRequest[];
  /** 接続先のパスごとの数（`/auth/v1/token` など。クエリは含めない） */
  count(pathPart: string): number;
  setHandler(handler: FakeHandler): void;
};

function headersOf(init?: RequestInit): Record<string, string> {
  const out: Record<string, string> = {};
  const h = init?.headers;
  if (!h) return out;
  if (h instanceof Headers) h.forEach((v, k) => (out[k.toLowerCase()] = v));
  else if (Array.isArray(h)) for (const [k, v] of h) out[k.toLowerCase()] = v;
  else for (const [k, v] of Object.entries(h)) out[k.toLowerCase()] = String(v);
  return out;
}

export function createFakeNet(initial: FakeHandler): FakeNet {
  let handler = initial;
  const requests: RecordedRequest[] = [];
  const net: FakeNet = {
    requests,
    count: (pathPart) => requests.filter((r) => r.url.includes(pathPart)).length,
    setHandler: (next) => {
      handler = next;
    },
    fetch: async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      const request: RecordedRequest = {
        url,
        method: init?.method ?? 'GET',
        body: typeof init?.body === 'string' ? init.body : undefined,
        headers: headersOf(init),
      };
      requests.push(request);
      const outcome = await handler(request, requests.length);
      if (outcome === 'hang') {
        return new Promise<Response>((_, reject) => {
          const abort = () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
          if (init?.signal?.aborted) abort(); // 本物の fetch と同じに、すでに止まっていれば、すぐ失敗する
          else init?.signal?.addEventListener('abort', abort, { once: true });
        });
      }
      if (outcome instanceof Error) throw outcome;
      return outcome;
    },
  };
  return net;
}

export const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });

/** 保存のセッションの JSON（auth-js の形）。`expiresInSec` は、今から期限まで */
export function sessionJson(nowMs: number, expiresInSec: number, options: { userId?: string; refresh?: string } = {}): string {
  return JSON.stringify({
    access_token: 'ACCESS-OLD-aaaa',
    refresh_token: options.refresh ?? 'REFRESH-OLD-bbbb',
    token_type: 'bearer',
    expires_in: expiresInSec,
    expires_at: Math.floor(nowMs / 1000) + expiresInSec,
    user: { id: options.userId ?? 'user-1', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
  });
}

/** 更新に成功したときの、サーバーの返事 */
export const refreshedReply = (userId = 'user-1'): Response =>
  json(200, {
    access_token: 'ACCESS-NEW-cccc',
    refresh_token: 'REFRESH-NEW-dddd',
    token_type: 'bearer',
    expires_in: 3600,
    user: { id: userId, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
  });
