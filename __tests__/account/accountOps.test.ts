/**
 * U6 AccountService の操作（`src/account/accountService.ts`・`opsClient.ts`・`providers.ts`。Step 20）：つなぐ・S0 で戻す・S9 で戻す（まとめる）・消す。
 * UT-14・UT-15（途中で止めて開き直す）・UT-16・UT-17（決めてよいメモ）・UT-21（まとめの数）・UT-23（しるし・印・nonce）・UT-42（消す頼みの返事）。
 *
 * 保存は U3 の iOS の写し。ログインの値の置き場・RecordSync は本物（鍵置き場・暗号・通信は偽物）。SessionGate・Auth・U5 の操作・Apple・Google のサインインは、返事を作れる偽物。
 * 「途中で止めて開き直す」は、止めたい場所で保存を写し取り（`reopen`）、その写しで起こし直す。本物のサーバー・本物の部品には触れない。
 * メモ（`unverifiedNote`）の 3 つの決める道・`acknowledgeLoss` は Step 22・23 のテスト。
 */
import { createProviders } from '../../src/account/providers';
import type { AppleWindow, GoogleWindow } from '../../src/account/providers';
import { ACCOUNT_KEY, PENDING_KEY_V2 } from '../../src/account/policy';
import type { Provider } from '../../src/account/types';
import { DAY, NOW, SECRET_AUTH_CODE, SECRET_ID_TOKEN, USER_A, USER_B, createAccountHarness, reopen } from '../helpers/account/accountHarness';
import type { AccountHarness } from '../helpers/account/accountHarness';
import { record } from '../helpers/account/recordHarness';

const okReply = (data: unknown = {}) => ({ type: 'json' as const, status: 200, body: { ok: true, data } });
const errReply = (kind: string, status = 200) => ({ type: 'json' as const, status, body: { ok: false, error: { kind } } });
const SENT = { type: 'result' as const, status: 201 };
const NO_REPLY = { type: 'no_reply' as const };

const savedState = (h: AccountHarness) => JSON.parse(h.storage.disk.file(ACCOUNT_KEY) as string);
const opNames = (h: AccountHarness) => h.ops.calls.map((c) => c.op);

async function open(h: AccountHarness) {
  await h.records.init(); // ディスクの記録を読み込む（開き直した端末で、記録の数を見るため。読み込まないと、0 件が空振りになる）
  await h.account.checkOnOpen();
  await h.account.settled();
}

/** 匿名（セッションあり）で開いた端末 */
async function anonymous(): Promise<AccountHarness> {
  const h = createAccountHarness({ time: NOW });
  await h.putSession();
  await h.putState({ phase: 'anonymous', userId: USER_A, lastServerContactAt: NOW });
  await open(h);
  return h;
}

/** Apple につないだ端末（Auth のつながりが Apple を返す） */
async function linkedApple(): Promise<AccountHarness> {
  const h = createAccountHarness({ time: NOW });
  h.auth.linkedProvider = 'apple';
  h.auth.linkedEmail = 'relay@example.com';
  await h.putSession();
  await h.putState({ phase: 'linked', userId: USER_A, linkedProvider: 'apple', lastServerContactAt: NOW });
  await open(h);
  return h;
}

/** S0 の端末（記録を持ち主なしで受ける `session_lost`、または `gone`、または初めて） */
async function welcome(phase: 'not_started' | 'gone' | 'session_lost' = 'not_started'): Promise<AccountHarness> {
  const h = createAccountHarness({ time: NOW });
  if (phase === 'gone') await h.putState({ phase: 'gone', goneReason: 'inactive' });
  else if (phase === 'session_lost') await h.putState({ phase: 'not_started', goneReason: 'session_lost' });
  else await h.putState({ phase: 'not_started' });
  await open(h);
  return h;
}

/** 送れていない記録を置く（送りは返事なしで止まる）。そのあと、送れる形に戻す */
async function keep(h: AccountHarness, ...ids: string[]): Promise<void> {
  h.table.onInsert = () => NO_REPLY;
  for (const id of ids) await h.records.saveRecord(record(id));
  h.table.onInsert = () => SENT;
}

const pending = (h: AccountHarness) => h.records.pendingRecords().length;

describe('U6 UT-14 消す・まとめるの順と、途中で止めて開き直す（SD7）', () => {
  it('U6-UT-14: 消す：メモを書いてから頼む（頼みの時点でディスクにメモがある）。順は 頼み → 記録を捨てる → ログインを消す → 知らせる。できたら not_started・メモなし', async () => {
    const h = await anonymous();
    await keep(h, 'r1', 'r2');
    const order: string[] = [];
    h.ops.reply = (op) => {
      if (op === 'delete_account') {
        order.push('ops');
        expect(savedState(h).operationNote).toMatchObject({ kind: 'delete', state: 'running', fromUserId: USER_A });
        return okReply({ apple_revoked: false, already_deleted: false });
      }
      return okReply();
    };
    const origDiscard = h.records.discardAll.bind(h.records);
    h.records.discardAll = async (reason, userId) => {
      order.push('discardAll');
      return origDiscard(reason, userId);
    };
    const origClear = h.session.clear.bind(h.session);
    h.session.clear = async (reason) => {
      order.push('clear');
      return origClear(reason);
    };
    h.account.onDeviceDeleted(() => {
      order.push('notify');
    });
    const out = await h.account.deleteAccount();
    expect(out).toEqual({ kind: 'delete', status: 'succeeded' });
    expect(order).toEqual(['ops', 'discardAll', 'clear', 'notify']);
    expect(h.account.state()).toMatchObject({ phase: 'not_started', operationNote: undefined, unverifiedNote: undefined });
    expect(pending(h)).toBe(0);
    expect((await h.session.read()).status).toBe('none');
  });

  it('U6-UT-14: 消す：メモを書けない形（状態の保存が書けない）では、頼まない。server_error。メモは残らず、記録・ログインはそのまま', async () => {
    const h = await anonymous();
    await keep(h, 'r1');
    h.storage.faults.rejectSet.add(ACCOUNT_KEY);
    const out = await h.account.deleteAccount();
    expect(out).toEqual({ kind: 'delete', status: 'failed', error: { kind: 'server_error' } });
    expect(opNames(h)).not.toContain('delete_account');
    expect(h.account.state().operationNote).toBeUndefined();
    expect(pending(h)).toBe(1);
    expect((await h.session.read()).status).toBe('session');
  });

  it('U6-UT-14: まとめる：メモを書けない形では、まとめる頼みを送らない。server_error', async () => {
    const h = await anonymous();
    h.storage.faults.rejectSet.add(ACCOUNT_KEY);
    const out = await h.account.restoreIntoLinked('google');
    expect(out).toEqual({ kind: 'restore_merge', status: 'failed', error: { kind: 'server_error' } });
    expect(opNames(h)).not.toContain('merge_into_linked');
    expect(h.account.state().operationNote).toBeUndefined();
  });

  it('U6-UT-14: まとめる：先に、今のアカウントの記録を全部送ってから、まとめる頼みを送る。同じ clientId を 2 回送らない', async () => {
    const h = await anonymous();
    await keep(h, 'r1', 'r2');
    const before = h.table.inserts.length; // 置いたときの、送れなかった試しは数えない
    let sentBeforeMerge: string[] = [];
    h.ops.reply = (op) => {
      if (op === 'merge_into_linked') sentBeforeMerge = h.table.inserts.slice(before).map((row) => row.client_id);
      return okReply({ target_user_id: USER_B, moved_count: 0, skipped_count: 0 });
    };
    h.auth.linkedProvider = 'google';
    const out = await h.account.restoreIntoLinked('google');
    expect(out).toEqual({ kind: 'restore_merge', status: 'succeeded', notice: 'restored' });
    expect([...sentBeforeMerge].sort()).toEqual(['r1', 'r2']); // 頼みの前に、2 件とも 1 回ずつ送り終えている
    expect(h.table.inserts.slice(before)).toHaveLength(2); // まとめたあとに、同じ clientId をもう一度送らない
    expect(pending(h)).toBe(0);
  });

  it('U6-UT-14: 消す：頼みを送った時点で止めて開き直す。サーバーで消えていれば後片付け（記録 0 件・not_started・ログインなし・メモなし・知らせが届く）', async () => {
    const h = await anonymous();
    await keep(h, 'r1', 'r2');
    let stopped: AccountHarness | undefined;
    h.ops.reply = (op) => {
      if (op === 'delete_account') stopped ??= reopen(h); // メモを書いたあと・返事の前
      return okReply({ apple_revoked: false, already_deleted: false });
    };
    await h.account.deleteAccount();
    const next = stopped as AccountHarness;
    expect(savedState(next).operationNote).toMatchObject({ kind: 'delete', state: 'running' });
    const deleted = jest.fn();
    next.account.onDeviceDeleted(deleted);
    next.ops.reply = (op) => (op === 'report_activity' ? errReply('account_gone') : okReply()); // サーバーは、もう消している
    await open(next);
    expect(next.account.state()).toMatchObject({ phase: 'not_started', operationNote: undefined });
    expect(pending(next)).toBe(0);
    expect((await next.session.read()).status).toBe('none');
    expect(deleted).toHaveBeenCalledTimes(1);
  });

  it('U6-UT-14: 消す：同じ場所で止めて開き直したとき、サーバーが消していなければ（アカウントがある）、メモを消すだけ。記録・ログインは残る。知らせは届かない', async () => {
    const h = await anonymous();
    await keep(h, 'r1', 'r2');
    let stopped: AccountHarness | undefined;
    h.ops.reply = (op) => {
      if (op === 'delete_account') stopped ??= reopen(h);
      return okReply({ apple_revoked: false, already_deleted: false });
    };
    await h.account.deleteAccount();
    const next = stopped as AccountHarness;
    const deleted = jest.fn();
    next.account.onDeviceDeleted(deleted);
    next.table.onInsert = () => NO_REPLY; // アカウントがあれば、記録は送られる。ここでは、残っていることを見るために送りを止める
    await open(next); // 返事の既定は、report_activity も ok（アカウントがある）
    expect(next.account.state()).toMatchObject({ phase: 'anonymous', userId: USER_A, operationNote: undefined });
    expect(pending(next)).toBe(2);
    expect((await next.session.read()).status).toBe('session');
    expect(deleted).not.toHaveBeenCalled();
  });

  it('U6-UT-14: まとめる：頼みを送った時点で止めて開き直す。サーバーでまとめが済んでいれば merged（記録は捨てず持ち主を空に）、済んでいなければメモを消すだけ', async () => {
    const run = async (serverDone: boolean) => {
      const h = await anonymous();
      await keep(h, 'r1');
      let stopped: AccountHarness | undefined;
      h.ops.reply = (op) => {
        if (op === 'merge_into_linked') stopped ??= reopen(h);
        return okReply({ target_user_id: USER_B });
      };
      h.auth.linkedProvider = 'google';
      await h.account.restoreIntoLinked('google');
      const next = stopped as AccountHarness;
      expect(savedState(next).operationNote).toMatchObject({ kind: 'merge', state: 'running', provider: 'google' });
      next.ops.reply = (op) => (op === 'report_activity' && serverDone ? errReply('account_gone') : okReply());
      await open(next);
      return next;
    };
    const done = await run(true);
    expect(done.account.state()).toMatchObject({ phase: 'not_started', goneReason: 'merged', operationNote: undefined });
    expect((await done.session.read()).status).toBe('none');
    const notDone = await run(false);
    expect(notDone.account.state()).toMatchObject({ phase: 'anonymous', userId: USER_A, operationNote: undefined });
  });
});

describe('U6 UT-15 消すの後片付けの止めた形（SD7）', () => {
  /** 後片付けの途中の保存を、止めたい場所ごとに写し取る。最後は、メモを消す書き込みを失敗させて、「知らせたあと・メモを消す前」を写す */
  async function deleteWithSnapshots(unverified = false) {
    const h = createAccountHarness({ time: NOW });
    await h.putSession();
    await h.putState({
      phase: 'anonymous',
      userId: USER_A,
      lastServerContactAt: NOW,
      ...(unverified ? { unverifiedNote: { fromUserId: 'held-user', startedAt: NOW - DAY, accountKind: 'anonymous' as const } } : {}),
    });
    await open(h);
    await keep(h, 'r1', 'r2');
    const snaps: Record<string, AccountHarness> = {};
    const snap = (name: string) => {
      snaps[name] ??= reopen(h);
    };
    const origDiscard = h.records.discardAll.bind(h.records);
    h.records.discardAll = async (reason, userId) => {
      snap('marked'); // 印のあと
      await origDiscard(reason, userId);
      snap('discarded'); // 記録を捨てたあと
    };
    const origClear = h.session.clear.bind(h.session);
    h.session.clear = async (reason) => {
      snap('not_started'); // not_started を書いたあと
      return origClear(reason);
    };
    let notified = 0;
    h.account.onDeviceDeleted(() => {
      snap('login_cleared'); // ログインを消したあと
      notified += 1;
      h.storage.faults.rejectSet.add(ACCOUNT_KEY); // このあとのメモを消す書き込みを失敗させる（知らせたあと・メモを消す前の写しを作る）
    });
    const out = await h.account.deleteAccount();
    h.storage.faults.rejectSet.delete(ACCOUNT_KEY);
    snaps.notified = reopen(h);
    return { h, snaps, out, notified };
  }

  const FORMS = ['marked', 'discarded', 'not_started', 'login_cleared', 'notified'] as const;
  const ANSWERS: Array<[string, (r: AccountHarness) => void]> = [
    ['更新の偽物が not_authenticated を返す', (r) => (r.ops.reply = () => errReply('not_authenticated', 401))],
    ['セッションがない', (r) => (r.gate.next = { type: 'no_session' })],
  ];

  it.each(FORMS.flatMap((form) => ANSWERS.map(([answer, setup]) => [form, answer, setup] as const)))(
    'U6-UT-15: 止めた形「%s」で開き直す（%s）：記録 0 件・not_started・ログインなし・メモなし。「この端末で消した」が届く',
    async (form, _answer, setup) => {
      const { snaps, notified } = await deleteWithSnapshots();
      expect(notified).toBe(1);
      const next = snaps[form];
      const deleted = jest.fn();
      next.account.onDeviceDeleted(deleted);
      setup(next);
      await open(next);
      expect(next.account.state()).toMatchObject({ phase: 'not_started', operationNote: undefined, unverifiedNote: undefined });
      expect(pending(next)).toBe(0);
      expect((await next.session.read()).status).toBe('none');
      expect(deleted).toHaveBeenCalledTimes(1); // 開き直した起動で 1 回。最後の形（知らせたあと）は、止まる前にも 1 回届いている＝合わせて 2 回（少なくとも 1 回）
    },
  );

  it('U6-UT-15: 手順 3 のあと（not_started を書いたあと・ログインを消したあと・知らせたあと）、メモの「消せた」の印が残っている。状態を書いても消えない', async () => {
    const { snaps } = await deleteWithSnapshots();
    for (const form of ['not_started', 'login_cleared', 'notified'] as const) {
      const disk = savedState(snaps[form]);
      expect(disk.phase).toBe('not_started');
      expect(disk.operationNote).toMatchObject({ kind: 'delete', serverConfirmed: true });
    }
    expect(savedState(snaps.marked).operationNote).toMatchObject({ kind: 'delete', serverConfirmed: true }); // 印のあと
  });

  it('U6-UT-15: 知らせた先がないときは、メモを消さない（次の起動で、印から続けて、もう一度知らせる。少なくとも 1 回）', async () => {
    const h = await anonymous();
    const out = await h.account.deleteAccount(); // 聞き手を登録していない
    expect(out.status).toBe('succeeded');
    expect(h.account.state().operationNote).toMatchObject({ serverConfirmed: true });
    const next = reopen(h);
    const deleted = jest.fn();
    next.account.onDeviceDeleted(deleted);
    await open(next);
    expect(deleted).toHaveBeenCalledTimes(1);
    expect(next.account.state().operationNote).toBeUndefined();
  });

  it('U6-UT-15: unverifiedNote があるときも、手順 6 まで残り、手順 6 で消える', async () => {
    const { snaps, h } = await deleteWithSnapshots(true);
    expect(savedState(snaps.notified).unverifiedNote).toMatchObject({ fromUserId: 'held-user' }); // 手順 6 の前：残っている
    expect(savedState(snaps.not_started).unverifiedNote).toMatchObject({ fromUserId: 'held-user' }); // 手順 3 のあとも残る
    const next = snaps.notified;
    next.account.onDeviceDeleted(() => undefined);
    await open(next);
    expect(next.account.state().unverifiedNote).toBeUndefined();
    expect(savedState(next).unverifiedNote).toBeUndefined();
    void h;
  });

  it('U6-UT-15: 印のない形（印を書けなかった）：セッションがなければ、確かめられないメモ（SD8）になる。記録を捨てず、知らせも届かない。持ち主は残る', async () => {
    const seed = await anonymous();
    await keep(seed, 'held1');
    await seed.putState({
      phase: 'anonymous',
      userId: USER_A,
      lastServerContactAt: NOW,
      operationNote: { kind: 'delete', state: 'running', startedAt: NOW - DAY, fromUserId: USER_A, launchId: 'older-launch' },
    });
    await seed.session.allowClear(async () => {
      await seed.session.clear('test');
    });
    const next = reopen(seed);
    const deleted = jest.fn();
    next.account.onDeviceDeleted(deleted);
    await open(next);
    expect(next.account.state().unverifiedNote).toMatchObject({ fromUserId: USER_A, accountKind: 'anonymous' });
    expect(next.account.state().operationNote).toBeUndefined();
    expect(next.records.pendingRecords().map((r) => [r.clientId, r.ownerUserId])).toEqual([['held1', USER_A]]); // 捨てず、持ち主もそのまま
    expect(deleted).not.toHaveBeenCalled();
  });
});

describe('U6 UT-16 決めてよいメモがある間は、新しいメモを書かない（NFR5.5）', () => {
  /** まとめが済み（サーバー）、サインインできなかった：同じ起動で、メモが unsettled で残る形 */
  async function mergedButSignInFailed() {
    const h = await anonymous();
    await keep(h, 'r1');
    h.ops.reply = (op) => (op === 'merge_into_linked' ? okReply({ target_user_id: USER_B }) : okReply());
    h.auth.idTokenSignInResult = () => ({ reply: { type: 'no_reply' } });
    const out = await h.account.restoreIntoLinked('google');
    return { h, out };
  }

  it('U6-UT-16: まとめたあとにサインインできず（M9）、同じ起動で「消す」を選ぶ：先に merge のメモで決まり（merged）、delete_account は呼ばれず、「この端末で消した」が届かず、記録が残る', async () => {
    const { h, out } = await mergedButSignInFailed();
    expect(out).toEqual({ kind: 'restore_merge', status: 'failed', error: { kind: 'incomplete' } });
    expect(h.account.state().operationNote).toMatchObject({ kind: 'merge', state: 'unsettled' });
    await keep(h, 'r2'); // 失敗のあとに置いた記録（元の匿名のアカウントの持ち主）
    const deleted = jest.fn();
    h.account.onDeviceDeleted(deleted);
    h.ops.reply = (op) => (op === 'report_activity' ? errReply('account_gone') : okReply()); // まとめが済んで、匿名のアカウントはもうない
    const second = await h.account.deleteAccount();
    expect(second).toEqual({ kind: 'delete', status: 'failed', error: { kind: 'account_gone' } });
    expect(opNames(h)).not.toContain('delete_account');
    expect(deleted).not.toHaveBeenCalled();
    expect(h.account.state()).toMatchObject({ phase: 'not_started', goneReason: 'merged', operationNote: undefined });
    expect(h.records.pendingRecords().map((r) => [r.clientId, r.ownerUserId])).toEqual([['r2', undefined]]); // 捨てず、持ち主を空に
  });

  it('U6-UT-16: まとめて返事が来ず（M8。メモは unsettled）、アカウントがまだあれば、「つなぐ」を選べる（メモは消える。別の kind のメモは書かない）', async () => {
    const h = await anonymous();
    h.ops.reply = (op) => (op === 'merge_into_linked' ? NO_REPLY : okReply());
    expect(await h.account.restoreIntoLinked('google')).toEqual({ kind: 'restore_merge', status: 'failed', error: { kind: 'network' } });
    expect(h.account.state().operationNote).toMatchObject({ kind: 'merge', state: 'unsettled' });
    h.ops.reply = () => okReply(); // アカウントがある（まとめは済んでいない）
    h.auth.linkedProvider = 'google';
    const linked = await h.account.link('google');
    expect(linked).toEqual({ kind: 'link', status: 'succeeded' });
    expect(h.account.state()).toMatchObject({ phase: 'linked', linkedProvider: 'google', operationNote: undefined });
  });

  it('U6-UT-16: メモのアカウントがあるか確かめられない間（通信がない）は、別の操作を始めない（network）。メモは残り、delete_account は呼ばれない', async () => {
    const h = await anonymous();
    h.ops.reply = (op) => (op === 'merge_into_linked' ? NO_REPLY : okReply());
    await h.account.restoreIntoLinked('google');
    h.ops.reply = () => NO_REPLY;
    h.ops.calls.length = 0;
    expect(await h.account.deleteAccount()).toEqual({ kind: 'delete', status: 'failed', error: { kind: 'network' } });
    expect(await h.account.link('google')).toEqual({ kind: 'link', status: 'failed', error: { kind: 'network' } });
    expect(opNames(h)).not.toContain('delete_account');
    expect(h.account.state().operationNote).toMatchObject({ kind: 'merge' });
  });

  it('U6-UT-16: 確かめられないメモ（unverifiedNote）は、決めてよいメモの数に入らない：操作は進められる', async () => {
    const h = createAccountHarness({ time: NOW });
    await h.putSession();
    await h.putState({
      phase: 'anonymous',
      userId: USER_A,
      lastServerContactAt: NOW,
      unverifiedNote: { fromUserId: 'held-user', startedAt: NOW - DAY, accountKind: 'anonymous' },
    });
    await open(h);
    h.auth.linkedProvider = 'google';
    expect((await h.account.link('google')).status).toBe('succeeded');
    expect(h.account.state().unverifiedNote).toMatchObject({ fromUserId: 'held-user' });
  });
});

describe('U6 UT-17 まとめが incomplete のとき（NFR5.6）', () => {
  it('U6-UT-17: incomplete が 2 回続く：送り直しは 1 回だけ。メモは unsettled・続きが要る。incomplete を返す', async () => {
    const h = await anonymous();
    h.ops.reply = (op) => (op === 'merge_into_linked' ? errReply('incomplete') : okReply());
    const out = await h.account.restoreIntoLinked('google');
    expect(out).toEqual({ kind: 'restore_merge', status: 'failed', error: { kind: 'incomplete' } });
    expect(opNames(h).filter((n) => n === 'merge_into_linked')).toHaveLength(2);
    expect(h.account.state().operationNote).toMatchObject({ kind: 'merge', state: 'unsettled', needsContinue: true });
    expect(h.auth.idTokenCalls).toHaveLength(0); // サインインに進まない
  });

  it('U6-UT-17: 開き直して元のアカウントが残っていても、続きが要るメモは消えない。続きの道（もう一度「前の記録を戻す」）で頼みを送り、終わるとメモが消える', async () => {
    const h = await anonymous();
    h.ops.reply = (op) => (op === 'merge_into_linked' ? errReply('incomplete') : okReply());
    await h.account.restoreIntoLinked('google');
    const next = reopen(h);
    await open(next); // アカウントがある（report_activity は ok）
    expect(next.account.state()).toMatchObject({ phase: 'anonymous', operationNote: { needsContinue: true } });
    next.auth.linkedProvider = 'google'; // まとめたあとの Auth のつながり
    expect(await next.account.restoreIntoLinked('google')).toEqual({ kind: 'restore_merge', status: 'succeeded', notice: 'restored' });
    expect(next.account.state()).toMatchObject({ phase: 'linked', userId: USER_B, operationNote: undefined });
  });

  it('U6-UT-17: 続きが要る間は、「消す」と「つなぐ」は断る（incomplete）。delete_account は呼ばれず、「この端末で消した」が届かない', async () => {
    const h = await anonymous();
    h.ops.reply = (op) => (op === 'merge_into_linked' ? errReply('incomplete') : okReply());
    await h.account.restoreIntoLinked('google');
    const deleted = jest.fn();
    h.account.onDeviceDeleted(deleted);
    h.ops.reply = () => okReply(); // アカウントは残っている
    expect(await h.account.deleteAccount()).toEqual({ kind: 'delete', status: 'failed', error: { kind: 'incomplete' } });
    expect(await h.account.link('google')).toEqual({ kind: 'link', status: 'failed', error: { kind: 'incomplete' } });
    expect(opNames(h)).not.toContain('delete_account');
    expect(deleted).not.toHaveBeenCalled();
    expect(h.account.state().operationNote).toMatchObject({ needsContinue: true });
  });
});

describe('U6 UT-21 まとめの数（NFR5.17）', () => {
  it('U6-UT-21: サーバーが、先 250 件・元 100 件のうち 300 件までまとめて「できた」と返す形（数を返す）：まとめが済み、メモが消え、restored。incomplete にならない', async () => {
    const h = await anonymous();
    h.ops.reply = (op) => (op === 'merge_into_linked' ? okReply({ target_user_id: USER_B, moved_count: 50, skipped_count: 50 }) : okReply());
    h.auth.linkedProvider = 'google';
    const out = await h.account.restoreIntoLinked('google');
    expect(out).toEqual({ kind: 'restore_merge', status: 'succeeded', notice: 'restored' });
    expect(h.account.state().operationNote).toBeUndefined();
    expect(opNames(h).filter((n) => n === 'merge_into_linked')).toHaveLength(1); // 送り直さない
  });
});

describe('U6 UT-42 消す頼みの返事（SD7・SD13・NFR5.18）', () => {
  it('U6-UT-42: できた：記録・ログイン・メモが消え、not_started。「この端末で消した」が 1 回届く', async () => {
    const h = await anonymous();
    await keep(h, 'r1');
    const deleted = jest.fn();
    h.account.onDeviceDeleted(deleted);
    h.ops.reply = (op) => (op === 'delete_account' ? okReply({ apple_revoked: false, already_deleted: false }) : okReply());
    expect(await h.account.deleteAccount()).toEqual({ kind: 'delete', status: 'succeeded' });
    expect(h.account.state()).toMatchObject({ phase: 'not_started', operationNote: undefined });
    expect(pending(h)).toBe(0);
    expect((await h.session.read()).status).toBe('none');
    expect(deleted).toHaveBeenCalledTimes(1);
  });

  it('U6-UT-42: already_deleted：後片付けになる（できたと同じ）', async () => {
    const h = await anonymous();
    await keep(h, 'r1');
    const deleted = jest.fn();
    h.account.onDeviceDeleted(deleted);
    h.ops.reply = (op) => (op === 'delete_account' ? okReply({ apple_revoked: false, already_deleted: true }) : okReply());
    expect(await h.account.deleteAccount()).toEqual({ kind: 'delete', status: 'succeeded' });
    expect(pending(h)).toBe(0);
    expect(deleted).toHaveBeenCalledTimes(1);
  });

  it('U6-UT-42: apple_reauth_required：止めて返す（メモは消え、何も捨てない）。続けると Apple にだけサインインし（Auth にはサインインしない）、印を付けて頼み直して、消える', async () => {
    const h = await linkedApple();
    await keep(h, 'r1');
    const deleted = jest.fn();
    h.account.onDeviceDeleted(deleted);
    let calls = 0;
    h.ops.reply = (op) => {
      if (op !== 'delete_account') return okReply();
      calls += 1;
      return calls === 1 ? errReply('apple_reauth_required') : okReply({ apple_revoked: true, already_deleted: false });
    };
    expect(await h.account.deleteAccount()).toEqual({ kind: 'delete', status: 'failed', error: { kind: 'apple_reauth_required' } });
    expect(h.account.state()).toMatchObject({ phase: 'linked', operationNote: undefined });
    expect(pending(h)).toBe(1);
    expect(h.providers.calls).toEqual([]); // ここまで、Apple の画面は開かない
    expect(await h.account.deleteAccount(true)).toEqual({ kind: 'delete', status: 'succeeded' });
    expect(h.providers.calls).toEqual(['apple']);
    expect(h.auth.idTokenCalls).toEqual([]); // Auth にはサインインしない
    const retry = h.ops.calls.filter((c) => c.op === 'delete_account').pop();
    expect(retry?.body).toEqual({ apple_authorization_code: SECRET_AUTH_CODE });
    expect(pending(h)).toBe(0);
    expect(deleted).toHaveBeenCalledTimes(1);
  });

  it('U6-UT-42: apple_reauth_required のあと、Apple のサインインをやめたら cancelled。何も変えず、メモもない', async () => {
    const h = await linkedApple();
    h.providers.result = () => ({ type: 'cancelled' });
    expect(await h.account.deleteAccount(true)).toEqual({ kind: 'delete', status: 'failed', error: { kind: 'cancelled' } });
    expect(h.account.state().phase).toBe('linked');
    expect(h.account.state().operationNote).toBeUndefined();
    expect(opNames(h)).not.toContain('delete_account');
  });

  it.each(['apple_revoke_failed', 'incomplete'])('U6-UT-42: %s：理由を返し、記録の数も、ログインも変わらない。メモは消える', async (kind) => {
    const h = await anonymous();
    await keep(h, 'r1', 'r2');
    const deleted = jest.fn();
    h.account.onDeviceDeleted(deleted);
    h.ops.reply = (op) => (op === 'delete_account' ? errReply(kind) : okReply());
    expect(await h.account.deleteAccount()).toEqual({ kind: 'delete', status: 'failed', error: { kind } });
    expect(pending(h)).toBe(2);
    expect((await h.session.read()).status).toBe('session');
    expect(h.account.state()).toMatchObject({ phase: 'anonymous', operationNote: undefined });
    expect(deleted).not.toHaveBeenCalled();
  });

  it('U6-UT-42: server_error：メモが unsettled で残り、記録の数は変わらない（BR7.1 の「メモを消す」をしない）。network を返す', async () => {
    const h = await anonymous();
    await keep(h, 'r1', 'r2');
    h.ops.reply = (op) => (op === 'delete_account' ? errReply('server_error', 500) : okReply());
    expect(await h.account.deleteAccount()).toEqual({ kind: 'delete', status: 'failed', error: { kind: 'network' } });
    expect(h.account.state().operationNote).toMatchObject({ kind: 'delete', state: 'unsettled' });
    expect(pending(h)).toBe(2);
  });

  it('U6-UT-42: 返事がない：送り直しは 1 回だけ（2 回送る）。メモは unsettled で残り、何も捨てない。次の確かめで、アカウントがなければ後片付け', async () => {
    const h = await anonymous();
    await keep(h, 'r1');
    h.ops.reply = (op) => (op === 'delete_account' ? NO_REPLY : okReply());
    expect(await h.account.deleteAccount()).toEqual({ kind: 'delete', status: 'failed', error: { kind: 'network' } });
    expect(opNames(h).filter((n) => n === 'delete_account')).toHaveLength(2);
    expect(h.account.state().operationNote).toMatchObject({ state: 'unsettled' });
    expect(pending(h)).toBe(1);
    // 次に前面に戻ったとき：サーバーで消えていた
    const deleted = jest.fn();
    h.account.onDeviceDeleted(deleted);
    h.ops.reply = (op) => (op === 'report_activity' ? errReply('account_gone') : okReply());
    await h.account.checkOnForeground();
    await h.account.settled();
    expect(h.account.state()).toMatchObject({ phase: 'not_started', operationNote: undefined });
    expect(pending(h)).toBe(0);
    expect(deleted).toHaveBeenCalledTimes(1);
  });
});

describe('U6 つなぐ（BR4.x）', () => {
  it('U6-OPS-LINK: Google でつなぐ：サーバーには何も渡さず、Auth でつなぐ。linked・google。記録はそのまま', async () => {
    const h = await anonymous();
    await keep(h, 'r1');
    h.auth.linkedProvider = 'google';
    h.auth.linkedEmail = 'me@example.com';
    expect(await h.account.link('google')).toEqual({ kind: 'link', status: 'succeeded' });
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_A, linkedProvider: 'google', linkedEmail: 'me@example.com' });
    expect(opNames(h)).not.toContain('register_apple_credential');
    expect(h.auth.idTokenCalls).toEqual([{ op: 'link', provider: 'google', idToken: SECRET_ID_TOKEN, nonce: 'NONCE-1' }]);
    expect(pending(h)).toBe(1);
    expect(savedState(h).linkedEmail).toBeUndefined(); // アドレスは保存しない
  });

  it('U6-OPS-LINK: Apple でつなぐ：register_apple_credential が先、そのあと Auth でつなぐ。どちらにも同じ元の nonce を渡す', async () => {
    const h = await anonymous();
    h.auth.linkedProvider = 'apple';
    expect(await h.account.link('apple')).toEqual({ kind: 'link', status: 'succeeded' });
    const register = h.ops.calls.find((c) => c.op === 'register_apple_credential');
    expect(register?.body).toEqual({ authorization_code: SECRET_AUTH_CODE, id_token: SECRET_ID_TOKEN, nonce: 'NONCE-1' });
    expect(h.auth.idTokenCalls).toEqual([{ op: 'link', provider: 'apple', idToken: SECRET_ID_TOKEN, nonce: 'NONCE-1' }]);
    expect(h.account.state()).toMatchObject({ phase: 'linked', linkedProvider: 'apple' });
  });

  it('U6-OPS-LINK: register_apple_credential が already_linked：つながずに止める。状態は anonymous のまま。Auth のつなぐは呼ばれない', async () => {
    const h = await anonymous();
    h.ops.reply = (op) => (op === 'register_apple_credential' ? errReply('already_linked') : okReply());
    expect(await h.account.link('apple')).toEqual({ kind: 'link', status: 'failed', error: { kind: 'already_linked' } });
    expect(h.auth.idTokenCalls).toEqual([]);
    expect(h.account.state().phase).toBe('anonymous');
  });

  it('U6-OPS-LINK: Auth のつなぐが identity_already_exists：already_linked。状態は anonymous のまま', async () => {
    const h = await anonymous();
    h.auth.linkResult = () => ({ reply: { type: 'error', status: 422, code: 'identity_already_exists' } });
    expect(await h.account.link('google')).toEqual({ kind: 'link', status: 'failed', error: { kind: 'already_linked' } });
    expect(h.account.state()).toMatchObject({ phase: 'anonymous', userId: USER_A });
  });

  it('U6-OPS-LINK: register_apple_credential が account_gone：今のアカウントはもうない（BR8.3 で gone）。操作は account_gone で終わる', async () => {
    const h = await anonymous();
    await keep(h, 'r1');
    h.ops.reply = (op) => (op === 'register_apple_credential' ? errReply('account_gone') : okReply());
    expect(await h.account.link('apple')).toEqual({ kind: 'link', status: 'failed', error: { kind: 'account_gone' } });
    expect(h.account.state()).toMatchObject({ phase: 'gone', goneReason: 'inactive' });
    expect(pending(h)).toBe(0);
  });

  it('U6-OPS-LINK: サインインをやめた：cancelled。何も変えず、サーバーにも Auth にも送らない。Android の Apple は invalid_request（窓口を呼ばない）', async () => {
    const h = await anonymous();
    h.providers.result = () => ({ type: 'cancelled' });
    expect(await h.account.link('google')).toEqual({ kind: 'link', status: 'failed', error: { kind: 'cancelled' } });
    expect(h.account.state()).toMatchObject({ phase: 'anonymous' });
    expect(h.auth.idTokenCalls).toEqual([]);
    const android = createAccountHarness({ time: NOW, platform: 'android' });
    await android.putSession();
    await android.putState({ phase: 'anonymous', userId: USER_A, lastServerContactAt: NOW });
    await open(android);
    expect(await android.account.link('apple')).toEqual({ kind: 'link', status: 'failed', error: { kind: 'invalid_request' } });
    expect(android.providers.calls).toEqual([]);
  });

  it('U6-OPS-LINK: anonymous でないとき（つないである・始めていない）は invalid_request。操作は 1 つずつ：走っている間の 2 つ目は busy', async () => {
    const linked = await linkedApple();
    expect(await linked.account.link('google')).toEqual({ kind: 'link', status: 'failed', error: { kind: 'invalid_request' } });
    const h = await anonymous();
    let release!: () => void;
    h.providers.result = () =>
      new Promise((resolve) => {
        release = () => resolve({ type: 'cancelled' });
      });
    const first = h.account.link('google');
    for (let i = 0; i < 50 && h.providers.calls.length === 0; i += 1) await new Promise((resolve) => setTimeout(resolve, 0)); // サインインの画面を開くところまで進める
    expect(await h.account.deleteAccount()).toEqual({ kind: 'delete', status: 'failed', error: { kind: 'busy' } });
    expect(await h.account.link('google')).toEqual({ kind: 'link', status: 'failed', error: { kind: 'busy' } });
    release();
    await first;
  });
});

describe('U6 S0 で戻す（BR5.x）', () => {
  it('U6-OPS-WELCOME: つながっていなければ（linked = false）not_linked。Auth にサインインしない。状態は前のまま', async () => {
    const h = await welcome();
    h.ops.reply = (op) => (op === 'check_linked' ? okReply({ linked: false }) : okReply());
    expect(await h.account.restoreFromWelcome('google')).toEqual({ kind: 'restore_welcome', status: 'failed', error: { kind: 'not_linked' } });
    expect(h.auth.idTokenCalls).toEqual([]);
    expect(h.account.state().phase).toBe('not_started');
  });

  it('U6-OPS-WELCOME: check_linked はセッションなしで頼む（頼みの本文に、しるしと nonce だけ）。つながっていれば Auth にサインインして linked。持ち主のない記録に持ち主が入り、送られる', async () => {
    const h = await welcome('session_lost');
    await keep(h, 'old1');
    expect(h.records.pendingRecords()[0].ownerUserId).toBeUndefined();
    h.ops.reply = (op) => (op === 'check_linked' ? okReply({ linked: true }) : okReply());
    h.auth.linkedProvider = 'google';
    expect(await h.account.restoreFromWelcome('google')).toEqual({ kind: 'restore_welcome', status: 'succeeded' });
    await h.account.settled();
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_B, linkedProvider: 'google', goneReason: undefined });
    expect(h.ops.calls[0]).toMatchObject({ op: 'check_linked', body: { provider: 'google', id_token: SECRET_ID_TOKEN, nonce: 'NONCE-1' } });
    expect(h.table.inserts.map((r) => r.client_id)).toContain('old1');
    expect(h.records.pendingRecords()[0]?.ownerUserId ?? USER_B).toBe(USER_B);
  });

  it('U6-OPS-WELCOME: 確かめたあとに消された形（Auth のサインインが not_linked）も not_linked。check_linked が rate_limited なら、Auth に進まず rate_limited', async () => {
    const h = await welcome();
    h.ops.reply = (op) => (op === 'check_linked' ? okReply({ linked: true }) : okReply());
    h.auth.idTokenSignInResult = () => ({ reply: { type: 'error', status: 422, code: 'signup_disabled' } });
    expect(await h.account.restoreFromWelcome('google')).toEqual({ kind: 'restore_welcome', status: 'failed', error: { kind: 'not_linked' } });
    const limited = await welcome();
    limited.ops.reply = (op) => (op === 'check_linked' ? errReply('rate_limited', 429) : okReply());
    expect(await limited.account.restoreFromWelcome('google')).toEqual({ kind: 'restore_welcome', status: 'failed', error: { kind: 'rate_limited' } });
    expect(limited.auth.idTokenCalls).toEqual([]);
  });

  it('U6-OPS-WELCOME: Apple で戻したあと、使わなかった印で register_apple_credential を 1 回送る。失敗しても戻すのは止めない', async () => {
    const h = await welcome('gone');
    h.ops.reply = (op) => (op === 'check_linked' ? okReply({ linked: true }) : op === 'register_apple_credential' ? errReply('server_error', 500) : okReply());
    h.auth.linkedProvider = 'apple';
    expect(await h.account.restoreFromWelcome('apple')).toEqual({ kind: 'restore_welcome', status: 'succeeded' });
    expect(opNames(h).filter((n) => n === 'register_apple_credential')).toHaveLength(1);
    expect(h.account.state()).toMatchObject({ phase: 'linked', linkedProvider: 'apple' });
  });

  it('U6-OPS-WELCOME: 始められない状態（anonymous）は invalid_request。状態を読めない起動は network（Auth にもサーバーにも送らない）', async () => {
    const h = await anonymous();
    expect(await h.account.restoreFromWelcome('google')).toEqual({ kind: 'restore_welcome', status: 'failed', error: { kind: 'invalid_request' } });
    const seed = await anonymous();
    const unreadable = reopen(seed, (s) => s.faults.unreadableFiles.add(ACCOUNT_KEY));
    await open(unreadable);
    expect(await unreadable.account.restoreFromWelcome('google')).toEqual({ kind: 'restore_welcome', status: 'failed', error: { kind: 'network' } });
    expect(unreadable.ops.calls.map((c) => c.op)).not.toContain('check_linked');
  });
});

describe('U6 S9 で戻す（まとめる。BR6.x）', () => {
  it('U6-OPS-MERGE: まとめられた：同じしるしでまとめた先にサインイン。linked・userId が替わる。メモが消える。restored。送り直しはしない', async () => {
    const h = await anonymous();
    h.auth.linkedProvider = 'google';
    expect(await h.account.restoreIntoLinked('google')).toEqual({ kind: 'restore_merge', status: 'succeeded', notice: 'restored' });
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_B, linkedProvider: 'google', operationNote: undefined });
    expect(h.auth.idTokenCalls).toEqual([{ op: 'sign_in', provider: 'google', idToken: SECRET_ID_TOKEN, nonce: 'NONCE-1' }]);
    expect(h.records.pendingRecords()).toHaveLength(0);
  });

  it('U6-OPS-MERGE: まとめ先がない（not_linked）：メモを消し、受け取ったしるしで「つなぐ」。linked_no_records。記録の数は変わらない', async () => {
    const h = await anonymous();
    await keep(h, 'r1');
    h.ops.reply = (op) => (op === 'merge_into_linked' ? errReply('not_linked') : okReply());
    h.auth.linkedProvider = 'google';
    expect(await h.account.restoreIntoLinked('google')).toEqual({ kind: 'restore_merge', status: 'succeeded', notice: 'linked_no_records' });
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_A, operationNote: undefined });
    expect(h.auth.idTokenCalls.map((c) => c.op)).toEqual(['link']);
  });

  it('U6-OPS-MERGE: incomplete が 1 回だけなら、送り直して済む（2 回送る）。メモは消える', async () => {
    const h = await anonymous();
    let calls = 0;
    h.ops.reply = (op) => {
      if (op !== 'merge_into_linked') return okReply();
      calls += 1;
      return calls === 1 ? errReply('incomplete') : okReply({ target_user_id: USER_B });
    };
    h.auth.linkedProvider = 'google';
    expect((await h.account.restoreIntoLinked('google')).notice).toBe('restored');
    expect(calls).toBe(2);
    expect(h.account.state().operationNote).toBeUndefined();
  });

  it('U6-OPS-MERGE: 送り直しの返事が account_gone：前の頼みで済んだとみて、まとめた先にサインインする（BR6.6）', async () => {
    const h = await anonymous();
    h.ops.reply = (op) => (op === 'merge_into_linked' ? errReply('account_gone') : okReply());
    h.auth.linkedProvider = 'google';
    expect((await h.account.restoreIntoLinked('google')).notice).toBe('restored');
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_B });
  });

  it('U6-OPS-MERGE: まとめたあとにサインインできない：状態は anonymous のまま、メモを unsettled で残し、incomplete。次の前面で、匿名のアカウントがもうなければ merged（M27 にしない）', async () => {
    const h = await anonymous();
    h.auth.idTokenSignInResult = () => ({ reply: { type: 'error', status: 500, code: 'unexpected_failure' } });
    expect(await h.account.restoreIntoLinked('google')).toEqual({ kind: 'restore_merge', status: 'failed', error: { kind: 'incomplete' } });
    expect(h.account.state()).toMatchObject({ phase: 'anonymous', userId: USER_A, operationNote: { state: 'unsettled' } });
    await keep(h, 'r1'); // 失敗のあとに置いた記録（元の匿名のアカウントの持ち主）
    h.ops.reply = (op) => (op === 'report_activity' ? errReply('account_gone') : okReply());
    await h.account.checkOnForeground();
    await h.account.settled();
    expect(h.account.state()).toMatchObject({ phase: 'not_started', goneReason: 'merged', operationNote: undefined });
    expect(h.records.pendingRecords().map((r) => [r.clientId, r.ownerUserId])).toEqual([['r1', undefined]]);
  });

  it('U6-OPS-MERGE: 返事が来ない（M8）：メモを unsettled で残し、network。送り直しは 1 回だけ（2 回送る）', async () => {
    const h = await anonymous();
    h.ops.reply = (op) => (op === 'merge_into_linked' ? NO_REPLY : okReply());
    expect(await h.account.restoreIntoLinked('google')).toEqual({ kind: 'restore_merge', status: 'failed', error: { kind: 'network' } });
    expect(opNames(h).filter((n) => n === 'merge_into_linked')).toHaveLength(2);
    expect(h.account.state().operationNote).toMatchObject({ kind: 'merge', state: 'unsettled' });
    expect(h.auth.idTokenCalls).toEqual([]);
  });

  it('U6-OPS-MERGE: まとめずに終わったと分かる返事（invalid_request など）は、メモを消す。server_error は、決まらないまま残す', async () => {
    const h = await anonymous();
    h.ops.reply = (op) => (op === 'merge_into_linked' ? errReply('invalid_request', 400) : okReply());
    expect(await h.account.restoreIntoLinked('google')).toEqual({ kind: 'restore_merge', status: 'failed', error: { kind: 'invalid_request' } });
    expect(h.account.state().operationNote).toBeUndefined();
    const s = await anonymous();
    s.ops.reply = (op) => (op === 'merge_into_linked' ? errReply('server_error', 500) : okReply());
    await s.account.restoreIntoLinked('google');
    expect(s.account.state().operationNote).toMatchObject({ state: 'unsettled' });
  });

  it('U6-OPS-MERGE: 記録を全部送れなければ、まとめる頼みを送らない（network）。メモも書かない', async () => {
    const h = await anonymous();
    await keep(h, 'r1');
    h.table.onInsert = () => NO_REPLY;
    expect(await h.account.restoreIntoLinked('google')).toEqual({ kind: 'restore_merge', status: 'failed', error: { kind: 'network' } });
    expect(opNames(h)).not.toContain('merge_into_linked');
    expect(h.account.state().operationNote).toBeUndefined();
    expect(h.providers.calls).toEqual([]); // サインインの画面も開かない
  });

  it('U6-OPS-MERGE: 送って account_gone と分かったとき（メモなし）は BR8.3：記録を捨てて gone。操作は account_gone', async () => {
    const h = await anonymous();
    await keep(h, 'r1');
    h.table.onInsert = () => ({ type: 'result', status: 409, code: '23503' });
    expect(await h.account.restoreIntoLinked('google')).toEqual({ kind: 'restore_merge', status: 'failed', error: { kind: 'account_gone' } });
    expect(h.account.state()).toMatchObject({ phase: 'gone', goneReason: 'inactive' });
    expect(opNames(h)).not.toContain('merge_into_linked');
  });
});

describe('U6 UT-23 しるし・印・nonce（SD13・NFR3.3・NFR3.4・NFR8.2）', () => {
  const dumpStorage = (h: AccountHarness): string => {
    const manifest = h.storage.disk.manifest();
    const files = Object.keys(manifest).map((k) => h.storage.disk.file(k) ?? '');
    return [JSON.stringify(manifest), ...files, h.lines.join('\n'), JSON.stringify(h.views), JSON.stringify(h.account.state())].join('\n');
  };
  const expectNoSecrets = (h: AccountHarness, ...results: unknown[]) => {
    const text = `${dumpStorage(h)}\n${JSON.stringify(results)}`;
    expect(text).not.toContain(SECRET_ID_TOKEN);
    expect(text).not.toContain(SECRET_AUTH_CODE);
    expect(text).not.toMatch(/NONCE-\d/);
  };

  type Scenario = [string, (h: AccountHarness) => Promise<unknown>, () => Promise<AccountHarness>];
  const SCENARIOS: Scenario[] = [
    ['つなぐ（Apple）できた', (h) => h.account.link('apple'), anonymous],
    [
      'つなぐ（Apple）まちがい',
      async (h) => {
        h.ops.reply = (op) => (op === 'register_apple_credential' ? errReply('already_linked') : okReply());
        return h.account.link('apple');
      },
      anonymous,
    ],
    [
      'つなぐ（Google）やめた',
      async (h) => {
        h.providers.result = () => ({ type: 'cancelled' });
        return h.account.link('google');
      },
      anonymous,
    ],
    [
      'S0 で戻す（Apple）できた',
      async (h) => {
        h.ops.reply = (op) => (op === 'check_linked' ? okReply({ linked: true }) : okReply());
        return h.account.restoreFromWelcome('apple');
      },
      () => welcome(),
    ],
    [
      'S0 で戻す（Apple）まちがい',
      async (h) => {
        h.ops.reply = (op) => (op === 'check_linked' ? okReply({ linked: false }) : okReply());
        return h.account.restoreFromWelcome('apple');
      },
      () => welcome(),
    ],
    ['S9 で戻す（Apple）できた', (h) => h.account.restoreIntoLinked('apple'), anonymous],
    [
      'S9 で戻す（Apple）まちがい',
      async (h) => {
        h.ops.reply = (op) => (op === 'merge_into_linked' ? errReply('server_error', 500) : okReply());
        return h.account.restoreIntoLinked('apple');
      },
      anonymous,
    ],
    [
      '消すの頼み直し（Apple）できた',
      async (h) => {
        h.account.onDeviceDeleted(() => undefined);
        return h.account.deleteAccount(true);
      },
      linkedApple,
    ],
    [
      '消すの頼み直し（Apple）やめた',
      async (h) => {
        h.providers.result = () => ({ type: 'cancelled' });
        return h.account.deleteAccount(true);
      },
      linkedApple,
    ],
  ];

  it.each(SCENARIOS)('U6-UT-23: %s：保存の偽物とログの偽物と結果に、試しのしるし・印・nonce が一度も出ない', async (_name, run, make) => {
    const h = await make();
    const result = await run(h);
    await h.account.settled();
    expectNoSecrets(h, result);
  });

  it('U6-UT-23: Apple・Google のすべての道が nonce を付け、Auth と U5 の頼みに、同じ元の値を渡す（つなぐ・S0 で戻す・S9 で戻す）', async () => {
    const link = await anonymous();
    await link.account.link('apple');
    const linkNonce = link.ops.calls.find((c) => c.op === 'register_apple_credential')?.body as { nonce: string };
    expect(linkNonce.nonce).toMatch(/^NONCE-\d+$/);
    expect(link.auth.idTokenCalls[0].nonce).toBe(linkNonce.nonce);

    const back = await welcome();
    back.ops.reply = (op) => (op === 'check_linked' ? okReply({ linked: true }) : okReply());
    await back.account.restoreFromWelcome('apple');
    const checkedNonce = (back.ops.calls.find((c) => c.op === 'check_linked')?.body as { nonce: string }).nonce;
    expect(checkedNonce).toMatch(/^NONCE-\d+$/);
    expect(back.auth.idTokenCalls[0].nonce).toBe(checkedNonce);
    expect((back.ops.calls.find((c) => c.op === 'register_apple_credential')?.body as { nonce: string }).nonce).toBe(checkedNonce);

    const merge = await anonymous();
    await merge.account.restoreIntoLinked('apple');
    const mergedNonce = (merge.ops.calls.find((c) => c.op === 'merge_into_linked')?.body as { nonce: string }).nonce;
    expect(mergedNonce).toMatch(/^NONCE-\d+$/);
    expect(merge.auth.idTokenCalls[0].nonce).toBe(mergedNonce);

    const google = await anonymous();
    await google.account.restoreIntoLinked('google');
    const googleNonce = (google.ops.calls.find((c) => c.op === 'merge_into_linked')?.body as { nonce: string }).nonce;
    expect(googleNonce).toMatch(/^NONCE-\d+$/); // Google も nonce を付ける（U2・BR1.1）。入口の関数と Auth に、同じ元の値
    expect(google.auth.idTokenCalls[0].nonce).toBe(googleNonce);
  });

  it('U2-BR1.9: 窓口が nonce なしの Google のしるしを返したら、何も送らずに止める（server_error）。Auth の偽物・入口の関数の偽物は 0 回（Apple の同じ試験と同じ形）', async () => {
    for (const run of [
      (h: AccountHarness) => h.account.link('google'),
      (h: AccountHarness) => h.account.restoreIntoLinked('google'),
    ]) {
      const h = await anonymous();
      h.providers.result = () => ({ type: 'ok', credential: { provider: 'google', idToken: SECRET_ID_TOKEN } });
      const out = await run(h);
      expect(out.status).toBe('failed');
      expect(out.error).toEqual({ kind: 'server_error' });
      expect(h.ops.calls.map((c) => c.op)).toEqual(['report_activity']); // 開いたときの確かめだけ。Google のしるしは、サーバーにも Auth にも渡らない
      expect(h.auth.idTokenCalls).toEqual([]);
      expectNoSecrets(h, out);
    }
    const w = await welcome();
    w.providers.result = () => ({ type: 'ok', credential: { provider: 'google', idToken: SECRET_ID_TOKEN } });
    const back = await w.account.restoreFromWelcome('google');
    expect(back.status).toBe('failed');
    expect(back.error).toEqual({ kind: 'server_error' });
    expect(w.ops.calls.filter((c) => c.op === 'check_linked')).toEqual([]);
    expect(w.auth.idTokenCalls).toEqual([]);
  });

  it('U6-UT-23: 2 回のサインインで nonce が違う（操作をまたいで使い回さない）', async () => {
    const h = await anonymous();
    h.ops.reply = (op) => (op === 'register_apple_credential' ? errReply('already_linked') : okReply());
    await h.account.link('apple');
    await h.account.link('apple');
    const nonces = h.ops.calls.filter((c) => c.op === 'register_apple_credential').map((c) => (c.body as { nonce: string }).nonce);
    expect(nonces).toHaveLength(2);
    expect(nonces[0]).not.toBe(nonces[1]);
  });

  it('U6-UT-23: 窓口が nonce なしの Apple のしるしを返したら、何も送らずに止める（server_error）', async () => {
    const h = await anonymous();
    h.providers.result = () => ({ type: 'ok', credential: { provider: 'apple', idToken: SECRET_ID_TOKEN, authorizationCode: SECRET_AUTH_CODE } });
    expect(await h.account.link('apple')).toEqual({ kind: 'link', status: 'failed', error: { kind: 'server_error' } });
    expect(h.ops.calls.map((c) => c.op)).toEqual(['report_activity']); // 開いたときの確かめだけ。Apple の情報は、サーバーにも Auth にも渡らない
    expect(h.auth.idTokenCalls).toEqual([]);
  });

  describe('providers.ts（本物の窓口の組み立て。窓口の部品は偽物）', () => {
    const fakeCrypto = () => {
      let n = 0;
      return {
        randomHex: jest.fn(async (bytes: number) => `rand${(n += 1)}`.padEnd(bytes * 2, '0')),
        sha256Hex: jest.fn(async (text: string) => `sha256(${text})`),
        sha256Base64Url: jest.fn(async (text: string) => `b64u(${text})`),
      };
    };
    const appleWindow = (): AppleWindow & { digests: string[] } => {
      const digests: string[] = [];
      return {
        digests,
        signIn: jest.fn(async (digest: string) => {
          digests.push(digest);
          return { type: 'ok' as const, identityToken: SECRET_ID_TOKEN, authorizationCode: SECRET_AUTH_CODE };
        }),
      };
    };
    /** 渡された digest を nonce に入れたしるし（署名は見ない形）を返す Google の窓口。digests に、渡された値を残す */
    const tokenWithNonce = (nonce: string) => `e30.${Buffer.from(JSON.stringify({ nonce })).toString('base64url')}.sig`;
    const googleWindow = (): GoogleWindow & { digests: string[] } => {
      const digests: string[] = [];
      return {
        digests,
        signIn: jest.fn(async (digest: string) => {
          digests.push(digest);
          return { type: 'ok' as const, idToken: tokenWithNonce(digest) };
        }),
      };
    };

    it('U6-UT-23: Apple：nonce は毎回新しい 32 バイトの乱数。Apple の画面には、元の値の SHA-256 を渡し、元の値は credential に持つ', async () => {
      const crypto = fakeCrypto();
      const apple = appleWindow();
      const providers = createProviders({ platform: 'ios', crypto, apple, google: googleWindow() });
      const first = await providers.signIn('apple');
      const second = await providers.signIn('apple');
      if (first.type !== 'ok' || second.type !== 'ok') throw new Error('expected ok');
      expect(crypto.randomHex).toHaveBeenCalledWith(32);
      expect(first.credential.nonce).toBeDefined();
      expect(first.credential.nonce).not.toBe(second.credential.nonce);
      expect(apple.digests[0]).toBe(`sha256(${first.credential.nonce})`);
      expect(apple.digests[1]).toBe(`sha256(${second.credential.nonce})`);
      expect(first.credential.authorizationCode).toBe(SECRET_AUTH_CODE);
    });

    it('U2-BR1.1: Google（iOS）：nonce は毎回新しい 32 バイトの乱数。Google の画面には元の値の SHA-256 だけを渡し、元の値は credential に持つ。Apple と同じ作り方', async () => {
      const crypto = fakeCrypto();
      const google = googleWindow();
      const ios = createProviders({ platform: 'ios', crypto, apple: appleWindow(), google });
      const first = await ios.signIn('google');
      const second = await ios.signIn('google');
      if (first.type !== 'ok' || second.type !== 'ok') throw new Error('expected ok');
      expect(crypto.randomHex).toHaveBeenCalledWith(32);
      expect(first.credential.provider).toBe('google');
      expect(first.credential.nonce).toBeDefined();
      expect(first.credential.nonce).not.toBe(second.credential.nonce);
      expect(google.digests[0]).toBe(`sha256(${first.credential.nonce})`);
      expect(google.digests[1]).toBe(`sha256(${second.credential.nonce})`);
      expect(google.digests[0]).not.toBe(first.credential.nonce); // 元の値は、Google に渡らない
      expect(first.credential.authorizationCode).toBeUndefined();
    });

    it('U2-BR1.3: Google（iOS）：しるしの nonce が digest と違う・ない・読めないしるしは、使わずに捨てる（server_error）。Auth・入口の関数には渡らない', async () => {
      const crypto = fakeCrypto();
      for (const idToken of [
        tokenWithNonce('some-other-nonce'),
        `e30.${Buffer.from(JSON.stringify({ sub: 'x' })).toString('base64url')}.sig`, // nonce がない
        `e30.${Buffer.from(JSON.stringify({ nonce: 123 })).toString('base64url')}.sig`, // 文字でない
        SECRET_ID_TOKEN, // JWT の形でない
        'a.%%%.c', // 読めない
      ]) {
        const providers = createProviders({ platform: 'ios', crypto, google: { signIn: async () => ({ type: 'ok' as const, idToken }) } });
        expect(await providers.signIn('google')).toEqual({ type: 'failed', kind: 'server_error' });
      }
    });

    it('U2-BR1.1: Google（iOS）：乱数・ハッシュが投げたら、Google の画面を開かずに止める（server_error）。やめたら cancelled。画面の部品が投げても投げ返さない。窓口がなければ invalid_request', async () => {
      for (const crypto of [
        { ...fakeCrypto(), randomHex: async () => Promise.reject(new Error('no entropy')) },
        { ...fakeCrypto(), sha256Hex: async () => Promise.reject(new Error('no digest')) },
      ]) {
        const google = googleWindow();
        const providers = createProviders({ platform: 'ios', crypto, google });
        expect(await providers.signIn('google')).toEqual({ type: 'failed', kind: 'server_error' });
        expect(google.signIn).not.toHaveBeenCalled();
      }
      const cancelled = createProviders({ platform: 'ios', crypto: fakeCrypto(), google: { signIn: async () => ({ type: 'cancelled' as const }) } });
      expect(await cancelled.signIn('google')).toEqual({ type: 'cancelled' });
      const failed = createProviders({ platform: 'ios', crypto: fakeCrypto(), google: { signIn: async () => ({ type: 'failed' as const }) } });
      expect(await failed.signIn('google')).toEqual({ type: 'failed', kind: 'server_error' });
      expect(await createProviders({ platform: 'ios', crypto: fakeCrypto() }).signIn('google')).toEqual({ type: 'failed', kind: 'invalid_request' });
    });

    it('U6-UT-23: Android の Google は、今の窓口の道（nonce の口がない：nonce なしのしるしを返す。呼び手が止める）。Android の Apple は invalid_request（Apple の画面を開かない）。availableProviders は iOS が [apple, google]・Android が [google]', async () => {
      const crypto = fakeCrypto();
      const apple = appleWindow();
      const google = googleWindow();
      const legacyGoogle: GoogleWindow = { signIn: jest.fn(async () => ({ type: 'ok' as const, idToken: SECRET_ID_TOKEN })) };
      const legacy = createProviders({ platform: 'android', crypto, apple, google: legacyGoogle });
      expect(await legacy.signIn('google')).toEqual({ type: 'ok', credential: { provider: 'google', idToken: SECRET_ID_TOKEN } });
      expect(legacyGoogle.signIn).toHaveBeenCalledTimes(1);
      expect(crypto.randomHex).not.toHaveBeenCalled();
      const android = createProviders({ platform: 'android', crypto, apple, google });
      expect(await android.signIn('apple')).toEqual({ type: 'failed', kind: 'invalid_request' });
      expect(apple.signIn).not.toHaveBeenCalled();
      expect(createAccountHarness({ platform: 'ios' }).account.availableProviders()).toEqual(['apple', 'google']);
      expect(createAccountHarness({ platform: 'android' }).account.availableProviders()).toEqual(['google']);
    });

    it('U6-UT-23: 乱数が投げたら、Apple の画面を開く前に止める（server_error）。やめたら cancelled。部品が投げても投げ返さない', async () => {
      const apple = appleWindow();
      const broken = createProviders({
        platform: 'ios',
        crypto: { randomHex: async () => Promise.reject(new Error('no entropy')), sha256Hex: async () => 'x', sha256Base64Url: async () => 'x' },
        apple,
      });
      expect(await broken.signIn('apple')).toEqual({ type: 'failed', kind: 'server_error' });
      expect(apple.signIn).not.toHaveBeenCalled();
      const cancelled = createProviders({
        platform: 'ios',
        crypto: fakeCrypto(),
        apple: { signIn: async () => ({ type: 'cancelled' as const }) },
        google: { signIn: async () => Promise.reject(new Error('boom')) },
      });
      expect(await cancelled.signIn('apple')).toEqual({ type: 'cancelled' });
      expect(await cancelled.signIn('google')).toEqual({ type: 'failed', kind: 'server_error' });
    });
  });
});

describe('U6 保存の鍵に、操作のための新しい鍵がない', () => {
  it('U6-OPS-KEYS: 操作のあと、保存にあるキーは、状態・記録・ログインの値・暗号の鍵の印・読めなかった印だけ（メモは状態の中）', async () => {
    const h = await anonymous();
    await keep(h, 'r1');
    h.auth.linkedProvider = 'google';
    await h.account.restoreIntoLinked('google');
    const keys = Object.keys(h.storage.disk.manifest()).filter((k) => k.startsWith('nekoui.'));
    expect(keys.every((k) => k !== 'nekoui.operation.v1' && k !== 'nekoui.note.v1')).toBe(true);
    expect(keys).toContain(ACCOUNT_KEY);
    expect(keys).toContain(PENDING_KEY_V2);
  });
});

describe('U6 R-01 消す頼みの返事を待つ間に「アカウントがない」を受けた（レビュー iteration 1 の R-01）', () => {
  const flush = async () => {
    for (let i = 0; i < 40; i++) await Promise.resolve();
  };

  /** 消す頼みの返事を止めておく。返事を返す関数（`release`）と、消す頼みの結果を返す */
  async function heldDelete(h: AccountHarness, reply: () => ReturnType<typeof okReply> | typeof NO_REPLY) {
    let release!: () => void;
    const held = new Promise<void>((r) => {
      release = r;
    });
    const origCall = h.ops.call.bind(h.ops);
    h.ops.call = async (op, body, opts) => {
      if (op === 'delete_account') await held;
      return origCall(op, body, opts);
    };
    h.ops.reply = (op) => (op === 'delete_account' ? reply() : okReply());
    const pendingDelete = h.account.deleteAccount();
    await flush(); // 消す頼みが、返事の待ちに着くまで
    return { release, pendingDelete };
  }

  it('U6-R01a: 返事を待つ間に記録の送りが「アカウントがない」を受けても、先に gone にしない。返事が ok で来たら、not_started で終わり、「この端末で消した」が 1 回届く。不要な警告は出ない', async () => {
    const h = await anonymous();
    await keep(h, 'r1');
    const deleted = jest.fn();
    h.account.onDeviceDeleted(deleted);
    const { release, pendingDelete } = await heldDelete(h, () => okReply({ apple_revoked: false, already_deleted: false }));
    h.gate.next = { type: 'gone' };
    await h.records.retry(); // 送りが「アカウントがない」を受ける（BR3.8）。消す頼みが走っている
    h.gate.next = undefined;
    expect(h.account.state().phase).toBe('anonymous'); // 返事を待つ間は、gone にしない
    release();
    expect(await pendingDelete).toEqual({ kind: 'delete', status: 'succeeded' });
    await h.account.settled();
    expect(h.account.state()).toMatchObject({ phase: 'not_started', operationNote: undefined });
    expect(pending(h)).toBe(0);
    expect((await h.session.read()).status).toBe('none');
    expect(deleted).toHaveBeenCalledTimes(1);
    expect(h.lines.filter((l) => l.includes('invalid_transition'))).toHaveLength(0);
    expect(h.lines.filter((l) => l.includes('delete_cleanup_stopped'))).toHaveLength(0);
  });

  it('U6-R01b: 返事を待つ間にログインの情報が使えなくなり、phase が pending になった形（M54 の形 (b)）：表の pending → not_started で S0 に戻し、後片付けを終え、「消せた」と返す。この端末で消したことを 1 回知らせ、メモを消す。警告なし', async () => {
    const h = await anonymous();
    await keep(h, 'r1');
    const deleted = jest.fn();
    h.account.onDeviceDeleted(deleted);
    const { release, pendingDelete } = await heldDelete(h, () => okReply({ apple_revoked: false, already_deleted: false }));
    h.auth.signInResult = () => ({ reply: { type: 'no_reply' } }); // 新しい匿名を作れない：pending のまま（作り直しが済まない）
    h.gate.next = { type: 'ambiguous' }; // ログインの情報が使えない（BR9.2）：anonymous → pending
    await h.records.retry();
    await flush();
    h.gate.next = undefined;
    expect(h.account.state().phase).toBe('pending');
    release();
    expect(await pendingDelete).toEqual({ kind: 'delete', status: 'succeeded' });
    await h.account.settled();
    expect(h.lines.filter((l) => l.includes('delete_cleanup_stopped'))).toHaveLength(0);
    expect(h.lines.filter((l) => l.includes('invalid_transition'))).toHaveLength(0);
    expect(deleted).toHaveBeenCalledTimes(1);
    expect(h.account.state().phase).toBe('not_started'); // S0 に戻る（新しい匿名のアカウントを、飼い主が押さずに作らない）
    expect(h.account.state().operationNote).toBeUndefined(); // メモは終わった
    expect(pending(h)).toBe(0);
    expect((await h.session.read()).status).toBe('none');
  });

  it('U6-R01c: 返事が来ない（network）形でも、あとで「アカウントがない」を扱う。メモ（unsettled）が先に決める（BR6.9）：後片付けが済み、「この端末で消した」が 1 回届く', async () => {
    const h = await anonymous();
    await keep(h, 'r1');
    const deleted = jest.fn();
    h.account.onDeviceDeleted(deleted);
    const { release, pendingDelete } = await heldDelete(h, () => NO_REPLY);
    h.gate.next = { type: 'gone' };
    await h.records.retry();
    h.gate.next = undefined;
    release();
    expect(await pendingDelete).toEqual({ kind: 'delete', status: 'failed', error: { kind: 'network' } });
    await h.account.settled();
    expect(h.account.state()).toMatchObject({ phase: 'not_started' });
    expect(pending(h)).toBe(0);
    expect(deleted).toHaveBeenCalledTimes(1);
  });

  it('U6-R01d: つなぐの最中の「アカウントがない」は、今までどおり、すぐ gone にする（直したのは、消す頼みの間だけ）', async () => {
    const h = await anonymous();
    await keep(h, 'r1');
    let release!: () => void;
    const held = new Promise<void>((r) => {
      release = r;
    });
    h.auth.linkResult = async () => {
      await held;
      return { reply: { type: 'ok' } };
    };
    const linking = h.account.link('google');
    await flush();
    h.gate.next = { type: 'gone' };
    await h.records.retry();
    await flush();
    h.gate.next = undefined;
    expect(h.account.state().phase).toBe('gone'); // 操作が終わるのを待たない（今までと同じ）
    release();
    await linking;
    await h.account.settled();
  });
});
