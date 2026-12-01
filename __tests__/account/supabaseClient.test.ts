/**
 * U6 更新の窓口（SessionGate・TimeoutFetch・クライアント 2 つ）：UT-09・UT-10・UT-36 の通信の分。**本物の `@supabase/supabase-js`**（NFR10.6）。
 * 通信は偽物の `fetch` だけ。**本物のサーバーには届かない**（接続先は `.invalid`。名前が引けない）。**`.env`・環境変数の値は読まない**
 * （接続先は引数で渡す。環境変数に、使ってはいけない値を置いて、どの頼みにも出ないことを確かめる）。
 * 時計は、Jest の偽の時計（`Date`・`setTimeout` を進められる）。auth-js の送り直しの待ちも、これで進める。
 */
import { createIosLikeStorage } from '../helpers/iosLikeStorage';
import { createFakeKeyStore, createNodeCipher } from '../helpers/account/fakes';
import { FAKE_CONFIG, FAKE_ORIGIN, createFakeNet, json, refreshedReply, sessionJson } from '../helpers/account/fakeNet';
import type { FakeNet } from '../helpers/account/fakeNet';
import { createPaddedStore } from '../../src/settings/paddedStore';
import { createAccountLogPort } from '../../src/account/logPort';
import { createAuthClient, createAuthStorageAdapter, createDataClient, ClientConfigError } from '../../src/account/clients';
import { createSessionGate } from '../../src/account/sessionGate';
import { createSessionStorage } from '../../src/account/sessionStorage';
import { createTimeoutFetch } from '../../src/account/timeoutFetch';
import { REFRESH_MARGIN_MS, SESSION_KEY } from '../../src/account/policy';
import type { ClockPort, TimerPort } from '../../src/account/ports';

const NOW = 1_700_000_000_000;
const FORBIDDEN_ENV_URL = 'https://env-value-must-not-be-used.invalid';

const clock: ClockPort = { now: () => Date.now() };
const timer: TimerPort = {
  after: (ms, fn) => {
    const id = setTimeout(fn, ms);
    return () => clearTimeout(id);
  },
};

let realFetchCalls = 0;
const savedFetch = globalThis.fetch;
const savedEnv = { url: process.env.EXPO_PUBLIC_SUPABASE_URL, key: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY };

beforeEach(() => {
  jest.useFakeTimers({ now: NOW });
  realFetchCalls = 0;
  // 本物の fetch が 1 度でも呼ばれたら、数える（呼ばれてはいけない）。環境変数には、使ってはいけない値を置く
  globalThis.fetch = (() => {
    realFetchCalls += 1;
    throw new Error('REAL FETCH MUST NOT BE CALLED');
  }) as typeof fetch;
  process.env.EXPO_PUBLIC_SUPABASE_URL = FORBIDDEN_ENV_URL;
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = 'env-anon-key-must-not-be-used';
});

afterEach(() => {
  jest.useRealTimers();
  globalThis.fetch = savedFetch;
  if (savedEnv.url === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_URL;
  else process.env.EXPO_PUBLIC_SUPABASE_URL = savedEnv.url;
  if (savedEnv.key === undefined) delete process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  else process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY = savedEnv.key;
});

async function build(options: {
  guard: boolean;
  expiresInSec: number;
  handler: Parameters<typeof createFakeNet>[0];
  /** true：クライアントを作る間、保存のセッションを見せておく（見せる間の守りがない形。UT-09 の「守りの前」の測り用） */
  visibleAtCreation?: boolean;
}) {
  const lines: string[] = [];
  const log = createAccountLogPort((l) => lines.push(l), clock.now);
  const storage = createIosLikeStorage();
  const padded = createPaddedStore(storage, { log });
  const keyStore = createFakeKeyStore();
  const cipher = createNodeCipher();
  const session = createSessionStorage({ padded, keyStore, cipher, log });
  await session.write(sessionJson(NOW, options.expiresInSec));
  const net: FakeNet = createFakeNet(options.handler);
  const authFetch = options.guard ? createTimeoutFetch({ fetch: net.fetch, timer, clock, guardRefresh: true }) : net.fetch;
  const control = createAuthStorageAdapter(session, log);
  let closeVisible: (() => void) | undefined;
  if (options.visibleAtCreation) {
    void control.showSession(() => new Promise<void>((resolve) => (closeVisible = resolve)));
  }
  const authClient = createAuthClient(FAKE_CONFIG, { storage: control.adapter, fetch: authFetch });
  const gate = createSessionGate({ sessionStorage: session, auth: authClient.auth, showSession: control.showSession, clock, log });
  const dataClient = createDataClient(FAKE_CONFIG, {
    accessToken: gate.accessToken,
    fetch: createTimeoutFetch({ fetch: net.fetch, timer, clock }),
  });
  return { lines, storage, session, net, authClient, gate, dataClient, log, control, hideAgain: () => closeVisible?.() };
}

/** auth-js の送り直しの待ち（200・400・800 ミリ秒…。30 秒まで）を、偽の時計で全部進める */
async function drain(ms = 40_000) {
  await jest.advanceTimersByTimeAsync(ms);
}

const down = () => new Error('Network request failed');
const unavailable = () => json(503, { error_code: 'unexpected_failure', msg: 'service unavailable' });

describe('U6 UT-09 守りを入れる前の今の動き（記録）', () => {
  it('U6-UT-09: 【守りの前】包みなしの本物の supabase-js は、更新が 503 のとき、同じ更新の値の `/token` を何回も送り直す（30 秒の間）', async () => {
    const parts = await build({ guard: false, expiresInSec: 60, handler: () => unavailable() });
    const pending = parts.authClient.auth.refreshSession({ refresh_token: 'REFRESH-OLD-bbbb' });
    await drain();
    const result = await pending;
    const tokenRequests = parts.net.count('/auth/v1/token');
    console.log(`[UT-09 守りの前の動き] 503 のとき、/token が ${tokenRequests} 回届いた（refreshSession）`);
    expect(tokenRequests).toBeGreaterThanOrEqual(3); // 送り直しが起きている（守りが要る理由）
    expect(result.error).not.toBeNull();
    expect(realFetchCalls).toBe(0);
  });

  it('U6-UT-09: 【守りの前】つながらない（投げる）形でも、同じに、何回も送り直す', async () => {
    const parts = await build({ guard: false, expiresInSec: 60, handler: () => down() });
    const pending = parts.authClient.auth.refreshSession({ refresh_token: 'REFRESH-OLD-bbbb' });
    await drain();
    await pending;
    const tokenRequests = parts.net.count('/auth/v1/token');
    console.log(`[UT-09 守りの前の動き] つながらないとき、/token が ${tokenRequests} 回届いた（refreshSession）`);
    expect(tokenRequests).toBeGreaterThanOrEqual(3);
  });

  it('U6-UT-09: 【守りの前】期限が 90 秒より短いセッションが見えていると、`getSession` は、`autoRefreshToken: false` でも、自分で `/token` を送る（`ensureFresh` なしの呼び出しが落ちる理由）', async () => {
    const parts = await build({ guard: false, expiresInSec: 60, handler: () => refreshedReply() });
    await parts.control.showSession(() => parts.authClient.auth.getSession());
    await drain(1_000);
    console.log(`[UT-09 守りの前の動き] 残り 60 秒のセッションが見えていて getSession すると、/token が ${parts.net.count('/auth/v1/token')} 回届いた`);
    expect(parts.net.count('/auth/v1/token')).toBe(1);
  });

  it('U6-UT-09: 【守りの前】クライアントを作っただけで（`getSession` を呼ばなくても）、残りが 90 秒より短いセッションが見えていると、`/token` が 1 回届く（supabase-js が、作った直後に `onAuthStateChange` を登録し、`getSession` が走るため）', async () => {
    const parts = await build({ guard: false, expiresInSec: 60, handler: () => refreshedReply(), visibleAtCreation: true });
    await drain(1_000);
    parts.hideAgain();
    console.log(`[UT-09 守りの前の動き] クライアントを作っただけで、/token が ${parts.net.count('/auth/v1/token')} 回届いた`);
    expect(parts.net.count('/auth/v1/token')).toBe(1);
  });

  it('U6-UT-09: 【見せる間の守り】保存のセッションを見せていなければ、同じ形でも、クライアントを作っただけでは、`/token` は 1 つも届かない。`getSession` も更新しない（null）', async () => {
    const parts = await build({ guard: true, expiresInSec: 60, handler: () => refreshedReply() });
    await drain(1_000);
    expect(tokenCount(parts.net)).toBe(0);
    const out = await parts.authClient.auth.getSession(); // 見せていない間：セッションなし
    expect(out.data.session).toBeNull();
    await drain(1_000);
    expect(tokenCount(parts.net)).toBe(0);
    expect(realFetchCalls).toBe(0);
  });
});

/** どの頼みも、偽の接続先だけに行き、本物の fetch・環境変数の値は使われていない */
function expectIsolated(net: FakeNet) {
  expect(realFetchCalls).toBe(0);
  for (const request of net.requests) {
    expect(request.url.startsWith(FAKE_ORIGIN)).toBe(true);
    expect(request.url).not.toContain('env-value-must-not');
    expect(JSON.stringify(request.headers)).not.toContain('env-anon-key-must-not-be-used');
  }
}

const tokenCount = (net: FakeNet) => net.count('/auth/v1/token');

describe('U6 UT-09 守りを入れたあと：(a) データ用クライアントは、更新の頼みを送らない', () => {
  it('U6-UT-09: (a) 記録の表・rpc・functions を呼んでも、`/auth/v1/token` に頼みが届かない。鍵は、SessionGate が渡したもの', async () => {
    const parts = await build({
      guard: true,
      expiresInSec: 60, // 残りが 90 秒より短い（auth-js が自分で更新を始める幅）。それでもデータ用は更新しない
      handler: (req) => (req.url.includes('/rest/v1/') ? json(200, []) : json(200, { ok: true, data: {} })),
    });
    // 鍵を SessionGate に渡す：残りが 60 秒なので、ensureFresh(1 秒) は通信せずに今の鍵を返す
    expect((await parts.gate.ensureFresh(1_000)).type).toBe('fresh');
    await parts.dataClient.rpc('report_activity');
    await parts.dataClient.from('play_records').select('*');
    await parts.dataClient.functions.invoke('anything', { body: {} });
    await drain(1_000);
    expect(tokenCount(parts.net)).toBe(0);
    expect(parts.net.count('/rest/v1/rpc/report_activity')).toBe(1);
    const sent = parts.net.requests.find((r) => r.url.includes('/rpc/report_activity'));
    expect(sent?.headers.authorization).toBe('Bearer ACCESS-OLD-aaaa');
    expect(sent?.headers.authorization).not.toContain(FAKE_CONFIG.anonKey);
    expectIsolated(parts.net);
  });

  it('U6-UT-09: (a) 使える鍵がないときは、頼みを送らない（公開の鍵だけで頼みを送らない）。型のある失敗になる', async () => {
    const parts = await build({ guard: true, expiresInSec: 3600, handler: () => json(200, {}) });
    // SessionGate が、まだ鍵を渡していない
    const rpc = await parts.dataClient.rpc('report_activity');
    expect(parts.net.requests).toHaveLength(0);
    expect(rpc.error).not.toBeNull();
    expect(JSON.stringify(rpc.error)).toContain('no_usable_session');
    await expect(parts.dataClient.functions.invoke('f', { body: {} })).resolves.toHaveProperty('error');
    expect(parts.net.requests).toHaveLength(0);
  });

  it('U6-UT-09: (a) データ用クライアントは、Auth の機能を持たない（使うと supabase-js が投げる）。認証用は `autoRefreshToken: false`', async () => {
    const parts = await build({ guard: true, expiresInSec: 3600, handler: () => json(200, {}) });
    expect(() => (parts.dataClient as unknown as { auth: { getSession(): unknown } }).auth.getSession()).toThrow();
    expect((parts.authClient.auth as unknown as { autoRefreshToken: boolean }).autoRefreshToken).toBe(false);
  });

  it('U6-UT-09: (a) 期限が切れた鍵は、SessionGate が渡さない（空）。頼みは送られない', async () => {
    const parts = await build({ guard: true, expiresInSec: 200, handler: () => json(200, []) });
    expect((await parts.gate.ensureFresh(1_000)).type).toBe('fresh');
    await jest.advanceTimersByTimeAsync(201_000);
    expect(await parts.gate.accessToken()).toBe('');
    const out = await parts.dataClient.rpc('x');
    expect(out.error).not.toBeNull();
    expect(parts.net.requests).toHaveLength(0);
  });
});

describe('U6 UT-09 守りを入れたあと：(b) 更新が失敗しても、置き場所のセッションが消えない・公開の鍵だけにならない', () => {
  it.each([
    ['503（残りが短いが、切れていない）', 60, () => unavailable()],
    ['つながらない（残りが短いが、切れていない）', 60, () => down()],
    ['503（期限が、もう切れている）', -10, () => unavailable()],
    ['つながらない（期限が、もう切れている）', -10, () => down()],
  ] as const)('U6-UT-09: (b) %s：セッションが残り、transient を返す', async (_name, expiresInSec, handler) => {
    const parts = await build({ guard: true, expiresInSec, handler });
    const pending = parts.gate.ensureFresh();
    await drain();
    expect(await pending).toEqual({ type: 'transient' });
    const stored = await parts.session.read();
    expect(stored.status).toBe('session'); // 暗号の値が残っている
    if (stored.status === 'session') expect(stored.value).toContain('REFRESH-OLD-bbbb');
    expect(await parts.gate.accessToken()).toBe(''); // 使える鍵はない（古い鍵を渡さない）
    expect(parts.net.requests.every((r) => !r.headers.authorization?.includes(FAKE_CONFIG.anonKey) || r.url.includes('/auth/v1/'))).toBe(true);
    expectIsolated(parts.net);
  });

  it('U6-UT-09: (b) 期限が切れたセッションで auth-js が自分で消そうとしても、消してよい間の外なので、無視される（警告 1 つ）。状態を変える知らせも受けない', async () => {
    const parts = await build({ guard: true, expiresInSec: -10, handler: () => json(400, { error_code: 'refresh_token_not_found', msg: 'x' }) });
    const pending = parts.gate.ensureFresh();
    await drain();
    expect(await pending).toEqual({ type: 'ambiguous' });
    expect((await parts.session.read()).status).toBe('session'); // auth-js の `_removeSession` の消しは、無視された
    expect(parts.lines.filter((l) => l.includes('auth_remove_ignored'))).toHaveLength(1);
    expect(parts.lines.join('\n')).not.toContain('REFRESH-OLD-bbbb');
  });
});

describe('U6 UT-09 守りを入れたあと：(c) 更新の頼みが、偽の fetch に 1 回だけ届く（auth-js の送り直しが、包みで止まる）', () => {
  it.each([
    ['503', () => unavailable(), 60],
    ['つながらない', () => down(), 60],
    ['503（期限が切れている）', () => unavailable(), -10],
    ['つながらない（期限が切れている）', () => down(), -10],
  ] as const)('U6-UT-09: (c) %s：`/token` は 1 回だけ届き、transient。守りの前は 8 回だった', async (_name, handler, expiresInSec) => {
    const parts = await build({ guard: true, expiresInSec, handler });
    const pending = parts.gate.ensureFresh();
    await drain();
    expect(await pending).toEqual({ type: 'transient' });
    expect(tokenCount(parts.net)).toBe(1);
    expectIsolated(parts.net);
  });

  it('U6-UT-09: (c) 失敗のあと、30 秒のうちの同じ値の頼みは、送らずに、作った返事（499）で止まる。60 秒（auth-js の失敗の覚え）のうちは、通信のない transient。60 秒を過ぎると、新しい 1 つ目として届く', async () => {
    const parts = await build({ guard: true, expiresInSec: 60, handler: () => unavailable() });
    const first = parts.gate.ensureFresh();
    await drain(5_000);
    expect(await first).toEqual({ type: 'transient' });
    expect(tokenCount(parts.net)).toBe(1);
    const second = parts.gate.ensureFresh(); // 5 秒あと：失敗の覚えのうち
    await drain(1_000);
    expect(await second).toEqual({ type: 'transient' });
    expect(tokenCount(parts.net)).toBe(1); // 通信しない
    await jest.advanceTimersByTimeAsync(70_000); // 60 秒と、包みの 30 秒の窓を、どちらも過ぎる
    const third = parts.gate.ensureFresh();
    await drain(5_000);
    expect(await third).toEqual({ type: 'transient' });
    expect(tokenCount(parts.net)).toBe(2); // 新しい 1 つ目として通った
  });

  it('U6-UT-09: (c) 更新が成功したら fresh。新しいセッションが暗号で保存され、次の頼みは新しい鍵を使う', async () => {
    const parts = await build({ guard: true, expiresInSec: 60, handler: () => refreshedReply() });
    const pending = parts.gate.ensureFresh();
    await drain(1_000);
    const result = await pending;
    expect(result).toMatchObject({ type: 'fresh', accessToken: 'ACCESS-NEW-cccc', userId: 'user-1' });
    const stored = await parts.session.read();
    expect(stored.status === 'session' && stored.value.includes('REFRESH-NEW-dddd')).toBe(true);
    expect(await parts.gate.accessToken()).toBe('ACCESS-NEW-cccc');
    expect(tokenCount(parts.net)).toBe(1);
    const raw = parts.storage.disk.file(SESSION_KEY) as string;
    expect(raw).not.toContain('ACCESS-NEW-cccc'); // 保存の文字に、鍵がそのまま出ない
    expect(raw).not.toContain('REFRESH-NEW-dddd');
  });
});

describe('U6 UT-09 / SD2 更新の幅は 120 秒', () => {
  it('U6-UT-09: 残りが 120 秒より長いと、通信せずに fresh。短いと更新する。auth-js は、残りが 90 秒より長ければ、自分では更新を始めない', async () => {
    const long = await build({ guard: true, expiresInSec: REFRESH_MARGIN_MS / 1000 + 5, handler: () => refreshedReply() });
    expect((await long.gate.ensureFresh()).type).toBe('fresh');
    expect(tokenCount(long.net)).toBe(0);
    // auth-js の幅（90 秒）より長い 125 秒では、`getSession` も自分では更新しない
    await long.control.showSession(() => long.authClient.auth.getSession());
    await drain(1_000);
    expect(tokenCount(long.net)).toBe(0);

    const short = await build({ guard: true, expiresInSec: REFRESH_MARGIN_MS / 1000 - 5, handler: () => refreshedReply() });
    const pending = short.gate.ensureFresh();
    await drain(1_000);
    expect((await pending).type).toBe('fresh');
    expect(tokenCount(short.net)).toBe(1);
  });
});

describe('U6 UT-10 更新は 1 度に 1 つ', () => {
  it('U6-UT-10: 記録を送る・開いたときの確かめ・前面に戻ったときの確かめを同時に走らせても、更新は 1 回だけ。3 つとも、同じ新しい鍵を使う', async () => {
    const parts = await build({ guard: true, expiresInSec: 60, handler: () => refreshedReply() });
    const calls = [parts.gate.ensureFresh(), parts.gate.ensureFresh(), parts.gate.ensureFresh()];
    await drain(1_000);
    const results = await Promise.all(calls);
    expect(tokenCount(parts.net)).toBe(1);
    expect(results.map((r) => r.type)).toEqual(['fresh', 'fresh', 'fresh']);
    expect(results.map((r) => (r.type === 'fresh' ? r.accessToken : ''))).toEqual(['ACCESS-NEW-cccc', 'ACCESS-NEW-cccc', 'ACCESS-NEW-cccc']);
  });

  it('U6-UT-10: 更新が失敗したとき、3 つとも同じ結果。失敗の結果は覚えない（走っている印が消え、次の呼び手が、また試せる）', async () => {
    const parts = await build({ guard: true, expiresInSec: 60, handler: () => unavailable() });
    const calls = [parts.gate.ensureFresh(), parts.gate.ensureFresh(), parts.gate.ensureFresh()];
    await drain(5_000);
    expect(await Promise.all(calls)).toEqual([{ type: 'transient' }, { type: 'transient' }, { type: 'transient' }]);
    expect(tokenCount(parts.net)).toBe(1);
    parts.net.setHandler(() => refreshedReply());
    await jest.advanceTimersByTimeAsync(70_000);
    const retry = parts.gate.ensureFresh();
    await drain(1_000);
    expect((await retry).type).toBe('fresh'); // 次の呼び手が、また試せた
  });

  it('U6-UT-10: 同じ更新の値の頼みが走っている間に、別の呼び手が来ても、2 つ目の `/token` は送らない（包みが結果を共有する）', async () => {
    const parts = await build({
      guard: true,
      expiresInSec: 60,
      handler: async () => {
        await new Promise((resolve) => setTimeout(resolve, 3_000)); // 遅い返事
        return refreshedReply();
      },
    });
    const a = parts.gate.ensureFresh();
    await jest.advanceTimersByTimeAsync(1_000);
    const b = parts.gate.ensureFresh();
    await jest.advanceTimersByTimeAsync(5_000);
    expect([(await a).type, (await b).type]).toEqual(['fresh', 'fresh']);
    expect(tokenCount(parts.net)).toBe(1);
  });
});

describe('U6 UT-09 / UT-36 SessionGate の結果の読み替え', () => {
  it('U6-UT-09: 更新の値が使えない（400・refresh_token_not_found）は ambiguous。アカウントがない（user_not_found）は gone。セッションがなければ no_session', async () => {
    const a = await build({ guard: true, expiresInSec: 60, handler: () => json(400, { error_code: 'refresh_token_not_found', msg: 'x' }) });
    const pa = a.gate.ensureFresh();
    await drain(1_000);
    expect(await pa).toEqual({ type: 'ambiguous' });

    const b = await build({ guard: true, expiresInSec: 60, handler: () => json(403, { error_code: 'user_not_found', msg: 'x' }) });
    const pb = b.gate.ensureFresh();
    await drain(1_000);
    expect(await pb).toEqual({ type: 'gone' });
    expect((await b.session.read()).status).toBe('session'); // gone でも、セッションを消すのは AccountService（状態を書いたあと）

    const c = await build({ guard: true, expiresInSec: 60, handler: () => refreshedReply() });
    await c.session.allowClear(async () => {
      await c.session.clear('test');
    });
    expect(await c.gate.ensureFresh()).toEqual({ type: 'no_session' });
    expect(tokenCount(c.net)).toBe(0);
  });

  it('U6-UT-09: runWithFresh は、fresh のときだけ fn を呼ぶ（SD2 の守り 4）。fresh でなければ、fn を呼ばず、その結果を返す。fn の間だけ、セッションが見える', async () => {
    const ok = await build({ guard: true, expiresInSec: 3600, handler: () => refreshedReply() });
    const seen: Array<string | null> = [];
    const used = await ok.gate.runWithFresh(async () => {
      seen.push((await ok.authClient.auth.getSession()).data.session?.access_token ?? null);
      return 'done';
    });
    expect(used).toEqual({ type: 'used', value: 'done' });
    expect(seen).toEqual(['ACCESS-OLD-aaaa']); // fn の間は、見える
    expect((await ok.authClient.auth.getSession()).data.session).toBeNull(); // 終わったら、また見えない
    expect(tokenCount(ok.net)).toBe(0);

    const bad = await build({ guard: true, expiresInSec: 60, handler: () => unavailable() });
    let called = false;
    const pending = bad.gate.runWithFresh(async () => {
      called = true;
      return 'x';
    });
    await drain(5_000);
    expect(await pending).toEqual({ type: 'transient' });
    expect(called).toBe(false);
  });

  it('U6-UT-36: 保存・鍵置き場が読めないとき（unavailable）は、transient。通信しない', async () => {
    const parts = await build({ guard: true, expiresInSec: 60, handler: () => refreshedReply() });
    parts.storage.faults.rejectGet.add(SESSION_KEY);
    expect(await parts.gate.ensureFresh()).toEqual({ type: 'transient' });
    expect(tokenCount(parts.net)).toBe(0);
  });
});

describe('U6 UT-36 30 秒の打ち切り（通信の分）', () => {
  it('U6-UT-36: 返らない更新は、30 秒で打ち切り、transient。`/token` は 1 回だけ（打ち切りのあとの送り直しは、包みが止める）', async () => {
    const parts = await build({ guard: true, expiresInSec: 60, handler: () => 'hang' });
    const pending = parts.gate.ensureFresh();
    await jest.advanceTimersByTimeAsync(29_000);
    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    await jest.advanceTimersByTimeAsync(0);
    expect(settled).toBe(false); // 29 秒では、まだ待っている
    await jest.advanceTimersByTimeAsync(2_000);
    expect(await pending).toEqual({ type: 'transient' });
    expect(tokenCount(parts.net)).toBe(1);
    expectIsolated(parts.net);
  });

  it('U6-UT-36: 29 秒で返る返事は「できた」。期限が切れたセッションでも、`/token` は 1 回だけ届く', async () => {
    const slow = await build({
      guard: true,
      expiresInSec: -10,
      handler: async () => {
        await new Promise((resolve) => setTimeout(resolve, 29_000));
        return refreshedReply();
      },
    });
    const pending = slow.gate.ensureFresh();
    await jest.advanceTimersByTimeAsync(30_000);
    expect((await pending).type).toBe('fresh');
    expect(tokenCount(slow.net)).toBe(1);
  });

  it('U6-UT-36: 更新以外の Auth の頼み（匿名のサインイン）は、1 回で、30 秒で打ち切る（送り直さない）', async () => {
    const parts = await build({ guard: true, expiresInSec: 60, handler: () => 'hang' });
    const pending = parts.authClient.auth.signInAnonymously();
    await jest.advanceTimersByTimeAsync(31_000);
    const out = await pending;
    expect(out.error).not.toBeNull();
    expect(parts.net.count('/auth/v1/signup')).toBe(1);
  });

  it('U6-UT-36: 打ち切ったあとに届く返事は、あとから状態を変えない（捨てる）', async () => {
    let release!: (r: Response) => void;
    const parts = await build({
      guard: true,
      expiresInSec: 60,
      handler: () =>
        new Promise<Response>((resolve) => {
          release = resolve;
        }),
    });
    const pending = parts.gate.ensureFresh();
    await jest.advanceTimersByTimeAsync(31_000);
    expect(await pending).toEqual({ type: 'transient' });
    release(refreshedReply()); // 打ち切ったあとに、返事が届く
    await jest.advanceTimersByTimeAsync(1_000);
    const stored = await parts.session.read();
    expect(stored.status === 'session' && stored.value.includes('REFRESH-OLD-bbbb')).toBe(true); // 保存は変わらない
    expect(await parts.gate.accessToken()).toBe('');
  });
});

describe('U6 接続先・本物のサーバー・環境変数', () => {
  it('U6-UT-09: ソースを調べる：`src/account` のコードは、`.env`・環境変数・`EXPO_PUBLIC_` を読まない（接続先は引数）。調べるファイルが空でない', () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const fs = require('fs') as typeof import('fs');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const path = require('path') as typeof import('path');
    const dir = path.join(__dirname, '../../src/account');
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(5); // 探す元が空でない
    const offenders: string[] = [];
    for (const file of files) {
      const text = fs.readFileSync(path.join(dir, file), 'utf8');
      // コメントの中の説明（この文書の「読まない」など）は数えない：コードの行だけを見る
      const code = text
        .split('\n')
        .filter((line) => !/^\s*(\*|\/\/|\/\*)/.test(line))
        .join('\n');
      if (/process\.env|EXPO_PUBLIC|\.env\b|dotenv|globalThis\.fetch|global\.fetch\s*\(/.test(code)) offenders.push(file);
    }
    expect(offenders).toEqual([]);
  });

  it('U6-UT-09: 接続先が https でない・公開の鍵がない設定では、クライアントを作らずに投げる。頼みは 1 つも出ない', () => {
    const noop = async () => json(200, {});
    const adapter = { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined };
    expect(() => createAuthClient({ url: 'http://u6-test.invalid', anonKey: 'k' }, { storage: adapter, fetch: noop })).toThrow(ClientConfigError);
    expect(() => createAuthClient({ url: FAKE_ORIGIN, anonKey: '  ' }, { storage: adapter, fetch: noop })).toThrow(ClientConfigError);
    expect(() => createDataClient({ url: 'ftp://x', anonKey: 'k' }, { accessToken: async () => 'a', fetch: noop })).toThrow(ClientConfigError);
  });

  it('U6-UT-09: このファイルのどのテストでも、本物の fetch は呼ばれず、頼みは偽の接続先（.invalid）だけに行き、環境変数に置いた値は、どの頼みにも出ない', async () => {
    const parts = await build({ guard: true, expiresInSec: 60, handler: (req) => (req.url.includes('/token') ? refreshedReply() : json(200, [])) });
    const pending = parts.gate.ensureFresh();
    await drain(1_000);
    await pending;
    await parts.dataClient.rpc('x');
    await parts.gate.runWithFresh(async () => parts.authClient.auth.getSession());
    expect(parts.net.requests.length).toBeGreaterThan(0);
    expectIsolated(parts.net);
    expect(process.env.EXPO_PUBLIC_SUPABASE_URL).toBe(FORBIDDEN_ENV_URL); // 置いたまま：読まれていない（書きかわっていない）
  });
});
