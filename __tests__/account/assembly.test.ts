/**
 * U6 組み立ての口（`src/account/index.ts` の `createAccountSystem`・`supabasePorts.ts`。Step 26）の通しのテスト。
 * **本物の `@supabase/supabase-js` を使い、通信の所だけを偽の `fetch` にする**（接続先は予約された名前 `.invalid` で、本物のサーバーには届かない。`.env` は読まない）。
 * 保存は U3 の iOS の写し。鍵置き場・暗号・乱数・Apple・Google の画面は偽物。時計は、実行環境の時計（auth-js が、期限を自分の時計で見るため）。
 * 本物のサーバー・実機では未確認（Build and Test の D3・D6）。
 */
import { createHash, randomBytes } from 'crypto';
import { createPaddedStore } from '../../src/settings/paddedStore';
import { createAccountSystem } from '../../src/account';
import type { AccountSystem } from '../../src/account';
import { ClientConfigError } from '../../src/account/clients';
import { createAccountLogPort } from '../../src/account/logPort';
import { LEGACY_PENDING_KEY_V1, PENDING_KEY_V2 } from '../../src/account/policy';
import { createIosLikeStorage } from '../helpers/iosLikeStorage';
import { createFakeKeyStore, createNodeCipher } from '../helpers/account/fakes';
import { FAKE_CONFIG, createFakeNet, json } from '../helpers/account/fakeNet';
import type { RecordedRequest } from '../helpers/account/fakeNet';
import { record } from '../helpers/account/recordHarness';

const sessionReply = (userId: string) =>
  json(200, {
    access_token: `ACCESS-${userId}-token`,
    refresh_token: `REFRESH-${userId}-token`,
    token_type: 'bearer',
    expires_in: 3600,
    user: { id: userId, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
  });

const userReply = (userId: string, provider?: 'google' | 'apple') =>
  json(200, {
    id: userId,
    aud: 'authenticated',
    role: 'authenticated',
    email: provider ? 'me@example.com' : undefined,
    app_metadata: {},
    user_metadata: {},
    created_at: '2026-01-01T00:00:00Z',
    identities: provider
      ? [{ id: 'i1', user_id: userId, identity_id: 'i1', provider, identity_data: { email: 'me@example.com' }, created_at: '2026-01-01T00:00:00Z' }]
      : [],
  });

/** Google の窓口が返す「しるし」の見本：署名は見ない形で、nonce の値だけ入れる（アプリは読むだけ。確かめるのはサーバー。BR1.3） */
const googleToken = (nonce: string) => `e30.${Buffer.from(JSON.stringify({ nonce })).toString('base64url')}.sig`;
const sha256Hex = (text: string) => createHash('sha256').update(text).digest('hex');

type ServerState ={ opsReply: (body: { op: string }) => unknown; idUser: string; linkedProvider?: 'google' | 'apple'; rows: unknown[] };

function build(options: { config?: { url: string; anonKey: string } } = {}) {
  const state: ServerState = { opsReply: () => ({ ok: true, data: {} }), idUser: 'user-b', rows: [] };
  const net = createFakeNet((req: RecordedRequest) => {
    if (req.url.includes('/auth/v1/signup')) return sessionReply('user-anon');
    if (req.url.includes('/auth/v1/token') && req.url.includes('grant_type=id_token')) return sessionReply(state.idUser);
    if (req.url.includes('/auth/v1/user')) return userReply(state.idUser, state.linkedProvider);
    if (req.url.includes('/functions/v1/account-ops')) return json(200, state.opsReply(JSON.parse(req.body ?? '{}')));
    if (req.url.includes('/rest/v1/records')) {
      if (req.method === 'GET') return json(200, state.rows);
      if (req.method === 'PATCH') return new Response(null, { status: 204, headers: { 'content-range': '*/1' } });
      return new Response(null, { status: 201 });
    }
    return json(404, {});
  });
  const storage = createIosLikeStorage();
  const lines: string[] = [];
  const log = createAccountLogPort((line) => lines.push(line), () => Date.now());
  const padded = createPaddedStore(storage, { log });
  const keyStore = createFakeKeyStore();
  let n = 0;
  const system: AccountSystem = createAccountSystem({
    config: options.config ?? FAKE_CONFIG,
    platform: 'ios',
    padded,
    settings: { upgradeFromV2: async () => ({ result: 'converted', legacyRemoved: true }) },
    keyStore,
    cipher: createNodeCipher(),
    crypto: {
      randomHex: async (bytes) => randomBytes(bytes).toString('hex'),
      sha256Hex: async (text) => createHash('sha256').update(text).digest('hex'),
      sha256Base64Url: async (text) => createHash('sha256').update(text).digest('base64url'),
    },
    ids: { uuid: () => `launch-${(n += 1)}` },
    clock: { now: () => Date.now() },
    timer: { after: () => () => undefined },
    net: { isOnline: async () => true },
    apple: { signIn: async (digest) => ({ type: 'ok', identityToken: `APPLE-ID-TOKEN(${digest})`, authorizationCode: 'APPLE-AUTH-CODE' }) },
    // Google も nonce を付ける（1.0.0・U2）：窓口は、渡された digest を nonce に入れた「しるし」を返す（署名は見ない形）
    google: { signIn: async (digest) => ({ type: 'ok', idToken: googleToken(digest) }) },
    keys: { getAllKeys: async () => Object.keys(storage.disk.manifest()) },
    currentAuthKey: 'sb-current-auth-token',
    log,
    fetch: net.fetch,
  });
  return { system, net, storage, padded, state, lines, keyStore };
}

const dump = (storage: ReturnType<typeof createIosLikeStorage>) =>
  Object.keys(storage.disk.manifest())
    .map((key) => `${key}=${storage.disk.file(key) ?? storage.disk.manifest()[key]}`)
    .join('\n');

describe('U6 組み立て（本物の supabase-js ＋ 偽の fetch）', () => {
  it('U6-ASM-01: 初めて開く：not_started。通信しない。「はじめる」：匿名のサインインが 1 回届き、anonymous。ログインの値は、暗号で保存され、アクセスの鍵の文字が保存にそのまま出ない', async () => {
    const { system, net, storage, padded } = build();
    await padded.ensureMarkKey();
    await system.account.checkOnOpen();
    expect(system.account.state()).toMatchObject({ phase: 'not_started', readStatus: 'ok' });
    expect(net.requests).toHaveLength(0);
    expect(await system.account.start()).toEqual({ kind: 'start', status: 'succeeded' });
    await system.account.settled();
    expect(system.account.state()).toMatchObject({ phase: 'anonymous', userId: 'user-anon' });
    expect(net.count('/auth/v1/signup')).toBe(1);
    expect(net.count('/auth/v1/token')).toBe(0); // 更新はしていない（期限は長い）
    expect(dump(storage)).not.toContain('ACCESS-user-anon-token');
    expect(dump(storage)).not.toContain('REFRESH-user-anon-token');
    expect(system.account.loginRestore()).toBe('decrypted'); // サインインのあと、端末が持てたかを、保存を読んで確かめている（暗号を解けた）
  });

  it('U6-ASM-02: 記録を保存すると、データ用クライアントが、アクセスの鍵で記録の表に送る。許可した列だけ。user_id は記録の持ち主（U5・BR3.11）。画像・コマの項目は送らない', async () => {
    const { system, net } = build();
    await system.account.start();
    await system.account.settled();
    const result = await system.records.saveRecord(record('c1'));
    expect(result).toEqual({ clientId: 'c1', outcome: 'sent' });
    const sent = net.requests.find((r) => r.url.includes('/rest/v1/records') && r.method === 'POST');
    expect(sent?.headers.authorization).toBe('Bearer ACCESS-user-anon-token');
    const body = JSON.parse(sent?.body ?? '{}');
    expect(body.client_id).toBe('c1');
    expect(body.user_id).toBe('user-anon'); // 行の持ち主 ＝ 記録の持ち主（送る時のログインの持ち主と同じ。食い違えば、サーバーが断る）
    expect(Object.keys(body).every((k) => ['user_id', 'client_id', 'played_at', 'duration_ms', 'elapsed_ms', 'camera_used', 'cat_duration_ms', 'human_duration_ms', 'tap_count', 'hit_counts', 'capped_at_minutes'].includes(k))).toBe(true);
  });

  it('U6-ASM-03: S0 で戻す：check_linked は、セッションなしで（公開の鍵で）入口の関数に頼む。つながっていれば、ID のしるしでサインインし、つないだ相手とアドレスを Auth から読んで linked にする。Google にも nonce を付ける（U2）', async () => {
    const { system, net, state } = build();
    state.idUser = 'user-b';
    state.linkedProvider = 'google';
    state.opsReply = (body) => (body.op === 'check_linked' ? { ok: true, data: { linked: true } } : { ok: true, data: {} });
    await system.account.checkOnOpen();
    const out = await system.account.restoreFromWelcome('google');
    await system.account.settled();
    expect(out).toEqual({ kind: 'restore_welcome', status: 'succeeded' });
    expect(system.account.state()).toMatchObject({ phase: 'linked', userId: 'user-b', linkedProvider: 'google', linkedEmail: 'me@example.com' });
    const checked = net.requests.find((r) => r.url.includes('/functions/v1/account-ops'));
    expect(checked?.method).toBe('POST');
    expect(checked?.headers.authorization).toBe(`Bearer ${FAKE_CONFIG.anonKey}`);
    expect(checked?.headers.apikey).toBe(FAKE_CONFIG.anonKey);
    // Google にも nonce を付ける（U2）：入口の関数と Auth には元の値、しるしには、その SHA-256 が入っている
    const checkedBody = JSON.parse(checked?.body ?? '{}');
    expect(checkedBody).toEqual({ op: 'check_linked', provider: 'google', id_token: googleToken(sha256Hex(checkedBody.nonce)), nonce: expect.stringMatching(/^[0-9a-f]{64}$/) });
    const signedIn = net.requests.find((r) => r.url.includes('grant_type=id_token'));
    const signedBody = JSON.parse(signedIn?.body ?? '{}');
    expect(signedBody).toMatchObject({ provider: 'google', id_token: checkedBody.id_token });
    expect(signedBody.nonce).toBe(checkedBody.nonce);
  });

  it('U6-ASM-04: S0 で戻す（Apple）：Apple の画面には nonce の SHA-256 を渡し、入口の関数と Auth には、元の nonce を渡す', async () => {
    const { system, net, state } = build();
    state.opsReply = (body) => (body.op === 'check_linked' ? { ok: true, data: { linked: true } } : { ok: true, data: {} });
    state.linkedProvider = undefined;
    await system.account.checkOnOpen();
    await system.account.restoreFromWelcome('apple');
    await system.account.settled();
    const checked = JSON.parse(net.requests.find((r) => r.url.includes('/functions/v1/account-ops'))?.body ?? '{}');
    expect(typeof checked.nonce).toBe('string');
    expect(checked.nonce).toMatch(/^[0-9a-f]{64}$/); // 32 バイトの乱数
    const digest = createHash('sha256').update(checked.nonce).digest('hex');
    expect(checked.id_token).toBe(`APPLE-ID-TOKEN(${digest})`); // Apple の画面には、元の値の SHA-256 を渡した
    const signedIn = JSON.parse(net.requests.find((r) => r.url.includes('grant_type=id_token'))?.body ?? '{}');
    expect(signedIn.nonce).toBe(checked.nonce); // Auth にも、元の値
  });

  it('U6-ASM-05: 消す：入口の関数に、アクセスの鍵で頼む。できたら、記録・ログインが消え、not_started。「この端末で消した」が届く', async () => {
    const { system, net, storage } = build();
    await system.account.start();
    await system.account.settled();
    const deleted = jest.fn();
    system.account.onDeviceDeleted(deleted);
    system.records.saveRecord(record('c1'));
    expect(await system.account.deleteAccount()).toEqual({ kind: 'delete', status: 'succeeded' });
    const call = net.requests.filter((r) => r.url.includes('/functions/v1/account-ops')).pop();
    expect(call?.headers.authorization).toBe('Bearer ACCESS-user-anon-token');
    expect(JSON.parse(call?.body ?? '{}')).toEqual({ op: 'delete_account' });
    expect(system.account.state()).toMatchObject({ phase: 'not_started' });
    expect(deleted).toHaveBeenCalledTimes(1);
    expect(dump(storage)).not.toContain('ACCESS-user-anon-token');
  });

  it('U6-ASM-06: 返事が JSON でない（止まったプロジェクトの形）・つながらない：操作は network で、状態は変わらない', async () => {
    const { system, net } = build();
    await system.account.start();
    await system.account.settled();
    net.setHandler((req) => (req.url.includes('/functions/v1/account-ops') ? new Response('<html>paused</html>', { status: 404 }) : json(404, {})));
    const out = await system.account.deleteAccount();
    expect(out).toMatchObject({ kind: 'delete', status: 'failed', error: { kind: 'network' } });
    expect(system.account.state()).toMatchObject({ phase: 'anonymous', userId: 'user-anon' });
    net.setHandler(() => new TypeError('network down'));
    expect((await system.account.deleteAccount()).error?.kind).toBe('network');
  });

  it('U6-ASM-07: v0.2 からの引き継ぎ：前のプロジェクトのログインと v0.2 の記録を消し、今のプロジェクトのログインは消さない。印が completed になり、not_started の状態が書かれる', async () => {
    const { system, storage, padded } = build();
    await padded.ensureMarkKey();
    await storage.setItem('sb-oldproject-auth-token', 'x'.repeat(1500));
    await storage.setItem('sb-current-auth-token', 'y'.repeat(1500));
    await storage.setItem(LEGACY_PENDING_KEY_V1, 'z'.repeat(1500));
    const out = await system.legacyUpgrade.run();
    expect(out).toMatchObject({ completed: true, showLegacyNotice: true, settingsResult: 'converted' });
    const keys = Object.keys(storage.disk.manifest());
    expect(keys).not.toContain('sb-oldproject-auth-token');
    expect(keys).not.toContain(LEGACY_PENDING_KEY_V1);
    expect(keys).toContain('sb-current-auth-token');
    await system.account.checkOnOpen();
    expect(system.account.state()).toMatchObject({ phase: 'not_started', readStatus: 'ok' });
    expect(PENDING_KEY_V2).toBeDefined();
  });

  it('U6-ASM-09: 通しの流れ（S0 で戻す → 記録 → 消す → もう一度 S0）で、入口の関数に公開の鍵で届いた頼みは、check_linked だけ。ほかは、アクセスの鍵。セッションがない間の、check_linked 以外の操作は、通信に出ない', async () => {
    const { system, net, state } = build();
    state.opsReply = (body) => (body.op === 'check_linked' ? { ok: true, data: { linked: true } } : { ok: true, data: {} });
    await system.account.checkOnOpen();
    // セッションがない間：check_linked 以外の操作は、状態が許さず、通信にも出ない
    expect((await system.account.deleteAccount()).error?.kind).toBe('invalid_request');
    expect((await system.account.link('google')).error?.kind).toBe('invalid_request');
    expect((await system.account.restoreIntoLinked('google')).error?.kind).toBe('invalid_request');
    expect(net.requests.filter((r) => r.url.includes('/functions/v1/account-ops'))).toHaveLength(0);
    await system.account.restoreFromWelcome('google');
    await system.records.saveRecord(record('c1'));
    system.account.onDeviceDeleted(() => undefined);
    await system.account.deleteAccount();
    await system.account.restoreFromWelcome('google');
    await system.account.settled();
    const calls = net.requests.filter((r) => r.url.includes('/functions/v1/account-ops'));
    expect(calls.map((c) => JSON.parse(c.body ?? '{}').op)).toEqual(['check_linked', 'delete_account', 'check_linked']);
    for (const call of calls) {
      const op = JSON.parse(call.body ?? '{}').op as string;
      if (call.headers.authorization === `Bearer ${FAKE_CONFIG.anonKey}`) expect(op).toBe('check_linked');
      else expect(call.headers.authorization).toMatch(/^Bearer ACCESS-/);
    }
    expect(calls.filter((c) => JSON.parse(c.body ?? '{}').op === 'check_linked')).toHaveLength(2);
  });

  it('U6-ASM-10: つなぐ（Google）：本物の `linkIdentity` が、アクセスの鍵を付け、ID のしるしを、つなぐ印（link_identity）つきで送る。nonce は付ける（U2）。つないだら linked', async () => {
    const { system, net, state } = build();
    await system.account.start();
    await system.account.settled();
    state.idUser = 'user-anon';
    state.linkedProvider = 'google';
    expect(await system.account.link('google')).toEqual({ kind: 'link', status: 'succeeded' });
    const call = net.requests.filter((r) => r.url.includes('grant_type=id_token')).pop();
    expect(call?.headers.authorization).toBe('Bearer ACCESS-user-anon-token');
    const body = JSON.parse(call?.body ?? '{}');
    expect(body).toMatchObject({ provider: 'google', link_identity: true, nonce: expect.stringMatching(/^[0-9a-f]{64}$/) });
    expect(body.id_token).toBe(googleToken(sha256Hex(body.nonce)));
    expect(system.account.state()).toMatchObject({ phase: 'linked', userId: 'user-anon', linkedProvider: 'google' });
  });

  it('U6-ASM-11: 記録の一覧：記録の表を、新しい順（同じ時刻は clientId の大きい順）に、1 ページずつ読む。画面の記録の形にする（前の版の行は isLegacyRecord）。user_id を求めない', async () => {
    const { system, net, state } = build();
    await system.account.start();
    await system.account.settled();
    state.rows = [
      { id: 's1', client_id: 'c-b', played_at: '2026-02-01T00:00:00Z', duration_ms: 5000, cat_duration_ms: 1000, human_duration_ms: 2000, tap_count: 3, hit_counts: { a: 1 }, capped_at_minutes: null, elapsed_ms: 6000, camera_used: true, memo: 'hi' },
      { id: 's2', client_id: 'c-a', played_at: '2026-01-01T00:00:00Z', duration_ms: 3000, cat_duration_ms: null, human_duration_ms: null, tap_count: null, hit_counts: null, capped_at_minutes: null, elapsed_ms: null, camera_used: null, memo: null },
    ];
    const listed = await system.records.listRecords();
    expect(listed.ok).toBe(true);
    if (!listed.ok) throw new Error('expected ok');
    expect(listed.records.map((r) => [r.record.clientId, r.record.isLegacyRecord, r.record.memo])).toEqual([
      ['c-b', false, 'hi'],
      ['c-a', true, null],
    ]);
    // 触った回数・当たった数が null の行（サーバーの行に項目がないとき）も、落ちず 0 と空になる（0.4.0 の B-75：触らない遊びの記録も同じ形）
    expect(listed.records.map((r) => [r.record.clientId, r.record.tapCount, r.record.hitCounts])).toEqual([
      ['c-b', 3, { a: 1 }],
      ['c-a', 0, {}],
    ]);
    const request = net.requests.filter((r) => r.url.includes('/rest/v1/records') && r.method === 'GET').pop();
    const url = decodeURIComponent(request?.url ?? '');
    expect(url).toContain('order=played_at.desc,client_id.desc');
    expect(url).toMatch(/limit=1000/);
    expect(url).toMatch(/offset=0/);
    expect(url).not.toContain('user_id');
    expect(request?.headers.authorization).toBe('Bearer ACCESS-user-anon-token');
  });

  it('U6-ASM-12: メモの書きかえ：clientId の行だけを、メモの値で更新し、書きかわった行の数を受ける（0 行でも、まちがいにしない）', async () => {
    const { system, net } = build();
    await system.account.start();
    await system.account.settled();
    const result = await system.records.updateMemo('c1', 'hello');
    expect(result).toEqual({ ok: true });
    const request = net.requests.filter((r) => r.method === 'PATCH').pop();
    expect(decodeURIComponent(request?.url ?? '')).toContain('client_id=eq.c1');
    expect(JSON.parse(request?.body ?? '{}')).toEqual({ memo: 'hello' });
    expect(request?.headers.prefer).toContain('count=exact');
  });

  it('U6-ASM-08: 接続先が https でなければ、組み立てが投げる（クライアントを作らない。NFR3.1）', () => {
    expect(() => build({ config: { url: 'http://u6-test.invalid', anonKey: 'k' } })).toThrow(ClientConfigError);
  });
});
