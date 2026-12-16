/**
 * U2（1.0.0）iOS の Google のサインイン：システムの認証の画面と PKCE（`createGoogleWebWindow`）・nonce・戻り先・Auth に断られたときの読み替え
 * （BR1.1〜BR1.3・BR1.6・BR1.7・NFR1.9・NFR1.16・NFR1.21・NFR1.22）。
 * 認証の画面・乱数・SHA-256・通信・タイマーは偽物（型の受け口に渡す）。**本物の Google・実機での動きは、未確認**（本人が行う確かめ。NFR1.19）。
 */
import { createGoogleWebWindow, createProviders, googleRedirectUriFor, GOOGLE_EXCHANGE_TIMEOUT_MS, readIdTokenNonce } from '../../src/account/providers';
import type { AuthSessionPort, GoogleWebWindowDeps } from '../../src/account/providers';
import { messageFor, MESSAGES } from '../../src/shell/operationMessages';
import { createAccountHarness, createFakeTimer, SECRET_ID_TOKEN, USER_B } from '../helpers/account/accountHarness';
import type { AccountHarness } from '../helpers/account/accountHarness';

// eslint-disable-next-line @typescript-eslint/no-require-imports
const appJson = require('../../app.json') as { expo: { plugins: unknown[] } };

const CLIENT_ID = '123456789012-abcdefghijklmnop.apps.googleusercontent.com';
const REDIRECT = 'com.googleusercontent.apps.123456789012-abcdefghijklmnop:/oauth2redirect/google';
const jwt = (payload: unknown) => `e30.${Buffer.from(JSON.stringify(payload)).toString('base64url')}.sig`;

function fakeCrypto() {
  let n = 0;
  return {
    randomHex: jest.fn(async (bytes: number) => `rnd${(n += 1)}`.padEnd(bytes * 2, 'a')),
    sha256Hex: jest.fn(async (text: string) => `sha256(${text})`),
    sha256Base64Url: jest.fn(async (text: string) => `b64u(${text})`),
  };
}

type Opened = { url: string; redirect: string; params: URLSearchParams };

/** 認証の画面の偽物：開かれた住所を残し、`answer` が決めた戻りを返す（既定は、渡された state をそのまま付けた code つきの戻り） */
function fakeSession(answer?: (opened: Opened) => ReturnType<AuthSessionPort['open']>) {
  const opened: Opened[] = [];
  const port: AuthSessionPort = {
    open: jest.fn(async (url, redirect) => {
      const o = { url, redirect, params: new URL(url).searchParams };
      opened.push(o);
      if (answer) return answer(o);
      return { type: 'success' as const, url: `${redirect}?code=CODE-abc&state=${encodeURIComponent(o.params.get('state') ?? '')}` };
    }),
  };
  return { port, opened };
}

function setup(options: { session?: ReturnType<typeof fakeSession>; fetch?: GoogleWebWindowDeps['fetch']; crypto?: GoogleWebWindowDeps['crypto'] } = {}) {
  const session = options.session ?? fakeSession();
  const crypto = options.crypto ?? fakeCrypto();
  const timer = createFakeTimer();
  const fetchMock = jest.fn(
    options.fetch ?? (async () => ({ ok: true, status: 200, json: async () => ({ id_token: jwt({ nonce: 'DIGEST' }) }) }) as unknown as Response),
  );
  const window = createGoogleWebWindow({
    iosClientId: CLIENT_ID,
    redirectUri: REDIRECT,
    crypto,
    authSession: session.port,
    fetch: fetchMock as unknown as GoogleWebWindowDeps['fetch'],
    timer,
    clock: { now: () => 0 },
  });
  return { window, session, crypto, timer, fetchMock };
}

describe('U2 Google（iOS）の窓口：認証の画面と PKCE（BR1.2）', () => {
  it('画面には、クライアント ID・戻り先・code・チャレンジ（SHA-256 の base64url）・state・nonce の digest・アカウント選びを付けて開く。合言葉そのものは付けない', async () => {
    const t = setup();
    await t.window.signIn('DIGEST');
    const p = t.session.opened[0].params;
    expect(t.session.opened[0].url.startsWith('https://accounts.google.com/o/oauth2/v2/auth?')).toBe(true);
    expect(t.session.opened[0].redirect).toBe(REDIRECT);
    expect(p.get('client_id')).toBe(CLIENT_ID);
    expect(p.get('redirect_uri')).toBe(REDIRECT);
    expect(p.get('response_type')).toBe('code');
    expect(p.get('code_challenge_method')).toBe('S256');
    expect(p.get('nonce')).toBe('DIGEST');
    expect(p.get('prompt')).toBe('select_account');
    expect(p.get('scope')).toBe('openid email');
    expect(p.get('state')).toMatch(/^rnd\d/);
    // チャレンジは「合言葉の SHA-256 の base64url」。合言葉そのものは、画面の住所に出ない
    const verifierSent = (t.fetchMock.mock.calls[0][1] as { body: string }).body;
    const verifier = new URLSearchParams(verifierSent).get('code_verifier') ?? '';
    expect(p.get('code_challenge')).toBe(`b64u(${verifier})`);
    expect(t.session.opened[0].params.get('code_verifier')).toBeNull(); // 合言葉そのものは、画面の住所に付けない（偽の SHA-256 は、元の文字を含むので、文字では見ない）
    expect(verifier.length).toBeGreaterThanOrEqual(43); // PKCE の合言葉は 43〜128 文字
    expect(verifier.length).toBeLessThanOrEqual(128);
  });

  it('戻りの state が合えば、code と合言葉を、Google のしるしの窓口で、しるしに換える（クライアント ID・戻り先・grant_type つき）。しるしを返す', async () => {
    const t = setup();
    expect(await t.window.signIn('DIGEST')).toEqual({ type: 'ok', idToken: jwt({ nonce: 'DIGEST' }) });
    expect(t.fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = t.fetchMock.mock.calls[0] as unknown as [string, { method: string; body: string }];
    expect(url).toBe('https://oauth2.googleapis.com/token');
    expect(init.method).toBe('POST');
    const body = new URLSearchParams(init.body);
    expect(body.get('code')).toBe('CODE-abc');
    expect(body.get('client_id')).toBe(CLIENT_ID);
    expect(body.get('redirect_uri')).toBe(REDIRECT);
    expect(body.get('grant_type')).toBe('authorization_code');
    expect(body.get('code_verifier')).toBeTruthy();
    expect(body.get('client_secret')).toBeNull(); // 合言葉（PKCE）で換える。クライアントの秘密は使わない
  });

  it('戻りの state が違えば失敗（しるしに換えない）。state がない戻りも失敗', async () => {
    for (const answer of [
      (o: Opened) => ({ type: 'success' as const, url: `${o.redirect}?code=CODE&state=someone-elses` }),
      (o: Opened) => ({ type: 'success' as const, url: `${o.redirect}?code=CODE` }),
    ]) {
      const t = setup({ session: fakeSession(async (o) => answer(o)) });
      expect(await t.window.signIn('DIGEST')).toEqual({ type: 'failed' });
      expect(t.fetchMock).not.toHaveBeenCalled();
    }
  });

  it('code がない戻り：やめた（画面を閉じた・access_denied）→ cancelled。それ以外（error・何もない）→ failed。形の壊れた戻りも failed', async () => {
    const cases: [string, unknown][] = [
      ['画面を閉じた', async () => ({ type: 'cancel' as const })],
      ['access_denied', async (o: Opened) => ({ type: 'success' as const, url: `${o.redirect}?error=access_denied&state=${o.params.get('state')}` })],
    ];
    for (const [name, answer] of cases) {
      const t = setup({ session: fakeSession(answer as never) });
      expect(await t.window.signIn('DIGEST')).toEqual({ type: 'cancelled' });
      expect(t.fetchMock).not.toHaveBeenCalled();
      void name;
    }
    for (const answer of [
      async (o: Opened) => ({ type: 'success' as const, url: `${o.redirect}?error=server_error&state=${o.params.get('state')}` }),
      async (o: Opened) => ({ type: 'success' as const, url: `${o.redirect}?state=${o.params.get('state')}` }),
      async (o: Opened) => ({ type: 'success' as const, url: `${o.redirect}?state=%E0%A4%A` }),
      async () => ({ type: 'failed' as const }),
    ]) {
      const t = setup({ session: fakeSession(answer) });
      expect(await t.window.signIn('DIGEST')).toEqual({ type: 'failed' });
      expect(t.fetchMock).not.toHaveBeenCalled();
    }
  });

  it('乱数・チャレンジの計算が投げたら、認証の画面を開かずに失敗（何も送らない）', async () => {
    for (const patch of [
      { randomHex: jest.fn(async () => Promise.reject(new Error('no entropy'))) },
      { sha256Base64Url: jest.fn(async () => Promise.reject(new Error('no digest'))) },
    ]) {
      const t = setup({ crypto: { ...fakeCrypto(), ...patch } });
      expect(await t.window.signIn('DIGEST')).toEqual({ type: 'failed' });
      expect(t.session.port.open).not.toHaveBeenCalled();
      expect(t.fetchMock).not.toHaveBeenCalled();
    }
  });

  it('10 秒以内にしるしに換えられなければ失敗（時計を進める）。あとから届いた返事は使わない', async () => {
    let release!: (r: Response) => void;
    const t = setup({ fetch: () => new Promise<Response>((resolve) => (release = resolve)) });
    const pending = t.window.signIn('DIGEST');
    for (let i = 0; i < 30; i++) await Promise.resolve();
    expect(t.timer.scheduled).toContain(GOOGLE_EXCHANGE_TIMEOUT_MS);
    expect(GOOGLE_EXCHANGE_TIMEOUT_MS).toBe(10_000);
    t.timer.fireAll(); // 10 秒がたった
    expect(await pending).toEqual({ type: 'failed' });
    release({ ok: true, status: 200, json: async () => ({ id_token: 'LATE' }) } as unknown as Response);
  });

  it('しるしの窓口の返事が、失敗（ok でない）・形が違う（id_token がない・文字でない・空）・JSON でない → failed', async () => {
    const replies: unknown[] = [
      { ok: false, status: 400, json: async () => ({ error: 'invalid_grant' }) },
      { ok: true, status: 200, json: async () => ({}) },
      { ok: true, status: 200, json: async () => ({ id_token: 123 }) },
      { ok: true, status: 200, json: async () => ({ id_token: '' }) },
      { ok: true, status: 200, json: async () => null },
      { ok: true, status: 200, json: async () => Promise.reject(new Error('not json')) },
    ];
    for (const r of replies) {
      const t = setup({ fetch: async () => r as Response });
      expect(await t.window.signIn('DIGEST')).toEqual({ type: 'failed' });
    }
    const down = setup({ fetch: async () => Promise.reject(new Error('offline')) });
    expect(await down.window.signIn('DIGEST')).toEqual({ type: 'failed' });
  });

  it('1 回ごとに、新しい state・合言葉を作る（使い回さない）', async () => {
    const t = setup();
    await t.window.signIn('D1');
    await t.window.signIn('D2');
    expect(t.session.opened[0].params.get('state')).not.toBe(t.session.opened[1].params.get('state'));
    const verifiers = t.fetchMock.mock.calls.map((c) => new URLSearchParams((c[1] as { body: string }).body).get('code_verifier'));
    expect(verifiers[0]).not.toBe(verifiers[1]);
  });
});

describe('U2 Google（iOS）：providers の組み立て（nonce・窓口がない場合）', () => {
  it('窓口が返したしるしの nonce が digest と同じなら、元の nonce つきの credential を返す。違う・ない しるしは、使わずに捨てる（server_error）', async () => {
    const crypto = fakeCrypto();
    const ok = createProviders({
      platform: 'ios',
      crypto,
      google: createGoogleWebWindow({
        iosClientId: CLIENT_ID,
        redirectUri: REDIRECT,
        crypto,
        authSession: fakeSession().port,
        fetch: (async (_u: string, init: { body: string }) => ({ ok: true, status: 200, json: async () => ({ id_token: jwt({ nonce: new URLSearchParams(init.body).get('code') }) }) })) as never,
        timer: createFakeTimer(),
        clock: { now: () => 0 },
      }),
    });
    // しるしの nonce は、窓口に渡した digest ではなく code（偽物の細工）になっているので、digest と違い、捨てられる
    expect(await ok.signIn('google')).toEqual({ type: 'failed', kind: 'server_error' });
  });

  it('本物の組み立てと同じ流れ（偽の Google が、渡された nonce の digest をしるしに入れて返す）：credential に、元の nonce と、しるしが入る', async () => {
    const crypto = fakeCrypto();
    const session = fakeSession();
    let digestSeen = '';
    const providers = createProviders({
      platform: 'ios',
      crypto,
      google: createGoogleWebWindow({
        iosClientId: CLIENT_ID,
        redirectUri: REDIRECT,
        crypto,
        authSession: {
          open: async (url, redirect) => {
            digestSeen = new URL(url).searchParams.get('nonce') ?? '';
            return session.port.open(url, redirect);
          },
        },
        fetch: (async () => ({ ok: true, status: 200, json: async () => ({ id_token: jwt({ nonce: digestSeen }) }) })) as never,
        timer: createFakeTimer(),
        clock: { now: () => 0 },
      }),
    });
    const out = await providers.signIn('google');
    if (out.type !== 'ok') throw new Error('expected ok');
    expect(out.credential.provider).toBe('google');
    expect(digestSeen).toBe(`sha256(${out.credential.nonce})`);
    expect(out.credential.idToken).toBe(jwt({ nonce: digestSeen }));
  });

  it('readIdTokenNonce：nonce を読む。JWT の形でない・nonce がない・文字でない → undefined（投げない）', () => {
    expect(readIdTokenNonce(jwt({ nonce: 'abc' }))).toBe('abc');
    expect(readIdTokenNonce(jwt({ nonce: 1 }))).toBeUndefined();
    expect(readIdTokenNonce(jwt({}))).toBeUndefined();
    expect(readIdTokenNonce('')).toBeUndefined();
    expect(readIdTokenNonce('a.b.c')).toBeUndefined();
    expect(readIdTokenNonce('a.!!!.c')).toBeUndefined();
    expect(readIdTokenNonce(`a.${Buffer.from('null').toString('base64url')}.c`)).toBeUndefined();
  });

  it('戻り先：iPhone・iPad 用のクライアント ID の逆の綴り。app.json の Google の部品の iosUrlScheme と同じ綴りになる。形が違う ID は null（窓口を作らない）', () => {
    expect(googleRedirectUriFor(CLIENT_ID)).toBe(REDIRECT);
    expect(googleRedirectUriFor(`  ${CLIENT_ID} `)).toBe(REDIRECT);
    for (const bad of ['', 'not-a-client-id', 'abc.apps.googleusercontent.com', '123-abc.apps.example.com', '123-abc']) {
      expect(googleRedirectUriFor(bad)).toBeNull();
    }
    const plugin = appJson.expo.plugins.find((p) => Array.isArray(p) && p[0] === '@react-native-google-signin/google-signin') as [string, { iosUrlScheme: string }];
    const scheme = plugin[1].iosUrlScheme;
    const idFromScheme = `${scheme.replace('com.googleusercontent.apps.', '')}.apps.googleusercontent.com`;
    expect(googleRedirectUriFor(idFromScheme)?.startsWith(`${scheme}:`)).toBe(true);
  });
});

describe('U2 しるし・nonce・code・合言葉・state は、ログ・結果に出ない（BR1.7・NFR1.1）', () => {
  it('失敗・やめたときの結果に、これらの値が入らない。通信の部品以外へ、何も出さない（console に出さない）', async () => {
    const spies = (['log', 'warn', 'error', 'info', 'debug'] as const).map((m) => jest.spyOn(console, m).mockImplementation(() => undefined));
    try {
      const secrets: string[] = [];
      const answers: Array<(o: Opened) => ReturnType<AuthSessionPort['open']>> = [
        async (o) => {
          secrets.push(o.params.get('state') ?? '');
          return { type: 'success', url: `${o.redirect}?code=SECRET-CODE-1&state=wrong` };
        },
        async (o) => ({ type: 'success', url: `${o.redirect}?error=access_denied&state=${o.params.get('state')}` }),
      ];
      const results: unknown[] = [];
      for (const answer of answers) {
        const t = setup({ session: fakeSession(answer), fetch: async () => ({ ok: false, status: 400, json: async () => ({ error_description: 'SECRET-BODY' }) }) as unknown as Response });
        results.push(await t.window.signIn('DIGEST-VALUE'));
      }
      const t = setup({ fetch: async () => ({ ok: false, status: 400, json: async () => ({ error_description: 'SECRET-BODY' }) }) as unknown as Response });
      results.push(await t.window.signIn('DIGEST-VALUE'));
      const text = JSON.stringify(results);
      for (const secret of ['SECRET-CODE-1', 'SECRET-BODY', 'CODE-abc', 'DIGEST-VALUE', 'rnd1', secrets[0]].filter(Boolean)) expect(text).not.toContain(secret);
      for (const spy of spies) expect(spy).not.toHaveBeenCalled();
    } finally {
      spies.forEach((s) => s.mockRestore());
    }
  });
});

describe('U2 Google の失敗の理由は、種類だけを、ログに残す（NFR1.16）', () => {
  it('窓口が失敗を返すと、種類（server_error）と reason だけがログに出る。しるし・nonce・アドレスは出ない', async () => {
    const h = createAccountHarness();
    await h.account.start();
    await h.account.settled();
    h.providers.result = () => ({ type: 'failed', kind: 'server_error' });
    const out = await h.account.link('google');
    expect(out).toMatchObject({ status: 'failed', error: { kind: 'server_error' } });
    const line = h.lines.find((l) => l.includes('google_sign_in_failed'));
    expect(line).toBeDefined();
    expect(line).toContain('server_error');
    for (const secret of [SECRET_ID_TOKEN, 'NONCE-']) expect(h.lines.join('\n')).not.toContain(secret);
  });
});

describe('U2 仕掛けに断られたとき（B-65）：今ある失敗の種類に読み替わり、画面の文は増えない（NFR1.21・NFR1.22）', () => {
  // ★ 仮の値：Auth が「アカウントを作る前」の仕掛けで断ったとき、返す status・code は、試し（T5）で本人が記録するまで分からない。
  //   ここでは status 403・code なし（仕掛けの関数が返す http_code と同じ値）と、422 の signup_disabled を仮に使う。記録した値が分かったら、この値に直す。
  const REFUSALS: [string, { type: 'error'; status?: number; code?: string }][] = [
    ['仮：403・番号なし（仕掛けの http_code）', { type: 'error', status: 403 }],
    ['仮：500', { type: 'error', status: 500 }],
  ];

  const messageIds = new Set(Object.keys(MESSAGES));

  async function expectExistingKind(h: AccountHarness, kind: 'restore_welcome' | 'restore_merge' | 'link', result: { status: string; error?: { kind: string } }) {
    expect(result.status).toBe('failed');
    // AccountErrorKind の、実在の種類
    expect(['not_authenticated', 'rate_limited', 'already_linked', 'not_linked', 'apple_reauth_required', 'apple_revoke_failed', 'incomplete', 'account_gone', 'invalid_request', 'server_error', 'email_exists', 'network', 'cancelled', 'busy']).toContain(result.error?.kind);
    // 画面の文：今ある文の中のどれか（新しい文を足していない）
    const decision = messageFor({ kind, status: 'failed', errorKind: result.error?.kind as never, notice: 'none' });
    expect(decision.message).toBeDefined();
    expect(messageIds.has(decision.message as string)).toBe(true);
    void h;
  }

  it.each(REFUSALS)('S0 で戻す：Auth のサインインが %s で断られても、今ある種類（匿名のまま）に読み替わる', async (_name, reply) => {
    const h = createAccountHarness();
    await h.account.checkOnOpen();
    h.ops.reply = (op) => (op === 'check_linked' ? { type: 'json', status: 200, body: { ok: true, data: { linked: true } } } : { type: 'json', status: 200, body: { ok: true, data: {} } });
    h.auth.idTokenSignInResult = () => ({ reply });
    const out = await h.account.restoreFromWelcome('google');
    await expectExistingKind(h, 'restore_welcome', out);
    expect(h.account.state().phase).not.toBe('linked');
  });

  it.each(REFUSALS)('つなぐ：Auth の「つなぐ」が %s で断られても、今ある種類に読み替わり、匿名のまま', async (_name, reply) => {
    const h = createAccountHarness();
    await h.account.start();
    await h.account.settled();
    h.auth.linkResult = async () => ({ reply });
    const out = await h.account.link('google');
    await expectExistingKind(h, 'link', out);
    expect(h.account.state().phase).toBe('anonymous');
  });

  it('operationMessages の文の数は、この単位で増えていない（M2・M5・M6・M8・M9・M10・M25・M29・M37・M38・M39・M42・M63・M69 の 14 個）', () => {
    expect([...messageIds].sort()).toEqual(['M10', 'M2', 'M25', 'M29', 'M37', 'M38', 'M39', 'M42', 'M5', 'M6', 'M63', 'M69', 'M8', 'M9'].sort());
  });
});

void USER_B;
