/**
 * U6 AccountService の状態の部分（`src/account/accountService.ts`。Step 18）：UT-34・UT-39・UT-36 の操作の分・XT-01・XT-02・XT-05。
 * 保存は U3 の iOS の写し。ログインの値の置き場・RecordSync は本物（鍵置き場・暗号・通信は偽物）。更新の窓口（SessionGate）・Auth・U5 の操作は返事を作れる偽物
 * （SessionGate の本物の動きは `supabaseClient.test.ts`）。本物のサーバーには届かない。
 * メモ（`operationNote`・`unverifiedNote`）の決めと、つなぐ・戻す・消す・`acknowledgeLoss` は、Step 20〜23 のテスト。
 */
import { countCalls } from '../helpers/iosLikeStorage';
import { androidLikeStorage } from '../helpers/account/androidLikeStorage';
import { DAY, USER_A, createAccountHarness, reopen } from '../helpers/account/accountHarness';
import type { AccountHarness } from '../helpers/account/accountHarness';
import { record } from '../helpers/account/recordHarness';
import { ACCOUNT_KEY, INACTIVE_PERIOD_MS, PENDING_KEY_V2, RECREATE_AFTER_MS, SESSION_KEY } from '../../src/account/policy';
import type { DeviceAccount, OperationNote } from '../../src/account/types';

const goneReply = { type: 'json' as const, status: 200, body: { ok: false, error: { kind: 'account_gone' } } };
const lastView = (h: AccountHarness) => h.views[h.views.length - 1];

async function open(h: AccountHarness) {
  await h.account.checkOnOpen();
  await h.account.settled();
}

describe('U6 UT-34 状態の保存を読めない・書けない（SD6）', () => {
  it('U6-UT-34: 初めて開いた（保存がなく、セッションもない）：not_started。通信しない。書かない', async () => {
    const h = createAccountHarness();
    await open(h);
    expect(h.account.state()).toMatchObject({ phase: 'not_started', readStatus: 'ok', cleanupPending: false });
    expect(countCalls(h.storage, 'setItem', ACCOUNT_KEY)).toBe(0);
    expect(h.ops.calls).toHaveLength(0);
  });

  it('U6-UT-34: 保存がなく、セッションがある（「はじめる」のあと、状態を書けずに閉じた形）：セッションを消さず、状態をセッションから作る（anonymous）。記録は残る', async () => {
    const h = createAccountHarness();
    await h.putSession();
    await open(h);
    expect(h.account.state()).toMatchObject({ phase: 'anonymous', userId: USER_A });
    expect(h.session.loginRestore()).toBe('decrypted');
    expect((await h.session.read()).status).toBe('session'); // 消していない
    expect(JSON.parse(h.storage.disk.file(ACCOUNT_KEY) as string)).toMatchObject({ phase: 'anonymous', userId: USER_A });
  });

  it('U6-UT-34: セッションが Apple につながっていれば、linked（つないだ相手とアドレスも）', async () => {
    const h = createAccountHarness();
    await h.putSession();
    h.auth.linksResult = () => ({ reply: { type: 'ok' }, userId: USER_A, provider: 'apple', email: 'relay@example.com' });
    await open(h);
    expect(h.account.state()).toMatchObject({ phase: 'linked', linkedProvider: 'apple', linkedEmail: 'relay@example.com' });
    // アドレスは、保存の状態に置かない（SD6）
    expect(h.storage.disk.file(ACCOUNT_KEY) as string).not.toContain('relay@example.com');
  });

  it('U6-UT-34: 状態が壊れている（JSON でない）：セッションがあれば Auth から作り、なければ not_started。壊れた値は、作り直した状態を書くときに置きかわる。警告は 1 つ', async () => {
    const withSession = createAccountHarness();
    await withSession.storage.setItem(ACCOUNT_KEY, `not json${' '.repeat(1100)}`);
    await withSession.putSession();
    await open(withSession);
    expect(withSession.account.state()).toMatchObject({ phase: 'anonymous', readStatus: 'ok' });
    expect(JSON.parse(withSession.storage.disk.file(ACCOUNT_KEY) as string).phase).toBe('anonymous');
    expect(withSession.lines.filter((l) => l.includes('state_corrupt'))).toHaveLength(1);

    const without = createAccountHarness();
    await without.storage.setItem(ACCOUNT_KEY, `{"phase":"nonsense"}${' '.repeat(1100)}`);
    await open(without);
    expect(without.account.state()).toMatchObject({ phase: 'not_started' });
  });

  it('U6-UT-34: 状態を読めない起動（保存の部品の失敗）：何も消さず、状態はセッションから作る（メモリだけ）。`nekoui.account.v1` に書かない。readStatus は unreadable', async () => {
    const seed = createAccountHarness();
    await seed.putSession();
    await seed.putState({ phase: 'anonymous', userId: USER_A });
    const h = reopen(seed, (s) => s.faults.unreadableFiles.add(ACCOUNT_KEY));
    await open(h);
    expect(h.account.state()).toMatchObject({ phase: 'anonymous', userId: USER_A, readStatus: 'unreadable' });
    expect(countCalls(h.storage, 'setItem', ACCOUNT_KEY)).toBe(0); // 読めない起動では、状態のキーに書かない
    expect((await h.session.read()).status).toBe('session'); // ログインを消していない
    expect(h.storage.disk.file(ACCOUNT_KEY)).toBeDefined(); // 前の状態のファイルは、そのまま
  });

  it('U6-UT-34: 状態を読めない起動で、セッションもなければ not_started で画面に渡す（書かない）。つなぐ・戻す・消すの代わりの「はじめる」は network', async () => {
    const seed = createAccountHarness();
    await seed.putState({ phase: 'anonymous', userId: USER_A });
    const h = reopen(seed, (s) => s.faults.unreadableFiles.add(ACCOUNT_KEY));
    await open(h);
    expect(h.account.state()).toMatchObject({ phase: 'not_started', readStatus: 'unreadable' });
    const out = await h.account.start();
    expect(out).toEqual({ kind: 'start', status: 'failed', error: { kind: 'network' } });
    expect(h.auth.signIns).toBe(0); // 新しいアカウントを作らない
    expect(countCalls(h.storage, 'setItem', ACCOUNT_KEY)).toBe(0);
  });

  it('U6-UT-34: 「はじめる」のあと、状態を書けなくても、メモリの状態は anonymous のまま進む。同じ起動の saveRecord は discarded にならず、ふつうに送れる。次の前面に戻ったとき、全体を書き直す', async () => {
    const h = createAccountHarness();
    h.storage.faults.rejectSet.add(ACCOUNT_KEY);
    await open(h);
    const out = await h.account.start();
    expect(out.status).toBe('succeeded');
    expect(h.account.state()).toMatchObject({ phase: 'anonymous', userId: 'user-new' }); // 戻らない（メモリが正）
    h.session.loginRestore(); // ログインの値は置けている
    h.table.onInsert = () => ({ type: 'result', status: 201 });
    h.gate.next = { type: 'fresh', accessToken: 't', userId: 'user-new', expiresAt: 0 };
    expect((await h.records.saveRecord(record('c1'))).outcome).toBe('sent');
    h.storage.faults.rejectSet.delete(ACCOUNT_KEY);
    await h.account.checkOnForeground();
    expect(JSON.parse(h.storage.disk.file(ACCOUNT_KEY) as string)).toMatchObject({ phase: 'anonymous', userId: 'user-new' });
  });

  it('U6-UT-34: 「はじめる」のあと状態を書けないまま閉じ、開き直すと、セッションから anonymous を作る（記録は残る）', async () => {
    const h = createAccountHarness();
    h.storage.faults.rejectSet.add(ACCOUNT_KEY);
    await open(h);
    await h.account.start();
    h.records.pendingRecords(); // 記録は別のキー
    const next = reopen(h);
    await open(next);
    expect(next.account.state()).toMatchObject({ phase: 'anonymous', userId: 'user-new', readStatus: 'ok' });
  });

  it('U6-UT-34: 後片付けの途中の形（goneReason がある）：セッションが残っていれば、消す（BR1.5 の (2)）。状態はそのまま', async () => {
    const seed = createAccountHarness();
    await seed.putSession();
    await seed.putState({ phase: 'not_started', goneReason: 'merged' });
    const h = reopen(seed);
    await open(h);
    expect(h.account.state()).toMatchObject({ phase: 'not_started', goneReason: 'merged' });
    expect((await h.session.read()).status).toBe('none'); // 消えた
    const g = reopen(seed);
    await g.storage.setItem(ACCOUNT_KEY, JSON.stringify({ phase: 'gone', goneReason: 'inactive' }).padEnd(1100, ' '));
    const gone = reopen(g);
    await gone.putSession();
    await open(gone);
    expect((await gone.session.read()).status).toBe('none');
  });

  it('U6-UT-34: 「消せた」の印のあるメモのある not_started も、後片付けの途中：セッションを消す。印がなければ消さず、セッションから状態を作る', async () => {
    const marked = createAccountHarness();
    await marked.putSession();
    await marked.putState({
      phase: 'not_started',
      operationNote: { kind: 'delete', state: 'running', startedAt: 1, fromUserId: USER_A, launchId: 'old', serverConfirmed: true },
    });
    await open(marked);
    expect((await marked.session.read()).status).toBe('none');
    expect(marked.account.state().phase).toBe('not_started');

    const plain = createAccountHarness();
    await plain.putSession();
    await plain.putState({ phase: 'not_started' });
    await open(plain);
    expect(plain.account.state().phase).toBe('anonymous');
  });

  it('U6-UT-34: 状態を読めない起動で account_gone を受けると、メモリだけ gone（S0）にして、ディスクの記録とログインは、そのまま。cleanupPending が立つ', async () => {
    const seed = createAccountHarness();
    await seed.putSession();
    await seed.putState({ phase: 'anonymous', userId: USER_A });
    seed.table.onInsert = () => ({ type: 'no_reply' });
    seed.gate.next = { type: 'fresh', accessToken: 't', userId: USER_A, expiresAt: 0 };
    await open(seed);
    await seed.records.saveRecord(record('disk1')); // 記録をディスクに置く
    const h = reopen(seed, (s) => s.faults.unreadableFiles.add(ACCOUNT_KEY));
    h.ops.reply = (op) => (op === 'report_activity' ? goneReply : { type: 'json', status: 200, body: { ok: true, data: {} } });
    await open(h);
    expect(h.account.state()).toMatchObject({ phase: 'gone', goneReason: 'inactive', cleanupPending: true, readStatus: 'unreadable' });
    expect(JSON.parse(h.storage.disk.file(PENDING_KEY_V2) as string)).toHaveLength(1); // 記録は、ディスクに残っている
    expect((await h.session.read()).status).toBe('session'); // ログインは、そのまま
    expect(countCalls(h.storage, 'setItem', ACCOUNT_KEY)).toBe(0);
  });
});

describe('U6 XT-05 cleanupPending（C-A5）', () => {
  async function unreadableGone() {
    const seed = createAccountHarness();
    await seed.putSession();
    await seed.putState({ phase: 'anonymous', userId: USER_A });
    seed.gate.next = { type: 'fresh', accessToken: 't', userId: USER_A, expiresAt: 0 };
    seed.table.onInsert = () => ({ type: 'no_reply' });
    await open(seed);
    await seed.records.saveRecord(record('disk1'));
    const h = reopen(seed, (s) => s.faults.unreadableFiles.add(ACCOUNT_KEY));
    h.gate.next = { type: 'fresh', accessToken: 't', userId: USER_A, expiresAt: 0 };
    h.ops.reply = () => goneReply;
    await open(h);
    return h;
  }

  it('U6-XT-05: 読めない起動で account_gone を受けると、cleanupPending が true・phase は gone。その間 start() は network（新しいアカウントを作らない）', async () => {
    const h = await unreadableGone();
    expect(h.account.state()).toMatchObject({ phase: 'gone', cleanupPending: true });
    expect(await h.account.start()).toEqual({ kind: 'start', status: 'failed', error: { kind: 'network' } });
    expect(h.auth.signIns).toBe(0);
  });

  it('U6-XT-05: gone のアカウントの userId の saveRecord は discarded（記録の持ち主が決まらないので、受けない）', async () => {
    const h = await unreadableGone();
    expect((await h.records.saveRecord(record('c2'))).outcome).toBe('discarded');
  });

  it('U6-XT-05: 読めるようになったら（reread）、BR8.3 の順で全部行う：記録を捨てる → gone を書く → ログインを消す。cleanupPending が消える', async () => {
    // iOS の偽物は、読めなかったキーが次の起動も null になる（`acknowledgeLoss` まで直らない）ので、読みが同じ起動の中で直る Android の写しで見る
    const droid = androidLikeStorage();
    const h = createAccountHarness({ android: droid });
    await h.putSession();
    await h.putState({ phase: 'anonymous', userId: USER_A });
    h.table.onInsert = () => ({ type: 'no_reply' });
    h.gate.next = { type: 'fresh', accessToken: 't', userId: USER_A, expiresAt: 0 };
    await open(h);
    await h.records.saveRecord(record('disk1'));
    const second = createAccountHarness({ android: droid, keyStore: h.keyStore });
    second.gate.next = { type: 'fresh', accessToken: 't', userId: USER_A, expiresAt: 0 };
    second.ops.reply = () => goneReply;
    droid.faults.failNextGet(ACCOUNT_KEY); // 開いたときの 1 回だけ読めない
    await open(second);
    expect(second.account.state()).toMatchObject({ phase: 'gone', cleanupPending: true, readStatus: 'unreadable' });
    expect(JSON.parse(droid.rows()[PENDING_KEY_V2])).toHaveLength(1); // ディスクの記録は残っている
    expect((await second.session.read()).status).toBe('session'); // ログインも、そのまま

    await second.account.reread(); // 読みが直った
    await second.account.settled();
    // BR8.3 の順で全部行った：記録を捨てた・gone を書いた・ログインを消した
    expect(second.account.state()).toMatchObject({ phase: 'gone', goneReason: 'inactive', cleanupPending: false });
    expect(JSON.parse(droid.rows()[PENDING_KEY_V2])).toEqual([]);
    expect(JSON.parse(droid.rows()[ACCOUNT_KEY])).toMatchObject({ phase: 'gone', goneReason: 'inactive' });
    expect((await second.session.read()).status).toBe('none');
  });
});

describe('U6 R-02 reread の後片付けで、決めてよいメモを先に決める（C-A5。レビュー iteration 1 の R-02）', () => {
  const FRESH = { type: 'fresh' as const, accessToken: 't', userId: USER_A, expiresAt: 0 };
  const NO_REPLY_OPS = { type: 'no_reply' as const };
  const older = { startedAt: 1, fromUserId: USER_A, launchId: 'older-launch' }; // 前の起動で閉じたメモ（決めてよいメモ）

  /** 読めない起動で、アカウントがないと受け、gone（cleanupPending）になった形。保存の中には、前の起動のメモがある */
  async function unreadableWithNote(note: OperationNote, storedPhase: 'anonymous' | 'pending' = 'anonymous') {
    const droid = androidLikeStorage();
    const h = createAccountHarness({ android: droid });
    await h.putSession();
    await h.putState({ phase: 'anonymous', userId: USER_A });
    h.table.onInsert = () => ({ type: 'no_reply' });
    h.gate.next = FRESH;
    await open(h);
    await h.records.saveRecord(record('disk1'));
    await h.putState(
      storedPhase === 'pending' ? { phase: 'pending', operationNote: note } : { phase: 'anonymous', userId: USER_A, operationNote: note },
    ); // 保存の中のメモ（読めない起動では見えない）
    const second = createAccountHarness({ android: droid, keyStore: h.keyStore });
    second.gate.next = FRESH;
    second.ops.reply = () => goneReply;
    droid.faults.failNextGet(ACCOUNT_KEY); // 開いたときの 1 回だけ読めない
    await open(second);
    expect(second.account.state()).toMatchObject({ phase: 'gone', cleanupPending: true });
    return { droid, second };
  }

  it('U6-R02a: 保存の中に「消せた」の印つきの消すメモがある：reread で、メモが先に決める（後片付け）。not_started・「この端末で消した」が 1 回・cleanupPending が消える。次の起動も、警告なしで終わる', async () => {
    const { droid, second } = await unreadableWithNote({ ...older, kind: 'delete', state: 'unsettled', serverConfirmed: true });
    const deleted = jest.fn();
    second.account.onDeviceDeleted(deleted);
    await second.account.reread();
    await second.account.settled();
    expect(second.account.state()).toMatchObject({ phase: 'not_started', cleanupPending: false, operationNote: undefined });
    expect(JSON.parse(droid.rows()[PENDING_KEY_V2])).toEqual([]);
    expect((await second.session.read()).status).toBe('none');
    expect(deleted).toHaveBeenCalledTimes(1);
    expect(second.lines.filter((l) => l.includes('invalid_transition'))).toHaveLength(0);
    // 次の起動：止まり続けない（警告が出ない。メモも残らない）
    const third = createAccountHarness({ android: droid, keyStore: second.keyStore });
    third.account.onDeviceDeleted(() => undefined);
    await open(third);
    expect(third.account.state()).toMatchObject({ phase: 'not_started', readStatus: 'ok' });
    expect(third.account.state().operationNote).toBeUndefined();
    expect(third.lines.filter((l) => l.includes('invalid_transition'))).toHaveLength(0);
  });

  it('U6-R02b: 保存の中にまとめのメモがある：reread で、メモが先に決める（enterMerged）。not_started・merged・cleanupPending が消える', async () => {
    const { droid, second } = await unreadableWithNote({ ...older, kind: 'merge', state: 'unsettled' });
    await second.account.reread();
    await second.account.settled();
    expect(second.account.state()).toMatchObject({ phase: 'not_started', goneReason: 'merged', cleanupPending: false, operationNote: undefined });
    expect(JSON.parse(droid.rows()[ACCOUNT_KEY])).toMatchObject({ phase: 'not_started', goneReason: 'merged' });
    expect(second.lines.filter((l) => l.includes('invalid_transition'))).toHaveLength(0);
  });

  it('U6-R02c: メモがあり、アカウントがあるかを確かめられない（通信がない）：書かずに止まる。cleanupPending は真のまま。記録も、ログインも、保存の状態も、そのまま。次の reread で、また照らす', async () => {
    const { droid, second } = await unreadableWithNote({ ...older, kind: 'delete', state: 'unsettled' });
    second.ops.reply = () => NO_REPLY_OPS; // メモのアカウントがあるかを、確かめられない
    await second.account.reread();
    await second.account.settled();
    expect(second.account.state()).toMatchObject({ phase: 'gone', cleanupPending: true });
    expect(JSON.parse(droid.rows()[PENDING_KEY_V2])).toHaveLength(1); // 記録は捨てていない
    expect((await second.session.read()).status).toBe('session'); // ログインも、そのまま
    expect(JSON.parse(droid.rows()[ACCOUNT_KEY])).toMatchObject({ phase: 'anonymous', operationNote: { kind: 'delete' } }); // 保存の状態は、書きかえていない
    expect(second.lines.filter((l) => l.includes('invalid_transition'))).toHaveLength(0);
    // 通信が戻ったら、次の reread で、メモが決める
    second.ops.reply = () => goneReply;
    second.account.onDeviceDeleted(() => undefined);
    await second.account.reread();
    await second.account.settled();
    expect(second.account.state()).toMatchObject({ phase: 'not_started', cleanupPending: false });
  });

  describe('止めている間（heldGone）：画面も、記録の持ち主も、gone にそろえる（レビュー iteration 2 の R-06・R-07・R-08）', () => {
    /** メモ（消す・確かめ前）があり、確かめられず（通信がない）、reread が片付けを止めた形 */
    async function held(storedPhase: 'anonymous' | 'pending' = 'anonymous') {
      const { droid, second } = await unreadableWithNote({ ...older, kind: 'delete', state: 'unsettled' }, storedPhase);
      second.ops.reply = () => NO_REPLY_OPS;
      await second.account.reread();
      await second.account.settled();
      expect(second.account.state()).toMatchObject({ phase: 'gone', cleanupPending: true, readStatus: 'ok' });
      return { droid, second };
    }

    /** 次の reread（通信が戻った）：メモが決め、きれいに片付く */
    async function settleNext(second: AccountHarness, droid: ReturnType<typeof androidLikeStorage>) {
      second.ops.reply = () => goneReply;
      const deleted = jest.fn();
      second.account.onDeviceDeleted(deleted);
      await second.account.reread();
      await second.account.settled();
      expect(second.account.state()).toMatchObject({ phase: 'not_started', cleanupPending: false });
      expect(second.account.state().operationNote).toBeUndefined();
      expect(JSON.parse(droid.rows()[PENDING_KEY_V2])).toEqual([]); // メモの道で、記録を捨てた
      expect((await second.session.read()).status).toBe('none');
      expect(deleted).toHaveBeenCalledTimes(1);
      expect(second.lines.filter((l) => l.includes('invalid_transition'))).toHaveLength(0);
    }

    it('U6-R06a: 止めている間に記録の送りが「アカウントがない」を受ける形：記録は送られない（持ち主は「受けない」）。新しいアカウントを作らない。次の reread で、正しく片付く', async () => {
      const { droid, second } = await held();
      second.gate.next = { type: 'gone' };
      const gateCalls = second.gate.calls.length;
      await second.records.retry();
      await second.account.settled();
      second.gate.next = undefined;
      expect(second.gate.calls.length).toBe(gateCalls); // 送りの試みが、始まってもいない（持ち主が「受けない」ので、ログインの確かめにも進まない）
      expect(second.table.inserts).toHaveLength(0); // 1 件も送っていない
      expect(second.auth.signIns).toBe(0);
      expect(second.account.state()).toMatchObject({ phase: 'gone', cleanupPending: true }); // 何も決めていない
      expect(JSON.parse(droid.rows()[PENDING_KEY_V2])).toHaveLength(1); // 記録は、そのまま
      await settleNext(second, droid);
    });

    it('U6-R06b: 止めている間に記録の送りが「あいまい」を受ける形：新しい匿名のアカウントを作らない。diagnose は何も決めない。次の reread で、正しく片付く', async () => {
      const { droid, second } = await held();
      second.gate.next = { type: 'ambiguous' };
      const gateCalls = second.gate.calls.length;
      await second.records.retry();
      await second.account.settled();
      expect(second.gate.calls.length).toBe(gateCalls); // 送りの試みが、始まってもいない
      second.ops.reply = () => ({ type: 'json' as const, status: 200, body: { ok: true, data: {} } }); // アカウントはある・ログインが使えない形（止めていなければ、新しい匿名を作る道）
      expect(await second.account.sessionProvider.diagnose()).toBe('transient'); // 止めている間の diagnose は、何もせず次に回す
      second.gate.next = undefined;
      expect(second.auth.signIns).toBe(0); // 新しい匿名のアカウントを作っていない
      expect(second.table.inserts).toHaveLength(0);
      expect(second.account.state()).toMatchObject({ phase: 'gone', cleanupPending: true });
      expect((await second.session.read()).status).toBe('session'); // ログインも、そのまま
      await settleNext(second, droid);
    });

    it('U6-R06c: 止めている間に新しい記録を保存する形：受け付けない（discarded）。送らない。次の reread で、正しく片付く', async () => {
      const { droid, second } = await held();
      second.table.onInsert = () => ({ type: 'result', status: 201 });
      expect((await second.records.saveRecord(record('new1'))).outcome).toBe('discarded');
      await second.account.settled();
      expect(second.table.inserts).toHaveLength(0);
      expect(second.auth.signIns).toBe(0);
      expect(JSON.parse(droid.rows()[PENDING_KEY_V2])).toHaveLength(1); // 新しい記録は、保存していない
      await settleNext(second, droid);
    });

    it('U6-R06d: 持ち主の知らせが「受ける」のままだった場合の二重の守り：止めている間に「アカウントがない」を受けても、onAccountGone は何もしない（メモを先に決めない）', async () => {
      const { droid, second } = await held();
      second.records.currentOwner({ userId: USER_A, accepting: true }); // 1 つ目の守り（持ち主を「受けない」にする）が効かなかった形を作る
      second.gate.next = { type: 'gone' };
      await second.records.retry(); // 送りが「アカウントがない」を受け、onAccountGone が呼ばれる
      await second.account.settled();
      second.gate.next = undefined;
      expect(second.account.state()).toMatchObject({ phase: 'gone', cleanupPending: true }); // 何も決めていない
      expect(JSON.parse(droid.rows()[PENDING_KEY_V2])).toHaveLength(1);
      expect((await second.session.read()).status).toBe('session');
      second.records.currentOwner({ accepting: false });
      await settleNext(second, droid); // 次の reread で、正しく片付く
    });

    it('U6-R10a: 止めている間に、2 回目の reread が読めなかった（読みが失敗した）形：止めが外れない。画面は gone のまま・持ち主は「受けない」・記録は送られない・新しい記録は受けない。そのあと読めたら、正しく片付く', async () => {
      const { droid, second } = await held();
      const before = second.account.state();
      droid.faults.failNextGet(ACCOUNT_KEY); // 2 回目の reread の読みが失敗する
      await second.account.reread();
      await second.account.settled();
      expect(second.account.state()).toMatchObject({ phase: 'gone', cleanupPending: true, goneReason: before.goneReason, readStatus: 'unreadable' });
      second.gate.next = FRESH;
      const gateCalls = second.gate.calls.length;
      await second.records.retry();
      await second.account.settled();
      second.gate.next = undefined;
      expect(second.gate.calls.length).toBe(gateCalls); // 送りの試みが始まらない（持ち主が「受けない」のまま）
      expect((await second.records.saveRecord(record('new1'))).outcome).toBe('discarded');
      expect(second.table.inserts).toHaveLength(0);
      expect(second.auth.signIns).toBe(0);
      await settleNext(second, droid); // 読めるようになって、メモで決まる
    });

    it('U6-R10b: 確かめられない reread が 2 回続いた形：止めは続く（gone の理由も同じ）。持ち主は「受けない」のまま', async () => {
      const { droid, second } = await held();
      const before = second.account.state();
      await second.account.reread(); // ops はまだ no_reply：また確かめられない
      await second.account.settled();
      expect(second.account.state()).toMatchObject({ phase: 'gone', cleanupPending: true, goneReason: before.goneReason });
      second.gate.next = FRESH;
      const gateCalls = second.gate.calls.length;
      await second.records.retry();
      second.gate.next = undefined;
      expect(second.gate.calls.length).toBe(gateCalls);
      await settleNext(second, droid);
    });

    it('U6-R11a: 止めている間は、承認のある回復（acknowledgeLoss）も断る（state・session。印の有無によらず failed）。止めは続く', async () => {
      const { droid, second } = await held();
      expect(await second.account.acknowledgeLoss('state')).toEqual({ ok: false, reason: 'failed' });
      expect(await second.account.acknowledgeLoss('session')).toEqual({ ok: false, reason: 'failed' });
      expect(second.account.state()).toMatchObject({ phase: 'gone', cleanupPending: true });
      expect(second.auth.signIns).toBe(0);
      expect((await second.session.read()).status).toBe('session'); // ログインを消していない
      await settleNext(second, droid);
    });

    it('U6-R11b: 止めている間に、通信が戻った知らせ（onNetworkRestored）が来ても、新しい匿名のアカウントを作らない（保存の phase が pending の形）', async () => {
      const { second } = await held('pending'); // 保存の phase が pending なので、止めなければ、新しい匿名を作る道がある
      await second.account.onNetworkRestored();
      await second.account.settled();
      expect(second.auth.signIns).toBe(0);
      expect(second.account.state()).toMatchObject({ phase: 'gone', cleanupPending: true });
      expect((await second.session.read()).status).toBe('session'); // ログインも、そのまま
    });

    it('U6-R12a: 止めが、BR8.3 の道（メモのアカウントがまだある → メモを消す → 記録を捨てて gone）で終わったあと：持ち主・記録の受け付け・送り・はじめるが、ふつうに動く', async () => {
      const { second } = await held();
      second.ops.reply = () => ({ type: 'json' as const, status: 200, body: { ok: true, data: {} } }); // アカウントはある
      await second.account.reread();
      await second.account.settled();
      expect(second.account.state()).toMatchObject({ phase: 'gone', cleanupPending: false });
      expect(second.account.state().operationNote).toBeUndefined();
      expect(second.lines.filter((l) => l.includes('invalid_transition'))).toHaveLength(0);
      expect(await second.account.start()).toEqual({ kind: 'start', status: 'succeeded' }); // はじめるが動く
      expect(second.account.state()).toMatchObject({ phase: 'anonymous' });
      second.gate.next = undefined; // 新しいアカウントのセッションを、ふつうに使う
      second.table.onInsert = () => ({ type: 'result', status: 201 });
      expect((await second.records.saveRecord(record('after1'))).outcome).not.toBe('discarded'); // 新しい記録を受ける
      await second.records.retry();
      await second.account.settled();
      expect(second.table.inserts.length).toBeGreaterThanOrEqual(1); // 送れる
    });

    it('U6-R12b: 止めが、メモの道（消せたと分かる）で終わったあと：はじめるが動き、新しい記録を受けて送れる', async () => {
      const { droid, second } = await held();
      await settleNext(second, droid);
      expect(await second.account.start()).toEqual({ kind: 'start', status: 'succeeded' });
      second.gate.next = undefined; // 新しいアカウントのセッションを、ふつうに使う
      second.table.onInsert = () => ({ type: 'result', status: 201 });
      expect((await second.records.saveRecord(record('after2'))).outcome).not.toBe('discarded');
      await second.records.retry();
      await second.account.settled();
      expect(second.table.inserts.length).toBeGreaterThanOrEqual(1);
    });

    async function flush() {
      for (let i = 0; i < 80; i++) await Promise.resolve();
    }

    /** 読めない起動から、reread が読めた。メモのアカウントを確かめる通信（report_activity）の答えを、止めておく（通信を待つ間の形。R-13） */
    async function blockedReread(storedPhase: 'anonymous' | 'pending' = 'pending') {
      const { droid, second } = await unreadableWithNote({ ...older, kind: 'delete', state: 'unsettled' }, storedPhase);
      let release!: () => void;
      const blocker = new Promise<void>((r) => {
        release = r;
      });
      let entered = false; // メモの確かめの通信（report_activity）の待ちに入った印（R-18）
      const origCall = second.ops.call.bind(second.ops);
      second.ops.call = async (op, body, opts) => {
        if (op === 'report_activity') {
          entered = true;
          await blocker;
        }
        return origCall(op, body, opts);
      };
      second.ops.reply = () => NO_REPLY_OPS;
      const rereading = second.account.reread();
      let finished = false;
      void rereading.then(
        () => {
          finished = true;
        },
        () => {
          finished = true;
        },
      );
      await flush(); // 読みが済み、メモの確かめの通信の待ちに着くまで
      expect(entered).toBe(true); // 待ちに着いた（着いていなければ、以下のテストは「待つ間」を通っていない。R-18）
      expect(finished).toBe(false); // reread は、まだ終わっていない
      return { droid, second, release, rereading };
    }

    it('U6-R13a: 読めてから止めを置くまでの間（メモを確かめる通信を待つ間）に、通信が戻った知らせ（onNetworkRestored）が来ても、新しい匿名のアカウントを作らない（保存の phase が pending）', async () => {
      const { second, release, rereading } = await blockedReread('pending');
      await second.account.onNetworkRestored();
      await second.account.settled();
      expect(second.auth.signIns).toBe(0);
      release();
      await rereading;
      expect(second.auth.signIns).toBe(0);
    });

    it('U6-R13b: 同じ間に、acknowledgeLoss(session) を呼んでも、断る（failed）。ログインを消さず、pending にもしない', async () => {
      const { second, release, rereading } = await blockedReread('pending');
      expect(await second.account.acknowledgeLoss('session')).toEqual({ ok: false, reason: 'failed' });
      expect((await second.session.read()).status).toBe('session');
      expect(second.auth.signIns).toBe(0);
      release();
      await rereading;
    });

    it('U6-R13c: 同じ間の状態：画面は gone・持ち主は「受けない」（送りは始まらない・新しい記録は discarded）。通信の答えが来て決まらなくても、止めのまま', async () => {
      const { second, release, rereading } = await blockedReread('anonymous');
      expect(second.account.state()).toMatchObject({ phase: 'gone', cleanupPending: true });
      const gateCalls = second.gate.calls.length;
      await second.records.retry();
      expect(second.gate.calls.length).toBe(gateCalls); // 送りの試みが、始まっていない
      expect((await second.records.saveRecord(record('mid1'))).outcome).toBe('discarded');
      expect(second.table.inserts).toHaveLength(0);
      release();
      await rereading;
      expect(second.account.state()).toMatchObject({ phase: 'gone', cleanupPending: true }); // 確かめられなかった：止めのまま
    });

    it('U6-R14: linked の形（other_device）：確かめられない reread が 2 回続いても、gone の理由が other_device のまま。そのあと BR8.3 の道で終わっても、保存と画面の goneReason が other_device', async () => {
      const droid = androidLikeStorage();
      const h = createAccountHarness({ android: droid });
      h.auth.linkedProvider = 'google';
      await h.putSession();
      await h.putState({ phase: 'linked', userId: USER_A, linkedProvider: 'google' });
      h.table.onInsert = () => ({ type: 'no_reply' });
      h.gate.next = FRESH;
      await open(h);
      expect(h.account.state()).toMatchObject({ phase: 'linked' });
      await h.records.saveRecord(record('disk1'));
      await h.putState({ phase: 'linked', userId: USER_A, linkedProvider: 'google', operationNote: { ...older, kind: 'delete', state: 'unsettled' } });
      droid.faults.failNextGet(ACCOUNT_KEY);
      await h.account.reread(); // 読めない（メモリは linked のまま）
      h.gate.next = { type: 'gone' };
      await h.records.retry(); // 送りが「アカウントがない」を受ける：読めない起動なので、メモリだけ gone（理由は、メモリの linked から other_device）
      await flush();
      await h.account.settled();
      h.gate.next = FRESH;
      expect(h.account.state()).toMatchObject({ phase: 'gone', goneReason: 'other_device', cleanupPending: true });
      h.ops.reply = () => NO_REPLY_OPS;
      await h.account.reread(); // 1 回目：読めた・確かめられない
      await h.account.settled();
      await h.account.reread(); // 2 回目：また確かめられない
      await h.account.settled();
      expect(h.account.state()).toMatchObject({ phase: 'gone', goneReason: 'other_device', cleanupPending: true });
      h.ops.reply = () => ({ type: 'json' as const, status: 200, body: { ok: true, data: {} } }); // アカウントはある → メモを消して、BR8.3
      await h.account.reread();
      await h.account.settled();
      expect(h.account.state()).toMatchObject({ phase: 'gone', goneReason: 'other_device', cleanupPending: false });
      expect(JSON.parse(droid.rows()[ACCOUNT_KEY])).toMatchObject({ phase: 'gone', goneReason: 'other_device' });
    });

    it('U6-R15: reread は 1 本にまとめる：走っている間の 2 回目は、同じ約束（promise）を返す。終わったあとの 3 回目は、新しく読む', async () => {
      const { second, release, rereading } = await blockedReread('anonymous');
      const again = second.account.reread();
      expect(again).toBe(rereading);
      release();
      await rereading;
      const third = second.account.reread();
      expect(third).not.toBe(rereading);
      await third;
    });

    it('U6-R16: 読みを待つ間に「アカウントがない」を受けて片付けが始まる形（読む前は、片付けの途中でない）：読みが ok で返ったあと、止めが置かれる。持ち主は「受けない」・画面は gone・gone の理由は保たれる', async () => {
      const droid = androidLikeStorage();
      const h = createAccountHarness({ android: droid });
      await h.putSession();
      await h.putState({ phase: 'anonymous', userId: USER_A, operationNote: { ...older, kind: 'delete', state: 'unsettled' } });
      h.table.onInsert = () => ({ type: 'no_reply' });
      h.gate.next = FRESH;
      droid.faults.failNextGet(ACCOUNT_KEY);
      await open(h); // 読めない起動（片付けの途中ではない）
      expect(h.account.state()).toMatchObject({ readStatus: 'unreadable', cleanupPending: false });
      h.records.currentOwner({ userId: USER_A, accepting: true });
      await h.records.saveRecord(record('x1')); // 送れていない記録（持ち主 USER_A）
      let release!: () => void;
      const blocker = new Promise<void>((r) => {
        release = r;
      });
      const origRead = h.padded.read.bind(h.padded);
      h.padded.read = async (key) => {
        if (key === ACCOUNT_KEY) await blocker; // reread の読みを待たせる
        return origRead(key);
      };
      const rereading = h.account.reread();
      let finished = false;
      void rereading.then(() => {
        finished = true;
      });
      await flush();
      expect(finished).toBe(false); // 読みを待っている
      h.gate.next = { type: 'gone' };
      await h.records.retry(); // 読みを待つ間に、送りが「アカウントがない」を受ける → 読めない起動：片付けが始まる（メモリだけ gone）
      await flush();
      expect(h.account.state()).toMatchObject({ phase: 'gone', cleanupPending: true });
      h.gate.next = FRESH;
      h.ops.reply = () => NO_REPLY_OPS; // メモは、確かめられない
      release();
      await rereading;
      await h.account.settled();
      // 読みが ok で返り、メモリは保存の中身（anonymous・userId・メモ）になったが、画面と持ち主は gone のまま
      expect(h.account.state()).toMatchObject({ phase: 'gone', goneReason: 'inactive', cleanupPending: true });
      const gateCalls = h.gate.calls.length;
      await h.records.retry();
      expect(h.gate.calls.length).toBe(gateCalls); // 送りの試みが始まらない（持ち主が「受けない」）
      expect((await h.records.saveRecord(record('x2'))).outcome).toBe('discarded');
    });

    it('U6-R21a: linked の形（other_device）で、読みを待つ間に「アカウントがない」を受けて片付けが始まる：読みが ok で返ったあとも、gone の理由は other_device のまま（inactive に落ちない）', async () => {
      const droid = androidLikeStorage();
      const h = createAccountHarness({ android: droid });
      h.auth.linkedProvider = 'google';
      await h.putSession();
      await h.putState({ phase: 'linked', userId: USER_A, linkedProvider: 'google', operationNote: { ...older, kind: 'delete', state: 'unsettled' } });
      h.table.onInsert = () => ({ type: 'no_reply' });
      h.gate.next = FRESH;
      droid.faults.failNextGet(ACCOUNT_KEY);
      await open(h); // 読めない起動（片付けの途中ではない。メモリは、セッションから作った linked）
      expect(h.account.state()).toMatchObject({ phase: 'linked', readStatus: 'unreadable', cleanupPending: false });
      h.records.currentOwner({ userId: USER_A, accepting: true });
      await h.records.saveRecord(record('x1'));
      let release!: () => void;
      const blocker = new Promise<void>((r) => {
        release = r;
      });
      const origRead = h.padded.read.bind(h.padded);
      h.padded.read = async (key) => {
        if (key === ACCOUNT_KEY) await blocker;
        return origRead(key);
      };
      const rereading = h.account.reread();
      await flush();
      h.gate.next = { type: 'gone' };
      await h.records.retry(); // 読みを待つ間に、送りが「アカウントがない」を受ける → 片付けが始まる（理由は、メモリの linked から other_device）
      await flush();
      expect(h.account.state()).toMatchObject({ phase: 'gone', goneReason: 'other_device', cleanupPending: true });
      h.gate.next = FRESH;
      h.ops.reply = () => NO_REPLY_OPS; // メモは、確かめられない
      release();
      await rereading;
      await h.account.settled();
      expect(h.account.state()).toMatchObject({ phase: 'gone', goneReason: 'other_device', cleanupPending: true });
    });

    it('U6-R19: 読みを待つ間に「アカウントがない」を受けて片付けが始まる形：読みが返って、メモリが保存の中身（anonymous）に置きかわった直後から止めを置くまでの間も、画面の知らせは gone のまま', async () => {
      const droid = androidLikeStorage();
      const h = createAccountHarness({ android: droid });
      await h.putSession();
      await h.putState({ phase: 'anonymous', userId: USER_A, operationNote: { ...older, kind: 'delete', state: 'unsettled' } });
      h.table.onInsert = () => ({ type: 'no_reply' });
      h.gate.next = FRESH;
      droid.faults.failNextGet(ACCOUNT_KEY);
      await open(h); // 読めない起動（片付けの途中ではない）
      h.records.currentOwner({ userId: USER_A, accepting: true });
      await h.records.saveRecord(record('x1'));
      let release!: () => void;
      const blocker = new Promise<void>((r) => {
        release = r;
      });
      const samples: Array<{ phase: string; cleanupPending: boolean }> = [];
      const sampleTicks = async () => {
        for (let i = 0; i < 16; i++) {
          const s = h.account.state();
          samples.push({ phase: s.phase, cleanupPending: s.cleanupPending });
          await Promise.resolve();
        }
      };
      const origRead = h.padded.read.bind(h.padded);
      h.padded.read = async (key) => {
        if (key === ACCOUNT_KEY) await blocker; // reread の読みを待たせる
        const read = await origRead(key);
        if (key === ACCOUNT_KEY) void sampleTicks(); // 読みが返り、メモリが置きかわる前後の数 tick を、毎回の tick で見る
        return read;
      };
      const rereading = h.account.reread();
      await flush();
      h.gate.next = { type: 'gone' };
      await h.records.retry(); // 読みを待つ間に、送りが「アカウントがない」を受ける → 読めない起動：片付けが始まる（メモリだけ gone）
      await flush();
      expect(h.account.state()).toMatchObject({ phase: 'gone', cleanupPending: true });
      h.gate.next = FRESH;
      h.ops.reply = () => NO_REPLY_OPS;
      release();
      await rereading;
      await h.account.settled();
      expect(samples.length).toBeGreaterThan(0);
      expect(samples.filter((s) => s.phase !== 'gone')).toEqual([]); // どの tick でも、anonymous に見えない
      expect(samples.every((s) => s.cleanupPending)).toBe(true);
    });

    it('U6-R17: 止める前に始まった acknowledgeLoss(session) が、待つ間に置かれた止めを見て、ログインを消さずに failed を返す', async () => {
      const { second } = await unreadableWithNote({ ...older, kind: 'delete', state: 'unsettled' }, 'pending'); // まだ止めてはいない（片付けの途中の unreadable）
      let release!: () => void;
      const blocker = new Promise<void>((r) => {
        release = r;
      });
      second.padded.health = () => [{ key: SESSION_KEY, nulls: 0 }] as unknown as ReturnType<typeof second.padded.health>; // session の印がある形
      const origSettled = second.padded.whenMarksSettled.bind(second.padded);
      second.padded.whenMarksSettled = async () => {
        await blocker; // 印の書き込みの待ち（ここで、止めが置かれる）
        return origSettled();
      };
      const acknowledging = second.account.acknowledgeLoss('session'); // 止めの前に始まる
      await flush();
      second.ops.reply = () => NO_REPLY_OPS;
      await second.account.reread(); // 読めた・メモを確かめられない → 止めが置かれる
      await flush(); // （`settled()` は、保存の列が印の待ちを待つので、ここでは呼ばない）
      expect(second.account.state()).toMatchObject({ phase: 'gone', cleanupPending: true });
      release();
      expect(await acknowledging).toEqual({ ok: false, reason: 'failed' });
      expect((await second.session.read()).status).toBe('session'); // ログインを消していない
      expect(second.auth.signIns).toBe(0);
    });

    it('U6-R21b: 印が保存できていない形（hasUnsavedMarks が真）で、印を外す（padded.acknowledge）のを待つ間に止めが置かれた：ログインを消さずに failed を返す', async () => {
      const { second } = await unreadableWithNote({ ...older, kind: 'delete', state: 'unsettled' }, 'pending'); // まだ止めてはいない（片付けの途中の unreadable）
      let release!: () => void;
      const blocker = new Promise<void>((r) => {
        release = r;
      });
      second.padded.health = () => [{ key: SESSION_KEY, nulls: 0 }] as unknown as ReturnType<typeof second.padded.health>; // session の印がある形
      second.padded.hasUnsavedMarks = () => true; // 印が保存できていない形：先に印を外す道に入る
      let acknowledgeEntered = false;
      const origAck = second.padded.acknowledge.bind(second.padded);
      second.padded.acknowledge = async (key) => {
        acknowledgeEntered = true;
        await blocker; // 印を外す待ち（ここで、止めが置かれる）
        return origAck(key);
      };
      const acknowledging = second.account.acknowledgeLoss('session'); // 止めの前に始まる
      await flush();
      expect(acknowledgeEntered).toBe(true); // 印を外す待ちに着いた（着いていなければ、このテストは対象の道を通っていない）
      second.ops.reply = () => NO_REPLY_OPS;
      await second.account.reread(); // 読めた・メモを確かめられない → 止めが置かれる
      await flush();
      expect(second.account.state()).toMatchObject({ phase: 'gone', cleanupPending: true });
      release();
      expect(await acknowledging).toEqual({ ok: false, reason: 'failed' });
      expect((await second.session.read()).status).toBe('session'); // ログインを消していない
      expect(second.auth.signIns).toBe(0);
    });

    it('U6-HELD-OPS: 止めている間は、つなぐ・戻す・消すも network（メモを確かめに行かない。アカウントが「ある」と答えが来る形でも、止めが先）', async () => {
      const { second } = await held();
      second.ops.reply = () => ({ type: 'json' as const, status: 200, body: { ok: true, data: {} } }); // 止めていなければ、メモを確かめて消し、操作が進む形
      const opsBefore = second.ops.calls.length;
      const network = { status: 'failed', error: { kind: 'network' } };
      expect(await second.account.link('google')).toMatchObject(network);
      expect(await second.account.restoreFromWelcome('google')).toMatchObject(network);
      expect(await second.account.restoreIntoLinked('google')).toMatchObject(network);
      expect(await second.account.deleteAccount()).toMatchObject(network);
      expect(second.ops.calls.length).toBe(opsBefore); // 確かめにも、頼みにも行っていない
      expect(second.account.state()).toMatchObject({ phase: 'gone', cleanupPending: true });
      expect(second.account.state().operationNote).toMatchObject({ kind: 'delete' }); // メモは、そのまま
    });

    it('U6-HELD-FG: 止めている間に、前面に戻った（checkOnForeground）：何も決めない。メモも消さない。ログインも消さない', async () => {
      const { second } = await held();
      second.ops.reply = () => ({ type: 'json' as const, status: 200, body: { ok: true, data: {} } });
      const opsBefore = second.ops.calls.length;
      await second.account.checkOnForeground();
      await second.account.settled();
      expect(second.ops.calls.length).toBe(opsBefore);
      expect(second.account.state()).toMatchObject({ phase: 'gone', cleanupPending: true });
      expect(second.account.state().operationNote).toMatchObject({ kind: 'delete' });
      expect((await second.session.read()).status).toBe('session');
    });

    it('U6-R07: 止めている間の start() は network（新しいアカウントを作らない。invalid_request ではない）', async () => {
      const { second } = await held();
      expect(await second.account.start()).toEqual({ kind: 'start', status: 'failed', error: { kind: 'network' } });
      expect(second.auth.signIns).toBe(0);
    });

    /** 保存が pending・ログインが残る・まだ決まっていないメモ。通信のない所で開く（メモを確かめられない）→ 通信が戻る */
    it.each([
      ['delete', { ...older, kind: 'delete' as const, state: 'unsettled' as const }],
      ['merge', { ...older, kind: 'merge' as const, state: 'unsettled' as const }],
    ])('U6-R23b: 保存が pending で、決まっていない %s のメモ：通信のない所で開いても、通信が戻っても、新しい匿名のアカウントを作らない。通信が戻ったときにメモが決まって、S0（not_started）に戻る', async (_name, note) => {
      const h = createAccountHarness();
      await h.putSession();
      await h.putState({ phase: 'pending', operationNote: note });
      h.table.onInsert = () => ({ type: 'no_reply' });
      h.account.onDeviceDeleted(() => undefined); // 「この端末で消した」の聞き手（いないと、メモは手順 6 で消えず、残る）
      h.gate.next = { type: 'transient' }; // 通信がない：メモのアカウントを確かめられない
      await open(h);
      expect(h.account.state()).toMatchObject({ phase: 'pending' });
      expect(h.account.state().operationNote).toMatchObject({ kind: note.kind }); // メモは残る
      expect(h.auth.signIns).toBe(0);

      await h.account.onNetworkRestored(); // まだ確かめられない（窓口は transient のまま）
      await h.account.settled();
      expect(h.auth.signIns).toBe(0); // 作り直さない（メモが決まる前に、新しい匿名のアカウントを作らない）
      expect(h.account.state()).toMatchObject({ phase: 'pending' });

      h.gate.next = { type: 'gone' }; // 通信が戻って、メモのアカウントは、もうない
      await h.account.onNetworkRestored();
      await h.account.settled();
      expect(h.auth.signIns).toBe(0);
      expect(h.account.state()).toMatchObject({ phase: 'not_started' }); // S0 に戻る
      expect(h.account.state().operationNote).toBeUndefined(); // メモは終わった
      expect(h.lines.filter((l) => l.includes('invalid_transition'))).toHaveLength(0);
    });

    it('U6-R31a: 前面に戻ったときの確かめが、メモのアカウントを確かめている最中に、通信が戻った知らせが来ても、メモの決めは 1 回だけ（「この端末で消した」の知らせは 1 回。確かめの頼みも 1 回）', async () => {
      const h = createAccountHarness();
      await h.putSession();
      await h.putState({ phase: 'anonymous', userId: USER_A, operationNote: { ...older, kind: 'delete', state: 'unsettled' } });
      h.table.onInsert = () => ({ type: 'no_reply' });
      const deleted = jest.fn();
      h.account.onDeviceDeleted(deleted);
      h.gate.next = { type: 'transient' }; // 開いたときは、確かめられない（メモが残る）
      await open(h);
      expect(h.account.state().operationNote).toMatchObject({ kind: 'delete' });
      let release!: () => void;
      const blocker = new Promise<void>((r) => {
        release = r;
      });
      const origCall = h.ops.call.bind(h.ops);
      let activityCalls = 0;
      let entered = false;
      h.ops.call = async (op, body, opts) => {
        if (op === 'report_activity') {
          activityCalls += 1;
          entered = true;
          await blocker; // メモのアカウントの確かめの返事を待たせる
        }
        return origCall(op, body, opts);
      };
      h.gate.next = FRESH;
      h.ops.reply = () => goneReply;
      const foreground = h.account.checkOnForeground(); // メモのアカウントを確かめている最中
      await flush();
      expect(entered).toBe(true); // 確かめの待ちに着いた（着いていなければ、このテストは重なりを通っていない）
      const networkRestored = h.account.onNetworkRestored(); // 通信が戻った知らせ
      await flush();
      release();
      await Promise.all([foreground, networkRestored]);
      await h.account.settled();
      expect(deleted).toHaveBeenCalledTimes(1); // 知らせは 1 回
      expect(activityCalls).toBe(1); // 確かめの頼みも 1 回
      expect(h.account.state()).toMatchObject({ phase: 'not_started' });
      expect(h.lines.filter((l) => l.includes('invalid_transition'))).toHaveLength(0);
    });

    it('U6-R31b: pending で、開いたときの作り直しの最中に通信が戻った知らせが来ても、新しい匿名のアカウントは 1 つだけ', async () => {
      const h = createAccountHarness();
      await h.putState({ phase: 'pending' });
      let release!: () => void;
      const blocker = new Promise<void>((r) => {
        release = r;
      });
      const origSignIn = h.auth.signInResult;
      h.auth.signInResult = async () => {
        await blocker; // サインインの返事を待たせる
        return origSignIn();
      };
      const opening = h.account.checkOnOpen(); // 作り直し（サインイン）の最中
      await flush();
      expect(h.auth.signIns).toBe(1); // 作り直しの待ちに着いた
      const networkRestored = h.account.onNetworkRestored();
      await flush();
      release();
      await Promise.all([opening, networkRestored]);
      await h.account.settled();
      expect(h.auth.signIns).toBe(1); // 2 つ目を作っていない
      expect(h.account.state()).toMatchObject({ phase: 'anonymous' });
    });

    it('U6-R31c: 通信のない所で「はじめる」を押し、返事を待つ間に通信が戻った知らせが来ても、取りこぼさない：「はじめる」が終わったあとに、作り直しが 1 回走る', async () => {
      const h = createAccountHarness();
      await open(h); // not_started
      let release!: () => void;
      const blocker = new Promise<void>((r) => {
        release = r;
      });
      let calls = 0;
      const origSignIn = h.auth.signInResult;
      h.auth.signInResult = async () => {
        calls += 1;
        if (calls === 1) {
          await blocker; // 1 回目のサインインの返事を待たせる
          return { reply: { type: 'no_reply' } }; // 通信がない
        }
        return origSignIn();
      };
      const starting = h.account.start();
      await flush();
      expect(calls).toBe(1); // 返事の待ちに着いた
      await h.account.onNetworkRestored(); // 待つ間に、通信が戻った知らせ（操作が走っているので、すぐには動かない）
      expect(calls).toBe(1);
      release();
      expect(await starting).toMatchObject({ kind: 'start' }); // 「はじめる」は、通信がないので pending に進んで終わる（エラーは出さない）
      await h.account.settled();
      expect(calls).toBe(2); // 通信が戻った知らせを取りこぼさず、作り直しが 1 回走った
      expect(h.account.state()).toMatchObject({ phase: 'anonymous' });
    });

    it('U6-R08: 保存の phase が pending で、「消せた」の印のあるメモ（M54 の形 (b)）：止まらずに片付く。表の pending → not_started で S0 に戻り・警告なし・ログインを消し・メモを消す', async () => {
      const h = createAccountHarness();
      await h.putSession();
      await h.putState({ phase: 'pending', operationNote: { ...older, kind: 'delete', state: 'unsettled', serverConfirmed: true } });
      h.table.onInsert = () => ({ type: 'no_reply' });
      const deleted = jest.fn();
      h.account.onDeviceDeleted(deleted);
      await open(h);
      expect(h.lines.filter((l) => l.includes('invalid_transition'))).toHaveLength(0); // 表にない pending>not_started を、書こうとしない
      expect(h.account.state()).toMatchObject({ phase: 'not_started', cleanupPending: false });
      expect(h.account.state().operationNote).toBeUndefined();
      expect((await h.session.read()).status).toBe('none'); // 片付いた：ログインを消した
      expect(deleted).toHaveBeenCalledTimes(1);
    });
  });
});

describe('U6 XT-01・XT-02 readStatus と reread（C-A1・C-A2）', () => {
  it('U6-XT-01: account のどの知らせにも readStatus がある。読めない起動で unreadable。読めたら ok に戻る', async () => {
    const seed = createAccountHarness();
    await seed.putState({ phase: 'not_started' });
    const h = reopen(seed, (s) => s.faults.unreadableFiles.add(ACCOUNT_KEY));
    await open(h);
    expect(h.views.length).toBeGreaterThan(0);
    expect(h.views.every((v) => v.readStatus === 'ok' || v.readStatus === 'unreadable')).toBe(true);
    expect(lastView(h).readStatus).toBe('unreadable');
    expect(h.views.every((v) => typeof v.cleanupPending === 'boolean')).toBe(true);

    const healed = reopen(seed);
    await open(healed);
    expect(lastView(healed).readStatus).toBe('ok');
  });

  it('U6-XT-01: 状態が unreadable のとき、phase は使わない約束（U7 は readStatus を先に見る）。読めない起動の「はじめる」「つなぐ」などは network', async () => {
    const seed = createAccountHarness();
    await seed.putState({ phase: 'linked', userId: USER_A, linkedProvider: 'apple' });
    const h = reopen(seed, (s) => s.faults.unreadableFiles.add(ACCOUNT_KEY));
    await open(h);
    expect(h.account.state().readStatus).toBe('unreadable');
    expect((await h.account.start()).error?.kind).toBe('network');
  });

  it('U6-XT-02: reread() は、読むだけで書かない。1 回呼ぶと、保存を読むのは 1 回。結果は知らせで届く', async () => {
    const seed = createAccountHarness();
    await seed.putState({ phase: 'not_started' });
    const h = reopen(seed, (s) => s.faults.unreadableFiles.add(ACCOUNT_KEY));
    await open(h);
    h.storage.faults.unreadableFiles.delete(ACCOUNT_KEY);
    const reads = countCalls(h.storage, 'getItem', ACCOUNT_KEY);
    const writes = h.storage.calls.filter((c) => c.op === 'setItem').length;
    const before = h.views.length;
    await h.account.reread();
    expect(countCalls(h.storage, 'getItem', ACCOUNT_KEY)).toBe(reads + 1); // 1 回だけ読む
    expect(h.storage.calls.filter((c) => c.op === 'setItem').length).toBe(writes); // reread は書かない
    expect(h.views.length).toBeGreaterThan(before); // 結果は知らせで届く
    await h.account.settled();
  });

  it('U6-XT-02: 読めないまま（iOS は、2 回目の読みが null）の reread は、unreadable のまま。ok に戻さない', async () => {
    const seed = createAccountHarness();
    await seed.putState({ phase: 'not_started' });
    const h = reopen(seed, (s) => s.faults.unreadableFiles.add(ACCOUNT_KEY));
    await open(h);
    await h.account.reread();
    expect(h.account.state().readStatus).toBe('unreadable');
    await h.account.reread();
    expect(h.account.state().readStatus).toBe('unreadable');
  });

  it('U6-XT-02: 読めたあと（ok）の reread は、開いたときの確かめを続ける（セッションがあれば、使ったことを知らせる）', async () => {
    const seed = createAccountHarness();
    await seed.putSession();
    await seed.putState({ phase: 'anonymous', userId: USER_A });
    const h = reopen(seed);
    await h.account.reread();
    await h.account.settled();
    expect(h.ops.calls.map((c) => c.op)).toEqual(['report_activity']);
  });
});

describe('U6 UT-39 使われないアカウントを消す期間（2 年）', () => {
  it('U6-UT-39: 2 年の数は 1 か所（policy）にある：730 日', () => {
    expect(INACTIVE_PERIOD_MS).toBe(730 * DAY);
  });

  async function anonymousWithoutSession(lastServerContactAt: number | undefined, nowOffset = 0) {
    const seed = createAccountHarness();
    await seed.putState({ phase: 'anonymous', userId: USER_A, ...(lastServerContactAt !== undefined ? { lastServerContactAt } : {}) });
    const h = reopen(seed, undefined, { time: seed.clock.t + nowOffset });
    h.auth.signInResult = async () => ({ reply: { type: 'no_reply' } }); // 作り直しは、通信なし
    await h.records.init();
    return h;
  }

  it('U6-UT-39: 2 年に 1 日足りないとき（セッションなし）：pending（BR9.2）で、新しい匿名へ記録を送る。捨てない', async () => {
    const t = 1_800_000_000_000;
    const h = await anonymousWithoutSession(t - INACTIVE_PERIOD_MS + DAY, 0);
    h.clock.t = t;
    await open(h);
    expect(h.account.state()).toMatchObject({ phase: 'pending' });
    expect(h.account.state().goneReason).toBeUndefined();
  });

  it('U6-UT-39: 2 年と 1 日のとき：inactive（M27）で gone。置いていた記録を捨てる', async () => {
    const t = 1_800_000_000_000;
    const seed = createAccountHarness({ time: t });
    await seed.putState({ phase: 'anonymous', userId: USER_A, lastServerContactAt: t - INACTIVE_PERIOD_MS - DAY });
    seed.table.onInsert = () => ({ type: 'no_reply' });
    seed.gate.next = { type: 'fresh', accessToken: 't', userId: USER_A, expiresAt: 0 };
    await seed.account.checkOnOpen(); // セッションがなく、期間を過ぎている
    await seed.account.settled();
    expect(seed.account.state()).toMatchObject({ phase: 'gone', goneReason: 'inactive' });
  });

  it('U6-UT-39: lastServerContactAt がないときは、過ぎていないとみる（pending）', async () => {
    const seed = createAccountHarness();
    await seed.putState({ phase: 'anonymous', userId: USER_A });
    seed.auth.signInResult = async () => ({ reply: { type: 'no_reply' } });
    await open(seed);
    expect(seed.account.state().phase).toBe('pending');
  });

  it('U6-UT-39: report_activity が account_gone：anonymous なら inactive（M27）、linked なら other_device（M26）。記録を捨て、ログインを消す', async () => {
    for (const [stored, reason] of [
      [{ phase: 'anonymous', userId: USER_A }, 'inactive'],
      [{ phase: 'linked', userId: USER_A, linkedProvider: 'apple' }, 'other_device'],
    ] as Array<[DeviceAccount, string]>) {
      const seed = createAccountHarness();
      await seed.putSession();
      await seed.putState(stored);
      seed.auth.linksResult = () => ({ reply: { type: 'ok' }, userId: USER_A, provider: stored.linkedProvider });
      seed.ops.reply = () => goneReply;
      await open(seed);
      expect(seed.account.state()).toMatchObject({ phase: 'gone', goneReason: reason });
      expect((await seed.session.read()).status).toBe('none');
    }
  });

  it('U6-UT-39: ambiguous（見分けられない返事）で、鍵の期限が切れていて確かめられないとき：anonymous は 2 年を過ぎていれば gone（inactive）、過ぎていなければ BR9.2。linked は BR9.3（session_lost）', async () => {
    const t = 1_800_000_000_000;
    const make = async (stored: DeviceAccount) => {
      const h = createAccountHarness({ time: t });
      await h.putSession({ expiresInSec: -60 }); // 鍵の期限が切れている
      await h.putState(stored);
      h.gate.next = { type: 'ambiguous' };
      h.auth.signInResult = async () => ({ reply: { type: 'no_reply' } });
      return h;
    };
    const old = await make({ phase: 'anonymous', userId: USER_A, lastServerContactAt: t - INACTIVE_PERIOD_MS - DAY });
    await open(old);
    expect(old.account.state()).toMatchObject({ phase: 'gone', goneReason: 'inactive' });
    expect(old.ops.calls).toHaveLength(0); // 期限が切れていて、送れない

    const young = await make({ phase: 'anonymous', userId: USER_A, lastServerContactAt: t - DAY });
    await open(young);
    expect(young.account.state().phase).toBe('pending');

    const linked = await make({ phase: 'linked', userId: USER_A, linkedProvider: 'google', lastServerContactAt: t - INACTIVE_PERIOD_MS - DAY });
    await open(linked);
    expect(linked.account.state()).toMatchObject({ phase: 'not_started', goneReason: 'session_lost' });
  });

  it('U6-UT-39: ambiguous で、今の鍵が使えるとき：report_activity で確かめる。account_gone なら gone、できたら「ログインの情報が使えない」（BR9.2・BR9.3）、一時のまちがいなら何も変えない', async () => {
    const run = async (reply: ReturnType<AccountHarness['ops']['reply']>, stored: DeviceAccount) => {
      const h = createAccountHarness();
      await h.putSession({ expiresInSec: 3000 });
      await h.putState(stored);
      h.gate.next = { type: 'ambiguous' };
      h.ops.reply = (_op, token) => (token ? reply : { type: 'no_reply' });
      h.auth.signInResult = async () => ({ reply: { type: 'no_reply' } });
      await open(h);
      return h;
    };
    const anon: DeviceAccount = { phase: 'anonymous', userId: USER_A, lastServerContactAt: NOW_T() };
    const gone = await run(goneReply, anon);
    expect(gone.account.state()).toMatchObject({ phase: 'gone', goneReason: 'inactive' });
    expect(gone.ops.calls[0].accessToken).toBeDefined(); // 今のアクセスの鍵で確かめた

    const ok = await run({ type: 'json', status: 200, body: { ok: true, data: {} } }, anon);
    expect(ok.account.state().phase).toBe('pending'); // BR9.2

    const linkedOk = await run(
      { type: 'json', status: 200, body: { ok: true, data: {} } },
      { phase: 'linked', userId: USER_A, linkedProvider: 'apple' },
    );
    expect(linkedOk.account.state()).toMatchObject({ phase: 'not_started', goneReason: 'session_lost' }); // BR9.3

    const transient = await run({ type: 'no_reply' }, anon);
    expect(transient.account.state().phase).toBe('anonymous'); // 何も変えない
  });

  it('U6-UT-39: transient（更新の一時のまちがい）：何も変えない。セッションも消さない', async () => {
    const h = createAccountHarness();
    await h.putSession({ expiresInSec: 30 });
    await h.putState({ phase: 'anonymous', userId: USER_A });
    h.gate.next = { type: 'transient' };
    await open(h);
    expect(h.account.state().phase).toBe('anonymous');
    expect((await h.session.read()).status).toBe('session');
    expect(h.ops.calls).toHaveLength(0);
  });
});

function NOW_T(): number {
  return 1_800_000_000_000;
}

describe('U6 UT-36 操作（はじめる）と作り直し（BR1.3・BR2.x・BR10.1）', () => {
  it('U6-UT-36: 「はじめる」：匿名のサインインは 1 回。できたら anonymous。持ち主のない記録に持ち主が入る。2 度押しは 1 つの結果を、どちらにも返す', async () => {
    const h = createAccountHarness({ time: NOW_T() });
    await open(h);
    h.records.currentOwner({ accepting: true }); // 持ち主なしの記録を受ける状態にしてから、置く
    h.table.onInsert = () => ({ type: 'no_reply' });
    await h.records.saveRecord(record('c1'));
    expect(h.records.pendingRecords()[0].ownerUserId).toBeUndefined(); // 始める前は、持ち主がない
    const [a, b] = await Promise.all([h.account.start(), h.account.start()]);
    expect(a).toEqual({ kind: 'start', status: 'succeeded' });
    expect(b).toEqual(a);
    expect(h.auth.signIns).toBe(1);
    expect(h.account.state()).toMatchObject({ phase: 'anonymous', userId: 'user-new', lastServerContactAt: NOW_T() });
    await h.account.settled();
    expect(h.records.pendingRecords()[0].ownerUserId).toBe('user-new'); // 持ち主が入った
  });

  it('U6-UT-36: 通信がない・時間切れ（返事がない）：pending にして「できた」。匿名のサインインは 1 回で、送り直さない。記録は持ち主なしで置く', async () => {
    const h = createAccountHarness();
    await open(h);
    h.auth.signInResult = async () => ({ reply: { type: 'no_reply' } });
    const out = await h.account.start();
    expect(out).toEqual({ kind: 'start', status: 'succeeded' });
    expect(h.account.state().phase).toBe('pending');
    expect(h.auth.signIns).toBe(1);
    h.table.onInsert = () => ({ type: 'no_reply' });
    expect((await h.records.saveRecord(record('c1'))).outcome).toBe('kept');
    expect(h.records.pendingRecords()[0].ownerUserId).toBeUndefined();
  });

  it('U6-UT-36: 作れる数の上限（rate_limited）：failed・rate_limited。状態は not_started のまま。もう一度「はじめる」を呼べる', async () => {
    const h = createAccountHarness();
    await open(h);
    h.auth.signInResult = async () => ({ reply: { type: 'error', status: 429, code: 'over_request_rate_limit' } });
    expect(await h.account.start()).toEqual({ kind: 'start', status: 'failed', error: { kind: 'rate_limited' } });
    expect(h.account.state().phase).toBe('not_started');
    expect(await h.account.start()).toEqual({ kind: 'start', status: 'failed', error: { kind: 'rate_limited' } });
    expect(h.auth.signIns).toBe(2);
  });

  it('U6-UT-36: セッションを端末に置けなかった（サーバーにはできた）：pending に倒す（BR2.2）。gone からの「はじめる」も同じ', async () => {
    const h = createAccountHarness();
    await open(h);
    h.auth.signInResult = async () => ({ reply: { type: 'ok' }, userId: 'user-x', sessionSaved: false });
    expect((await h.account.start()).status).toBe('succeeded');
    expect(h.account.state().phase).toBe('pending');

    const g = createAccountHarness();
    await g.putState({ phase: 'gone', goneReason: 'inactive' });
    await open(g);
    expect((await g.account.start()).status).toBe('succeeded');
    expect(g.account.state()).toMatchObject({ phase: 'anonymous', goneReason: undefined });
  });

  it('U6-UT-36: anonymous など、始められない状態での「はじめる」は invalid_request（状態を変えない）', async () => {
    const h = createAccountHarness();
    await h.putSession();
    await h.putState({ phase: 'anonymous', userId: USER_A });
    await open(h);
    expect((await h.account.start()).error?.kind).toBe('invalid_request');
    expect(h.auth.signIns).toBe(0);
  });

  it('U6-UT-36: pending の作り直し：開いたときは retryAfter にかかわらず 1 回。上限に当たったら retryAfter ＝ 今 ＋ 1 時間。前面に戻る・通信が戻ったときは、retryAfter まで頼まない', async () => {
    const t = NOW_T();
    const h = createAccountHarness({ time: t });
    await h.putState({ phase: 'pending', retryAfter: t + 30 * 60 * 1000 });
    h.auth.signInResult = async () => ({ reply: { type: 'error', status: 429 } });
    await open(h); // 開いたとき：retryAfter 前でも 1 回
    expect(h.auth.signIns).toBe(1);
    expect(h.account.state().retryAfter).toBe(t + RECREATE_AFTER_MS);
    await h.account.checkOnForeground(); // retryAfter 前：頼まない
    await h.account.onNetworkRestored();
    expect(h.auth.signIns).toBe(1);
    h.clock.t = t + RECREATE_AFTER_MS + 1;
    h.auth.signInResult = async () => {
      await h.session.write(JSON.stringify({ access_token: 'a', refresh_token: 'r', expires_at: 9e9, user: { id: 'user-new' } }));
      return { reply: { type: 'ok' }, userId: 'user-new', sessionSaved: true };
    };
    await h.account.onNetworkRestored(); // retryAfter を過ぎた
    await h.account.settled();
    expect(h.auth.signIns).toBe(2);
    expect(h.account.state()).toMatchObject({ phase: 'anonymous', userId: 'user-new' });
  });

  it('U6-UT-36: pending で、匿名のセッションがある（作り直しが済んだのに、状態を書く前に閉じた）：anonymous にして、持ち主を入れて送る（BR1.5 の (3)）', async () => {
    const h = createAccountHarness();
    await h.putSession();
    await h.putState({ phase: 'pending' });
    await open(h);
    expect(h.account.state()).toMatchObject({ phase: 'anonymous', userId: USER_A });
  });

  it('U6-UT-36: 前面に戻ったとき、走っている操作があれば何もしない。操作が終わってから 1 回だけ確かめる（BR10.2）', async () => {
    const h = createAccountHarness();
    await open(h);
    let release!: () => void;
    let first = true;
    h.auth.signInResult = () => {
      if (!first) return { reply: { type: 'no_reply' } }; // 操作のあとの確かめの作り直しは、止めない
      first = false;
      return new Promise((resolve) => {
        release = () => resolve({ reply: { type: 'no_reply' } });
      });
    };
    const starting = h.account.start();
    await Promise.resolve();
    await h.account.checkOnForeground(); // 走っている間：何もしない
    await h.account.checkOnForeground(); // もう 1 回呼んでも、あとで 1 回
    expect(h.ops.calls).toHaveLength(0);
    release();
    await starting;
    await h.account.settled();
    expect(h.account.state().phase).toBe('pending'); // 操作の結果
  });

  it('U6-UT-36: availableProviders は、iOS が Apple と Google、Android が Google だけ（BR4.1）', () => {
    expect(createAccountHarness({ platform: 'ios' }).account.availableProviders()).toEqual(['apple', 'google']);
    expect(createAccountHarness({ platform: 'android' }).account.availableProviders()).toEqual(['google']);
  });
});

describe('U6 BR1.5 食い違い（セッションなし）・BR9.2・BR9.3', () => {
  it('U6-UT-34: anonymous なのにセッションがない（メモなし・期間はまだ）：pending（BR9.2）。持ち主を空にし、新しい匿名を作ってみる。成功すれば anonymous で、持ち主を入れて送る', async () => {
    const h = createAccountHarness();
    await h.putState({ phase: 'anonymous', userId: USER_A, lastServerContactAt: NOW_T() - DAY });
    await open(h);
    h.records.currentOwner({ userId: USER_A, accepting: true });
    expect(h.auth.signIns).toBe(1);
    expect(h.account.state()).toMatchObject({ phase: 'anonymous', userId: 'user-new' });
  });

  it('U6-UT-34: 前のアカウントの記録の持ち主を空にして（捨てない）、新しい匿名に送る（BR9.2・BR2.6）', async () => {
    const seed = createAccountHarness();
    await seed.putState({ phase: 'anonymous', userId: USER_A });
    seed.records.currentOwner({ userId: USER_A, accepting: true });
    seed.table.onInsert = () => ({ type: 'no_reply' });
    seed.gate.next = { type: 'fresh', accessToken: 't', userId: USER_A, expiresAt: 0 };
    await seed.records.saveRecord(record('old1'));
    const h = reopen(seed);
    h.auth.signInResult = async () => ({ reply: { type: 'no_reply' } }); // 作れない：pending のまま
    await open(h);
    expect(h.account.state().phase).toBe('pending');
    expect(h.records.pendingRecords().map((r) => [r.clientId, r.ownerUserId])).toEqual([['old1', undefined]]);
  });

  it('U6-UT-34: linked なのにセッションがない（メモなし）：not_started・session_lost（S0）。記録は持ち主を空にして残す（BR9.3）。ログインを消すより先に状態を書く', async () => {
    const seed = createAccountHarness();
    await seed.putState({ phase: 'linked', userId: USER_A, linkedProvider: 'apple' });
    seed.table.onInsert = () => ({ type: 'no_reply' });
    seed.gate.next = { type: 'fresh', accessToken: 't', userId: USER_A, expiresAt: 0 };
    seed.records.currentOwner({ userId: USER_A, accepting: true });
    await seed.records.saveRecord(record('l1'));
    const h = reopen(seed);
    await open(h);
    expect(h.account.state()).toMatchObject({ phase: 'not_started', goneReason: 'session_lost', userId: undefined, linkedProvider: undefined });
    expect(h.records.pendingRecords().map((r) => r.ownerUserId)).toEqual([undefined]);
    expect((await h.records.saveRecord(record('l2'))).outcome).toBe('kept'); // session_lost は記録を受ける（S0 で戻せば送れる）
  });

  it('U6-UT-34: report_activity の返事を待つ間に、記録の知らせで gone になったとき、あとから来た「できた」の返事は、期待（anonymous・同じ userId）が合わず捨てられる。gone を anonymous に戻さない', async () => {
    const h = createAccountHarness();
    await h.putSession();
    await h.putState({ phase: 'anonymous', userId: USER_A });
    h.gate.next = { type: 'fresh', accessToken: 't', userId: USER_A, expiresAt: 0 };
    let releaseReply!: () => void;
    let reached!: () => void;
    const waiting = new Promise<void>((resolve) => {
      reached = resolve;
    });
    h.ops.call = async (op) => {
      h.ops.calls.push({ op });
      reached();
      await new Promise<void>((resolve) => {
        releaseReply = resolve;
      });
      return { type: 'json', status: 200, body: { ok: true, data: {} } };
    };
    const opening = h.account.checkOnOpen();
    await waiting; // report_activity の返事を待っている
    h.table.onInsert = () => ({ type: 'result', status: 409, code: '23503' });
    await h.records.saveRecord(record('r1')); // 記録の送りで、account_gone の知らせが来る
    for (let i = 0; i < 50 && h.account.state().phase !== 'gone'; i += 1) await new Promise((resolve) => setTimeout(resolve, 5));
    expect(h.account.state().phase).toBe('gone');
    releaseReply(); // 遅れて「できた」が来る
    await opening;
    await h.account.settled();
    expect(h.account.state()).toMatchObject({ phase: 'gone', goneReason: 'inactive' }); // 戻らない
    expect(h.account.state().lastActivityReportedAt).toBeUndefined();
  });
});

describe('U6 記録の知らせ（BR3.8）：account_gone を受けたら、AccountService が discardExcept を頼む', () => {
  async function withRecords(stored: DeviceAccount, provider?: 'apple' | 'google') {
    const h = createAccountHarness();
    await h.putSession();
    await h.putState(stored);
    h.auth.linksResult = () => ({ reply: { type: 'ok' }, userId: USER_A, provider });
    h.gate.next = { type: 'fresh', accessToken: 't', userId: USER_A, expiresAt: 0 };
    await open(h);
    h.table.onInsert = () => ({ type: 'no_reply' });
    await h.records.saveRecord(record('r1'));
    await h.records.saveRecord(record('r2'));
    expect(h.records.pendingRecords()).toHaveLength(2);
    return h;
  }

  it('U6-UT-34: 記録を送って account_gone：saveRecord は discarded。AccountService が知らせを受けて、BR8.3 を行う：記録をすべて捨てる（discardExcept）→ gone を書く → ログインを消す', async () => {
    const h = await withRecords({ phase: 'anonymous', userId: USER_A });
    h.table.onInsert = () => ({ type: 'result', status: 409, code: '23503' }); // 持ち主のアカウントがない
    const out = await h.records.saveRecord(record('r3'));
    expect(out.outcome).toBe('discarded');
    await h.account.settled();
    expect(h.account.state()).toMatchObject({ phase: 'gone', goneReason: 'inactive' });
    expect(h.records.pendingRecords()).toEqual([]); // 知らせを受けた AccountService が、discardExcept を頼んで、全部捨てた
    expect(JSON.parse(h.storage.disk.file(PENDING_KEY_V2) as string)).toEqual([]);
    expect((await h.session.read()).status).toBe('none');
    expect(['r1', 'r2', 'r3'].map((id) => h.records.recordState(id))).toEqual(['discarded', 'discarded', 'discarded']);
    expect((await h.records.saveRecord(record('r4'))).outcome).toBe('discarded'); // gone のあと、記録を受けない（accepting: false）
  });

  it('U6-UT-34: つないでいた（linked）なら、わけは other_device（M26）', async () => {
    const h = await withRecords({ phase: 'linked', userId: USER_A, linkedProvider: 'apple' }, 'apple');
    h.table.onInsert = () => ({ type: 'result', status: 409, code: '23503' });
    await h.records.saveRecord(record('r3'));
    await h.account.settled();
    expect(h.account.state()).toMatchObject({ phase: 'gone', goneReason: 'other_device' });
    expect(h.records.pendingRecords()).toEqual([]);
  });

  it('U6-UT-34: 確かめられないメモの持ち主の記録は、残る（discardExcept(heldOwner)。SD8 の (3)）', async () => {
    const h = createAccountHarness();
    await h.putSession();
    await h.putState({
      phase: 'anonymous',
      userId: USER_A,
      unverifiedNote: { fromUserId: 'old-user', startedAt: 1, accountKind: 'linked' },
    });
    h.gate.next = { type: 'fresh', accessToken: 't', userId: USER_A, expiresAt: 0 };
    await open(h);
    h.table.onInsert = () => ({ type: 'no_reply' });
    await h.records.saveRecord(record('new1')); // 持ち主 A
    h.records.currentOwner({ userId: 'old-user', accepting: true });
    await h.records.saveRecord(record('held1')); // 持ち主 old-user（置いていた記録）
    h.records.currentOwner({ userId: USER_A, accepting: true });
    h.table.onInsert = () => ({ type: 'result', status: 409, code: '23503' });
    await h.records.saveRecord(record('new2'));
    await h.account.settled();
    expect(h.account.state().phase).toBe('gone');
    expect(h.records.pendingRecords().map((r) => r.clientId)).toEqual(['held1']); // 置いていた記録は、残る
    expect(h.account.state().unverifiedNote?.fromUserId).toBe('old-user'); // メモも残る
  });

  it('U6-UT-34: 一時のまちがい（network・server_error・not_authenticated）では、gone にしない・記録を捨てない', async () => {
    for (const reply of [{ type: 'no_reply' as const }, { type: 'result' as const, status: 500 }, { type: 'result' as const, status: 401 }]) {
      const h = await withRecords({ phase: 'anonymous', userId: USER_A });
      h.table.onInsert = () => reply;
      h.session.loginRestore();
      await h.records.saveRecord(record('r9'));
      await h.account.settled();
      expect(h.account.state().phase).toBe('anonymous');
      expect(h.records.pendingRecords().length).toBeGreaterThanOrEqual(2);
    }
  });

  it('U6-UT-34: account_gone の知らせを、同じアカウントで 2 回受けても、BR8.3 は 1 回だけ（すでに gone）', async () => {
    const h = await withRecords({ phase: 'anonymous', userId: USER_A });
    h.table.onInsert = () => ({ type: 'result', status: 409, code: '23503' });
    await h.records.saveRecord(record('r3'));
    await h.account.settled();
    const writes = countCalls(h.storage, 'setItem', ACCOUNT_KEY);
    await h.records.saveRecord(record('r4'));
    await h.account.settled();
    expect(countCalls(h.storage, 'setItem', ACCOUNT_KEY)).toBe(writes);
  });
});
