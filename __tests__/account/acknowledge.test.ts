/**
 * U6 読めない形と、承認のある回復（`accountService.ts` の `storageHealth`・`acknowledgeLoss`・読めない間の動き。Step 22）：UT-07・UT-38・UT-44f・XT-03・XT-04。
 * 保存は U3 の iOS の写し（読めないファイルは `faults.unreadableFiles`）。ログインの値の置き場・RecordSync は本物（鍵置き場・暗号・通信は偽物）。
 * 本物の端末の保存では未確認（Build and Test）。
 */
import { READFAIL_MARK_KEY } from '../../src/settings/constants';
import { ACCOUNT_KEY, PENDING_KEY_V2, SESSION_CIPHER_KEY, SESSION_KEY, UPGRADE_KEY } from '../../src/account/policy';
import type { StorageKind } from '../../src/account/types';
import { DAY, NOW, USER_A, createAccountHarness, reopen } from '../helpers/account/accountHarness';
import type { AccountHarness } from '../helpers/account/accountHarness';
import type { IosLikeStorage } from '../helpers/iosLikeStorage';
import { record } from '../helpers/account/recordHarness';

const okReply = (data: unknown = {}) => ({ type: 'json' as const, status: 200, body: { ok: true, data } });
const errReply = (kind: string, status = 200) => ({ type: 'json' as const, status, body: { ok: false, error: { kind } } });
const SENT = { type: 'result' as const, status: 201 };
const NO_REPLY = { type: 'no_reply' as const };

const KINDS: StorageKind[] = ['state', 'session', 'records', 'upgrade'];
const unreadable = (...keys: string[]) => (storage: IosLikeStorage) => keys.forEach((key) => storage.faults.unreadableFiles.add(key));
const savedState = (h: AccountHarness) => JSON.parse(h.storage.disk.file(ACCOUNT_KEY) as string);
const pending = (h: AccountHarness) => h.records.pendingRecords();
const healthKinds = (h: AccountHarness) => h.account.storageHealth().kinds.map((k) => k.kind);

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

/** 匿名（セッションあり・記録 3 件・引き継ぎの印あり）の、閉じた端末の写し（まだ開いていない） */
async function seedAnonymous(options: { linked?: boolean; notes?: boolean } = {}): Promise<AccountHarness> {
  const seed = createAccountHarness({ time: NOW });
  if (options.linked) seed.auth.linkedProvider = 'apple';
  const base = {
    phase: options.linked ? ('linked' as const) : ('anonymous' as const),
    userId: USER_A,
    ...(options.linked ? { linkedProvider: 'apple' as const } : {}),
    lastServerContactAt: NOW,
  };
  await seed.putSession();
  await seed.putState(base);
  await open(seed);
  await keep(seed, 'd1', 'd2', 'd3');
  await seed.padded.write(UPGRADE_KEY, JSON.stringify({ status: 'completed', completedAt: NOW, fromVersion: '0.2', showLegacyNotice: false, settingsResult: 'converted' }));
  if (options.notes) {
    await seed.putState({
      ...base,
      operationNote: { kind: 'delete', state: 'unsettled', startedAt: NOW - DAY, fromUserId: USER_A, launchId: 'older-launch' },
      unverifiedNote: { fromUserId: 'held-user', startedAt: NOW - DAY, accountKind: 'anonymous' },
    });
  }
  return seed;
}

describe('U6 XT-04 storageHealth と blocked（C-A3・C-A6）', () => {
  it('U6-XT-04: 印がなければ、storageHealth は空・blocked は false', async () => {
    const h = await seedAnonymous();
    const next = reopen(h);
    await open(next);
    expect(next.account.storageHealth()).toEqual({ kinds: [] });
    expect(next.records.status().blocked).toBe(false);
  });

  it('U6-XT-04: 印のある種類だけが、種類の名前で出る（保存のキーの文字は出ない）。blocked は、記録のキーに印があるときだけ true', async () => {
    const seed = await seedAnonymous();
    const records = reopen(seed, unreadable(PENDING_KEY_V2));
    await open(records);
    expect(records.account.storageHealth().kinds).toEqual([{ kind: 'records', nulls: 0 }]);
    expect(records.records.status().blocked).toBe(true);
    expect(JSON.stringify(records.account.storageHealth())).not.toContain('nekoui');

    const state = reopen(seed, unreadable(ACCOUNT_KEY));
    await open(state);
    expect(healthKinds(state)).toEqual(['state']);
    expect(state.records.status().blocked).toBe(false); // 記録のキーには印がない
    expect(state.account.state().readStatus).toBe('unreadable');

    const session = reopen(seed, unreadable(SESSION_KEY));
    await open(session);
    expect(healthKinds(session)).toEqual(['session']);
    expect(session.records.status().blocked).toBe(false);

    const upgrade = reopen(seed, unreadable(UPGRADE_KEY));
    await upgrade.padded.read(UPGRADE_KEY); // 引き継ぎの印を読む（LegacyUpgrade が読む形）
    expect(healthKinds(upgrade)).toEqual(['upgrade']);
  });

  it('U6-XT-04: 起動をまたいで、印は残る。null の数は起動ごとに増える。承認なしに、回数・日数（900 日）では印が消えない', async () => {
    const seed = await seedAnonymous();
    let h = reopen(seed, unreadable(ACCOUNT_KEY));
    await open(h);
    expect(healthKinds(h)).toEqual(['state']);
    for (let launch = 1; launch <= 3; launch += 1) {
      h = reopen(h, undefined, { time: NOW + launch * 300 * DAY }); // 起こし直す。ファイルは、もう読める（表からキーが抜けたまま）
      await open(h);
      expect(healthKinds(h)).toEqual(['state']); // 消えない
    }
    expect(h.account.storageHealth().kinds[0].nulls).toBeGreaterThanOrEqual(1);
    expect(h.account.state().readStatus).toBe('unreadable');
  });
});

describe('U6 XT-03 acknowledgeLoss の入口（C-A4）', () => {
  it.each(['bogus', '__proto__', 'constructor', 'toString', '', 'STATE'])('U6-XT-03: 存在しない kind「%s」は、投げずに unknown_kind で拒む', async (kind) => {
    const h = await seedAnonymous();
    expect(await h.account.acknowledgeLoss(kind as StorageKind)).toEqual({ ok: false, reason: 'unknown_kind' });
  });

  it('U6-XT-03: 文字でない値（undefined・数・null）も、投げずに unknown_kind', async () => {
    const h = await seedAnonymous();
    for (const bad of [undefined, 5, null, {}]) {
      expect(await h.account.acknowledgeLoss(bad as unknown as StorageKind)).toEqual({ ok: false, reason: 'unknown_kind' });
    }
  });

  it.each(KINDS)('U6-XT-03: 印のない種類「%s」は not_marked。何も変えない', async (kind) => {
    const h = await seedAnonymous();
    const next = reopen(h);
    await open(next);
    const before = JSON.stringify([next.account.state(), pending(next).length]);
    expect(await next.account.acknowledgeLoss(kind)).toEqual({ ok: false, reason: 'not_marked' });
    expect(JSON.stringify([next.account.state(), pending(next).length])).toBe(before);
  });
});

describe('U6 UT-44f 種類ごとの承認のある回復（表の「失うもの」「そのあとの状態」）', () => {
  it('U6-UT-44f: records：読めなかった前の記録（3 件）を失い、メモリにある記録だけで空から始まる。blocked が消え、印が消える。書かれた記録のキーは、メモリの分だけ', async () => {
    const seed = await seedAnonymous();
    const h = reopen(seed, unreadable(PENDING_KEY_V2));
    await open(h);
    h.table.onInsert = () => NO_REPLY;
    await h.records.saveRecord(record('m1')); // 読めない間に受けた記録（メモリにだけある）
    expect(h.records.status().blocked).toBe(true);
    h.storage.faults.unreadableFiles.delete(PENDING_KEY_V2);
    expect(await h.account.acknowledgeLoss('records')).toEqual({ ok: true, kind: 'records' });
    expect(h.records.status().blocked).toBe(false);
    expect(healthKinds(h)).toEqual([]);
    expect(pending(h).map((r) => r.clientId)).toEqual(['m1']); // 前のディスクの 3 件は失う
    expect(JSON.parse(h.storage.disk.file(PENDING_KEY_V2) as string).map((r: { clientId: string }) => r.clientId)).toEqual(['m1']);
    expect(h.records.recordState('m1')).toBe('kept'); // 保存できた
  });

  it('U6-UT-44f: records：書けなければ failed。印は残る（blocked のまま）', async () => {
    const seed = await seedAnonymous();
    const h = reopen(seed, unreadable(PENDING_KEY_V2));
    await open(h);
    h.storage.faults.rejectSet.add(PENDING_KEY_V2);
    expect(await h.account.acknowledgeLoss('records')).toEqual({ ok: false, reason: 'failed' });
    expect(healthKinds(h)).toEqual(['records']);
    expect(h.records.status().blocked).toBe(true);
  });

  it('U6-UT-44f: state：途中の操作のメモと、確かめられないメモを失う。セッションがあれば、Auth から anonymous を作る。readStatus が ok に戻り、印が消える', async () => {
    const seed = await seedAnonymous({ notes: true });
    const h = reopen(seed, unreadable(ACCOUNT_KEY));
    await open(h);
    expect(h.account.state().readStatus).toBe('unreadable');
    h.storage.faults.unreadableFiles.delete(ACCOUNT_KEY);
    expect(await h.account.acknowledgeLoss('state')).toEqual({ ok: true, kind: 'state' });
    await h.account.settled();
    expect(h.account.state()).toMatchObject({ phase: 'anonymous', userId: USER_A, readStatus: 'ok', cleanupPending: false });
    expect(h.account.state().operationNote).toBeUndefined();
    expect(h.account.state().unverifiedNote).toBeUndefined();
    expect(savedState(h).operationNote).toBeUndefined();
    expect(savedState(h).unverifiedNote).toBeUndefined();
    expect(healthKinds(h)).toEqual([]);
    expect(h.ops.calls.map((c) => c.op)).toContain('report_activity'); // 作ったあと、使ったことを知らせた
  });

  it('U6-UT-44f: state：セッションがなければ not_started', async () => {
    const seed = await seedAnonymous();
    seed.keyStore.values.clear(); // ログインの値が解けない
    const h = reopen(seed, unreadable(ACCOUNT_KEY));
    await open(h);
    h.storage.faults.unreadableFiles.delete(ACCOUNT_KEY);
    expect(await h.account.acknowledgeLoss('state')).toEqual({ ok: true, kind: 'state' });
    expect(h.account.state()).toMatchObject({ phase: 'not_started', readStatus: 'ok' });
  });

  it('U6-R20: state の回復が書き込みを待つ間に reread が押され、書き込みが終わってから読みが返る形：終わった片付けを、また開かない（cleanupPending は偽・状態は回復したまま・ログが増えない）', async () => {
    const seed = await seedAnonymous();
    const h = reopen(seed, unreadable(ACCOUNT_KEY));
    h.ops.reply = (op) => (op === 'report_activity' ? errReply('account_gone') : okReply());
    await open(h);
    expect(h.account.state()).toMatchObject({ phase: 'gone', cleanupPending: true, readStatus: 'unreadable' });
    h.storage.faults.unreadableFiles.delete(ACCOUNT_KEY);
    h.ops.reply = () => okReply(); // 回復のあとの確かめでは、アカウントがある（anonymous に戻る）
    const flush = async () => {
      for (let i = 0; i < 80; i++) await Promise.resolve();
    };
    let releaseWrite!: () => void;
    const writeBlocker = new Promise<void>((r) => {
      releaseWrite = r;
    });
    let releaseRead!: () => void;
    const readBlocker = new Promise<void>((r) => {
      releaseRead = r;
    });
    const origWrite = h.padded.write.bind(h.padded);
    let writeEntered = false;
    h.padded.write = async (...args: Parameters<typeof h.padded.write>) => {
      if (args[0] === ACCOUNT_KEY) {
        writeEntered = true;
        await writeBlocker; // 回復の書き込みを待たせる
      }
      return origWrite(...args);
    };
    const origRead = h.padded.read.bind(h.padded);
    let readEntered = false;
    h.padded.read = async (key) => {
      if (key === ACCOUNT_KEY) {
        readEntered = true;
        await readBlocker; // reread の読みを待たせる
      }
      return origRead(key);
    };
    const acknowledging = h.account.acknowledgeLoss('state');
    await flush();
    expect(writeEntered).toBe(true); // 回復は、書き込みの待ちに着いた
    const rereading = h.account.reread();
    await flush();
    expect(readEntered).toBe(true); // reread は、読みの待ちに着いた（読む前の片付けの途中を見て、止めを置いた）
    releaseWrite();
    expect(await acknowledging).toEqual({ ok: true, kind: 'state' }); // 回復が終わった（片付けが終わった）
    await h.account.settled();
    expect(h.account.state()).toMatchObject({ cleanupPending: false, readStatus: 'ok' });
    releaseRead(); // 読みが、書き込みが終わってから返る
    await rereading;
    await h.account.settled();
    expect(h.account.state()).toMatchObject({ cleanupPending: false, readStatus: 'ok' }); // 終わった片付けを、また開いていない
    expect(h.account.state().phase).not.toBe('gone'); // 回復した状態（anonymous）のまま
    expect(savedState(h).phase).not.toBe('gone'); // 保存も、gone に書きなおしていない
  });

  it('U6-UT-44f: state：読めない起動で account_gone を受けて cleanupPending のときも、cleanupPending が終わる（BR8.3 の順で、記録を捨て、ログインを消す）', async () => {
    const seed = await seedAnonymous();
    const h = reopen(seed, unreadable(ACCOUNT_KEY));
    h.ops.reply = (op) => (op === 'report_activity' ? errReply('account_gone') : okReply());
    await open(h);
    expect(h.account.state()).toMatchObject({ phase: 'gone', cleanupPending: true });
    h.storage.faults.unreadableFiles.delete(ACCOUNT_KEY);
    expect(await h.account.acknowledgeLoss('state')).toEqual({ ok: true, kind: 'state' });
    await h.account.settled();
    expect(h.account.state()).toMatchObject({ phase: 'gone', cleanupPending: false, readStatus: 'ok' });
    expect(pending(h)).toHaveLength(0);
    expect((await h.session.read()).status).toBe('none');
  });

  it('U6-UT-44f: state：書けなければ failed。印は残り、readStatus は unreadable のまま', async () => {
    const seed = await seedAnonymous({ notes: true });
    const h = reopen(seed, unreadable(ACCOUNT_KEY));
    await open(h);
    h.storage.faults.rejectSet.add(ACCOUNT_KEY);
    expect(await h.account.acknowledgeLoss('state')).toEqual({ ok: false, reason: 'failed' });
    expect(healthKinds(h)).toEqual(['state']);
    expect(h.account.state().readStatus).toBe('unreadable');
  });

  it('U6-UT-44f: session（匿名）：ログインの値と鍵を消す。BR1.5：新しい匿名のアカウントができる。印が消える', async () => {
    const seed = await seedAnonymous();
    const h = reopen(seed, unreadable(SESSION_KEY));
    await open(h);
    expect(healthKinds(h)).toEqual(['session']);
    h.storage.faults.unreadableFiles.delete(SESSION_KEY);
    expect(await h.account.acknowledgeLoss('session')).toEqual({ ok: true, kind: 'session' });
    await h.account.settled();
    expect(h.account.state()).toMatchObject({ phase: 'anonymous', userId: 'user-new' }); // 前の匿名のアカウントに戻れない
    expect(healthKinds(h)).toEqual([]);
    expect(h.keyStore.values.get(SESSION_CIPHER_KEY)).toBeDefined(); // 新しいログインの鍵
  });

  it('U6-UT-44f（U5 で直した。BR3.7）: session（つないでいた）：session_lost（S0 で入り直し）。記録は残り、持ち主は空にしない（元のアカウントの持ち物のまま）', async () => {
    const seed = await seedAnonymous({ linked: true });
    const h = reopen(seed, unreadable(SESSION_KEY));
    await open(h);
    h.storage.faults.unreadableFiles.delete(SESSION_KEY);
    expect(await h.account.acknowledgeLoss('session')).toEqual({ ok: true, kind: 'session' });
    await h.account.settled();
    expect(h.account.state()).toMatchObject({ phase: 'not_started', goneReason: 'session_lost' });
    expect(pending(h)).toHaveLength(3);
    expect(pending(h).every((r) => r.ownerUserId === USER_A)).toBe(true);
    expect(healthKinds(h)).toEqual([]);
  });

  it('U6-UT-44f: session：消すのが失敗したら failed。**印が残る**（表のとおり：ログインを消す → 印を外す）。状態・ログインは変わらない', async () => {
    const seed = await seedAnonymous();
    const h = reopen(seed, unreadable(SESSION_KEY));
    await open(h);
    h.storage.faults.unreadableFiles.delete(SESSION_KEY);
    h.storage.faults.rejectRemove.add(SESSION_KEY);
    expect(await h.account.acknowledgeLoss('session')).toEqual({ ok: false, reason: 'failed' });
    expect(healthKinds(h)).toEqual(['session']); // 印が残る
    expect(h.account.state()).toMatchObject({ phase: 'anonymous', userId: USER_A });
    expect(h.storage.disk.file(SESSION_KEY)).toBeDefined(); // ログインの値も、そのまま
    // 直ったあとの、もう一度の承認は通る
    h.storage.faults.rejectRemove.delete(SESSION_KEY);
    expect(await h.account.acknowledgeLoss('session')).toEqual({ ok: true, kind: 'session' });
  });

  it('U6-UT-44f: session：印が保存できていない形（印のキーを書けない）では、先に印を外さないと消せない（取り除きが断られる）。外してから消し、できる', async () => {
    const seed = await seedAnonymous();
    const h = reopen(seed, (s) => {
      unreadable(SESSION_KEY)(s);
      s.faults.rejectSet.add(READFAIL_MARK_KEY); // 印をディスクに書けない：メモリの印だけ
    });
    await open(h);
    expect(h.padded.hasUnsavedMarks()).toBe(true);
    expect(healthKinds(h)).toEqual(['session']);
    h.storage.faults.unreadableFiles.delete(SESSION_KEY);
    expect(await h.account.acknowledgeLoss('session')).toEqual({ ok: true, kind: 'session' });
    await h.account.settled();
    expect(h.account.state()).toMatchObject({ phase: 'anonymous', userId: 'user-new' });
  });

  it('U6-UT-44f: session：印のキー自体が読めない形では、印を外せない。failed で、印が残る', async () => {
    const seed = await seedAnonymous();
    const h = reopen(seed, (s) => {
      unreadable(SESSION_KEY)(s);
      s.faults.rejectGet.add(READFAIL_MARK_KEY);
    });
    await open(h);
    expect(await h.account.acknowledgeLoss('session')).toEqual({ ok: false, reason: 'failed' });
    expect(healthKinds(h)).toEqual(['session']);
  });

  it('U6-UT-44f: upgrade：引き継ぎの印を消す（印がないものとして、次の起動で LegacyUpgrade が走る）。印が消える', async () => {
    const seed = await seedAnonymous();
    const h = reopen(seed, unreadable(UPGRADE_KEY));
    await h.padded.ensureMarkKey(); // 起動の初めに、空の印のキーを作る（U7 の約束）
    await h.padded.read(UPGRADE_KEY);
    expect(healthKinds(h)).toEqual(['upgrade']);
    h.storage.faults.unreadableFiles.delete(UPGRADE_KEY);
    expect(await h.account.acknowledgeLoss('upgrade')).toEqual({ ok: true, kind: 'upgrade' });
    expect(healthKinds(h)).toEqual([]);
    expect(h.storage.disk.file(UPGRADE_KEY)).toBeUndefined();
    const next = reopen(h);
    expect((await next.padded.read(UPGRADE_KEY)).status).toBe('ok'); // 値がない（null）として読める
  });

  it('U6-UT-44f: upgrade：消すのが失敗したら failed。印が残る', async () => {
    const seed = await seedAnonymous();
    const h = reopen(seed, unreadable(UPGRADE_KEY));
    await h.padded.ensureMarkKey(); // 起動の初めに、空の印のキーを作る（U7 の約束）
    await h.padded.read(UPGRADE_KEY);
    h.storage.faults.unreadableFiles.delete(UPGRADE_KEY);
    h.storage.faults.rejectRemove.add(UPGRADE_KEY);
    expect(await h.account.acknowledgeLoss('upgrade')).toEqual({ ok: false, reason: 'failed' });
    expect(healthKinds(h)).toEqual(['upgrade']);
  });

  it('U6-UT-44f: 承認のあとは、普通の動きに戻る：種類を替えて承認しても、ほかの種類の印には触れない', async () => {
    const seed = await seedAnonymous();
    const h = reopen(seed, unreadable(PENDING_KEY_V2, ACCOUNT_KEY));
    await open(h);
    expect(healthKinds(h).sort()).toEqual(['records', 'state']);
    h.storage.faults.unreadableFiles.clear();
    expect((await h.account.acknowledgeLoss('records')).ok).toBe(true);
    expect(healthKinds(h)).toEqual(['state']); // state の印は残る
    expect((await h.account.acknowledgeLoss('state')).ok).toBe(true);
    expect(healthKinds(h)).toEqual([]);
  });

  it('U6-UT-44f: 操作が走っている間は、承認を受けない（failed）。印には触れない', async () => {
    const seed = await seedAnonymous();
    const h = reopen(seed, unreadable(PENDING_KEY_V2));
    await open(h);
    let release!: () => void;
    h.providers.result = () =>
      new Promise((resolve) => {
        release = () => resolve({ type: 'cancelled' });
      });
    const running = h.account.link('google');
    for (let i = 0; i < 50 && h.providers.calls.length === 0; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
    expect(await h.account.acknowledgeLoss('records')).toEqual({ ok: false, reason: 'failed' });
    expect(healthKinds(h)).toEqual(['records']);
    release();
    await running;
  });
});

describe('U6 UT-07 ログインの値の置き場が unavailable の間（SD1・NFR5.10・NFR5.18）', () => {
  type Form = 'anonymous' | 'linked' | 'pending' | 'delete_note';

  async function unavailableForm(form: Form) {
    const seed = createAccountHarness({ time: NOW });
    if (form === 'linked') seed.auth.linkedProvider = 'apple';
    if (form === 'pending') {
      await seed.putState({ phase: 'pending' });
    } else {
      await seed.putSession();
      await seed.putState(
        form === 'linked'
          ? { phase: 'linked', userId: USER_A, linkedProvider: 'apple', lastServerContactAt: NOW }
          : { phase: 'anonymous', userId: USER_A, lastServerContactAt: NOW },
      );
    }
    await open(seed);
    await keep(seed, 'd1', 'd2');
    if (form === 'delete_note') {
      await seed.putState({
        phase: 'anonymous',
        userId: USER_A,
        lastServerContactAt: NOW,
        operationNote: { kind: 'delete', state: 'unsettled', startedAt: NOW - DAY, fromUserId: USER_A, launchId: 'older-launch' },
      });
    }
    const h = reopen(seed);
    const deleted = jest.fn();
    h.account.onDeviceDeleted(deleted);
    await h.records.init();
    h.keyStore.failGet(); // ログインの値の置き場：unavailable
    return { h, deleted };
  }

  const pick = (s: { phase?: unknown; userId?: unknown; operationNote?: unknown; unverifiedNote?: unknown; goneReason?: unknown }) =>
    JSON.parse(JSON.stringify({ phase: s.phase, userId: s.userId, operationNote: s.operationNote, unverifiedNote: s.unverifiedNote, goneReason: s.goneReason }));
  /** 開く前は、保存のファイルから（状態をまだ読んでいない）。開いたあとは、メモリの状態 */
  const snapshot = (h: AccountHarness, state: unknown) => ({
    state: pick(state as never),
    diskState: savedState(h),
    session: h.storage.disk.file(SESSION_KEY),
    key: h.keyStore.values.get(SESSION_CIPHER_KEY),
    records: pending(h).map((r) => r.clientId),
  });

  it.each(['anonymous', 'linked', 'pending', 'delete_note'] as Form[])(
    'U6-UT-07: 形「%s」：開く・前面に戻る・記録を送る・つなぐ・消すで、状態・暗号の値・鍵・メモ・記録の数が変わらない。匿名のサインインが呼ばれず、「この端末で消した」が届かない。操作は network',
    async (form) => {
      const { h, deleted } = await unavailableForm(form);
      const disk = savedState(h); // 開く前の、保存の状態
      await h.account.checkOnOpen(); // 開いても、何も変わらない（状態を読み、確かめは unavailable で止まる）
      const before = snapshot(h, h.account.state());
      expect(before.state).toEqual(pick(disk));
      await h.account.checkOnForeground();
      await h.account.onNetworkRestored();
      await h.records.retry();
      await h.account.settled();
      if (form === 'anonymous' || form === 'delete_note') {
        expect(await h.account.link('google')).toEqual({ kind: 'link', status: 'failed', error: { kind: 'network' } });
        expect(await h.account.restoreIntoLinked('google')).toEqual({ kind: 'restore_merge', status: 'failed', error: { kind: 'network' } });
      }
      if (form !== 'pending') {
        expect(await h.account.deleteAccount()).toEqual({ kind: 'delete', status: 'failed', error: { kind: 'network' } });
      }
      await h.account.settled();
      expect(snapshot(h, h.account.state())).toEqual(before);
      expect(h.auth.signIns).toBe(0); // 匿名のサインインが呼ばれない
      expect(h.auth.idTokenCalls).toEqual([]);
      expect(h.providers.calls).toEqual([]); // Apple・Google の画面を開かない
      expect(h.ops.calls.map((c) => c.op)).not.toContain('delete_account');
      expect(deleted).not.toHaveBeenCalled();
      expect(new Set(h.lines).size).toBe(h.lines.length); // 続く間の警告は、同じものを繰り返さない
    },
  );

  it('U6-UT-07: 次に session を返す（鍵置き場が直る）と、通常に戻る（使ったことを知らせる）', async () => {
    const { h } = await unavailableForm('anonymous');
    await h.account.checkOnOpen();
    await h.account.settled();
    expect(h.ops.calls).toHaveLength(0);
    h.keyStore.heal();
    await h.account.checkOnForeground();
    await h.account.settled();
    expect(h.ops.calls.map((c) => c.op)).toContain('report_activity');
    expect(h.account.state()).toMatchObject({ phase: 'anonymous', userId: USER_A });
  });
});

describe('U6 UT-38 通信がない・止まったプロジェクト（NFR5.13）', () => {
  const FORMS: Array<[string, { ops: ReturnType<typeof okReply> | typeof NO_REPLY | { type: 'opaque'; status: number } }]> = [
    ['返事がない', { ops: NO_REPLY }],
    ['止まったプロジェクト（JSON でない返事）', { ops: { type: 'opaque', status: 404 } }],
  ];

  it.each(FORMS)('U6-UT-38: %s：開く・前面に戻る・記録を送る・つなぐ・S9 で戻す・消すで、状態・セッション・記録が変わらない（メモは unsettled だけ）。動かし直したあと、記録が 1 件ずつ送られ、2 件にならない', async (_name, form) => {
    const seed = await seedAnonymous();
    const h = reopen(seed);
    const dead = () => {
      h.ops.reply = () => form.ops as never;
      h.table.onInsert = () => (form.ops.type === 'opaque' ? { type: 'opaque', status: 404 } : NO_REPLY) as never;
      h.auth.signInResult = () => ({ reply: { type: 'no_reply' } });
      h.auth.idTokenSignInResult = () => ({ reply: { type: 'no_reply' } });
      h.auth.linkResult = () => ({ reply: { type: 'no_reply' } });
    };
    dead();
    await open(h);
    const before = { state: h.account.state().phase, user: h.account.state().userId, session: h.storage.disk.file(SESSION_KEY), records: pending(h).map((r) => r.clientId) };
    const deleted = jest.fn();
    h.account.onDeviceDeleted(deleted);
    await h.account.checkOnForeground();
    await h.records.retry();
    expect((await h.account.link('google')).error?.kind).toBe('network');
    expect((await h.account.restoreIntoLinked('google')).error?.kind).toBe('network');
    await h.account.settled();
    // 「前の記録を戻す」のあとのメモが残っているので、先にメモで決める（確かめも届かない：network）。消すも network
    expect((await h.account.deleteAccount()).error?.kind).toBe('network');
    await h.account.settled();
    expect({ state: h.account.state().phase, user: h.account.state().userId, session: h.storage.disk.file(SESSION_KEY), records: pending(h).map((r) => r.clientId) }).toEqual(before);
    expect(deleted).not.toHaveBeenCalled();
    expect(h.account.state().operationNote).toBeDefined(); // まとめる・消すの結果が分からないメモ（unsettled）だけが残る

    // 動かし直す（サーバーが戻った）：記録が 1 件ずつ送られ、2 件にならない
    const next = reopen(h);
    await open(next);
    await next.records.retry();
    await next.account.settled();
    const ids = next.table.inserts.map((row) => row.client_id);
    expect([...ids].sort()).toEqual(['d1', 'd2', 'd3']);
    expect(new Set(ids).size).toBe(ids.length);
    expect(pending(next)).toHaveLength(0);
  });

  it('U6-UT-38: S0 で戻すも、通信がなければ network。状態は not_started のまま、Auth にサインインしない', async () => {
    const h = createAccountHarness({ time: NOW });
    await h.putState({ phase: 'not_started' });
    await open(h);
    h.ops.reply = () => NO_REPLY;
    expect(await h.account.restoreFromWelcome('google')).toEqual({ kind: 'restore_welcome', status: 'failed', error: { kind: 'network' } });
    expect(h.account.state().phase).toBe('not_started');
    expect(h.auth.idTokenCalls).toEqual([]);
  });
});
