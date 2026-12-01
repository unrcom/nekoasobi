/**
 * U6 Supabase の上の窓口（`src/account/supabasePorts.ts`。Step 26）の、U5 の操作の窓口（`createOpsPort`）：どの鍵で送るか。
 * **公開の鍵で送るのは `check_linked` だけ**（セッションなしで頼む。S0 で戻すとき、まだログインがない）。
 * **ほかの操作は、使えるアクセスの鍵がなければ、頼みを送らない**（公開の鍵だけで送らない）。
 * 通信は偽物（`fetch` の偽物。接続先は `.invalid`）。本物のサーバーには届かない。
 */
import { createOpsPort } from '../../src/account/supabasePorts';
import type { OpsName } from '../../src/account/replyMapper';
import { FAKE_CONFIG, json } from '../helpers/account/fakeNet';

const WITH_SESSION: OpsName[] = ['report_activity', 'register_apple_credential', 'merge_into_linked', 'delete_account'];

function setup(token: string) {
  const sent: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> = [];
  const fetch = jest.fn(async (input: string | URL | Request, init?: RequestInit) => {
    sent.push({ url: String(input), headers: init?.headers as Record<string, string>, body: JSON.parse(String(init?.body)) });
    return json(200, { ok: true, data: {} });
  });
  const port = createOpsPort({ config: FAKE_CONFIG, fetch, gate: { accessToken: async () => token } });
  return { port, fetch, sent };
}

describe('U6 U5 の操作の窓口：どの鍵で送るか', () => {
  it('U6-OPSPORT: check_linked は、セッションがあっても、公開の鍵で送る（セッションの鍵を、サインインの前に使わない）。確かめ用の鍵を渡されても、公開の鍵', async () => {
    const { port, sent } = setup('ACCESS-live-token');
    await port.call('check_linked', { provider: 'google', id_token: 't', nonce: null });
    await port.call('check_linked', { provider: 'google', id_token: 't', nonce: null }, { accessToken: 'ACCESS-probe-token' });
    expect(sent).toHaveLength(2);
    for (const request of sent) {
      expect(request.headers.authorization).toBe(`Bearer ${FAKE_CONFIG.anonKey}`);
      expect(request.headers.apikey).toBe(FAKE_CONFIG.anonKey);
    }
  });

  it.each(WITH_SESSION)('U6-OPSPORT: %s は、使えるアクセスの鍵がなければ（空）、頼みを送らない。返事は not_authenticated。公開の鍵では送らない', async (op) => {
    const { port, fetch } = setup('');
    const reply = await port.call(op, {});
    expect(fetch).not.toHaveBeenCalled();
    expect(reply).toEqual({ type: 'json', status: 401, body: { ok: false, error: { kind: 'not_authenticated' } } });
  });

  it.each(WITH_SESSION)('U6-OPSPORT: %s は、SessionGate の直近の鍵で送る（確かめ用の鍵を渡されたら、それ）。公開の鍵では送らない', async (op) => {
    const { port, sent } = setup('ACCESS-live-token');
    await port.call(op, {});
    await port.call(op, {}, { accessToken: 'ACCESS-probe-token' });
    expect(sent.map((r) => r.headers.authorization)).toEqual(['Bearer ACCESS-live-token', 'Bearer ACCESS-probe-token']);
    expect(sent.every((r) => !r.headers.authorization.includes(FAKE_CONFIG.anonKey))).toBe(true);
  });

  it('U6-OPSPORT: 頼みの本文は { op, ...引数 }。入口の関数の道に、POST で送る。鍵は本文に入れない', async () => {
    const { port, sent } = setup('ACCESS-live-token');
    await port.call('delete_account', { apple_authorization_code: 'code' });
    expect(sent[0].url).toBe(`${FAKE_CONFIG.url}/functions/v1/account-ops`);
    expect(sent[0].body).toEqual({ op: 'delete_account', apple_authorization_code: 'code' });
    expect(JSON.stringify(sent[0].body)).not.toContain('ACCESS-live-token');
  });

  it('U6-OPSPORT: 返事が JSON でない → opaque（番号つき）。つながらない・打ち切り → no_reply。投げない', async () => {
    const paused = createOpsPort({
      config: FAKE_CONFIG,
      fetch: async () => new Response('<html>paused</html>', { status: 404 }),
      gate: { accessToken: async () => 'ACCESS-live-token' },
    });
    expect(await paused.call('report_activity')).toEqual({ type: 'opaque', status: 404 });
    const down = createOpsPort({
      config: FAKE_CONFIG,
      fetch: async () => Promise.reject(new TypeError('network down')),
      gate: { accessToken: async () => 'ACCESS-live-token' },
    });
    expect(await down.call('report_activity')).toEqual({ type: 'no_reply' });
  });
});
