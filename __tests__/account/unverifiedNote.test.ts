/**
 * U6 確かめられない「消している」メモ（`src/account/unverifiedNote.ts`・`accountService.ts`。Step 22。SD8・NFR5.19・NFR5.14）：UT-27〜UT-33。
 * 保存は U3 の iOS の写し。ログインの値の置き場・RecordSync は本物（鍵置き場・暗号・通信は偽物）。SessionGate・Auth・U5 の操作・サインインは返事を作れる偽物。
 * 「前の起動で、消す途中で閉じた」形は、前の起動の印（launchId）の入ったメモを保存に置いて、起こし直して作る。
 */
import { INACTIVE_PERIOD_MS } from '../../src/account/policy';
import { ACCOUNT_KEY } from '../../src/account/policy';
import { asConfirmedDeleteNote, holdExpired, isSubject } from '../../src/account/unverifiedNote';
import { DAY, NOW, USER_A, USER_B, createAccountHarness, reopen } from '../helpers/account/accountHarness';
import type { AccountHarness } from '../helpers/account/accountHarness';
import { record } from '../helpers/account/recordHarness';

const okReply = (data: unknown = {}) => ({ type: 'json' as const, status: 200, body: { ok: true, data } });
const errReply = (kind: string, status = 200) => ({ type: 'json' as const, status, body: { ok: false, error: { kind } } });
const SENT = { type: 'result' as const, status: 201 };
const NO_REPLY = { type: 'no_reply' as const };

const savedState = (h: AccountHarness) => JSON.parse(h.storage.disk.file(ACCOUNT_KEY) as string);
const pending = (h: AccountHarness) => h.records.pendingRecords();
const insertedIds = (h: AccountHarness) => h.table.inserts.map((row) => row.client_id);

async function open(h: AccountHarness) {
  await h.records.init();
  await h.account.checkOnOpen();
  await h.account.settled();
}

async function keep(h: AccountHarness, ...ids: string[]): Promise<void> {
  h.table.onInsert = () => NO_REPLY;
  for (const id of ids) await h.records.saveRecord(record(id));
  h.table.onInsert = () => SENT;
}

/**
 * 「前の起動で、消す途中で閉じ、ログインの値が解けなくなった」端末で開く：記録 3 件（持ち主 A）・前の起動の delete メモ。
 * `kind` は、開く前の状態（linked か anonymous）。`startedAt` は、メモを書いた時刻
 */
async function held(options: { kind?: 'linked' | 'anonymous'; startedAt?: number } = {}) {
  const kind = options.kind ?? 'linked';
  const seed = createAccountHarness({ time: NOW });
  if (kind === 'linked') seed.auth.linkedProvider = 'apple';
  const base = {
    phase: kind,
    userId: USER_A,
    ...(kind === 'linked' ? { linkedProvider: 'apple' as const } : {}),
    lastServerContactAt: NOW,
  };
  await seed.putSession();
  await seed.putState(base);
  await open(seed);
  await keep(seed, 'r1', 'r2', 'r3');
  await seed.putState({
    ...base,
    operationNote: { kind: 'delete', state: 'running', startedAt: options.startedAt ?? NOW - DAY, fromUserId: USER_A, launchId: 'older-launch' },
  });
  seed.keyStore.values.clear(); // 暗号の鍵が戻らない：ログインの値が解けない
  const next = reopen(seed);
  const deleted = jest.fn();
  next.account.onDeviceDeleted(deleted);
  await open(next);
  return { next, deleted, seed };
}

describe('U6 UT-27 確かめられないメモに移る（SD8）', () => {
  it('U6-UT-27: linked・前の起動の delete メモ・記録 3 件・ログインの値が解けない：メモが unverifiedNote に移り、「この端末で消した」が届かず、not_started・session_lost。3 件は残り、送られない', async () => {
    const { next, deleted } = await held();
    expect(next.account.state()).toMatchObject({ phase: 'not_started', goneReason: 'session_lost', operationNote: undefined });
    expect(next.account.state().unverifiedNote).toMatchObject({ fromUserId: USER_A, accountKind: 'linked' });
    expect(deleted).not.toHaveBeenCalled();
    expect(pending(next).map((r) => [r.clientId, r.ownerUserId]).sort()).toEqual([
      ['r1', USER_A],
      ['r2', USER_A],
      ['r3', USER_A],
    ]);
    expect(next.table.inserts).toHaveLength(0);
    expect(savedState(next).unverifiedNote).toMatchObject({ fromUserId: USER_A }); // 状態（not_started・session_lost）を書いたあとも残っている
  });

  it('U6-UT-27: そのあと「はじめる」で匿名のアカウントができる：unverifiedNote が残る（保存にも）。3 件は A2 に送られず、新しい遊びの記録だけが A2 に送られる', async () => {
    const { next } = await held();
    expect(await next.account.start()).toEqual({ kind: 'start', status: 'succeeded' });
    await next.account.settled();
    expect(next.account.state()).toMatchObject({ phase: 'anonymous', userId: 'user-new' });
    expect(next.account.state().unverifiedNote).toMatchObject({ fromUserId: USER_A });
    expect(savedState(next).unverifiedNote).toMatchObject({ fromUserId: USER_A });
    expect((await next.records.saveRecord(record('n1'))).outcome).toBe('sent');
    expect(insertedIds(next)).toEqual(['n1']); // 持ち主 A の 3 件は、一度も送られていない
    expect(pending(next).map((r) => r.clientId).sort()).toEqual(['r1', 'r2', 'r3']);
  });

  it('U6-UT-27: anonymous だった端末は accountKind が anonymous。確かめられないとき、BR9.2：新しい匿名のアカウントができ、置いていた記録は持ち主 A のまま残る', async () => {
    const { next, deleted } = await held({ kind: 'anonymous' });
    expect(next.account.state().unverifiedNote).toMatchObject({ fromUserId: USER_A, accountKind: 'anonymous' });
    expect(next.account.state()).toMatchObject({ phase: 'anonymous', userId: 'user-new' });
    expect(pending(next).map((r) => r.ownerUserId)).toEqual([USER_A, USER_A, USER_A]);
    expect(deleted).not.toHaveBeenCalled();
  });
});

describe('U6 UT-28・UT-29 新しいアカウント（A2）の返事では決めない（R-09）', () => {
  async function withA2() {
    const state = await held();
    await state.next.account.start();
    await state.next.account.settled();
    return state;
  }

  it('U6-UT-28: A2 の更新ができ、report_activity が通る形で、開き直す・前面に戻る：unverifiedNote が残る。3 件は送られず、捨てられない', async () => {
    const { next } = await withA2();
    const again = reopen(next);
    const deleted = jest.fn();
    again.account.onDeviceDeleted(deleted);
    await open(again);
    await again.account.checkOnForeground();
    await again.account.settled();
    expect(again.account.state().unverifiedNote).toMatchObject({ fromUserId: USER_A });
    expect(again.ops.calls.map((c) => c.op)).toContain('report_activity'); // A2 の確かめは通っている
    expect(pending(again).map((r) => r.clientId).sort()).toEqual(['r1', 'r2', 'r3']);
    expect(again.table.inserts).toHaveLength(0);
    expect(deleted).not.toHaveBeenCalled();
  });

  it('U6-UT-29: A2 が account_gone を受ける：A2 は BR8.3 で gone（M26・M27）。「この端末で消した」は届かず、設定は戻らない。unverifiedNote と、持ち主 A の 3 件は残る', async () => {
    const { next, deleted } = await withA2();
    next.ops.reply = (op) => (op === 'report_activity' ? errReply('account_gone') : okReply());
    await next.account.checkOnForeground();
    await next.account.settled();
    expect(next.account.state()).toMatchObject({ phase: 'gone', goneReason: 'inactive' });
    expect(next.account.state().unverifiedNote).toMatchObject({ fromUserId: USER_A });
    expect(deleted).not.toHaveBeenCalled();
    expect(pending(next).map((r) => r.clientId).sort()).toEqual(['r1', 'r2', 'r3']);
  });
});

describe('U6 UT-30 S0 で戻す：同じアカウントか、ちがうアカウントか', () => {
  it('U6-UT-30: (a) 同じアカウントに入る：unverifiedNote が消え、3 件が 1 件ずつ送られ、「消すのが済んでいなかった」が 1 回返る', async () => {
    const { next } = await held();
    next.ops.reply = (op) => (op === 'check_linked' ? okReply({ linked: true }) : okReply());
    next.auth.idTokenUserId = USER_A;
    next.auth.linkedProvider = 'google';
    const out = await next.account.restoreFromWelcome('google');
    await next.account.settled();
    await next.records.retry(); // 置いていた記録の送り（待たずに始めている）を終わらせる
    expect(out).toEqual({ kind: 'restore_welcome', status: 'succeeded', notice: 'unfinished_delete' });
    expect(next.account.state()).toMatchObject({ phase: 'linked', userId: USER_A });
    expect(next.account.state().unverifiedNote).toBeUndefined();
    expect(savedState(next).unverifiedNote).toBeUndefined();
    expect(insertedIds(next).sort()).toEqual(['r1', 'r2', 'r3']); // 1 件ずつ、1 回ずつ
    expect(pending(next)).toHaveLength(0);
  });

  it('U6-UT-30: (b) ちがうアカウントに入る：3 件は送られず、unverifiedNote が残る。知らせは出ない', async () => {
    const { next } = await held();
    next.ops.reply = (op) => (op === 'check_linked' ? okReply({ linked: true }) : okReply());
    next.auth.idTokenUserId = USER_B;
    next.auth.linkedProvider = 'google';
    const out = await next.account.restoreFromWelcome('google');
    await next.account.settled();
    expect(out).toEqual({ kind: 'restore_welcome', status: 'succeeded' });
    expect(next.account.state()).toMatchObject({ phase: 'linked', userId: USER_B });
    expect(next.account.state().unverifiedNote).toMatchObject({ fromUserId: USER_A });
    expect(next.table.inserts).toHaveLength(0);
    expect(pending(next)).toHaveLength(3);
  });

  it('U6-UT-30: check_linked が not_linked を返しても、決まった「ない」にならない：何も捨てず、unverifiedNote が残る', async () => {
    const { next, deleted } = await held();
    next.ops.reply = (op) => (op === 'check_linked' ? okReply({ linked: false }) : okReply());
    expect(await next.account.restoreFromWelcome('google')).toEqual({ kind: 'restore_welcome', status: 'failed', error: { kind: 'not_linked' } });
    expect(next.account.state().unverifiedNote).toMatchObject({ fromUserId: USER_A });
    expect(pending(next)).toHaveLength(3);
    expect(deleted).not.toHaveBeenCalled();
  });

  /**
   * 確かめの中の (a)・(b) の入り口：状態の `userId` が、確かめられないメモの `fromUserId` と同じで、セッションも A のもの。
   * （S0 で戻す以外で、メモのアカウント自身の状態に戻る形。ふつうは起きにくい守りの道。置いていた記録 3 件）
   */
  async function withOwnSession(configure?: (next: AccountHarness) => void) {
    const seed = createAccountHarness({ time: NOW });
    await seed.putSession();
    await seed.putState({ phase: 'anonymous', userId: USER_A, lastServerContactAt: NOW });
    await open(seed);
    await keep(seed, 'r1', 'r2', 'r3');
    await seed.putState({
      phase: 'anonymous',
      userId: USER_A,
      lastServerContactAt: NOW,
      unverifiedNote: { fromUserId: USER_A, startedAt: NOW - DAY, accountKind: 'anonymous' },
    });
    const next = reopen(seed);
    configure?.(next);
    const deleted = jest.fn();
    next.account.onDeviceDeleted(deleted);
    await open(next);
    await next.records.retry(); // 開いたあとの、記録の送り（待たずに始めている）を終わらせる
    await next.account.settled();
    return { next, deleted };
  }

  it('U6-UT-30: 確かめの中で、メモのアカウント自身の使えるセッションをもう一度得たとき（SD8 の (b)）も、メモが消え、置いていた記録が 1 件ずつ送られる', async () => {
    const { next, deleted } = await withOwnSession();
    expect(next.account.state()).toMatchObject({ phase: 'anonymous', userId: USER_A });
    expect(next.account.state().unverifiedNote).toBeUndefined();
    expect(insertedIds(next).sort()).toEqual(['r1', 'r2', 'r3']);
    expect(deleted).not.toHaveBeenCalled(); // アカウントはあるので、後片付けにならない
  });

  it('U6-UT-30: メモのアカウント自身が「ない」と分かったとき（SD8 の (a)）は、BR7.5 の後片付け：記録・メモが消え、「この端末で消した」が届く。M26・M27 の gone にならない', async () => {
    const { next, deleted } = await withOwnSession((n) => {
      n.gate.next = { type: 'gone' }; // セッションを新しくする頼みが、決まった「アカウントがない」を返す
    });
    expect(next.account.state()).toMatchObject({ phase: 'not_started', unverifiedNote: undefined });
    expect(next.account.state().operationNote).toBeUndefined();
    expect(next.account.state().goneReason).toBeUndefined();
    expect(pending(next)).toHaveLength(0);
    expect(deleted).toHaveBeenCalledTimes(1);
    expect((await next.session.read()).status).toBe('none');
  });
});

describe('U6 UT-31 置いていた記録を手放す期間（2 年。NFR5.14）', () => {
  it('U6-UT-31: 2 年に 1 日足りない：記録とメモが残り、新しい匿名のアカウントができる', async () => {
    const { next } = await held({ kind: 'anonymous', startedAt: NOW - INACTIVE_PERIOD_MS + DAY });
    expect(next.account.state()).toMatchObject({ phase: 'anonymous', userId: 'user-new' });
    expect(next.account.state().unverifiedNote).toMatchObject({ fromUserId: USER_A });
    expect(pending(next).map((r) => r.clientId).sort()).toEqual(['r1', 'r2', 'r3']);
  });

  it('U6-UT-31: 2 年と 1 日：置いていた記録（持ち主 A）だけが捨てられ、メモが消える。A2 の記録は残り、A2 の saveRecord は rejected にならない', async () => {
    const { next } = await held({ kind: 'anonymous', startedAt: NOW - INACTIVE_PERIOD_MS - DAY });
    expect(next.account.state()).toMatchObject({ phase: 'anonymous', userId: 'user-new', unverifiedNote: undefined });
    expect(savedState(next).unverifiedNote).toBeUndefined();
    expect(pending(next)).toHaveLength(0); // 持ち主 A の 3 件が捨てられた
    next.table.onInsert = () => NO_REPLY;
    expect((await next.records.saveRecord(record('a2-1'))).outcome).toBe('kept'); // A2 の記録は受けられ、残る
    expect(pending(next).map((r) => [r.clientId, r.ownerUserId])).toEqual([['a2-1', 'user-new']]);
  });

  it('U6-UT-31: つないでいたアカウント（linked）は、期間では決めない：5 年たっても、メモと記録が残る', async () => {
    const { next } = await held({ kind: 'linked', startedAt: NOW - 5 * INACTIVE_PERIOD_MS });
    expect(next.account.state().unverifiedNote).toMatchObject({ fromUserId: USER_A, accountKind: 'linked' });
    expect(pending(next)).toHaveLength(3);
  });

  it('U6-UT-31: 期間の境目（部品）：ちょうど 2 年は手放す・1 ミリ秒足りないと手放さない。つないでいたアカウントは、いつでも手放さない', () => {
    const anonymousNote = { fromUserId: USER_A, startedAt: 1_000, accountKind: 'anonymous' as const };
    expect(holdExpired(anonymousNote, 1_000 + INACTIVE_PERIOD_MS)).toBe(true);
    expect(holdExpired(anonymousNote, 1_000 + INACTIVE_PERIOD_MS - 1)).toBe(false);
    expect(holdExpired({ ...anonymousNote, accountKind: 'linked' }, 1_000 + 10 * INACTIVE_PERIOD_MS)).toBe(false);
  });

  it('U6-UT-31: 持ち主の比べ（部品）：メモのアカウントと同じときだけ。持ち主がなければ違う', () => {
    const note = { fromUserId: USER_A, startedAt: 1, accountKind: 'anonymous' as const };
    expect(isSubject(note, USER_A)).toBe(true);
    expect(isSubject(note, USER_B)).toBe(false);
    expect(isSubject(note, undefined)).toBe(false);
    expect(asConfirmedDeleteNote(note, 'launch-x')).toMatchObject({ kind: 'delete', serverConfirmed: true, fromUserId: USER_A, launchId: 'launch-x' });
  });
});

describe('U6 UT-32 確かめられないメモがある間に、新しいアカウントで「消す」', () => {
  it('U6-UT-32: 更新が not_authenticated で、アクセスの鍵の期限も切れている形：後片付けにならず、確かめられないメモになる。「消す」では、置いていた記録を含めて全部捨て、メモも消える。確かめられないメモは上書きされない', async () => {
    const seed = createAccountHarness({ time: NOW });
    await seed.putSession({ expiresInSec: -60 }); // アクセスの鍵の期限が切れている
    await seed.putState({ phase: 'anonymous', userId: USER_A, lastServerContactAt: NOW });
    await open(seed);
    await keep(seed, 'r1', 'r2');
    await seed.putState({
      phase: 'anonymous',
      userId: USER_A,
      lastServerContactAt: NOW,
      operationNote: { kind: 'delete', state: 'running', startedAt: NOW - DAY, fromUserId: USER_A, launchId: 'older-launch' },
    });
    const next = reopen(seed);
    next.gate.next = { type: 'ambiguous' }; // 更新が not_authenticated
    next.ops.reply = () => errReply('not_authenticated', 401);
    const deleted = jest.fn();
    next.account.onDeviceDeleted(deleted);
    await open(next);
    // UT-27 と同じに、後片付けにならない
    expect(next.account.state().unverifiedNote).toMatchObject({ fromUserId: USER_A, accountKind: 'anonymous' });
    expect(next.account.state().operationNote).toBeUndefined();
    expect(deleted).not.toHaveBeenCalled();
    expect(pending(next).map((r) => r.ownerUserId)).toEqual([USER_A, USER_A]);
    expect(next.account.state()).toMatchObject({ phase: 'anonymous', userId: 'user-new' }); // 新しい匿名のアカウント（A2）

    // A2 で「消す」を走らせる
    next.gate.next = undefined;
    next.ops.reply = (op) => {
      if (op === 'delete_account') {
        const disk = savedState(next);
        expect(disk.operationNote).toMatchObject({ kind: 'delete', fromUserId: 'user-new' }); // 新しい操作のメモ
        expect(disk.unverifiedNote).toMatchObject({ fromUserId: USER_A }); // 確かめられないメモは、上書きされず残っている
      }
      return okReply();
    };
    expect(await next.account.deleteAccount()).toEqual({ kind: 'delete', status: 'succeeded' });
    expect(next.account.state()).toMatchObject({ phase: 'not_started', operationNote: undefined, unverifiedNote: undefined });
    // U5 で直した（BR3.4・NFR4.6）：「消す」で捨てるのは、消すアカウント（A2）の記録と持ち主なしの記録だけ。置いていた記録（A の持ち主のもの）は、ほかのアカウントの記録なので、残る
    // （U6 の BR7.2 は「置いていた記録を含めて全部捨てる」だった）。A の記録は、A の持ち物のまま端末に残り、A で入り直すと見える
    expect(pending(next).map((r) => [r.clientId, r.ownerUserId])).toEqual([
      ['r1', USER_A],
      ['r2', USER_A],
    ]);
    expect(deleted).toHaveBeenCalledTimes(1);
  });
});

describe('U6 UT-33 「消せた」の印・決まった「ない」の返事は、確かめられないにならない（NFR5.11）', () => {
  it('U6-UT-33: 「消せた」の印のあるメモが控えから戻った形：返事を待たずに後片付けを続ける。確かめられないメモにならない', async () => {
    const seed = createAccountHarness({ time: NOW });
    await seed.putSession();
    await seed.putState({ phase: 'anonymous', userId: USER_A, lastServerContactAt: NOW });
    await open(seed);
    await keep(seed, 'r1');
    await seed.putState({
      phase: 'anonymous',
      userId: USER_A,
      lastServerContactAt: NOW,
      operationNote: { kind: 'delete', state: 'running', startedAt: NOW - DAY, fromUserId: USER_A, launchId: 'older-launch', serverConfirmed: true },
    });
    seed.keyStore.values.clear(); // ログインの値が解けなくても、印があるので続く
    const next = reopen(seed);
    const deleted = jest.fn();
    next.account.onDeviceDeleted(deleted);
    await open(next);
    expect(next.account.state()).toMatchObject({ phase: 'not_started', operationNote: undefined, unverifiedNote: undefined });
    expect(pending(next)).toHaveLength(0);
    expect(deleted).toHaveBeenCalledTimes(1);
  });

  it('U6-UT-33: 決まった「ない」の返事を受けた形（印のないメモ）：後片付けを続ける。確かめられないメモにならない', async () => {
    const seed = createAccountHarness({ time: NOW });
    await seed.putSession();
    await seed.putState({ phase: 'anonymous', userId: USER_A, lastServerContactAt: NOW });
    await open(seed);
    await keep(seed, 'r1');
    await seed.putState({
      phase: 'anonymous',
      userId: USER_A,
      lastServerContactAt: NOW,
      operationNote: { kind: 'delete', state: 'unsettled', startedAt: NOW - DAY, fromUserId: USER_A, launchId: seed.account.state().operationNote?.launchId ?? 'x' },
    });
    const next = reopen(seed);
    next.ops.reply = (op) => (op === 'report_activity' ? errReply('account_gone') : okReply());
    const deleted = jest.fn();
    next.account.onDeviceDeleted(deleted);
    await open(next);
    expect(next.account.state()).toMatchObject({ phase: 'not_started', operationNote: undefined, unverifiedNote: undefined });
    expect(pending(next)).toHaveLength(0);
    expect(deleted).toHaveBeenCalledTimes(1);
  });
});
