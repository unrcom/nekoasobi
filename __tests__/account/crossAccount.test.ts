/**
 * U5（0.4.0）通しの試験：元のアカウントの記録に、次のアカウントが触れない（BR3.10・BR3.8・BR3.9・BR6.1・NFR4.5。AC2.1.2・AC2.1.3・AC2.2.2）。
 * 本物の `RecordSync` と `AccountService`（保存は U3 の iOS の写し）。窓口（Auth・U5 の操作・記録の表・サインインの画面・タイマー）だけ偽物。
 * 「元の記録が見えない・送られない・消えない」を見る前に、先に「元のアカウントの記録が、ここにある・元のアカウントでは見える」を見る（`project.md` の Corrections：「ある（1）」を見てから「消えた（0）」を見る）。
 * 本物のサインイン・サーバーでしか分からない所（入れ替わるセッション・Apple の情報の受け渡し）は、ここでは確かめたことにしない（`code-summary.md` の「偽物と本物で違いうる所」）。
 */
import { ACCOUNT_KEY } from '../../src/account/policy';
import { SECRET_ID_TOKEN, USER_A, USER_B, createAccountHarness, reopen } from '../helpers/account/accountHarness';
import type { AccountHarness } from '../helpers/account/accountHarness';
import { ACCOUNT_GONE_ROW, NO_REPLY, SENT, SERVER_ERROR, errReply, keepRecords, linkedAccount, okReply, openAccount } from '../helpers/account/linkedHarness';
import { record } from '../helpers/account/recordHarness';

const USER_D = 'user-d';
const A_IDS = ['r1', 'r2'];

const waitFor = async (condition: () => boolean) => {
  for (let i = 0; i < 100 && !condition(); i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  expect(condition()).toBe(true);
};
const owners = (h: AccountHarness) => Object.fromEntries(h.records.pendingRecords().map((r) => [r.clientId, r.ownerUserId]));
const sentIds = (h: AccountHarness) => h.table.inserts.map((r) => r.client_id);
const loginUser = async (h: AccountHarness) => {
  const read = await h.session.read();
  return read.status === 'session' ? (JSON.parse(read.value) as { user: { id: string } }).user.id : undefined;
};

/** A（つないだ人）が、送れていない記録 r1・r2 を持っている端末。「A では、見える・数に入る」を、先に確かめて返す */
async function deviceOfA() {
  const h = await linkedAccount();
  await keepRecords(h, ...A_IDS);
  h.table.onInsert = () => SERVER_ERROR; // これから先、A の記録は送れない（端末に残る）
  expect(h.records.status().count).toBe(2); // 先に「ある」を見る
  const listed = await h.records.listRecords();
  expect(listed.ok && listed.records.filter((r) => r.pendingOnDevice).map((r) => r.record.clientId).sort()).toEqual(A_IDS);
  expect(owners(h)).toEqual({ r1: USER_A, r2: USER_A });
  return h;
}

/** S0 から、アカウント（`userId`）で入る（「前に使っていたアカウントで入る」。窓口は、つながっているアカウントとして答える） */
async function signInAs(h: AccountHarness, userId: string) {
  h.auth.idTokenUserId = userId;
  h.auth.linkedProvider = 'google';
  h.ops.reply = (op) => (op === 'check_linked' ? okReply({ linked: true }) : okReply());
  const result = await h.account.restoreFromWelcome('google');
  await h.account.settled();
  expect(result).toEqual({ kind: 'restore_welcome', status: 'succeeded' });
  expect(h.account.state()).toMatchObject({ phase: 'linked', userId });
}

describe('U5 通し：A でログアウト → B で入る → 一覧・数・送り直し・「消す」で、A の記録が動かない → A で入り直すと見える・送られる（BR3.10・AC2.1.2・AC2.1.3）', () => {
  it('ログアウト → B：A の記録は、一覧にも数にも出ず、送り直し・まとめの前の送りでも送られず、「記録とアカウントを消す」でも消えない。A で入り直すと、見えて、送られる', async () => {
    const h = await deviceOfA();
    expect((await h.account.logout()).status).toBe('succeeded');
    const sentBefore = sentIds(h).length; // ログアウトの前の送り（送れなかった試し）のあと
    expect(h.records.status().count).toBe(0); // S0：A の記録は数に入らない
    expect(h.records.pendingRecords()).toHaveLength(2); // 端末には、ある
    h.table.onInsert = () => SENT; // これからは、送れる状態（送るべきでない記録が、もし対象なら、送られてしまう）

    await signInAs(h, USER_B);
    expect(await loginUser(h)).toBe(USER_B);
    // 数
    expect(h.records.status().count).toBe(0);
    // 一覧：B のサーバーの記録だけ
    h.table.server = [];
    const listed = await h.records.listRecords();
    expect(listed.ok && listed.records).toEqual([]);
    // 送り直し・送れるだけ送る
    await h.records.retry();
    expect(await h.records.flushOwned()).toBe(true);
    expect(sentIds(h).slice(sentBefore)).toEqual([]);
    expect(h.records.pendingRecords()).toHaveLength(2);
    expect(owners(h)).toEqual({ r1: USER_A, r2: USER_A }); // 持ち主は、A のまま
    // 「記録とアカウントを消す」（B）：B の分だけ消える
    h.account.onDeviceDeleted(() => undefined);
    expect((await h.account.deleteAccount()).status).toBe('succeeded');
    expect(owners(h)).toEqual({ r1: USER_A, r2: USER_A });
    expect(h.records.pendingRecords()).toHaveLength(2);

    // A で入り直す：見える・数に入る・送られる（まず送れない形で、見えることを見る。そのあと送れる形にして、送られることを見る）
    h.table.onInsert = () => SERVER_ERROR;
    await signInAs(h, USER_A);
    expect(h.records.status().count).toBe(2);
    const relisted = await h.records.listRecords();
    expect(relisted.ok && relisted.records.filter((r) => r.pendingOnDevice).map((r) => r.record.clientId).sort()).toEqual(A_IDS);
    await h.records.flushOwned(); // 入ったあとの送り（裏で走っているもの）が終わるのを待つ（送れない形のまま）
    h.table.onInsert = () => SENT;
    const beforeRetry = sentIds(h).length;
    await h.records.retry();
    expect(sentIds(h).slice(beforeRetry).sort()).toEqual(A_IDS);
    expect(h.records.pendingRecords()).toHaveLength(0);
  });

  it('B のとき、アプリを閉じて開き直しても（持ち主は保存に残る）、A の記録は見えない・送られない。開き直した A では見える', async () => {
    const h = await deviceOfA();
    await h.account.logout();
    await signInAs(h, USER_B);
    h.table.onInsert = () => SENT;
    const next = reopen(h);
    next.auth.linkedProvider = 'google';
    await openAccount(next);
    expect(next.account.state()).toMatchObject({ phase: 'linked', userId: USER_B });
    expect(next.records.pendingRecords()).toHaveLength(2); // 保存から読んだ
    expect(next.records.status().count).toBe(0);
    await next.records.retry();
    expect(next.table.inserts).toEqual([]);
    expect(owners(next)).toEqual({ r1: USER_A, r2: USER_A });
  });

  it('B で「消えていた」（ほかの端末で消された）と分かっても、B の記録だけ捨てる。A の記録は残る。そのあと A で入り直すと見える', async () => {
    const h = await deviceOfA();
    await h.account.logout();
    await signInAs(h, USER_B);
    h.table.onInsert = () => SENT;
    // B の記録を 1 件、端末に置く（持ち主 B）
    h.table.onInsert = () => NO_REPLY;
    await h.records.saveRecord(record('b1'));
    h.table.onInsert = () => SENT;
    expect(owners(h)).toEqual({ r1: USER_A, r2: USER_A, b1: USER_B });
    h.ops.reply = (op) => (op === 'report_activity' ? errReply('account_gone') : okReply({ linked: true }));
    await h.account.checkOnForeground();
    await h.account.settled();
    expect(h.account.state()).toMatchObject({ phase: 'gone', goneReason: 'other_device' });
    expect(owners(h)).toEqual({ r1: USER_A, r2: USER_A }); // b1 は捨てた。A の分は残る

    h.table.onInsert = () => SERVER_ERROR;
    await signInAs(h, USER_A);
    expect(h.records.status().count).toBe(2);
  });

  it('読めない起動で B の「アカウントがない」を受けて止めている間は、記録を何も捨てない（A も B も、持ち主もそのまま）。読み直しのあとに捨てる範囲は、`ownerScope.test.ts`（NFR4.6）', async () => {
    const h = await deviceOfA();
    await h.account.logout();
    await signInAs(h, USER_B);
    h.table.onInsert = () => NO_REPLY;
    await h.records.saveRecord(record('b1'));
    await h.account.settled();
    // 状態を読めない起動：B の記録・A の記録は保存にある。読めない間に「アカウントがない」を受ける
    const next = reopen(h, (s) => s.faults.unreadableFiles.add(ACCOUNT_KEY));
    next.gate.next = { type: 'fresh', accessToken: 't', userId: USER_B, expiresAt: 0 };
    next.ops.reply = () => ({ type: 'json', status: 200, body: { ok: false, error: { kind: 'account_gone' } } });
    await openAccount(next);
    expect(next.account.state()).toMatchObject({ phase: 'gone', cleanupPending: true });
    expect(next.records.pendingRecords().length).toBe(3); // ディスクの記録は、そのまま
    expect(owners(next)).toEqual({ r1: USER_A, r2: USER_A, b1: USER_B });
  });

  it('上限（10 秒）に着いたあとに A の送りが「アカウントがない」を返しても、そのあと B で入った端末の B は消えていた扱いにならない。A の記録は、そのまま残る', async () => {
    const h = await deviceOfA();
    let release!: (reply: unknown) => void;
    h.table.onInsert = () => new Promise((resolve) => (release = resolve)) as never;
    const before = h.table.inserts.length;
    const logout = h.account.logout();
    await waitFor(() => h.table.inserts.length === before + 1 && h.timer.scheduled.length === 1);
    h.timer.fireAll();
    expect((await logout).status).toBe('succeeded');
    await signInAs(h, USER_B);
    release(ACCOUNT_GONE_ROW); // 遅れて届いた、A の返事
    await new Promise((resolve) => setTimeout(resolve, 20));
    await h.account.settled();
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_B }); // B は残る
    expect(await loginUser(h)).toBe(USER_B);
    expect(owners(h)).toEqual({ r1: USER_A, r2: USER_A });
    h.table.onInsert = () => SERVER_ERROR;
    await signInAsAfterB(h);
    expect(h.records.status().count).toBe(2); // A で入り直すと見える
  });
});

describe('U5 通し：送りの途中でログインが替わる（R-01・BR3.11・NFR6.16）', () => {
  it('ログアウトの前の A の送りが、サーバーに着く前に、B で入り直した：行の user_id は A なので、サーバーが断る（403・42501）。A の記録は B の記録として登録されず、端末に残る。B の数・一覧に出ない。A で入り直すと送られて消える', async () => {
    const h = await deviceOfA();
    let open!: () => void;
    const hold = new Promise<void>((resolve) => (open = resolve));
    const original = h.table.authUid;
    h.table.authUid = async () => {
      await hold; // サーバーに着く（ログインの持ち主を見る）のを止める
      return original?.();
    };
    const before = h.table.inserts.length;
    const logout = h.account.logout();
    await waitFor(() => h.table.inserts.length === before + 1 && h.timer.scheduled.length === 1); // 送りは 1 件ずつ。最初の 1 件が、サーバーに着く手前で止まっている
    h.timer.fireAll();
    expect((await logout).status).toBe('succeeded');
    await signInAs(h, USER_B); // ログインが B に替わる
    open(); // 止めていた A の送りが、サーバーに着く：ログインはもう B
    await new Promise((resolve) => setTimeout(resolve, 20));
    await h.account.settled();
    expect(h.table.insertsRejected).toBeGreaterThanOrEqual(1);
    expect(h.table.inserts.every((r) => r.user_id === USER_A || r.user_id === USER_B)).toBe(true);
    expect(h.table.inserts.slice(before).every((r) => r.user_id === USER_A)).toBe(true); // 登録を頼んだ行は、どれも A の持ち主（B ではない）
    expect(owners(h)).toEqual({ r1: USER_A, r2: USER_A }); // 消えていない・持ち主も変わらない
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_B });
    expect(h.records.status().count).toBe(0);
    const listed = await h.records.listRecords();
    expect(listed.ok && listed.records).toEqual([]);
    // A で入り直すと、送られて消える
    h.table.authUid = original;
    h.table.onInsert = () => SENT;
    await signInAsAfterB(h);
    await waitFor(() => h.records.pendingRecords().length === 0);
  });
});

/** B の端末から、ログアウトして、A で入り直す */
async function signInAsAfterB(h: AccountHarness) {
  expect((await h.account.logout()).status).toBe('succeeded');
  await signInAs(h, USER_A);
}

describe('U5 通し：ログアウト → 「はじめる」（新しい匿名 C）（BR3.2・BR3.4・BR3.8・AC2.1.2）', () => {
  /** A でログアウトして、「はじめる」で、新しい匿名のアカウント C になった端末 */
  async function asAnonymousC() {
    const h = await deviceOfA();
    await h.account.logout();
    h.table.onInsert = () => NO_REPLY; // C の記録は、送れない形で置く
    expect((await h.account.start()).status).toBe('succeeded');
    await h.account.settled();
    expect(h.account.state()).toMatchObject({ phase: 'anonymous', userId: 'user-new' });
    return h;
  }

  it('C で遊ぶ：C の記録は C のもの。A の記録は、C の数・一覧に出ない。持ち主なしにもならない（C に引き継がれない）', async () => {
    const h = await asAnonymousC();
    await h.records.saveRecord(record('c1'));
    expect(owners(h)).toEqual({ r1: USER_A, r2: USER_A, c1: 'user-new' });
    expect(h.records.status().count).toBe(1);
    const listed = await h.records.listRecords();
    expect(listed.ok ? listed.records : listed.pendingOnly).toHaveLength(1);
  });

  it('C が「記録とアカウントを消す」：C の記録だけ消える。A の記録は残る。そのあと A で入り直すと見える（設定・回数・印は、消した端末と同じ扱いで初めに戻る：U1 の FD-Q7。ここでは触れない）', async () => {
    const h = await asAnonymousC();
    await h.records.saveRecord(record('c1'));
    h.ops.reply = () => okReply({ apple_revoked: false, already_deleted: false });
    h.account.onDeviceDeleted(() => undefined);
    expect((await h.account.deleteAccount()).status).toBe('succeeded');
    expect(owners(h)).toEqual({ r1: USER_A, r2: USER_A });
    h.table.onInsert = () => SERVER_ERROR;
    await signInAs(h, USER_A);
    expect(h.records.status().count).toBe(2);
  });

  /** サインインの画面を開いている間に、C の記録を 1 件保存する（まとめる前の送りのあと。BR6.1 の頼みの間に保存した記録） */
  function saveWhileSigningIn(h: AccountHarness) {
    h.providers.result = async (provider) => {
      await h.records.saveRecord(record('c-during'));
      return { type: 'ok', credential: { provider, idToken: SECRET_ID_TOKEN } };
    };
  }

  it('C が「記録を守る」で、別のアカウント D に入る：まとめる元（C）の記録だけが D の持ち物になる。A の記録は、A のまま（BR3.8）', async () => {
    const h = await asAnonymousC();
    h.table.onInsert = () => SENT; // まとめる前の送りは、できる（C の記録は、先に送り終える）
    saveWhileSigningIn(h);
    h.table.onInsert = () => NO_REPLY; // サインインの画面を開いている間に保存した記録は、送れずに残る
    h.auth.idTokenUserId = USER_D;
    h.auth.linkedProvider = 'google';
    // まとめる前の送りが通るように、頼む直前だけ「できた」にする
    const flush = jest.spyOn(h.records, 'flushOwned');
    flush.mockImplementationOnce(async () => true);
    expect((await h.account.restoreIntoLinked('google')).status).toBe('succeeded');
    await h.account.settled();
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_D });
    expect(owners(h)).toEqual({ r1: USER_A, r2: USER_A, 'c-during': USER_D });
    expect(h.records.status().count).toBe(1); // D から見えるのは、D の記録だけ
  });

  it('C が「記録を守る」で、A に入る：C の記録が A の持ち物になり、A の元の記録と一緒に見える。A の元の記録は、持ち主が A のまま（BR3.8）', async () => {
    const h = await asAnonymousC();
    saveWhileSigningIn(h);
    h.auth.idTokenUserId = USER_A;
    h.auth.linkedProvider = 'google';
    const flush = jest.spyOn(h.records, 'flushOwned');
    flush.mockImplementationOnce(async () => true);
    expect((await h.account.restoreIntoLinked('google')).status).toBe('succeeded');
    await h.account.settled();
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_A });
    expect(owners(h)).toEqual({ r1: USER_A, r2: USER_A, 'c-during': USER_A });
    expect(h.records.status().count).toBe(3);
  });
});

describe('U5 通し：切り替え（AC2.2.2）', () => {
  it('A → B に切り替える：A の記録は、A の持ち物のまま端末に残り、B の数・一覧に出ない。B のとき送られない。A に切り替え直すと、見える・送られる。持っていくか置いていくかは聞かない', async () => {
    const h = await deviceOfA();
    h.auth.idTokenUserId = USER_B;
    expect(await h.account.switchAccount('google')).toEqual({ kind: 'switch', status: 'succeeded' }); // 切り替えの前の送りは、送れない（A の記録が残る）
    await h.account.settled();
    const sentBefore = sentIds(h).length; // 切り替えの前の送り（送れなかった試し）のあと
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_B });
    expect(owners(h)).toEqual({ r1: USER_A, r2: USER_A });
    expect(h.records.status().count).toBe(0);
    const listed = await h.records.listRecords();
    expect(listed.ok && listed.records).toEqual([]);
    h.table.onInsert = () => SENT; // B のとき、送れる形にしても…
    await h.records.retry();
    expect(sentIds(h).slice(sentBefore).filter((id) => A_IDS.includes(id))).toEqual([]); // …A の記録は送られない

    h.auth.idTokenUserId = USER_A; // A に切り替え直す
    expect((await h.account.switchAccount('google')).status).toBe('succeeded');
    await h.account.settled();
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_A });
    await waitFor(() => A_IDS.every((id) => sentIds(h).slice(sentBefore).includes(id))); // 入った先（A）の記録を送る（BR2.8）
    expect(h.records.pendingRecords()).toHaveLength(0);
  });

  it('A → B に切り替えて、そのまま B の数・一覧を見たあと、A に切り替え直すと、見える（送れない形のとき）', async () => {
    const h = await deviceOfA();
    h.auth.idTokenUserId = USER_B;
    await h.account.switchAccount('google');
    h.auth.idTokenUserId = USER_A;
    await h.account.switchAccount('google');
    await h.account.settled();
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_A });
    expect(h.records.status().count).toBe(2);
    const listed = await h.records.listRecords();
    expect(listed.ok && listed.records.filter((r) => r.pendingOnDevice).map((r) => r.record.clientId).sort()).toEqual(A_IDS);
  });

  it('切り替えの途中の失敗・やめた：A の記録も状態も、そのまま。A のまま見える', async () => {
    const h = await deviceOfA();
    h.providers.result = () => ({ type: 'cancelled' });
    expect((await h.account.switchAccount('google')).status).toBe('failed');
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_A });
    expect(h.records.status().count).toBe(2);
    expect(owners(h)).toEqual({ r1: USER_A, r2: USER_A });
  });
});

describe('U5 通し：ほかの道（BR3.6・BR3.7）で、A の記録が動かない', () => {
  it('つないだ人 A のログインが使えなくなった（session_lost）あと、B で入る：A の記録は持ち主 A のまま。B に渡らない。A で入り直すと見える', async () => {
    const seed = createAccountHarness();
    await seed.putState({ phase: 'linked', userId: USER_A, linkedProvider: 'google' });
    seed.records.currentOwner({ userId: USER_A, accepting: true });
    seed.table.onInsert = () => NO_REPLY;
    seed.gate.next = { type: 'fresh', accessToken: 't', userId: USER_A, expiresAt: 0 };
    for (const id of A_IDS) await seed.records.saveRecord(record(id));
    expect(seed.records.status().count).toBe(2); // 先に「ある」を見る（A として）
    const h = reopen(seed); // ログインがない形で開き直す：session_lost
    await openAccount(h);
    expect(h.account.state()).toMatchObject({ phase: 'not_started', goneReason: 'session_lost' });
    expect(owners(h)).toEqual({ r1: USER_A, r2: USER_A }); // 持ち主を空にしない
    h.table.onInsert = () => SENT;
    await signInAs(h, USER_B);
    expect(h.records.status().count).toBe(0);
    await h.records.retry();
    expect(sentIds(h)).toEqual([]);
    h.table.onInsert = () => SERVER_ERROR;
    await signInAsAfterB(h);
    expect(h.records.status().count).toBe(2);
  });
});
