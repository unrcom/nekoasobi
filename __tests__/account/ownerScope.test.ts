/**
 * U5（0.4.0）記録の持ち主の扱い（`src/account/recordSync.ts`・`accountService.ts`）：BR3.1〜BR3.8・NFR1.2・NFR4.3・NFR4.6・NFR8.3・NFR8.9。
 * 見える記録の決め（数・一覧が同じ決めを読む）・「消す」「消えていた」の捨てる範囲（対象のアカウントの userId で決める。片づけを止めている間も）・持ち主を空にする範囲・
 * 知らせの持ち主。保存は U3 の iOS の写し（読めない起動の形は Android の写し）、通信・セッションは偽物。本物のサーバーには届かない。
 */
import { androidLikeStorage } from '../helpers/account/androidLikeStorage';
import { USER_A, USER_B, createAccountHarness, reopen } from '../helpers/account/accountHarness';
import type { AccountHarness } from '../helpers/account/accountHarness';
import { createHarness, record } from '../helpers/account/recordHarness';
import { MAX_RETRY_FAILURES, PENDING_KEY_V2, ACCOUNT_KEY } from '../../src/account/policy';
import { inDiscardScope, isVisibleRecord, summarizeVisible } from '../../src/account/recordSync';
import type { TableReply } from '../../src/account/replyMapper';
import type { OperationNote, PendingRecord } from '../../src/account/types';

const KEY = PENDING_KEY_V2;
const serverError: TableReply = { type: 'result', status: 500 };
const accountGone: TableReply = { type: 'result', status: 409, code: '23503' };

/** 持ち主 A・B・なしの記録（a1・a2・b1・n1）を、通信なしで端末に置く。最後の持ち主は「なし（受ける）」 */
async function threeOwners() {
  const h = createHarness({ userId: USER_A });
  h.net.online = false;
  await h.sync.saveRecord(record('a1'));
  await h.sync.saveRecord(record('a2'));
  h.sync.currentOwner({ userId: USER_B, accepting: true });
  await h.sync.saveRecord(record('b1'));
  h.sync.currentOwner({ userId: undefined, accepting: true });
  await h.sync.saveRecord(record('n1'));
  return h;
}

const idsOf = (h: { sync: { pendingRecords(): readonly PendingRecord[] } }) =>
  h.sync.pendingRecords().map((r) => r.clientId).sort();

describe('U5 見える記録の決め（BR3.2・NFR8.3。1 か所の関数）', () => {
  const base = { clientId: 'x', playedAt: '2026-01-01T00:00:00.000Z', durationMs: 1000, failures: 0 } as const;

  it.each([
    ['持ち主なし・今の持ち主 A', { ...base }, USER_A, true],
    ['持ち主なし・今の持ち主がいない（S0）', { ...base }, undefined, true],
    ['持ち主 A・今の持ち主 A', { ...base, ownerUserId: USER_A }, USER_A, true],
    ['持ち主 B・今の持ち主 A（ほかのアカウントの記録）', { ...base, ownerUserId: USER_B }, USER_A, false],
    ['持ち主 A・今の持ち主がいない（S0。持ち主なしだけが見える）', { ...base, ownerUserId: USER_A }, undefined, false],
    ['仮の記録（持ち主 A・今の持ち主 A）', { ...base, ownerUserId: USER_A, draft: true as const }, USER_A, false],
    ['仮の記録（持ち主なし）', { ...base, draft: true as const }, USER_A, false],
  ])('U5-BR3.2: %s → 見える？', (_name, rec, owner, visible) => {
    expect(isVisibleRecord(rec, owner)).toBe(visible);
  });

  it('U5-BR3.3: 数と失敗の印は、見える記録だけで数える（ほかのアカウント・仮は入らない）', async () => {
    const h = await threeOwners(); // 今の持ち主は「なし」：n1 だけが見える
    expect(h.sync.status()).toMatchObject({ count: 1, hasFailed: false });
    h.sync.currentOwner({ userId: USER_A, accepting: true });
    expect(h.sync.status().count).toBe(3); // a1・a2 と、持ち主なしの n1
    h.sync.currentOwner({ userId: USER_B, accepting: true });
    expect(h.sync.status().count).toBe(2); // b1 と n1
    h.sync.currentOwner({ userId: 'user-c', accepting: true });
    expect(h.sync.status().count).toBe(1); // 持ち主なしの n1 だけ
    await h.sync.saveDraft(record('draft1')); // 仮は数に入らない
    expect(h.sync.status().count).toBe(1);
  });

  it('U5-BR3.3: 送り直しが続けて失敗している印は、見える記録の失敗だけで立つ。ほかのアカウントの記録の失敗では、立たない', async () => {
    const h = createHarness({ userId: USER_B });
    h.net.online = false;
    await h.sync.saveRecord(record('b1'));
    h.net.online = true;
    h.table.onInsert = () => serverError;
    for (let i = 0; i < MAX_RETRY_FAILURES; i += 1) await h.sync.retry();
    expect(h.sync.pendingRecords()[0].failures).toBeGreaterThanOrEqual(MAX_RETRY_FAILURES);
    expect(h.sync.status()).toMatchObject({ count: 1, hasFailed: true }); // B から見ると、失敗している
    h.sync.currentOwner({ userId: USER_A, accepting: true });
    expect(h.sync.status()).toMatchObject({ count: 0, hasFailed: false }); // A から見ると、見えない
    h.sync.currentOwner({ userId: undefined, accepting: true });
    expect(h.sync.status()).toMatchObject({ count: 0, hasFailed: false });
  });

  it('U5-NFR8.3: 数と一覧が、同じ決めで揃う（ほかのアカウント・持ち主なし・今のアカウントの記録を混ぜた状態で、数 ＝ 一覧の「端末だけにある」の件数）', async () => {
    const h = await threeOwners();
    for (const owner of [USER_A, USER_B, 'user-c', undefined]) {
      h.sync.currentOwner({ userId: owner, accepting: true });
      h.session.usable = owner ? { type: 'fresh', accessToken: 't', userId: owner } : { type: 'no_session' };
      const listed = await h.sync.listRecords();
      const onDevice = (listed.ok ? listed.records : listed.pendingOnly).filter((r) => r.pendingOnDevice).map((r) => r.record.clientId).sort();
      expect({ owner, count: h.sync.status().count }).toEqual({ owner, count: onDevice.length });
    }
    // A の一覧は、b1 を含まない（見えない）
    h.sync.currentOwner({ userId: USER_A, accepting: true });
    h.session.usable = { type: 'fresh', accessToken: 't', userId: USER_A };
    const listedA = await h.sync.listRecords();
    expect(listedA.ok && listedA.records.map((r) => r.record.clientId).sort()).toEqual(['a1', 'a2', 'n1']);
  });

  it('U5-NFR1.2: 見える記録の数と失敗の印は、記録 1,000 件を 1 回の走査で出す（1 件につき持ち主を 2 回までしか見ない。入れ子の走査がない）', () => {
    const reads = { owner: 0, draft: 0, failures: 0 };
    const records: PendingRecord[] = Array.from({ length: 1000 }, (_, i) => {
      const rec = { clientId: `r${i}`, playedAt: '2026-01-01T00:00:00.000Z', durationMs: 1 } as Record<string, unknown>;
      let owner: string | undefined = i % 3 === 0 ? USER_A : i % 3 === 1 ? USER_B : undefined;
      let failures = i % 500 === 0 ? MAX_RETRY_FAILURES : 0;
      Object.defineProperty(rec, 'ownerUserId', { get: () => ((reads.owner += 1), owner), set: (v: string | undefined) => void (owner = v), enumerable: true });
      Object.defineProperty(rec, 'draft', { get: () => ((reads.draft += 1), undefined), enumerable: true });
      Object.defineProperty(rec, 'failures', { get: () => ((reads.failures += 1), failures), set: (v: number) => void (failures = v), enumerable: true });
      return rec as unknown as PendingRecord;
    });
    const summary = summarizeVisible(records, USER_A);
    expect(summary.count).toBe(334 + 333); // A の分（i % 3 === 0）と、持ち主なし（i % 3 === 2）
    expect(summary.hasFailed).toBe(true);
    expect(reads.owner).toBeLessThanOrEqual(2 * records.length);
    expect(reads.draft).toBeLessThanOrEqual(records.length);
    expect(reads.failures).toBeLessThanOrEqual(records.length);
  });

  it('U5-BR3.1: 持ち主が今のアカウントでない記録は、送らない（B の記録は、A のとき送り直しでも、まとめの前の送りでも、窓口に出ない）', async () => {
    const h = await threeOwners();
    h.sync.currentOwner({ userId: USER_A, accepting: true });
    h.net.online = true;
    h.session.usable = { type: 'fresh', accessToken: 't', userId: USER_A };
    await h.sync.retry();
    await h.sync.flushOwned();
    expect(h.table.inserts.map((r) => r.client_id).sort()).toEqual(['a1', 'a2']); // b1 も、持ち主なしの n1 も送らない
    expect(idsOf(h)).toEqual(['b1', 'n1']);
  });
});

describe('U5 サーバーに断られた記録の持ち主（BR3.11・NFR6.16）', () => {
  it('送る時のログインが別のアカウント B に替わっていて、サーバーが 403・42501 で断った A の記録は、端末に残り、持ち主は A のまま。B の見える記録・数・一覧に入らない', async () => {
    const h = createHarness({ userId: USER_A });
    h.net.online = false;
    await h.sync.saveRecord(record('a1'));
    h.net.online = true;
    h.table.authUid = () => USER_B;
    await h.sync.retry();
    expect(h.table.insertsRejected).toBe(1);
    const pending = h.sync.pendingRecords();
    expect(pending.map((r) => [r.clientId, r.ownerUserId])).toEqual([['a1', USER_A]]);
    expect(pending.some((r) => isVisibleRecord(r, USER_B))).toBe(false);
    expect(summarizeVisible(pending, USER_B)).toEqual({ count: 0, hasFailed: false });
    expect(pending.every((r) => isVisibleRecord(r, USER_A))).toBe(true); // A から見ると、まだ見える
  });
});

describe('U5 「消す」「消えていた」の捨てる範囲（BR3.4・BR3.5・NFR4.6）', () => {
  it.each(['account_gone', 'device_deleted'] as const)(
    'U5-BR3.4/3.5: discardAll(%s, A) は、A の記録と持ち主なしの記録だけを捨てる。B の記録は残る（端末にも・メモリにも）。捨てたものは discarded',
    async (reason) => {
      const h = await threeOwners();
      await h.sync.discardAll(reason, USER_A);
      expect(idsOf(h)).toEqual(['b1']);
      expect(JSON.parse(h.storage.disk.file(KEY) as string).map((r: { clientId: string }) => r.clientId)).toEqual(['b1']);
      expect(['a1', 'a2', 'n1'].map((id) => h.sync.recordState(id))).toEqual(['discarded', 'discarded', 'discarded']);
      expect(h.sync.recordState('b1')).toBe('kept');
    },
  );

  it.each(['account_gone', 'device_deleted'] as const)(
    'U5-NFR4.6: 今の持ち主の知らせが空の間（片づけを止めている間の形）でも、discardAll(%s, A) は A の記録を捨てる。今の持ち主に左右されない。B の記録は残る',
    async (reason) => {
      const h = await threeOwners(); // 今の持ち主は「なし」（止めている間と同じ）
      expect(h.sync.status().count).toBe(1); // 見える記録だけで決めると、a1・a2 は見えない（捨て残す形）
      await h.sync.discardAll(reason, USER_A);
      expect(idsOf(h)).toEqual(['b1']);
    },
  );

  it.each(['account_gone', 'device_deleted'] as const)('U5-BR3.4/3.5: 対象のアカウントがない（userId なし）ときは、持ち主なしの記録だけ捨てる（%s）', async (reason) => {
    const h = await threeOwners();
    await h.sync.discardAll(reason, undefined);
    expect(idsOf(h)).toEqual(['a1', 'a2', 'b1']);
  });

  it('U5-BR3.4: 「消す」で閉じるのは、消したアカウントだけ。ほかのアカウント B の保存は、そのまま受ける', async () => {
    const h = await threeOwners();
    await h.sync.discardAll('device_deleted', USER_A);
    h.sync.currentOwner({ userId: USER_A, accepting: true });
    expect((await h.sync.saveRecord(record('a3'))).outcome).toBe('discarded');
    h.sync.currentOwner({ userId: USER_B, accepting: true });
    expect((await h.sync.saveRecord(record('b2'))).outcome).toBe('kept');
  });

  it('U5-NFR8.9: 捨てたあと、捨てた件数と、ほかのアカウントの記録を残した件数を、数だけ 1 つのログに残す（ID・持ち主は入らない）', async () => {
    const h = await threeOwners();
    await h.sync.discardAll('account_gone', USER_A);
    const logs = h.lines.filter((l) => l.includes('records_discarded'));
    expect(logs).toHaveLength(1);
    expect(logs[0]).toContain('reason=account_gone');
    expect(logs[0]).toContain('count=3');
    expect(logs[0]).toContain('kept=1');
    expect(logs[0]).not.toMatch(/user-a|user-b|a1|b1/);
  });

  it('U5-BR3.4: 読めなかった記録のキーでも、「消す」は書ける（reset）。残すのは、メモリにある、ほかのアカウントの記録だけ。印が消える', async () => {
    const seed = createHarness();
    seed.net.online = false;
    await seed.sync.saveRecord(record('disk1'));
    const run = seed.storage.restart();
    run.faults.unreadableFiles.add(KEY);
    const h = createHarness({ storage: run, userId: USER_B });
    h.net.online = false;
    await h.sync.saveRecord(record('mem-b')); // メモリだけ（B の記録）
    expect(h.sync.status().blocked).toBe(true);
    await h.sync.discardAll('device_deleted', USER_A);
    expect(h.sync.status().blocked).toBe(false);
    expect(h.sync.pendingRecords().map((r) => r.clientId)).toEqual(['mem-b']);
    expect(JSON.parse(run.disk.file(KEY) as string).map((r: { clientId: string }) => r.clientId)).toEqual(['mem-b']);
  });

  it('U5-BR3.5: 捨てる範囲の関数は、対象のアカウントの記録と持ち主なしだけを含む（ほかの持ち主は含まない）', () => {
    const mk = (ownerUserId?: string) => ({ clientId: 'x', playedAt: '', durationMs: 1, failures: 0, ownerUserId }) as PendingRecord;
    expect(inDiscardScope(mk(USER_A), USER_A)).toBe(true);
    expect(inDiscardScope(mk(undefined), USER_A)).toBe(true);
    expect(inDiscardScope(mk(USER_B), USER_A)).toBe(false);
    expect(inDiscardScope(mk(USER_A), undefined)).toBe(false);
    expect(inDiscardScope(mk(undefined), undefined)).toBe(true);
  });
});

describe('U5 持ち主を空にする範囲（BR3.6）', () => {
  it('U5-BR3.6: clearOwner(A) は、A の記録だけ持ち主を空にする。B の記録・持ち主なしの記録は変わらない。捨てない', async () => {
    const h = await threeOwners();
    await h.sync.clearOwner(USER_A);
    const owners = Object.fromEntries(h.sync.pendingRecords().map((r) => [r.clientId, r.ownerUserId]));
    expect(owners).toEqual({ a1: undefined, a2: undefined, b1: USER_B, n1: undefined });
  });

  it('U5-BR3.6: 持ち主のいないアカウントを指しても、何も変わらない（全員を空にする形にならない）', async () => {
    const h = await threeOwners();
    await h.sync.clearOwner('user-nobody');
    const owners = Object.fromEntries(h.sync.pendingRecords().map((r) => [r.clientId, r.ownerUserId]));
    expect(owners).toEqual({ a1: USER_A, a2: USER_A, b1: USER_B, n1: undefined });
  });
});

describe('U5 知らせの持ち主（承認の場の点 2・NFR6.3）', () => {
  it('U5-点2: 送っている間に今の持ち主が変わっても、「アカウントがない」の知らせには、送った記録の持ち主（A）が付く（今の持ち主 B ではない）', async () => {
    const h = createHarness({ userId: USER_A });
    h.net.online = false;
    await h.sync.saveRecord(record('a1'));
    h.net.online = true;
    const gone: Array<string | undefined> = [];
    h.sync.onAccountGone((u) => gone.push(u));
    let release!: (reply: TableReply) => void;
    h.table.onInsert = () => new Promise<TableReply>((resolve) => (release = resolve)) as unknown as TableReply; // 返らない通信
    const sending = h.sync.retry();
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(h.table.inserts).toHaveLength(1);
    h.sync.currentOwner({ userId: USER_B, accepting: true }); // 切り替えた（今の持ち主が B になった）
    release(accountGone);
    await sending;
    expect(gone).toEqual([USER_A]);
  });
});

describe('U5 片づけを止めている間の「消す」「消えていた」「まとめ」（NFR4.6・BR3.5・BR3.6。AccountService の本物の道）', () => {
  const FRESH = { type: 'fresh' as const, accessToken: 't', userId: USER_A, expiresAt: 0 };
  const goneReply = { type: 'json' as const, status: 200, body: { ok: false, error: { kind: 'account_gone' } } };
  const older = { startedAt: 1, fromUserId: USER_A, launchId: 'older-launch' };

  /**
   * 読めない起動で「アカウントがない」を受け、片づけを止めている形（`cleanupPending`）。端末には、A の記録（disk1）と、ほかのアカウント B の記録（disk-b）が残っている。
   * 保存の中の状態は anonymous の A（メモがあれば、メモつき）。読み直し（reread）で、片づけが決まる
   */
  async function heldWithOtherAccount(note?: OperationNote) {
    const droid = androidLikeStorage();
    const h = createAccountHarness({ android: droid });
    await h.putSession();
    await h.putState({ phase: 'anonymous', userId: USER_A });
    h.table.onInsert = () => ({ type: 'no_reply' });
    h.gate.next = FRESH;
    await h.account.checkOnOpen();
    await h.account.settled();
    await h.records.saveRecord(record('disk1'));
    const stored = JSON.parse(droid.rows()[KEY]) as unknown[];
    await droid.setItem(KEY, JSON.stringify([...stored, { ...record('disk-b'), ownerUserId: USER_B, failures: 0 }]));
    await h.putState({ phase: 'anonymous', userId: USER_A, ...(note ? { operationNote: note } : {}) });
    const second = createAccountHarness({ android: droid, keyStore: h.keyStore });
    second.gate.next = FRESH;
    second.ops.reply = () => goneReply;
    droid.faults.failNextGet(ACCOUNT_KEY);
    await second.account.checkOnOpen();
    await second.account.settled();
    expect(second.account.state()).toMatchObject({ phase: 'gone', cleanupPending: true });
    return { droid, second };
  }
  const idsOnDisk = (droid: { rows(): Record<string, string> }) => (JSON.parse(droid.rows()[KEY]) as Array<{ clientId: string }>).map((r) => r.clientId).sort();

  it('U5-NFR4.6: 「消えていた」（BR8.3）が、止めている間のあとの読み直しで決まる：消えた A の記録だけ捨てる。B の記録は残る（止めている間は、今の持ち主の知らせが空）', async () => {
    const { droid, second } = await heldWithOtherAccount();
    await second.account.reread();
    await second.account.settled();
    expect(second.account.state()).toMatchObject({ phase: 'gone', cleanupPending: false });
    expect(idsOnDisk(droid)).toEqual(['disk-b']);
  });

  it('U5-NFR4.6: メモで決まる「消す」（「消せた」の印つき）が、止めている間のあとの読み直しで決まる：消した A の記録だけ捨てる。B の記録は残る', async () => {
    const { droid, second } = await heldWithOtherAccount({ ...older, kind: 'delete', state: 'unsettled', serverConfirmed: true });
    second.account.onDeviceDeleted(() => undefined);
    await second.account.reread();
    await second.account.settled();
    expect(second.account.state()).toMatchObject({ phase: 'not_started', cleanupPending: false });
    expect(idsOnDisk(droid)).toEqual(['disk-b']);
  });

  it('U5-BR3.6: まとめの途中の回復（merged）：まとめる元 A の記録だけ、持ち主を空にする。B の記録は、持ち主が B のまま', async () => {
    const { droid, second } = await heldWithOtherAccount({ ...older, kind: 'merge', state: 'unsettled' });
    await second.account.reread();
    await second.account.settled();
    expect(second.account.state()).toMatchObject({ phase: 'not_started', goneReason: 'merged' });
    const owners = Object.fromEntries((JSON.parse(droid.rows()[KEY]) as PendingRecord[]).map((r) => [r.clientId, r.ownerUserId]));
    expect(owners).toEqual({ disk1: undefined, 'disk-b': USER_B });
  });
});

describe('U5 つないだ人のログインが使えなくなったとき・匿名のとき（BR3.6・BR3.7）', () => {
  /** A のアカウントの状態（保存）と、A の記録 a1・ほかのアカウント B の記録 b1 を置き、ログインのない端末で開き直した形（ログインが使えなくなった形） */
  async function loginLost(phase: 'anonymous' | 'linked') {
    const seed = createAccountHarness();
    await seed.putState({ phase, userId: USER_A, ...(phase === 'linked' ? { linkedProvider: 'google' as const } : {}) });
    seed.table.onInsert = () => ({ type: 'no_reply' });
    seed.gate.next = { type: 'fresh', accessToken: 't', userId: USER_A, expiresAt: 0 };
    seed.records.currentOwner({ userId: USER_A, accepting: true });
    await seed.records.saveRecord(record('a1'));
    seed.records.currentOwner({ userId: USER_B, accepting: true });
    await seed.records.saveRecord(record('b1'));
    const h = reopen(seed);
    h.auth.signInResult = async () => ({ reply: { type: 'no_reply' } }); // 新しい匿名は、まだ作れない
    await h.account.checkOnOpen();
    await h.account.settled();
    await h.records.init(); // 記録を読む（つないだ人のログイン消失では、記録に触れないので、ここで初めて読む）
    return h;
  }
  const ownersOf = (h: AccountHarness) => Object.fromEntries(h.records.pendingRecords().map((r) => [r.clientId, r.ownerUserId]));

  it('U5-BR3.7: つないだ人（linked）のログインが使えなくなった：持ち主を空にしない（A の記録は A のまま）。B の記録も変わらない。S0 は session_lost', async () => {
    const h = await loginLost('linked');
    expect(h.account.state()).toMatchObject({ phase: 'not_started', goneReason: 'session_lost' });
    expect(ownersOf(h)).toEqual({ a1: USER_A, b1: USER_B });
  });

  it('U5-BR3.6: 匿名（anonymous）のログインが使えなくなった：その匿名のアカウント A の記録だけ、持ち主を空にする（新しい匿名が引き継ぐ）。B の記録は変わらない', async () => {
    const h = await loginLost('anonymous');
    expect(h.account.state()).toMatchObject({ phase: 'pending' });
    expect(ownersOf(h)).toEqual({ a1: undefined, b1: USER_B });
  });
});
