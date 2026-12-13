/**
 * 1.0.0（U1）の試験：ログアウトのあと、別のアカウント Y で入っても、前のアカウント X の記録は、端末に残るが、Y には見えず・Y のログインでは送られず・Y の消す対象にもならない。
 * X で入り直すと、見えて、送れていない分は送られる（BR1.3・FR1.2）。アカウントの切り替えをなくしたあと、この道が「別のアカウントに替わる唯一の道」になる。
 * 本物の `RecordSync` と `AccountService`（保存は U3 の iOS の写し）。窓口（Auth・U5 の操作・記録の表・サインインの画面・タイマー）だけ偽物。
 * 「見えない・送られない・消えない」を見る前に、先に「X の記録が、ここにある・X では見える」を見る（`project.md` の Corrections：「ある（1）」を見てから「消えた（0）」を見る）。
 * 本物のサインイン・サーバーでしか分からない所（入れ替わるセッション）は、ここでは確かめたことにしない（`code-summary.md` の「偽物と本物で違いうる所」）。
 * 通しの細かい形（送りの途中のログインの入れ替わり・上限 10 秒・session_lost など）は、`crossAccount.test.ts` が持つ。
 */
import { ACCOUNT_KEY } from '../../src/account/policy';
import { USER_A, USER_B, reopen } from '../helpers/account/accountHarness';
import type { AccountHarness } from '../helpers/account/accountHarness';
import { SENT, SERVER_ERROR, keepRecords, linkedAccount, okReply, openAccount } from '../helpers/account/linkedHarness';
import { record } from '../helpers/account/recordHarness';

const X_IDS = ['x1', 'x2'];

const owners = (h: AccountHarness) => Object.fromEntries(h.records.pendingRecords().map((r) => [r.clientId, r.ownerUserId]));
const sentIds = (h: AccountHarness) => h.table.inserts.map((r) => r.client_id);
const pendingIds = async (h: AccountHarness) => {
  const listed = await h.records.listRecords();
  return listed.ok ? listed.records.filter((r) => r.pendingOnDevice).map((r) => r.record.clientId).sort() : [];
};

/** X（つないだ人）が、送れていない記録 x1・x2 を持っている端末。「X では、見える・数に入る」を、先に確かめて返す */
async function deviceOfX(ids: readonly string[] = X_IDS) {
  const h = await linkedAccount();
  await keepRecords(h, ...ids);
  h.table.onInsert = () => SERVER_ERROR; // これから先、X の記録は送れない（端末に残る）
  expect(h.records.status().count).toBe(ids.length); // 先に「ある」を見る
  expect(await pendingIds(h)).toEqual([...ids].sort());
  expect(owners(h)).toEqual(Object.fromEntries(ids.map((id) => [id, USER_A])));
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

describe('1.0.0 U1 BR1.3: ログアウト → 別のアカウント Y（送れていない記録がある形）', () => {
  it('ログアウトした端末：状態は not_started・logged_out。X の記録は、持ち主 X のまま端末に残る。X の記録は、どこにも数えられない（S0 の端末）', async () => {
    const h = await deviceOfX();
    expect((await h.account.logout()).status).toBe('succeeded');
    expect(h.account.state()).toMatchObject({ phase: 'not_started', goneReason: 'logged_out' });
    expect(h.account.state().userId).toBeUndefined();
    expect(h.records.pendingRecords()).toHaveLength(2); // 端末には、ある
    expect(owners(h)).toEqual({ x1: USER_A, x2: USER_A }); // 持ち主を空にしない・書き換えない
    expect(h.records.status().count).toBe(0); // 数には入らない
  });

  it('Y で入る：X の記録は、数にも一覧にも出ない。持ち主は X のまま（持ち主なしにならない）', async () => {
    const h = await deviceOfX();
    await h.account.logout();
    await signInAs(h, USER_B);
    expect(h.records.status().count).toBe(0);
    h.table.server = [];
    const listed = await h.records.listRecords();
    expect(listed.ok && listed.records).toEqual([]);
    expect(h.records.pendingRecords()).toHaveLength(2);
    expect(owners(h)).toEqual({ x1: USER_A, x2: USER_A });
  });

  it('Y のログインでは、X の記録は送られない（送れる形にしても。送り直し・送れるだけ送るの、どちらも）', async () => {
    const h = await deviceOfX();
    await h.account.logout();
    const sentBefore = sentIds(h).length;
    await signInAs(h, USER_B);
    h.table.onInsert = () => SENT; // 送れる形にしても…
    await h.records.retry();
    expect(await h.records.flushOwned()).toBe(true);
    expect(sentIds(h).slice(sentBefore).filter((id) => X_IDS.includes(id))).toEqual([]); // …X の記録は送られない
    expect(owners(h)).toEqual({ x1: USER_A, x2: USER_A });
  });

  it('Y が「記録とアカウントを消す」を押しても、X の記録は消えない。Y の記録だけが消える', async () => {
    const h = await deviceOfX();
    await h.account.logout();
    await signInAs(h, USER_B);
    h.table.onInsert = () => ({ type: 'no_reply' as const });
    await h.records.saveRecord(record('y1'));
    expect(owners(h)).toEqual({ x1: USER_A, x2: USER_A, y1: USER_B }); // 先に「Y の記録がある」を見る
    h.account.onDeviceDeleted(() => undefined);
    h.ops.reply = () => okReply({ apple_revoked: false, already_deleted: false });
    expect((await h.account.deleteAccount()).status).toBe('succeeded');
    expect(owners(h)).toEqual({ x1: USER_A, x2: USER_A }); // y1 は消えた。X の分は残る
  });

  it('X で入り直す：X の記録は見える・数に入る。送れる形にすると、送られて、端末から消える', async () => {
    const h = await deviceOfX();
    await h.account.logout();
    await signInAs(h, USER_B);
    await h.account.logout(); // Y をやめて、X に戻る
    await signInAs(h, USER_A);
    expect(h.records.status().count).toBe(2);
    expect(await pendingIds(h)).toEqual([...X_IDS].sort()); // 見える（送れない形のまま）
    await h.records.flushOwned(); // 入ったあとの送り（裏で走るもの）が終わるのを待つ
    h.table.onInsert = () => SENT;
    const before = sentIds(h).length;
    await h.records.retry();
    expect(sentIds(h).slice(before).sort()).toEqual([...X_IDS].sort());
    expect(h.records.pendingRecords()).toHaveLength(0);
  });

  it('アプリを閉じて開き直しても（持ち主は保存に残る）、Y のとき X の記録は見えない・送られない', async () => {
    const h = await deviceOfX();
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
    expect(owners(next)).toEqual({ x1: USER_A, x2: USER_A });
  });

  it('送れていない記録が 0 件の形（すべて送れたあとにログアウト）：Y で入っても、X の記録は端末にも、一覧にも数にもない。X で入り直すと、何も増えない', async () => {
    const h = await linkedAccount();
    h.table.onInsert = () => SENT;
    await h.records.saveRecord(record('sent1')); // すぐ送れる
    await h.records.flushOwned();
    expect(h.records.pendingRecords()).toHaveLength(0); // 先に「端末に残るものはない」を見る
    await h.account.logout();
    await signInAs(h, USER_B);
    expect(h.records.pendingRecords()).toHaveLength(0);
    expect(h.records.status().count).toBe(0);
    await h.account.logout();
    await signInAs(h, USER_A);
    expect(h.records.status().count).toBe(0);
  });

  it('ログアウトの状態は、保存に logged_out で残る。保存の中身に、X の記録の持ち主の書き換えがない', async () => {
    const h = await deviceOfX();
    await h.account.logout();
    const saved = h.storage.disk.file(ACCOUNT_KEY);
    expect(String(saved)).toContain('logged_out');
    expect(owners(h)).toEqual({ x1: USER_A, x2: USER_A });
  });
});
