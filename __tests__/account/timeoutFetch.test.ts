/**
 * U6 30 秒の打ち切りと、更新の頼みの包み（`src/account/timeoutFetch.ts`。SD10・SD2 の守り 2）：UT-36・UT-09 の包みの分。
 * 通信は偽物の `fetch` だけ（接続先は `.invalid`）。時計は Jest の偽の時計。
 */
import { FAKE_ORIGIN, createFakeNet, json } from '../helpers/account/fakeNet';
import { createTimeoutFetch } from '../../src/account/timeoutFetch';
import type { ClockPort, TimerPort } from '../../src/account/ports';

const clock: ClockPort = { now: () => Date.now() };
const timer: TimerPort = {
  after: (ms, fn) => {
    const id = setTimeout(fn, ms);
    return () => clearTimeout(id);
  },
};

const TOKEN_URL = `${FAKE_ORIGIN}/auth/v1/token?grant_type=refresh_token`;
const refreshInit = (token: string): RequestInit => ({ method: 'POST', body: JSON.stringify({ refresh_token: token }) });

beforeEach(() => {
  jest.useFakeTimers({ now: 1_700_000_000_000 });
});
afterEach(() => {
  jest.useRealTimers();
});

describe('U6 UT-36 30 秒の打ち切り', () => {
  it('U6-UT-36: 29 秒で返る返事は、そのまま返る。30 秒で返らなければ打ち切り、`AbortSignal` が止まる。包みは送り直さない（頼みは 1 回）', async () => {
    const net = createFakeNet(async () => {
      await new Promise((resolve) => setTimeout(resolve, 29_000));
      return json(200, { ok: true });
    });
    const wrapped = createTimeoutFetch({ fetch: net.fetch, timer, clock });
    const quick = wrapped(`${FAKE_ORIGIN}/rest/v1/x`);
    await jest.advanceTimersByTimeAsync(29_000);
    expect((await quick).status).toBe(200);

    const hanging = createFakeNet(() => 'hang');
    const w2 = createTimeoutFetch({ fetch: hanging.fetch, timer, clock });
    const slow = w2(`${FAKE_ORIGIN}/rest/v1/y`);
    const caught = slow.then(
      () => 'resolved',
      (e: Error) => e.name,
    );
    await jest.advanceTimersByTimeAsync(29_999);
    await jest.advanceTimersByTimeAsync(2);
    expect(await caught).toBe('TimeoutError');
    expect(hanging.requests).toHaveLength(1);
  });

  it('U6-UT-36: 打ち切ったあとに届く返事は、捨てる（あとから結果を変えない）', async () => {
    let release!: (r: Response) => void;
    const net = createFakeNet(
      () =>
        new Promise<Response>((resolve) => {
          release = resolve;
        }),
    );
    const wrapped = createTimeoutFetch({ fetch: net.fetch, timer, clock });
    const outcome = wrapped(`${FAKE_ORIGIN}/rest/v1/z`).then(
      () => 'resolved',
      (e: Error) => e.name,
    );
    await jest.advanceTimersByTimeAsync(31_000);
    expect(await outcome).toBe('TimeoutError');
    release(json(200, { late: true })); // 届いても、もう何も起きない
    await jest.advanceTimersByTimeAsync(1_000);
    expect(net.requests).toHaveLength(1);
  });

  it('U6-UT-36: 呼び手の `AbortSignal` が止まると、頼みも止まる', async () => {
    const net = createFakeNet(() => 'hang');
    const wrapped = createTimeoutFetch({ fetch: net.fetch, timer, clock });
    const controller = new AbortController();
    const outcome = wrapped(`${FAKE_ORIGIN}/rest/v1/q`, { signal: controller.signal }).then(
      () => 'resolved',
      (e: Error) => e.name,
    );
    controller.abort();
    expect(await outcome).toBe('AbortError');
  });

  it('U6-UT-36: 更新の包みがない（データ用）クライアントでは、同じ更新の値の頼みも、そのまま 2 回送る（守りは、認証用だけ）', async () => {
    const net = createFakeNet(() => json(200, {}));
    const wrapped = createTimeoutFetch({ fetch: net.fetch, timer, clock }); // guardRefresh なし
    await wrapped(TOKEN_URL, refreshInit('R1'));
    await wrapped(TOKEN_URL, refreshInit('R1'));
    expect(net.count('/token')).toBe(2);
  });
});

describe('U6 SD2 守り 2：同じ更新の値の `/token` を、30 秒の間は 1 つだけ', () => {
  const make = (handler: Parameters<typeof createFakeNet>[0]) => {
    const net = createFakeNet(handler);
    return { net, wrapped: createTimeoutFetch({ fetch: net.fetch, timer, clock, guardRefresh: true }) };
  };

  it('U6-UT-09: 走っている間に来た同じ値の頼みは、結果を共有する（1 つだけ送る）。どちらも、本文を読める', async () => {
    const { net, wrapped } = make(async () => {
      await new Promise((resolve) => setTimeout(resolve, 2_000));
      return json(200, { access_token: 'A' });
    });
    const a = wrapped(TOKEN_URL, refreshInit('R1'));
    const b = wrapped(TOKEN_URL, refreshInit('R1'));
    await jest.advanceTimersByTimeAsync(3_000);
    const [ra, rb] = await Promise.all([a, b]);
    expect(net.count('/token')).toBe(1);
    expect(await ra.json()).toEqual({ access_token: 'A' });
    expect(await rb.json()).toEqual({ access_token: 'A' }); // 本文は、呼び手ごとの複製（1 度しか読めない問題が起きない）
  });

  it('U6-UT-09: 1 つ目が終わったあと、30 秒のうちに来た同じ値の頼み（auth-js の送り直し）は、送らず、作った返事（499・nekoui_refresh_suppressed・見出しなし）を返す', async () => {
    const { net, wrapped } = make(() => json(503, { error_code: 'unexpected_failure' }));
    expect((await wrapped(TOKEN_URL, refreshInit('R1'))).status).toBe(503);
    await jest.advanceTimersByTimeAsync(200);
    const second = await wrapped(TOKEN_URL, refreshInit('R1'));
    expect(second.status).toBe(499);
    expect(await second.json()).toMatchObject({ error_code: 'nekoui_refresh_suppressed' });
    expect(second.headers.get('x-supabase-api-version')).toBeNull();
    expect(net.count('/token')).toBe(1);
    await jest.advanceTimersByTimeAsync(15_000);
    expect((await wrapped(TOKEN_URL, refreshInit('R1'))).status).toBe(499); // 30 秒のうちは、何回でも
    expect(net.count('/token')).toBe(1);
  });

  it('U6-UT-09: つながらない（投げる）形でも、同じに、2 つ目以降は送らない', async () => {
    const { net, wrapped } = make(() => new Error('Network request failed'));
    await expect(wrapped(TOKEN_URL, refreshInit('R1'))).rejects.toThrow('Network request failed');
    expect((await wrapped(TOKEN_URL, refreshInit('R1'))).status).toBe(499);
    expect(net.count('/token')).toBe(1);
  });

  it('U6-UT-09: 30 秒を過ぎた同じ値の頼みと、別の更新の値の頼みは、新しい 1 つ目として通す', async () => {
    const { net, wrapped } = make(() => json(503, {}));
    await wrapped(TOKEN_URL, refreshInit('R1'));
    await wrapped(TOKEN_URL, refreshInit('R2')); // 別の値
    expect(net.count('/token')).toBe(2);
    await jest.advanceTimersByTimeAsync(30_000);
    expect((await wrapped(TOKEN_URL, refreshInit('R1'))).status).toBe(503); // 30 秒を過ぎた
    expect(net.count('/token')).toBe(3);
  });

  it('U6-UT-09: 更新の頼みでないもの（匿名のサインイン・ID のしるしのサインイン・ほかの `/token`）は、守りの外。そのまま送る', async () => {
    const { net, wrapped } = make(() => json(200, {}));
    await wrapped(`${FAKE_ORIGIN}/auth/v1/signup`, { method: 'POST', body: '{}' });
    await wrapped(`${FAKE_ORIGIN}/auth/v1/token?grant_type=id_token`, { method: 'POST', body: JSON.stringify({ id_token: 'x' }) });
    await wrapped(`${FAKE_ORIGIN}/auth/v1/token?grant_type=id_token`, { method: 'POST', body: JSON.stringify({ id_token: 'x' }) });
    await wrapped(TOKEN_URL, { method: 'POST', body: 'not json' }); // 更新の値が読めない：守れないので、そのまま送る
    expect(net.requests).toHaveLength(4);
  });

  it('U6-UT-09: 1 つ目が 30 秒で打ち切られたあとは、窓（最初の頼みから 30 秒）がもう終わっているので、同じ値の頼みは、新しい 1 つ目として通る（auth-js 自身も、30 秒を過ぎると送り直さない）', async () => {
    const { net, wrapped } = make(() => 'hang');
    const first = wrapped(TOKEN_URL, refreshInit('R1')).then(
      () => 'resolved',
      (e: Error) => e.name,
    );
    await jest.advanceTimersByTimeAsync(30_001);
    expect(await first).toBe('TimeoutError');
    const second = wrapped(TOKEN_URL, refreshInit('R1')).then(
      () => 'resolved',
      (e: Error) => e.name,
    );
    await jest.advanceTimersByTimeAsync(30_001);
    expect(await second).toBe('TimeoutError');
    expect(net.count('/token')).toBe(2);
  });
});
