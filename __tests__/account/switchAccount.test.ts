/**
 * U5（0.4.0）アカウントの切り替え（`AccountService.switchAccount`。BR2.1〜BR2.9・NFR4.4・NFR6.8〜NFR6.13）。
 * 本物の `AccountService`・`RecordSync`（保存は U3 の iOS の写し）。サインインの窓口・Auth・U5 の操作・タイマーは、返事を作れる偽物
 * （成功・失敗・返事なし・やめた・保存失敗のどれにもできる）。本物のサインインで入れ替わるセッション・Apple の情報の受け渡しは、ここでは確かめたことにしない（`code-summary.md` の表）。
 */
import { ACCOUNT_KEY, FLUSH_WAIT_LIMIT_MS } from '../../src/account/policy';
import type { AccountOperation } from '../../src/account/types';
import { SECRET_AUTH_CODE, SECRET_ID_TOKEN, USER_A, USER_B, createAccountHarness, reopen } from '../helpers/account/accountHarness';
import type { AccountHarness } from '../helpers/account/accountHarness';
import { ACCOUNT_GONE_ROW, SENT, SERVER_ERROR, callsOf, errReply, keepRecords, linkedAccount, okReply, openAccount, savedState } from '../helpers/account/linkedHarness';
import { record } from '../helpers/account/recordHarness';

const waitFor = async (condition: () => boolean) => {
  for (let i = 0; i < 100 && !condition(); i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  expect(condition()).toBe(true);
};
const ownersOf = (h: AccountHarness) => Object.fromEntries(h.records.pendingRecords().map((r) => [r.clientId, r.ownerUserId]));
const loginUser = async (h: AccountHarness) => {
  const read = await h.session.read();
  return read.status === 'session' ? (JSON.parse(read.value) as { user: { id: string } }).user.id : undefined;
};
const failedWith = (error: string): AccountOperation => ({ kind: 'switch', status: 'failed', error: { kind: error } }) as AccountOperation;

/** 切り替えが、何も変えなかったこと（状態・ログインのアカウント・記録の持ち主）を、まとめて見る */
async function expectUnchanged(h: AccountHarness, before: { owners: Record<string, string | undefined> }) {
  expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_A, linkedProvider: 'google' });
  expect(savedState(h)).toMatchObject({ phase: 'linked', userId: USER_A });
  expect(await loginUser(h)).toBe(USER_A);
  expect(ownersOf(h)).toEqual(before.owners);
}

describe('U5 切り替え：別のアカウントに替わる（BR2.3・BR2.7・BR2.8）', () => {
  it('U5-BR2.8: 確かめられたら、状態を入った先のものに書き換える（linked・新しい userId・新しい相手・アドレスを読み直す）。結果は succeeded（知らせなし）', async () => {
    const h = await linkedAccount();
    h.auth.idTokenUserId = USER_B;
    h.auth.linkedEmail = 'b@example.com';
    expect(await h.account.switchAccount('google')).toEqual({ kind: 'switch', status: 'succeeded' });
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_B, linkedProvider: 'google', linkedEmail: 'b@example.com' });
    expect(savedState(h)).toMatchObject({ phase: 'linked', userId: USER_B, linkedProvider: 'google' });
    expect(await loginUser(h)).toBe(USER_B);
  });

  it('U5-BR2.3: 順番は、使えるセッション → サインインの画面 → つながっているかの確かめ（セッションなしで頼む）→ 認証にサインイン。確かめの本文に、しるしと nonce だけ', async () => {
    const h = await linkedAccount();
    const order: string[] = [];
    const origResult = h.providers.result;
    h.providers.result = async (provider) => {
      order.push('provider');
      return origResult ? origResult(provider) : { type: 'ok', credential: { provider, idToken: SECRET_ID_TOKEN } };
    };
    h.ops.reply = (op) => {
      order.push(op);
      return op === 'check_linked' ? okReply({ linked: true }) : okReply();
    };
    const origSignIn = h.auth.signInWithIdToken.bind(h.auth);
    h.auth.signInWithIdToken = async (...args) => {
      order.push('auth');
      return origSignIn(...args);
    };
    await h.account.switchAccount('google');
    expect(order.slice(0, 3)).toEqual(['provider', 'check_linked', 'auth']);
    expect(h.ops.calls.find((c) => c.op === 'check_linked')).toMatchObject({ body: { provider: 'google', id_token: SECRET_ID_TOKEN, nonce: null } });
    expect(h.auth.idTokenCalls).toEqual([{ op: 'sign_in', provider: 'google', idToken: SECRET_ID_TOKEN, nonce: undefined }]);
  });

  it('U5-BR2.7: 記録の持ち主は、書き換えない・空にしない・捨てない。A の送れなかった記録は A の持ち物のまま残り、B の一覧・数に入らない。持ち主なしの記録にも触れない', async () => {
    const h = await linkedAccount();
    await keepRecords(h, 'a1', 'a2');
    h.table.onInsert = () => SERVER_ERROR; // 切り替えの前の送りも、送れない
    h.auth.idTokenUserId = USER_B;
    const clear = jest.spyOn(h.records, 'clearOwner');
    const assign = jest.spyOn(h.records, 'assignOwner');
    const discard = jest.spyOn(h.records, 'discardAll');
    expect((await h.account.switchAccount('google')).status).toBe('succeeded');
    await h.account.settled();
    expect(ownersOf(h)).toEqual({ a1: USER_A, a2: USER_A });
    expect(clear).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
    expect(discard).not.toHaveBeenCalled();
    expect(h.records.status().count).toBe(0); // B から見ると、見えない
    const sent = h.table.inserts.length;
    h.table.onInsert = () => ({ type: 'result', status: 201 });
    await h.records.retry();
    expect(h.table.inserts.length).toBe(sent); // B のとき、A の記録は送られない
  });

  it('U5-BR2.8: Apple で切り替えると、Apple の情報（使わなかった印）をサーバーへ 1 回渡す。渡せなくても、切り替えは止めない', async () => {
    const h = await linkedAccount({ provider: 'apple' });
    h.auth.linkedProvider = 'apple';
    h.ops.reply = (op) => (op === 'check_linked' ? okReply({ linked: true }) : op === 'register_apple_credential' ? errReply('server_error', 500) : okReply());
    expect(await h.account.switchAccount('apple')).toEqual({ kind: 'switch', status: 'succeeded' });
    expect(h.ops.calls.filter((c) => c.op === 'register_apple_credential')).toHaveLength(1);
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_B, linkedProvider: 'apple' });
    expect(h.providers.calls).toEqual(['apple']);
  });

  it('U5-BR2.8: 入った先のアカウントの記録を送る（持ち主が B の記録は、切り替えたあと送られる）', async () => {
    const h = await linkedAccount();
    // B の端末の記録（持ち主 B）を、先に端末に置く
    h.records.currentOwner({ userId: USER_B, accepting: true });
    h.table.onInsert = () => ({ type: 'no_reply' });
    await h.records.saveRecord(record('b1'));
    h.records.currentOwner({ userId: USER_A, accepting: true });
    h.table.onInsert = () => ({ type: 'result', status: 201 });
    const before = h.table.inserts.length;
    await h.account.switchAccount('google');
    await h.account.settled();
    await waitFor(() => h.table.inserts.length > before);
    expect(h.table.inserts.slice(before).map((r) => r.client_id)).toContain('b1');
  });
});

describe('U5 切り替え：やめた・失敗は何も変えない（BR2.4・BR2.6・NFR6.8）', () => {
  async function before(h: AccountHarness) {
    return { owners: ownersOf(h) };
  }

  it('U5-BR2.4: サインインの画面をやめた：cancelled。何も変えない（確かめも、認証へのサインインも、しない）', async () => {
    const h = await linkedAccount();
    await keepRecords(h, 'a1');
    h.table.onInsert = () => SERVER_ERROR; // 切り替えの前の送りも、送れない（記録は A の持ち物のまま残る）
    const snapshot = await before(h);
    h.providers.result = () => ({ type: 'cancelled' });
    expect(await h.account.switchAccount('google')).toEqual(failedWith('cancelled'));
    await h.account.settled();
    await expectUnchanged(h, snapshot);
    expect(h.ops.calls.map((c) => c.op)).not.toContain('check_linked');
    expect(h.auth.idTokenCalls).toEqual([]);
  });

  it('U5-BR2.6: つながっていない ID：not_linked。認証にサインインしない。新しいアカウントは作らない。何も変えない', async () => {
    const h = await linkedAccount();
    await keepRecords(h, 'a1');
    h.table.onInsert = () => SERVER_ERROR; // 切り替えの前の送りも、送れない（記録は A の持ち物のまま残る）
    const snapshot = await before(h);
    h.ops.reply = (op) => (op === 'check_linked' ? okReply({ linked: false }) : okReply());
    expect(await h.account.switchAccount('google')).toEqual(failedWith('not_linked'));
    await h.account.settled();
    await expectUnchanged(h, snapshot);
    expect(h.auth.idTokenCalls).toEqual([]);
    expect(h.auth.signIns).toBe(0);
  });

  it('U5-BR2.6: 確かめたあとに消された形（認証のサインインが not_linked）も not_linked。何も変えない', async () => {
    const h = await linkedAccount();
    const snapshot = await before(h);
    h.auth.idTokenSignInResult = () => ({ reply: { type: 'error', status: 422, code: 'signup_disabled' } });
    expect(await h.account.switchAccount('google')).toEqual(failedWith('not_linked'));
    await expectUnchanged(h, snapshot);
  });

  it.each([
    ['数の上限（rate_limited）', () => errReply('rate_limited', 429), 'rate_limited'],
    ['サーバーのまちがい（server_error）', () => errReply('server_error', 500), 'server_error'],
  ])('U5-NFR6.8: 確かめの返事が %s：そのまちがいの種類で失敗。認証にサインインしない。何も変えない', async (_name, reply, kind) => {
    const h = await linkedAccount();
    const snapshot = await before(h);
    h.ops.reply = (op) => (op === 'check_linked' ? reply() : okReply());
    expect(await h.account.switchAccount('google')).toEqual(failedWith(kind));
    expect(h.auth.idTokenCalls).toEqual([]);
    await expectUnchanged(h, snapshot);
  });

  it('U5-NFR6.10: 確かめの返事なし：1 回だけ送り直す。2 回目が来れば続く（1 回の返事なし）。2 回とも来なければ network で、何も変えない', async () => {
    const once = await linkedAccount();
    let n = 0;
    once.ops.reply = (op) => (op === 'check_linked' ? (n++ === 0 ? { type: 'no_reply' } : okReply({ linked: true })) : okReply());
    expect((await once.account.switchAccount('google')).status).toBe('succeeded');
    expect(once.ops.calls.filter((c) => c.op === 'check_linked')).toHaveLength(2);

    const twice = await linkedAccount();
    const snapshot = await before(twice);
    twice.ops.reply = (op) => (op === 'check_linked' ? { type: 'no_reply' } : okReply());
    expect(await twice.account.switchAccount('google')).toEqual(failedWith('network'));
    expect(twice.ops.calls.filter((c) => c.op === 'check_linked')).toHaveLength(2);
    expect(twice.auth.idTokenCalls).toEqual([]);
    await expectUnchanged(twice, snapshot);
  });

  it('U5-BR2.4: 同じメールのアカウントが別のサインインにある（email_exists）：そのまちがいの種類で失敗。何も変えない', async () => {
    const h = await linkedAccount();
    const snapshot = await before(h);
    h.auth.idTokenSignInResult = () => ({ reply: { type: 'error', status: 422, code: 'email_exists' } });
    expect(await h.account.switchAccount('google')).toEqual(failedWith('email_exists'));
    await expectUnchanged(h, snapshot);
  });

  it('U5-NFR6.9: サインインは成功したが、端末に保存できなかった形：server_error（状態は書かない）。ログに理由が 1 つ。次の確かめが、状態をログインのアカウントに合わせる。記録の持ち主は変わらない', async () => {
    const h = await linkedAccount();
    await keepRecords(h, 'a1');
    h.table.onInsert = () => SERVER_ERROR; // 切り替えの前の送りも、送れない（記録は A の持ち物のまま残る）
    const snapshot = await before(h);
    h.auth.idTokenSignInResult = () => ({ reply: { type: 'ok' }, userId: USER_B, sessionSaved: false });
    expect(await h.account.switchAccount('google')).toEqual(failedWith('server_error'));
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_A }); // 状態は書いていない
    expect(h.lines.filter((l) => l.includes('operation_failed') && l.includes('kind=switch') && l.includes('session_not_saved'))).toHaveLength(1);
    // アプリの中のセッションが入れ替わっていた形：次の確かめ（前面に戻ったとき）が、状態をログインのアカウントに合わせる（BR2.9）
    await h.putSession({ userId: USER_B });
    await h.account.checkOnForeground();
    await h.account.settled();
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_B });
    expect(ownersOf(h)).toEqual(snapshot.owners); // 記録の持ち主は、変わらない
  });
});

describe('U5 切り替え：同じアカウント（BR2.5）', () => {
  it('U5-BR2.5: 入った先が、いまのアカウントと同じ：何も替えず、知らせ same_account（結果は succeeded）。状態・持ち主・記録は、そのまま', async () => {
    const h = await linkedAccount();
    await keepRecords(h, 'a1');
    h.table.onInsert = () => SERVER_ERROR;
    h.auth.idTokenUserId = USER_A;
    const state = h.account.state();
    const owners = ownersOf(h);
    const clear = jest.spyOn(h.records, 'clearOwner');
    const assign = jest.spyOn(h.records, 'assignOwner');
    expect(await h.account.switchAccount('google')).toEqual({ kind: 'switch', status: 'succeeded', notice: 'same_account' });
    expect(h.account.state()).toEqual(state);
    expect(savedState(h)).toMatchObject({ phase: 'linked', userId: USER_A });
    expect(ownersOf(h)).toEqual(owners);
    expect(clear).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
    expect(await loginUser(h)).toBe(USER_A); // 得たセッションは、いまのアカウントの新しいセッション
  });
});

describe('U5 切り替え：linked だけ・前の確かめ・走っている間（BR2.1・NFR6.6・NFR6.12）', () => {
  it('U5-BR2.1: anonymous のとき：受けずに invalid_request。サインインの画面も開かない。状態を変えない', async () => {
    const h = createAccountHarness();
    await h.putSession();
    await h.putState({ phase: 'anonymous', userId: USER_A });
    await openAccount(h);
    const before = callsOf(h);
    expect(await h.account.switchAccount('google')).toEqual(failedWith('invalid_request'));
    expect(callsOf(h)).toEqual(before);
    expect(h.account.state().phase).toBe('anonymous');
  });

  it('U5-BR2.1: 始めていない・gone のとき：invalid_request。状態を変えない', async () => {
    for (const state of [{ phase: 'not_started' as const }, { phase: 'gone' as const, goneReason: 'inactive' as const }]) {
      const h = createAccountHarness();
      await h.putState(state);
      await openAccount(h);
      expect(await h.account.switchAccount('google')).toEqual(failedWith('invalid_request'));
      expect(h.providers.calls).toEqual([]);
      expect(h.account.state().phase).toBe(state.phase);
    }
  });

  it('U5-NFR6.12: 状態を読めない起動は network。サインインの画面も開かず、何も書かない', async () => {
    const seed = await linkedAccount();
    const h = reopen(seed, (s) => s.faults.unreadableFiles.add(ACCOUNT_KEY));
    await openAccount(h);
    expect(await h.account.switchAccount('google')).toEqual(failedWith('network'));
    expect(h.providers.calls).toEqual([]);
    expect(h.auth.idTokenCalls).toEqual([]);
  });

  it('U5-BR2.1: Android の Apple は invalid_request（サインインの画面を開かない）。Google は通る', async () => {
    const h = await linkedAccount({ platform: 'android' });
    expect(await h.account.switchAccount('apple')).toEqual(failedWith('invalid_request'));
    expect(h.providers.calls).toEqual([]);
    expect((await h.account.switchAccount('google')).status).toBe('succeeded');
  });

  it('U5-NFR6.6: 走っている間の 2 つ目（切り替え・ログアウトのどちらも）は busy。サインインの画面は 1 回だけ開く', async () => {
    const h = await linkedAccount();
    let release!: () => void;
    h.providers.result = () => new Promise((resolve) => (release = () => resolve({ type: 'cancelled' })));
    const first = h.account.switchAccount('google');
    await waitFor(() => h.providers.calls.length === 1);
    expect(await h.account.switchAccount('google')).toEqual(failedWith('busy'));
    expect(await h.account.logout()).toEqual({ kind: 'logout', status: 'failed', error: { kind: 'busy' } });
    release();
    expect(await first).toEqual(failedWith('cancelled'));
    expect(h.providers.calls).toEqual(['google']);
  });

  it('U5-NFR6.4: 使えるセッションがない（更新が一時のまちがい）：サインインの画面を開く前に止める。network。何も変えない', async () => {
    const h = await linkedAccount();
    h.gate.next = { type: 'transient' };
    expect(await h.account.switchAccount('google')).toEqual(failedWith('network'));
    expect(h.providers.calls).toEqual([]);
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_A });
  });
});

describe('U5 切り替え：送れるだけ送る（BR2.2・NFR6.2・NFR6.11）', () => {
  it('U5-BR2.2: 切り替えの前に、今のアカウントの送れていない記録を送る（サインインの画面を開く前）', async () => {
    const h = await linkedAccount();
    await keepRecords(h, 'a1');
    const order: string[] = [];
    h.table.onInsert = (row) => (order.push(`insert:${row.client_id}`), { type: 'result', status: 201 });
    h.providers.result = async (provider) => {
      order.push('provider');
      return { type: 'ok', credential: { provider, idToken: SECRET_ID_TOKEN } };
    };
    await h.account.switchAccount('google');
    expect(order.slice(0, 2)).toEqual(['insert:a1', 'provider']);
    expect(h.records.pendingRecords().find((r) => r.clientId === 'a1')).toBeUndefined();
  });

  it('U5-BR2.2: 送れなくても、切り替えは止めない。記録は A の持ち物のまま残る', async () => {
    const h = await linkedAccount();
    await keepRecords(h, 'a1');
    h.table.onInsert = () => SERVER_ERROR;
    expect((await h.account.switchAccount('google')).status).toBe('succeeded');
    expect(ownersOf(h)).toEqual({ a1: USER_A });
  });

  it('U5-NFR6.11: 送る間に「アカウントがない」と分かったら、切り替えを止めて account_gone。サインインの画面を開かない', async () => {
    const h = await linkedAccount();
    await keepRecords(h, 'a1');
    h.table.onInsert = () => ACCOUNT_GONE_ROW;
    h.ops.reply = () => ({ type: 'json', status: 200, body: { ok: false, error: { kind: 'account_gone' } } });
    expect(await h.account.switchAccount('google')).toEqual(failedWith('account_gone'));
    expect(h.providers.calls).toEqual([]);
    expect(h.account.state().phase).toBe('gone');
  });

  it('U5-NFR6.2: 返事が来ない送りがあっても、10 秒（偽のタイマー）で先に進み、サインインの画面を開く。上限に着いたことが、ログに 1 つ（kind=switch）', async () => {
    const h = await linkedAccount();
    await keepRecords(h, 'a1');
    h.table.onInsert = () => new Promise(() => undefined) as never;
    const before = h.table.inserts.length;
    const result = h.account.switchAccount('google');
    await waitFor(() => h.table.inserts.length === before + 1 && h.timer.scheduled.length === 1);
    expect(h.timer.scheduled).toEqual([FLUSH_WAIT_LIMIT_MS]);
    expect(h.providers.calls).toEqual([]); // まだ待っている
    h.timer.fireAll();
    expect((await result).status).toBe('succeeded');
    expect(h.providers.calls).toEqual(['google']);
    const logs = h.lines.filter((l) => l.includes('flush_limit_reached'));
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain('kind=switch');
  });

  it('U5-NFR6.3: 上限に着いたあと、別のアカウント B に替わってから、A の送りが「アカウントがない」を返しても、B は「消えていた」にならない。A の記録も B に送られない（窓口の呼び出しが 0 回）', async () => {
    const h = await linkedAccount();
    await keepRecords(h, 'a1', 'a2');
    let release!: (reply: unknown) => void;
    h.table.onInsert = () => new Promise((resolve) => (release = resolve)) as never;
    const before = h.table.inserts.length;
    const result = h.account.switchAccount('google');
    await waitFor(() => h.table.inserts.length === before + 1 && h.timer.scheduled.length === 1);
    h.timer.fireAll();
    expect((await result).status).toBe('succeeded');
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_B });
    const sentAtSwitch = h.table.inserts.length;
    release(ACCOUNT_GONE_ROW); // 上限のあとに届いた、A の遅い返事
    await new Promise((resolve) => setTimeout(resolve, 20));
    await h.account.settled();
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_B }); // B は残る
    expect(await loginUser(h)).toBe(USER_B);
    expect(h.table.inserts.length).toBe(sentAtSwitch); // 残りの A の記録（a2）を、B のログインで送らない
    expect(ownersOf(h)).toEqual({ a1: USER_A, a2: USER_A });
    expect(h.lines.filter((l) => l.includes('invalid_transition'))).toHaveLength(0);
  });
});

describe('U5 切り替え：送りの途中でログインが替わる（R-01・BR3.11・NFR6.16）', () => {
  it('A の送りが、サーバーに着く前にログインが B に替わった：行の user_id は A なので、サーバーが 403・42501 で断る。B の記録として登録されない。A の記録は端末に残り、持ち主は A のまま。A に切り替え直すと、送られて消える', async () => {
    const h = await linkedAccount();
    await keepRecords(h, 'a1');
    // 送りがサーバーに着く（ログインの持ち主を見る）のを、切り替えが済むまで止める
    let open!: () => void;
    const hold = new Promise<void>((resolve) => (open = resolve));
    const original = h.table.authUid;
    h.table.authUid = async () => {
      await hold;
      return original?.();
    };
    const before = h.table.inserts.length;
    const result = h.account.switchAccount('google');
    await waitFor(() => h.table.inserts.length === before + 1 && h.timer.scheduled.length === 1); // 送りが、サーバーに着く手前で止まっている
    h.timer.fireAll(); // 10 秒たった：送りは終わらないまま、切り替えが進む（送りは取り消さない）
    expect((await result).status).toBe('succeeded');
    expect(await loginUser(h)).toBe(USER_B);
    open(); // 止めていた A の送りが、サーバーに着く：ログインはもう B
    await new Promise((resolve) => setTimeout(resolve, 20));
    await h.account.settled();
    expect(h.table.insertsRejected).toBe(1); // 断られた
    expect(h.table.inserts[h.table.inserts.length - 1]).toMatchObject({ client_id: 'a1', user_id: USER_A }); // 行の持ち主は A
    expect(ownersOf(h)).toEqual({ a1: USER_A }); // 消えていない・持ち主も変わらない
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_B }); // B は残る（断りは「アカウントがない」ではない）
    expect(h.records.status().count).toBe(0); // B の数に出ない
    // A に切り替え直す：送られて消える
    h.table.authUid = original;
    h.table.onInsert = () => SENT;
    h.auth.idTokenUserId = USER_A;
    expect(h.records.pendingRecords()).toHaveLength(1); // 先に「ある」を見る
    expect((await h.account.switchAccount('google')).status).toBe('succeeded');
    await h.account.settled();
    await waitFor(() => h.records.pendingRecords().length === 0);
    expect(h.table.inserts.filter((r) => r.client_id === 'a1' && r.user_id === USER_A)).toHaveLength(3); // 最初の試し・断られた 1 回・通った 1 回
    expect(h.table.insertsRejected).toBe(1);
  });
});

describe('U5 切り替え：切り替えのあとのアドレス（R-03・BR2.8・NFR6.17）', () => {
  /** 知らせの中で、状態を書く（userId が替わる）ものの linkedEmail を見る */
  const emailsByUser = (h: AccountHarness) => h.views.map((v) => [v.userId, v.linkedEmail] as const);

  it('切り替えたあと、アドレスの読み直しが通信で失敗しても、知らせの値（linkedEmail）に、元のアカウントのアドレスが一度も出ない（新しい userId の知らせも）。アドレスはなしのまま', async () => {
    const h = await linkedAccount(); // A：a@example.com
    h.auth.idTokenUserId = USER_B;
    h.auth.linkedProvider = 'google';
    h.auth.linkedEmail = 'b@example.com';
    h.auth.linksResult = async () => ({ reply: { type: 'no_reply' } }); // 読み直しが失敗
    h.views.length = 0;
    expect((await h.account.switchAccount('google')).status).toBe('succeeded');
    await h.account.settled();
    const seenB = h.views.filter((v) => v.userId === USER_B);
    expect(seenB.length).toBeGreaterThan(0); // 状態を書く知らせがある
    for (const v of seenB) expect(v.linkedEmail).toBeUndefined(); // 元のアドレスと新しい userId の組が、1 回も出ない
    expect(h.views.some((v) => v.linkedEmail === 'a@example.com' && v.userId !== USER_A)).toBe(false);
    expect(h.account.state()).toMatchObject({ userId: USER_B });
    expect(h.account.state().linkedEmail).toBeUndefined();
  });

  it('読み直しが成功すると、新しいアカウントのアドレスが出る。そこまで、元のアカウントのアドレスは出ない', async () => {
    const h = await linkedAccount();
    h.auth.idTokenUserId = USER_B;
    h.auth.linkedProvider = 'google';
    h.auth.linkedEmail = 'b@example.com';
    h.views.length = 0;
    expect((await h.account.switchAccount('google')).status).toBe('succeeded');
    await h.account.settled();
    for (const [user, email] of emailsByUser(h)) {
      if (user === USER_B) expect(email === undefined || email === 'b@example.com').toBe(true);
      expect(email === 'a@example.com' && user !== USER_A).toBe(false);
    }
    expect(h.account.state().linkedEmail).toBe('b@example.com');
  });
});

describe('U5 切り替え：途中で閉じる・食い違い（BR2.9・NFR6.13）', () => {
  it('U5-BR2.9: 認証にサインインして、ログインが入れ替わったあと、状態を書く前に閉じても、次の起動の確かめが、状態をログインのアカウントに合わせる。記録の持ち主は変わらない', async () => {
    const h = await linkedAccount();
    await keepRecords(h, 'a1');
    h.table.onInsert = () => SERVER_ERROR;
    let closed: AccountHarness | undefined;
    const origSignIn = h.auth.signInWithIdToken.bind(h.auth);
    h.auth.signInWithIdToken = async (...args) => {
      const result = await origSignIn(...args);
      closed ??= reopen(h); // ログインが B に入れ替わった直後（状態は、まだ A）を写し取る
      return result;
    };
    await h.account.switchAccount('google');
    const next = closed as AccountHarness;
    expect(savedState(next)).toMatchObject({ phase: 'linked', userId: USER_A });
    expect(await loginUser(next)).toBe(USER_B);
    next.auth.linkedProvider = 'google';
    await openAccount(next);
    expect(next.account.state()).toMatchObject({ phase: 'linked', userId: USER_B, linkedProvider: 'google' });
    expect(ownersOf(next)).toEqual({ a1: USER_A });
  });

  it('U5-NFR6.13: サインインの間に、状態が頼んだ時のままでなくなった：書かずに account_gone', async () => {
    const h = await linkedAccount();
    const origSignIn = h.auth.signInWithIdToken.bind(h.auth);
    h.auth.signInWithIdToken = async (...args) => {
      const result = await origSignIn(...args);
      await h.putState({ phase: 'anonymous', userId: 'user-x' }); // 保存の状態が、別のものに置きかわり…
      h.auth.linksResult = async () => ({ reply: { type: 'no_reply' } }); // …ログインからは直せない形で
      await h.account.reread(); // メモリが、保存の中身に置きかわる
      return result;
    };
    expect(await h.account.switchAccount('google')).toEqual(failedWith('account_gone'));
    expect(h.account.state()).not.toMatchObject({ userId: USER_B });
  });
});

describe('U5 切り替え：ID・アドレス・しるしを持たない（NFR4.4・NFR8.8）', () => {
  it('U5-NFR4.4: 切り替えの結果・状態の保存・ログに、しるし・印・nonce・アドレス・アカウントの ID の文字が入らない（成功・失敗・同じアカウント・やめた、どれでも）', async () => {
    const h = await linkedAccount({ provider: 'apple' });
    await keepRecords(h, 'a1');
    h.auth.linkedProvider = 'apple';
    h.auth.linkedEmail = 'someone@example.com';
    const results: unknown[] = [];
    h.providers.result = async (provider) => ({
      type: 'ok',
      credential: { provider, idToken: SECRET_ID_TOKEN, nonce: 'NONCE-SECRET', authorizationCode: SECRET_AUTH_CODE },
    });
    h.ops.reply = (op) => (op === 'check_linked' ? okReply({ linked: false }) : okReply());
    results.push(await h.account.switchAccount('apple')); // not_linked
    h.ops.reply = (op) => (op === 'check_linked' ? okReply({ linked: true }) : okReply());
    h.auth.idTokenUserId = USER_A;
    results.push(await h.account.switchAccount('apple')); // 同じアカウント
    h.auth.idTokenUserId = USER_B;
    results.push(await h.account.switchAccount('apple')); // 替わる
    h.providers.result = () => ({ type: 'cancelled' });
    results.push(await h.account.switchAccount('apple')); // やめた
    await h.account.settled();
    const forbidden = [SECRET_ID_TOKEN, 'NONCE-SECRET', SECRET_AUTH_CODE, 'someone@example.com', USER_A, USER_B];
    const surfaces = {
      results: JSON.stringify(results),
      logs: h.lines.join('\n'),
      savedState: h.storage.disk.file(ACCOUNT_KEY) as string,
    };
    for (const [name, text] of Object.entries(surfaces)) {
      for (const secret of forbidden) {
        // 状態の保存は、アカウントの ID（userId）を持つ（これが状態の中身）。ID 以外の 4 つが入らないことを見る
        if (name === 'savedState' && (secret === USER_A || secret === USER_B)) continue;
        expect({ name, secret, found: text.includes(secret) }).toEqual({ name, secret, found: false });
      }
    }
  });
});
