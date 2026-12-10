/**
 * U5（0.4.0）ログアウト（`AccountService.logout`。BR1.1〜BR1.7・NFR6.2・NFR6.3・NFR6.6・NFR6.7・NFR6.11〜NFR6.13・NFR8.7）。
 * 本物の `AccountService`・`RecordSync`（保存は U3 の iOS の写し。ログインの値の置き場は本物で、鍵置き場・暗号は偽物）。窓口（Auth・U5 の操作・タイマー）は、返事を作れる偽物。
 * 待ちの上限（10 秒）は、偽のタイマーで進める。本物のサーバー・本物のサインインには触れない（本物でしか分からない所は `code-summary.md` の表）。
 */
import { ACCOUNT_KEY, FLUSH_WAIT_LIMIT_MS } from '../../src/account/policy';
import { USER_A, createAccountHarness, reopen } from '../helpers/account/accountHarness';
import type { AccountHarness } from '../helpers/account/accountHarness';
import { ACCOUNT_GONE_ROW, SERVER_ERROR, callsOf, keepRecords, linkedAccount, openAccount, savedState } from '../helpers/account/linkedHarness';
import { record } from '../helpers/account/recordHarness';

const waitFor = async (condition: () => boolean) => {
  for (let i = 0; i < 100 && !condition(); i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  expect(condition()).toBe(true);
};
const ownersOf = (h: AccountHarness) => Object.fromEntries(h.records.pendingRecords().map((r) => [r.clientId, r.ownerUserId]));
const sessionKept = async (h: AccountHarness) => (await h.session.read()).status === 'session';

describe('U5 ログアウト：状態・順番・記録の持ち主（BR1.3・BR1.4・BR1.7）', () => {
  it('U5-BR1.4: ログアウトできた：状態は not_started・logged_out（userId・つないだ相手は空）。メモリにも保存にも。端末のログインは消える', async () => {
    const h = await linkedAccount();
    expect(await h.account.logout()).toEqual({ kind: 'logout', status: 'succeeded' });
    expect(h.account.state()).toMatchObject({ phase: 'not_started', goneReason: 'logged_out', userId: undefined, linkedProvider: undefined });
    expect(h.account.state().linkedEmail).toBeUndefined(); // アドレスの表示も空
    expect(savedState(h)).toMatchObject({ phase: 'not_started', goneReason: 'logged_out' });
    expect(savedState(h).userId).toBeUndefined();
    expect(await sessionKept(h)).toBe(false);
  });

  it('U5-BR1.4: 順番は、状態を書く → ログインを消す。ログインを消す時点で、保存の状態は、もう not_started・logged_out', async () => {
    const h = await linkedAccount();
    const atClear: Array<{ phase: string; goneReason?: string }> = [];
    const origClear = h.session.clear.bind(h.session);
    h.session.clear = async (reason) => {
      atClear.push(savedState(h)); // ログインを消す呼び出しのたびに、そのときの保存の状態を残す
      return origClear(reason);
    };
    await h.account.logout();
    expect(atClear).toHaveLength(1); // 消すのは 1 回だけ
    expect(atClear[0]).toMatchObject({ phase: 'not_started', goneReason: 'logged_out' });
  });

  it('U5-BR1.3: 記録の持ち主を、空にしない・書き換えない・捨てない（送れなかった記録は、元のアカウントの持ち物のまま端末に残る）', async () => {
    const h = await linkedAccount();
    await keepRecords(h, 'r1', 'r2');
    h.table.onInsert = () => SERVER_ERROR; // 送れない
    const clear = jest.spyOn(h.records, 'clearOwner');
    const discard = jest.spyOn(h.records, 'discardAll');
    expect((await h.account.logout()).status).toBe('succeeded');
    expect(ownersOf(h)).toEqual({ r1: USER_A, r2: USER_A });
    expect(clear).not.toHaveBeenCalled();
    expect(discard).not.toHaveBeenCalled();
  });

  it('U5-BR1.7: サーバーを呼ばない（ログアウトの前の記録の送り以外に、認証・U5 の操作・サインインの窓口への呼び出しがない）', async () => {
    const h = await linkedAccount();
    const before = callsOf(h);
    await h.account.logout();
    expect(callsOf(h)).toEqual(before);
  });

  it('U5-BR1.4: ログアウトの状態は、記録を受けない（accepting が偽）。ログアウトのあとの saveRecord は discarded（持ち主なしの記録を作らない）', async () => {
    const h = await linkedAccount();
    await h.account.logout();
    expect((await h.records.saveRecord(record('late'))).outcome).toBe('discarded');
    expect(h.records.pendingRecords()).toHaveLength(0);
  });

  it('U5-BR1.4: ログアウトのあとの前面の確かめでも、ログアウトのまま（状態をログインから作り直さない。ログインがないので）', async () => {
    const h = await linkedAccount();
    await h.account.logout();
    await h.account.checkOnForeground();
    await h.account.settled();
    expect(h.account.state()).toMatchObject({ phase: 'not_started', goneReason: 'logged_out' });
  });
});

describe('U5 ログアウト：linked だけ・前の確かめ（BR1.1・NFR6.12）', () => {
  async function stateOf(phase: 'anonymous' | 'not_started' | 'gone' | 'pending') {
    const h = createAccountHarness();
    if (phase === 'anonymous') {
      await h.putSession();
      await h.putState({ phase: 'anonymous', userId: USER_A });
    } else if (phase === 'gone') {
      await h.putState({ phase: 'gone', goneReason: 'inactive' });
    } else if (phase === 'pending') {
      h.auth.signInResult = async () => ({ reply: { type: 'no_reply' } }); // 新しい匿名は作れない：pending のまま
      await h.putState({ phase: 'pending' });
    } else {
      await h.putState({ phase: 'not_started' });
    }
    await openAccount(h);
    return h;
  }

  it.each(['anonymous', 'not_started', 'gone', 'pending'] as const)('U5-BR1.1: %s のとき：受けずに invalid_request。状態もログインも、窓口も、変えない', async (phase) => {
    const h = await stateOf(phase);
    const before = { state: h.account.state().phase, session: await sessionKept(h), calls: callsOf(h) };
    expect(await h.account.logout()).toEqual({ kind: 'logout', status: 'failed', error: { kind: 'invalid_request' } });
    expect(h.account.state().phase).toBe(before.state);
    expect(await sessionKept(h)).toBe(before.session);
    expect(callsOf(h)).toEqual(before.calls);
    expect(h.account.state().goneReason).not.toBe('logged_out');
  });

  it('U5-NFR6.12: 状態を読めない起動は network。何も書かず・消さない', async () => {
    const seed = await linkedAccount();
    const h = reopen(seed, (s) => s.faults.unreadableFiles.add(ACCOUNT_KEY));
    await openAccount(h);
    expect(await h.account.logout()).toEqual({ kind: 'logout', status: 'failed', error: { kind: 'network' } });
    expect(await sessionKept(h)).toBe(true);
    expect(h.storage.calls.filter((c) => c.op === 'setItem' && c.key === ACCOUNT_KEY)).toHaveLength(0);
  });

  it('U5-NFR6.12: 決めてよいメモ（前の起動で閉じた「消している」メモ）が決まらない間（確かめる通信がない）は network。何も書かず・消さない', async () => {
    const seed = await linkedAccount();
    await seed.putState({
      phase: 'linked',
      userId: USER_A,
      linkedProvider: 'google',
      operationNote: { kind: 'delete', state: 'unsettled', startedAt: 1, fromUserId: USER_A, launchId: 'older-launch' },
    });
    const h = reopen(seed);
    h.auth.linkedProvider = 'google';
    h.ops.reply = () => ({ type: 'no_reply' }); // メモのアカウントがあるかを、確かめられない
    await openAccount(h);
    expect(await h.account.logout()).toEqual({ kind: 'logout', status: 'failed', error: { kind: 'network' } });
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_A });
    expect(await sessionKept(h)).toBe(true);
  });
});

describe('U5 ログアウト：送れるだけ送る（BR1.2・NFR6.2・NFR6.3・NFR6.11）', () => {
  it('U5-BR1.2: 送れていない記録を、先に送る。送れたら端末から消え、そのあとログアウトする', async () => {
    const h = await linkedAccount();
    await keepRecords(h, 'r1', 'r2');
    expect(h.records.status().count).toBe(2);
    const before = h.table.inserts.length; // 置いたときの、送れなかった試し
    expect((await h.account.logout()).status).toBe('succeeded');
    expect(h.table.inserts.slice(before).map((r) => r.client_id)).toEqual(['r1', 'r2']);
    expect(h.records.pendingRecords()).toHaveLength(0);
    expect(h.account.state().goneReason).toBe('logged_out');
  });

  it('U5-BR1.2: 送れなくても、ログアウトは止めない（通信のまちがい・サーバーのまちがい。記録は A の持ち物のまま残る）', async () => {
    for (const reply of [SERVER_ERROR, { type: 'no_reply' as const }]) {
      const h = await linkedAccount();
      await keepRecords(h, 'r1');
      h.table.onInsert = () => reply;
      expect((await h.account.logout()).status).toBe('succeeded');
      expect(ownersOf(h)).toEqual({ r1: USER_A });
      expect(h.account.state().goneReason).toBe('logged_out');
    }
  });

  it('U5-BR1.2: 送れていない記録が 0 件のとき、送る手順は何もしない（窓口に出ない）。待ちのタイマーは、置いて、止める', async () => {
    const h = await linkedAccount();
    expect((await h.account.logout()).status).toBe('succeeded');
    expect(h.table.inserts).toHaveLength(0);
    expect(h.timer.scheduled).toEqual([FLUSH_WAIT_LIMIT_MS]);
    expect(h.timer.cancelled).toBe(1);
  });

  it('U5-NFR6.11: 送る間に「アカウントがない」と分かったら、ログアウトを止めて account_gone。状態は gone（other_device）。logged_out は書かない', async () => {
    const h = await linkedAccount();
    await keepRecords(h, 'r1');
    h.table.onInsert = () => ACCOUNT_GONE_ROW;
    h.ops.reply = () => ({ type: 'json', status: 200, body: { ok: false, error: { kind: 'account_gone' } } });
    expect(await h.account.logout()).toEqual({ kind: 'logout', status: 'failed', error: { kind: 'account_gone' } });
    expect(h.account.state()).toMatchObject({ phase: 'gone', goneReason: 'other_device' });
    expect(h.account.state().goneReason).not.toBe('logged_out');
  });

  it('U5-NFR6.13: 送る間に、状態が頼んだ時のままでなくなった（別のアカウントの状態に読み替わった）：書かずに account_gone。ログインも消さない', async () => {
    const h = await linkedAccount();
    await keepRecords(h, 'r1');
    const original = h.records.flushOwned.bind(h.records);
    h.records.flushOwned = async () => {
      const result = await original();
      await h.putState({ phase: 'anonymous', userId: 'user-x' }); // 保存の状態が、別のアカウントのものに置きかわり…
      h.auth.linksResult = async () => ({ reply: { type: 'no_reply' } }); // …ログインからは直せない形で
      await h.account.reread(); // メモリが、保存の中身に置きかわる
      return result;
    };
    expect(await h.account.logout()).toEqual({ kind: 'logout', status: 'failed', error: { kind: 'account_gone' } });
    expect(h.account.state().goneReason).not.toBe('logged_out');
    expect(await sessionKept(h)).toBe(true);
  });

  it('U5-NFR6.2: 待ちの上限は 10 秒（1 か所の定数）。返事が来ない送りがあっても、10 秒で先に進む。送れなかった記録は、持ち主を変えずに残る。上限に着いたことが、ログに 1 つ（失敗ではない）', async () => {
    const h = await linkedAccount();
    await keepRecords(h, 'r1');
    h.table.onInsert = () => new Promise(() => undefined) as never; // 返らない通信
    const before = h.table.inserts.length;
    const logout = h.account.logout();
    await waitFor(() => h.table.inserts.length === before + 1); // 送りが、窓口で止まっている
    await waitFor(() => h.timer.scheduled.length === 1);
    expect(h.timer.scheduled).toEqual([10_000]);
    expect(FLUSH_WAIT_LIMIT_MS).toBe(10_000);
    expect(h.account.state().phase).toBe('linked'); // まだ待っている（上限の前）
    h.timer.fireAll(); // 10 秒たった
    expect(await logout).toEqual({ kind: 'logout', status: 'succeeded' });
    expect(h.account.state()).toMatchObject({ phase: 'not_started', goneReason: 'logged_out' });
    expect(ownersOf(h)).toEqual({ r1: USER_A });
    const limitLogs = h.lines.filter((l) => l.includes('flush_limit_reached'));
    expect(limitLogs).toHaveLength(1);
    expect(limitLogs[0]).toContain('kind=logout');
    expect(h.lines.filter((l) => l.includes('operation_failed'))).toHaveLength(0);
  });

  it('U5-NFR6.3: 上限に着いたあとに、元のアカウントの送りが「アカウントがない」を返しても、ログアウトは取り消されず、状態も変わらない（警告も出ない）。記録も捨てない', async () => {
    const h = await linkedAccount();
    await keepRecords(h, 'r1');
    let release!: (reply: unknown) => void;
    h.table.onInsert = () => new Promise((resolve) => (release = resolve)) as never;
    const before = h.table.inserts.length;
    const logout = h.account.logout();
    await waitFor(() => h.timer.scheduled.length === 1 && h.table.inserts.length === before + 1);
    h.timer.fireAll();
    expect((await logout).status).toBe('succeeded');
    release(ACCOUNT_GONE_ROW); // 上限のあとに届いた、遅い返事
    await new Promise((resolve) => setTimeout(resolve, 20));
    await h.account.settled();
    expect(h.account.state()).toMatchObject({ phase: 'not_started', goneReason: 'logged_out' });
    expect(h.lines.filter((l) => l.includes('invalid_transition'))).toHaveLength(0);
    expect(ownersOf(h)).toEqual({ r1: USER_A });
  });
});

describe('U5 ログアウト：二重の呼び出し・書けない・途中で閉じる（NFR6.6・NFR6.7）', () => {
  it('U5-NFR6.6: 走っている間の 2 つ目は busy。状態を書く・ログインを消すのは 1 回ずつ', async () => {
    const h = await linkedAccount();
    const origClear = h.session.clear.bind(h.session);
    let cleared = 0;
    h.session.clear = async (reason) => {
      cleared += 1;
      return origClear(reason);
    };
    const first = h.account.logout();
    expect(await h.account.logout()).toEqual({ kind: 'logout', status: 'failed', error: { kind: 'busy' } });
    expect((await first).status).toBe('succeeded');
    expect(cleared).toBe(1);
    expect(h.timer.scheduled).toEqual([FLUSH_WAIT_LIMIT_MS]); // 送る前の待ちも 1 回（2 つ目は、前の確かめより前に断られる）
  });

  it('U5-NFR6.7: 状態を書けない（保存の失敗）：ログインを消さずに止める。server_error。状態は元のまま（linked）。ログに理由が 1 つ', async () => {
    const h = await linkedAccount();
    h.storage.faults.rejectSet.add(ACCOUNT_KEY);
    const origClear = h.session.clear.bind(h.session);
    let cleared = 0;
    h.session.clear = async (reason) => {
      cleared += 1;
      return origClear(reason);
    };
    expect(await h.account.logout()).toEqual({ kind: 'logout', status: 'failed', error: { kind: 'server_error' } });
    expect(cleared).toBe(0); // ログインを消す呼び出しが 0 回
    expect(await sessionKept(h)).toBe(true);
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_A, linkedProvider: 'google' });
    expect(h.account.state().goneReason).toBeUndefined();
    expect(h.lines.filter((l) => l.includes('operation_failed') && l.includes('kind=logout') && l.includes('state_write_failed'))).toHaveLength(1);
    // 保存が直れば、もう一度、ログアウトできる
    h.storage.faults.rejectSet.delete(ACCOUNT_KEY);
    expect((await h.account.logout()).status).toBe('succeeded');
    expect(savedState(h)).toMatchObject({ phase: 'not_started', goneReason: 'logged_out' });
  });

  it('U5-NFR6.7: 状態を書いたあと、ログインを消す前に閉じても、次の起動の確かめが、ログインを消す（ログアウトのまま。サーバーは呼ばない）', async () => {
    const h = await linkedAccount();
    let closed: AccountHarness | undefined;
    const origClear = h.session.clear.bind(h.session);
    h.session.clear = async (reason) => {
      closed ??= reopen(h); // ログインを消す直前の保存を写し取って、起こし直す
      return origClear(reason);
    };
    await h.account.logout();
    expect(closed).toBeDefined();
    const next = closed as AccountHarness;
    expect(savedState(next)).toMatchObject({ phase: 'not_started', goneReason: 'logged_out' });
    expect(await sessionKept(next)).toBe(true); // 写しの中では、ログインが残っている
    await openAccount(next);
    expect(await sessionKept(next)).toBe(false); // 次の起動の確かめが消した
    expect(next.account.state()).toMatchObject({ phase: 'not_started', goneReason: 'logged_out' });
    expect(next.ops.calls).toHaveLength(0);
  });

  it('U5-NFR4.4: 結果・ログ・保存の状態に、アカウントの ID・アドレス・しるしの文字が入らない（成功・上限・保存の失敗のどれでも。状態の保存は、ログアウトのあと userId を持たない）', async () => {
    const h = await linkedAccount();
    await keepRecords(h, 'r1');
    h.table.onInsert = () => new Promise(() => undefined) as never; // 上限に着く形
    const results: unknown[] = [];
    h.storage.faults.rejectSet.add(ACCOUNT_KEY); // 1 回目：状態を書けない
    const first = h.account.logout();
    await waitFor(() => h.timer.scheduled.length === 1);
    h.timer.fireAll();
    results.push(await first);
    h.storage.faults.rejectSet.delete(ACCOUNT_KEY);
    const second = h.account.logout(); // 2 回目：前の送りがまだ返らないので、また上限まで待つ（タイマーを、また進める）
    await waitFor(() => h.timer.scheduled.length === 2);
    h.timer.fireAll();
    results.push(await second);
    await h.account.settled();
    expect(results).toEqual([
      { kind: 'logout', status: 'failed', error: { kind: 'server_error' } },
      { kind: 'logout', status: 'succeeded' },
    ]);
    const text = JSON.stringify(results) + h.lines.join('\n') + (h.storage.disk.file(ACCOUNT_KEY) as string);
    for (const secret of [USER_A, 'a@example.com', 'SECRET']) expect({ secret, found: text.includes(secret) }).toEqual({ secret, found: false });
  });

  it('U5-BR1.4: 保存の状態の読み：logged_out の状態を保存して読み直すと、読める（退けられない）。S0 の 1 行のわけも、そのまま', async () => {
    const h = await linkedAccount();
    await h.account.logout();
    await h.account.settled();
    const next = reopen(h);
    await openAccount(next);
    expect(next.account.state()).toMatchObject({ readStatus: 'ok', phase: 'not_started', goneReason: 'logged_out' });
  });
});
