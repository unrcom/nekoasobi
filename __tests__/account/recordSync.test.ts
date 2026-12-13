/**
 * U6 RecordSync（`src/account/recordSync.ts`。LC2）：UT-11・UT-12・UT-18〜UT-22・UT-41・UT-43e・XT-06〜XT-08・UT-04 の持ち主の頼みの分。
 * 今の `pendingQueue.test.ts` の観点（30 秒ごと・3 回で失敗・最初の 1 回の失敗は数えない・同じ clientId は 1 件・持ち主が違う記録は送らない）も、
 * 新しいキー `nekoui.pending.v2` と持ち主の形で、ここに入れる（今のテストは、書きかえない。Q-A の A）。
 * 保存は U3 の iOS の写し、通信・セッションは偽物。本物のサーバーには届かない。
 */
import { countCalls, createIosLikeStorage } from '../helpers/iosLikeStorage';
import type { IosLikeStorage } from '../helpers/iosLikeStorage';
import { androidLikeStorage } from '../helpers/account/androidLikeStorage';
import { OK, USER_A, USER_B, createHarness, record } from '../helpers/account/recordHarness';
import type { TableReply } from '../../src/account/replyMapper';
import { PAD_MIN_LENGTH } from '../../src/settings/constants';
import { PENDING_KEY_V2, RECORD_COLUMNS, MAX_RETRY_FAILURES, RETRY_INTERVAL_MS } from '../../src/account/policy';
import { toRecordRow } from '../../src/account/recordSync';

const KEY = PENDING_KEY_V2;
const SECRET = 'SECRET-body-token-user@example.com';

const accountGone: TableReply = { type: 'result', status: 409, code: '23503' };
const unauth: TableReply = { type: 'result', status: 401 };
const serverError: TableReply = { type: 'result', status: 500 };

describe('U6 UT-41 先に端末に書いてから送る・送れたら消す', () => {
  it('U6-UT-41: 送れたら sent。端末から消える。保存に、書いた記録のあと、空の写しが書かれる', async () => {
    const h = createHarness();
    const out = await h.sync.saveRecord(record('c1'));
    expect(out).toEqual({ clientId: 'c1', outcome: 'sent' });
    expect(h.sync.status()).toEqual({ count: 0, hasFailed: false, blocked: false });
    expect(h.table.inserts).toHaveLength(1);
    const sets = h.storage.calls.filter((c) => c.op === 'setItem' && c.key === KEY);
    expect(sets).toHaveLength(2); // 先に書く → 送れて消す
    expect(sets.every((c) => (c.length ?? 0) >= PAD_MIN_LENGTH)).toBe(true);
  });

  it('U6-UT-41: 記録を端末に書いたあと、送る前に止まって開き直すと、記録が残り、送られる（先に書く）', async () => {
    const h = createHarness();
    h.net.online = false; // 送れない
    expect(await h.sync.saveRecord(record('c1'))).toEqual({ clientId: 'c1', outcome: 'kept' });
    const reopened = createHarness({ storage: h.storage.restart() });
    await reopened.sync.init();
    expect(reopened.sync.pendingRecords().map((r) => r.clientId)).toEqual(['c1']);
    await reopened.sync.retry();
    expect(reopened.table.inserts).toHaveLength(1);
    expect(reopened.sync.status().count).toBe(0);
  });

  it('U6-UT-41: 通信がないときは kept（送らない。失敗に数えない）', async () => {
    const h = createHarness();
    h.net.online = false;
    expect(await h.sync.saveRecord(record('c1'))).toEqual({ clientId: 'c1', outcome: 'kept' });
    await h.sync.retry();
    await h.sync.retry();
    expect(h.table.inserts).toHaveLength(0);
    expect(h.sync.pendingRecords()[0].failures).toBe(0);
  });

  it('U6-UT-41: 端末に書けない偽物でも、送ってみて結果を返す。送れたら sent。送れなければ failed（kept にしない）。警告が 1 つ出る', async () => {
    const h = createHarness();
    h.storage.faults.rejectSet.add(KEY);
    expect((await h.sync.saveRecord(record('c1'))).outcome).toBe('sent');
    h.table.onInsert = () => serverError;
    const failed = await h.sync.saveRecord(record('c2'));
    expect(failed.outcome).toBe('failed');
    expect(h.sync.recordState('c2')).toBe('unsaved');
    expect(h.lines.filter((l) => l.includes('records_write_failed'))).toHaveLength(1); // 続く間は 1 つ（NFR11.4）
  });

  it('U6-UT-41: サーバーには入ったが返事が来ない：kept。送り直しても 1 件（サーバーが同じ clientId を 1 件にする）。そのあと端末から消える', async () => {
    const h = createHarness();
    const server = new Set<string>();
    let lose = true;
    h.table.onInsert = (row) => {
      server.add(row.client_id); // サーバーには入る
      return lose ? { type: 'no_reply' } : { type: 'result', status: 409, code: '23505' }; // 2 度目：同じ clientId がもうある
    };
    expect((await h.sync.saveRecord(record('c1'))).outcome).toBe('kept');
    lose = false;
    await h.sync.retry();
    expect(server.size).toBe(1);
    expect(h.sync.status().count).toBe(0); // 同じ clientId の 2 度目が「送れた」になる
    expect(h.sync.recordState('c1')).toBe('sent');
  });

  it('U6-UT-41: 持ち主が違う記録は送られない。保存のアカウントの ID とセッションが食い違う形でも、どちらの持ち主の記録も、ほかのアカウントへ送らない', async () => {
    const h = createHarness({ userId: USER_A });
    await h.sync.saveRecord(record('own'));
    h.net.online = false;
    await h.sync.saveRecord(record('a1')); // 持ち主 A で置く
    h.net.online = true;
    h.sync.currentOwner({ userId: USER_B, accepting: true }); // 持ち主が B に変わる
    h.session.usable = { type: 'fresh', accessToken: 't', userId: USER_B };
    h.table.inserts.length = 0;
    await h.sync.retry();
    expect(h.table.inserts.map((r) => r.client_id)).toEqual([]); // A の記録は、B に送らない
    // セッションの userId と持ち主が食い違う（保存は B・セッションは A）
    h.session.usable = { type: 'fresh', accessToken: 't', userId: USER_A };
    await h.sync.assignOwner(USER_B);
    await h.sync.retry();
    expect(h.table.inserts).toHaveLength(0);
  });

  it('U5-BR3.11・NFR6.16 (1): 送る行の user_id は、記録の ownerUserId と同じ。列の許可の一覧に入っている。持ち主のない記録の行には、user_id を入れない', () => {
    const owned = toRecordRow({ ...record('c1'), ownerUserId: USER_B, failures: 0 });
    expect(owned.user_id).toBe(USER_B);
    expect(RECORD_COLUMNS as readonly string[]).toContain('user_id');
    const unowned = toRecordRow({ ...record('c2'), failures: 0 });
    expect('user_id' in unowned).toBe(false);
  });

  it('U5-NFR6.16 (4): ふだんの送りは通る：持ち主と送る時のログインが同じなら、サーバーの今の決まりを真似た偽の表も断らない。行の user_id が持ち主', async () => {
    const h = createHarness();
    expect((await h.sync.saveRecord(record('c1'))).outcome).toBe('sent');
    expect(h.table.insertsRejected).toBe(0);
    expect(h.table.inserts.map((r) => [r.client_id, r.user_id])).toEqual([['c1', USER_A]]);
  });

  describe('U5-BR3.11・NFR6.16: 送りの途中で、ログインが別のアカウントに替わった形（サーバーが 403・42501 で断る）', () => {
    /** A の記録 c1 を端末に置き、そのあと、送る時のログインが B になった形（ログアウトのあとのサインインが、送りと重なった形） */
    async function loginSwappedToB() {
      const h = createHarness({ userId: USER_A });
      h.net.online = false;
      await h.sync.saveRecord(record('c1'));
      h.net.online = true;
      h.table.authUid = () => USER_B; // サーバーから見たログインの持ち主が、B に替わっている（RecordSync が見ている今の持ち主は、まだ A）
      return h;
    }

    it('(2) 断られる：attempt は failed。記録は端末に残り、持ち主は A のまま。B の数・一覧に出ない。登録された行はない', async () => {
      const h = await loginSwappedToB();
      await h.sync.retry();
      expect(h.table.insertsRejected).toBe(1);
      expect(h.table.inserts[0]).toMatchObject({ client_id: 'c1', user_id: USER_A }); // 行の持ち主は A（B ではない）
      expect(h.sync.pendingRecords().map((r) => [r.clientId, r.ownerUserId])).toEqual([['c1', USER_A]]);
      expect(h.sync.pendingRecords()[0].failures).toBe(1); // 失敗の数え方は、いまのまま（retry の道で 1 つ。本人は決めていない `[assumption]`）
      expect(h.sync.recordState('c1')).toBe('kept');
      // 今の持ち主が B になったあと：数・一覧に出ない
      h.sync.currentOwner({ userId: USER_B, accepting: true });
      h.session.usable = { type: 'fresh', accessToken: 't', userId: USER_B };
      expect(h.sync.status().count).toBe(0);
      const listed = await h.sync.listRecords();
      expect(listed.ok && listed.records).toEqual([]);
    });

    it('(2) saveRecord の道でも、断られた記録は消えない（kept）。discarded にも sent にもならない', async () => {
      const h = createHarness({ userId: USER_A });
      h.table.authUid = () => USER_B;
      const out = await h.sync.saveRecord(record('c1'));
      expect(out.outcome).toBe('kept');
      expect(h.sync.pendingRecords().map((r) => r.ownerUserId)).toEqual([USER_A]);
      expect(h.sync.recordState('c1')).toBe('kept');
    });

    it('(3) そのあと元のアカウント A で入り直す（ログインが A に戻る）と、送られて、端末から消える。同じ記録は 1 行だけ登録される', async () => {
      const h = await loginSwappedToB();
      await h.sync.retry();
      expect(h.sync.pendingRecords()).toHaveLength(1); // 先に「ある」を見る
      h.table.authUid = () => USER_A;
      await h.sync.retry();
      expect(h.sync.pendingRecords()).toHaveLength(0);
      expect(h.table.inserts.filter((r) => r.client_id === 'c1')).toHaveLength(2); // 断られた 1 回と、通った 1 回
      expect(h.table.insertsRejected).toBe(1);
    });

    it('断られても、「アカウントがない」にはならない（記録を捨てる道に入らない）。onAccountGone は呼ばれない', async () => {
      const h = await loginSwappedToB();
      const gone: unknown[] = [];
      h.sync.onAccountGone((u) => gone.push(u));
      await h.sync.retry();
      await h.sync.retry();
      expect(gone).toEqual([]);
      expect(h.sync.pendingRecords()).toHaveLength(1);
    });
  });

  it('U6-BR3.4: 同じ clientId を 2 度保存しても 1 件（置きかえる）', async () => {
    const h = createHarness();
    h.net.online = false;
    await h.sync.saveRecord(record('c1'));
    await h.sync.saveRecord(record('c1'));
    expect(h.sync.pendingRecords()).toHaveLength(1);
    expect(h.sync.status().count).toBe(1);
  });

  it('U6-UT-41: 送る頼みの中身は、表の列の許可の一覧だけ。端末だけの項目・画像・コマの項目は入らない', () => {
    const rec = {
      ...record('c1', undefined, { cappedAtMinutes: 5 }),
      ownerUserId: USER_A,
      failures: 2,
      memo: SECRET, // 端末だけの項目
      frame: SECRET, // 画像・コマの項目（型にはないが、入り込んでも送らない）
    } as unknown as Parameters<typeof toRecordRow>[0];
    const row = toRecordRow(rec);
    for (const key of Object.keys(row)) expect(RECORD_COLUMNS as readonly string[]).toContain(key);
    expect(JSON.stringify(row)).not.toContain(SECRET);
    expect(row).toMatchObject({ client_id: 'c1', camera_used: false, tap_count: 3, capped_at_minutes: 5 });
    const minimal = toRecordRow({ clientId: 'c2', playedAt: 'x', durationMs: 1, failures: 0 });
    expect(minimal).toMatchObject({ elapsed_ms: null, camera_used: null, cat_duration_ms: null, human_duration_ms: null });
    expect('tap_count' in minimal).toBe(false); // 省ける項目は、省く
  });
});

describe('U6 UT-11 長い遊びの途中で鍵の期限が切れる', () => {
  it('U6-UT-11: 1 回目が not_authenticated：強制で新しくして、もう 1 回送る。2 回目が ok なら sent', async () => {
    const h = createHarness();
    const replies: TableReply[] = [unauth, OK];
    h.table.onInsert = () => replies.shift() as TableReply;
    expect((await h.sync.saveRecord(record('c1'))).outcome).toBe('sent');
    expect(h.session.calls.filter((c) => c.force)).toHaveLength(1);
    expect(h.table.inserts).toHaveLength(2);
  });

  it('U6-UT-11: (a) 2 回目が account_gone：discarded。AccountService に知らせる。残りを送らない', async () => {
    const h = createHarness();
    const gone: Array<string | undefined> = [];
    h.sync.onAccountGone((u) => gone.push(u));
    const replies: TableReply[] = [unauth, accountGone];
    h.table.onInsert = () => replies.shift() as TableReply;
    expect((await h.sync.saveRecord(record('c1'))).outcome).toBe('discarded');
    expect(gone).toEqual([USER_A]);
    expect(h.sync.recordState('c1')).toBe('discarded');
  });

  it('U6-UT-11: (b) 2 回目も not_authenticated：diagnose の結果が unusable なら、記録を残す（kept）。transient でも残す', async () => {
    for (const diagnosis of ['unusable', 'transient'] as const) {
      const h = createHarness();
      h.session.diagnosis = diagnosis;
      h.table.onInsert = () => unauth;
      expect((await h.sync.saveRecord(record('c1'))).outcome).toBe('kept');
      expect(h.sync.pendingRecords()).toHaveLength(1);
      expect(h.session.calls.filter((c) => c.op === 'diagnose')).toHaveLength(1);
    }
  });

  it('U6-UT-11: 2 回目が gone と診断されたら discarded（BR3.8）', async () => {
    const h = createHarness();
    h.session.diagnosis = 'gone';
    h.table.onInsert = () => unauth;
    expect((await h.sync.saveRecord(record('c1'))).outcome).toBe('discarded');
  });

  it('U6-UT-11: (c) 2 回目が一時のまちがい（server_error）：置く（kept）。最初の 1 回の失敗は、数えない', async () => {
    const h = createHarness();
    const replies: TableReply[] = [unauth, serverError];
    h.table.onInsert = () => replies.shift() as TableReply;
    expect((await h.sync.saveRecord(record('c1'))).outcome).toBe('kept');
    expect(h.sync.pendingRecords()[0].failures).toBe(0);
  });

  it('U6-UT-11: セッションが ambiguous：diagnose で決める。gone なら discarded、それ以外は置く', async () => {
    const h = createHarness();
    h.session.usable = { type: 'ambiguous' };
    h.session.diagnosis = 'gone';
    expect((await h.sync.saveRecord(record('c1'))).outcome).toBe('discarded');
    const k = createHarness();
    k.session.usable = { type: 'ambiguous' };
    k.session.diagnosis = 'unusable';
    expect((await k.sync.saveRecord(record('c1'))).outcome).toBe('kept');
    expect(k.table.inserts).toHaveLength(0);
  });
});

describe('U6 UT-12 持ち主・閉じた持ち主・受けない状態', () => {
  it('U6-UT-12: 受けない状態（gone の other_device・inactive・goneReason のない not_started）は discarded。端末に書かれない', async () => {
    const h = createHarness({ owner: { userId: undefined, accepting: false } });
    expect(await h.sync.saveRecord(record('c1'))).toEqual({ clientId: 'c1', outcome: 'discarded' });
    expect(countCalls(h.storage, 'setItem', KEY)).toBe(0);
    expect(h.sync.status().count).toBe(0);
    expect(h.table.inserts).toHaveLength(0);
  });

  it.each([['pending'], ['merged'], ['session_lost']])(
    'U6-UT-12: %s のとき（持ち主なし。受ける）：記録を捨てず、持ち主なしで置く（kept）。あとで assignOwner すると送れる',
    async () => {
      const h = createHarness({ userId: undefined, owner: { userId: undefined, accepting: true } });
      expect((await h.sync.saveRecord(record('c1'))).outcome).toBe('kept');
      expect(h.sync.pendingRecords()[0].ownerUserId).toBeUndefined();
      expect(h.table.inserts).toHaveLength(0);
      h.sync.currentOwner({ userId: USER_A, accepting: true });
      h.session.usable = { type: 'fresh', accessToken: 't', userId: USER_A };
      await h.sync.assignOwner(USER_A);
      await h.sync.retry();
      expect(h.table.inserts.map((r) => r.client_id)).toEqual(['c1']);
    },
  );

  it('U6-UT-12: 閉じた持ち主の記録は discarded。AccountService が持ち主を変えるまで続き、変えると、また受ける', async () => {
    const h = createHarness();
    h.net.online = false;
    await h.sync.saveRecord(record('c1'));
    await h.sync.discardAll('device_deleted', USER_A); // A を閉じた持ち主にする（対象のアカウントを指す。U5・NFR4.6）
    expect((await h.sync.saveRecord(record('c2'))).outcome).toBe('discarded');
    h.sync.currentOwner({ userId: USER_A, accepting: true }); // 同じ持ち主のまま：閉じたまま
    expect((await h.sync.saveRecord(record('c3'))).outcome).toBe('discarded');
    h.sync.currentOwner({ userId: undefined, accepting: true }); // 持ち主が変わった
    expect((await h.sync.saveRecord(record('c4'))).outcome).toBe('kept');
  });

  it('U6-UT-12: アカウントがなくなった（送って account_gone）あと、gone の userId の saveRecord は discarded。state が accepting: false になれば、書かない', async () => {
    const h = createHarness();
    h.table.onInsert = () => accountGone;
    expect((await h.sync.saveRecord(record('c1'))).outcome).toBe('discarded');
    h.sync.currentOwner({ userId: undefined, accepting: false });
    expect((await h.sync.saveRecord(record('c2'))).outcome).toBe('discarded');
    expect(h.sync.recordState('c2')).toBe('discarded');
  });
});

describe('U6 UT-18 記録を捨てる道は 4 つだけ', () => {
  const failures: Array<[string, TableReply | 'offline' | 'transient_session' | 'unusable']> = [
    ['network（返事がない）', { type: 'no_reply' }],
    ['server_error', serverError],
    ['not_authenticated（2 回とも・利用できない）', 'unusable'],
    ['知らない返事', { type: 'result', status: 418 }],
    ['止まったプロジェクト（本文が JSON でない）', { type: 'opaque', status: 503 }],
    ['更新の一時のまちがい（transient のセッション）', 'transient_session'],
    ['通信がない', 'offline'],
    ['値の範囲で断られた（invalid_request）', { type: 'result', status: 400, code: '23514' }],
  ];

  it.each(failures)('U6-UT-18: 送るときに %s：記録の数が変わらない（捨てない）', async (_name, mode) => {
    const h = createHarness();
    h.session.diagnosis = 'unusable';
    if (mode === 'offline') h.net.online = false;
    else if (mode === 'transient_session') h.session.usable = { type: 'transient' };
    else if (mode === 'unusable') h.table.onInsert = () => unauth;
    else h.table.onInsert = () => mode;
    await h.sync.saveRecord(record('c1'));
    await h.sync.retry();
    await h.sync.retry();
    expect(h.sync.pendingRecords().map((r) => r.clientId)).toEqual(['c1']);
  });

  it('U6-UT-18: 端末の保存の失敗でも、記録（メモリ）を捨てない。保存が直れば、次の頼みで全体を書き直す', async () => {
    const h = createHarness();
    h.net.online = false;
    h.storage.faults.rejectSet.add(KEY);
    await h.sync.saveRecord(record('c1'));
    expect(h.sync.pendingRecords()).toHaveLength(1);
    h.storage.faults.rejectSet.delete(KEY);
    await h.sync.retry(); // flush
    expect(JSON.parse(h.storage.disk.file(KEY) as string)).toHaveLength(1);
  });

  it('U6-UT-18: 捨てる頼みは、4 つの理由の道だけ受ける：device_deleted・account_gone（どちらも discardAll。対象のアカウントを指す）・expired_hold（discardOwner）・legacy_v1（discardLegacy）。ほかの理由は断る', async () => {
    const h = createHarness();
    h.net.online = false;
    await h.sync.saveRecord(record('c1'));
    await h.sync.discardAll('expired_hold', USER_A); // この道では受けない
    await h.sync.discardAll('legacy_v1', USER_A); // 同じ
    await h.sync.discardOwner(USER_A, 'device_deleted'); // 同じ
    await h.sync.discardAll('owner_closed', USER_A); // 同じ
    expect(h.sync.pendingRecords()).toHaveLength(1);
    expect(h.lines.filter((l) => l.includes('discard_refused'))).toHaveLength(4);
    await h.sync.discardAll('account_gone', USER_A);
    expect(h.sync.pendingRecords()).toHaveLength(0);
  });

  it('U6-UT-18: discardLegacy は、v0.2 の `nekoui.pending.v1` だけを消す（v2 は触れない）', async () => {
    const storage = createIosLikeStorage();
    await storage.setItem('nekoui.pending.v1', JSON.stringify([{ a: 1 }]).padEnd(PAD_MIN_LENGTH, ' '));
    const h = createHarness({ storage: storage.restart() });
    h.net.online = false;
    await h.sync.saveRecord(record('c1'));
    expect(await h.sync.discardLegacy()).toEqual({ ok: true });
    expect(h.storage.disk.file('nekoui.pending.v1')).toBeUndefined();
    expect(h.sync.pendingRecords()).toHaveLength(1);
  });
});

describe('U6 UT-19〜UT-22 記録の上限（RET-300）を U6 から見た形', () => {
  it('U6-UT-19: 300 件ある所に 1 件送る：できた返事なら sent。端末から消え、失敗の数が増えず、警告が出ない', async () => {
    const h = createHarness();
    expect((await h.sync.saveRecord(record('new'))).outcome).toBe('sent');
    expect(h.sync.pendingRecords()).toHaveLength(0);
    expect(h.lines.filter((l) => l.includes('send_failed') || l.includes('unexpected_reply'))).toEqual([]);
  });

  it('U6-UT-19: 端末に 5 件（うち 1 件はサーバーのどの記録よりも古い遊び）を置いて送る：5 件とも sent で端末から消える（足した記録が、自身で消えても、できた返事なら sent）', async () => {
    const h = createHarness();
    h.net.online = false;
    for (let i = 0; i < 5; i += 1) await h.sync.saveRecord(record(`c${i}`, i === 0 ? '2000-01-01T00:00:00.000Z' : `2026-01-0${i}T00:00:00.000Z`));
    expect(h.sync.status().count).toBe(5); // 送る前に、端末の記録が減らない
    h.net.online = true;
    await h.sync.retry();
    expect(h.sync.pendingRecords()).toHaveLength(0);
    expect([0, 1, 2, 3, 4].map((i) => h.sync.recordState(`c${i}`))).toEqual(['sent', 'sent', 'sent', 'sent', 'sent']);
  });

  it('U6-UT-19: 上限で消された clientId を送り直す：できた返事なら sent で、failed にならず、警告が出ない', async () => {
    const h = createHarness();
    h.net.online = false;
    await h.sync.saveRecord(record('capped'));
    h.net.online = true;
    await h.sync.retry();
    await h.sync.saveRecord(record('capped')); // 同じ clientId をもう一度
    expect(h.sync.recordState('capped')).toBe('sent');
    expect(h.sync.status().hasFailed).toBe(false);
    expect(h.lines.filter((l) => l.includes('send_failed'))).toEqual([]);
  });

  it('U6-UT-20: メモの書きかえで、書きかわる行が 0 件：server_error にならず、ok（一覧を読み直せばよい）', async () => {
    const h = createHarness();
    h.table.onUpdateMemo = () => ({ type: 'result', status: 200, rowCount: 0 });
    expect(await h.sync.updateMemo('gone-by-cap', 'メモ')).toEqual({ ok: true });
    h.table.onUpdateMemo = () => serverError;
    expect(await h.sync.updateMemo('x', 'メモ')).toEqual({ ok: false });
    h.session.usable = { type: 'transient' };
    expect(await h.sync.updateMemo('x', 'メモ')).toEqual({ ok: false });
  });

  it('U6-UT-22: 1 回に N 件までの偽物に N + 1 件：続きを読む。サーバー 7 件と端末 2 件で、9 件が並ぶ（U6 で 300 件に切らない）', async () => {
    const h = createHarness({ pageSize: 3 });
    h.table.server = Array.from({ length: 7 }, (_, i) => ({
      id: `s${i}`,
      clientId: `s${i}`,
      playedAt: `2026-02-0${7 - i}T00:00:00.000Z`,
      durationMs: 1,
      elapsedMs: null,
      cameraUsed: null,
      catDurationMs: 0,
      humanDurationMs: 0,
      isLegacyRecord: false,
      tapCount: 0,
      hitCounts: {},
      cappedAtMinutes: null,
      memo: null,
    }));
    h.net.online = false;
    await h.sync.saveRecord(record('d1', '2026-03-01T00:00:00.000Z'));
    await h.sync.saveRecord(record('d2', '2026-01-01T00:00:00.000Z'));
    const out = await h.sync.listRecords();
    expect(out.ok).toBe(true);
    if (out.ok) {
      expect(out.records).toHaveLength(9);
      expect(out.records.map((r) => r.record.clientId)).toEqual(['d1', 's0', 's1', 's2', 's3', 's4', 's5', 's6', 'd2']);
      expect(out.records.filter((r) => r.pendingOnDevice).map((r) => r.record.clientId)).toEqual(['d1', 'd2']);
    }
    expect(h.table.pageCalls.map((c) => c.offset)).toEqual([0, 3, 6]); // 返った行が N より少なくなるまで
  });

  it('U6-UT-22: 2 回目の読みが失敗したら、端末の記録と「読めなかった」を返す。同じ時刻の行は clientId の文字の番号の順に並べ直す。どちらにもある clientId は 1 つ', async () => {
    const h = createHarness({ pageSize: 2 });
    const base = { durationMs: 1, elapsedMs: null, cameraUsed: null, catDurationMs: 0, humanDurationMs: 0, isLegacyRecord: false, tapCount: 0, hitCounts: {}, cappedAtMinutes: null, memo: null };
    h.table.server = ['a', 'b', 'c', 'd'].map((id) => ({ ...base, id, clientId: id, playedAt: '2026-02-01T00:00:00.000Z' }));
    h.table.pageFailAt = 2;
    h.net.online = false;
    await h.sync.saveRecord(record('local'));
    const failed = await h.sync.listRecords();
    expect(failed.ok).toBe(false);
    if (!failed.ok) expect(failed.pendingOnly.map((p) => p.record.clientId)).toEqual(['local']);

    const h2 = createHarness({ pageSize: 10 });
    h2.table.server = ['a', 'c', 'b'].map((id) => ({ ...base, id, clientId: id, playedAt: '2026-02-01T00:00:00.000Z' }));
    h2.net.online = false;
    await h2.sync.saveRecord(record('a', '2026-02-01T00:00:00.000Z')); // サーバーにもある clientId
    const merged = await h2.sync.listRecords();
    expect(merged.ok && merged.records.map((r) => r.record.clientId)).toEqual(['c', 'b', 'a']);
    expect(merged.ok && merged.records.filter((r) => r.pendingOnDevice)).toEqual([]); // 1 つにする（サーバーの行）
  });

  it('U6-UT-22: アカウントがない（持ち主なし）ときは、端末の記録だけ（通信しない）。使えるセッションがないときは、端末の記録と「読めなかった」', async () => {
    const h = createHarness({ userId: undefined, owner: { userId: undefined, accepting: true } });
    await h.sync.saveRecord(record('c1'));
    const out = await h.sync.listRecords();
    expect(out.ok && out.records.map((r) => r.record.clientId)).toEqual(['c1']);
    expect(h.table.pageCalls).toHaveLength(0);
    const k = createHarness();
    k.session.usable = { type: 'transient' };
    expect((await k.sync.listRecords()).ok).toBe(false);
  });

  // 0.4.0（B-75。U6 の Unit）：触らなかった遊びの記録（触った回数 0・当たった数が空）を、保存・読み込みが、そのまま通す
  it('B-75: 触った回数 0・当たった数が空の記録：行に tap_count 0・hit_counts {} が入る（省かない）。端末に置いて読み直しても、0 と空のまま', async () => {
    const untouched = record('u1', '2026-03-01T00:00:00.000Z', { tapCount: 0, hitCounts: {} });
    expect(toRecordRow({ ...untouched, failures: 0 })).toMatchObject({ tap_count: 0, hit_counts: {} });
    const h = createHarness();
    h.net.online = false;
    await h.sync.saveRecord(untouched);
    const out = await h.sync.listRecords();
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.records.map((r) => [r.record.clientId, r.record.tapCount, r.record.hitCounts, r.pendingOnDevice])).toEqual([['u1', 0, {}, true]]);
  });

  it('B-75: 端末に置いた記録に、触った回数・当たった数の項目がなくても、読み込みは落ちず 0 と空にする（?? 0・?? {}）', async () => {
    const h = createHarness();
    h.net.online = false;
    const { tapCount: _t, hitCounts: _h, ...withoutCounts } = record('old1');
    void _t;
    void _h;
    await h.sync.saveRecord(withoutCounts);
    const out = await h.sync.listRecords();
    expect(out.ok).toBe(true);
    if (out.ok) expect(out.records.map((r) => [r.record.clientId, r.record.tapCount, r.record.hitCounts])).toEqual([['old1', 0, {}]]);
  });
});

describe('U6 BR3.3 送り直し（今の pendingQueue の観点）', () => {
  it('U6-BR3.3: 最初の 1 回の失敗は数えない。続けて 3 回の送り直しが失敗したら hasFailed（failed）。送れたら消える', async () => {
    const h = createHarness();
    h.table.onInsert = () => serverError;
    expect((await h.sync.saveRecord(record('c1'))).outcome).toBe('kept');
    expect(h.sync.pendingRecords()[0].failures).toBe(0);
    for (let i = 1; i <= MAX_RETRY_FAILURES; i += 1) {
      await h.sync.retry();
      expect(h.sync.pendingRecords()[0].failures).toBe(i);
    }
    expect(h.sync.status()).toMatchObject({ count: 1, hasFailed: true });
    expect(h.sync.recordState('c1')).toBe('failed');
    h.table.onInsert = () => OK;
    await h.sync.retry();
    expect(h.sync.status()).toMatchObject({ count: 0, hasFailed: false });
  });

  it('U6-BR3.3: 3 回失敗のあと開き直しても、失敗の数が残る（failed のまま）', async () => {
    const h = createHarness();
    h.table.onInsert = () => serverError;
    await h.sync.saveRecord(record('c1'));
    for (let i = 0; i < 3; i += 1) await h.sync.retry();
    const reopened = createHarness({ storage: h.storage.restart() });
    await reopened.sync.init();
    expect(reopened.sync.status().hasFailed).toBe(true);
  });

  it('U6-BR3.3: 30 秒ごとに送り直す（startAutoRetry）。止める関数で止まる', async () => {
    jest.useFakeTimers();
    try {
      const timer = {
        after: (ms: number, fn: () => void) => {
          const id = setTimeout(fn, ms);
          return () => clearTimeout(id);
        },
      };
      const h = createHarness({ timer });
      h.net.online = false;
      await h.sync.saveRecord(record('c1'));
      h.net.online = true;
      const stop = h.sync.startAutoRetry();
      await jest.advanceTimersByTimeAsync(RETRY_INTERVAL_MS - 1);
      expect(h.table.inserts).toHaveLength(0);
      await jest.advanceTimersByTimeAsync(2);
      expect(h.table.inserts).toHaveLength(1);
      h.table.onInsert = () => serverError;
      await h.sync.saveRecord(record('c2'));
      const before = h.table.inserts.length;
      stop();
      await jest.advanceTimersByTimeAsync(RETRY_INTERVAL_MS * 3);
      expect(h.table.inserts.length).toBe(before);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('U6 BR3.3 送り直しの拍の知らせ（startAutoRetry の onTick。U7 のレビュー R-01 の続き）', () => {
  const realTimer = {
    after: (ms: number, fn: () => void) => {
      const id = setTimeout(fn, ms);
      return () => clearTimeout(id);
    },
  };

  it('U6-BR3.3: onTick は、30 秒ごとに、送り直し（retry）が終わったあと 1 回ずつ。止めたあとは呼ばない', async () => {
    jest.useFakeTimers();
    try {
      const h = createHarness({ timer: realTimer });
      const order: string[] = [];
      const original = h.sync.retry.bind(h.sync);
      h.sync.retry = async () => {
        order.push('retry-start');
        await original();
        order.push('retry-end');
      };
      const stop = h.sync.startAutoRetry(() => order.push('tick'));
      await jest.advanceTimersByTimeAsync(RETRY_INTERVAL_MS - 1);
      expect(order).toEqual([]);
      await jest.advanceTimersByTimeAsync(2);
      expect(order).toEqual(['retry-start', 'retry-end', 'tick']);
      await jest.advanceTimersByTimeAsync(RETRY_INTERVAL_MS);
      expect(order.filter((e) => e === 'tick')).toHaveLength(2);
      stop();
      await jest.advanceTimersByTimeAsync(RETRY_INTERVAL_MS * 3);
      expect(order.filter((e) => e === 'tick')).toHaveLength(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('U6-BR3.3: onTick が投げても、送り直しは続く。onTick の中で止めると、次の拍は始まらない。渡さなくても今までどおり', async () => {
    jest.useFakeTimers();
    try {
      const h = createHarness({ timer: realTimer });
      let ticks = 0;
      h.sync.startAutoRetry(() => {
        ticks += 1;
        throw new Error('listener down');
      });
      await jest.advanceTimersByTimeAsync(RETRY_INTERVAL_MS * 3 + 5);
      expect(ticks).toBe(3);

      const h2 = createHarness({ timer: realTimer });
      let ticks2 = 0;
      const stop2 = h2.sync.startAutoRetry(() => {
        ticks2 += 1;
        stop2();
      });
      await jest.advanceTimersByTimeAsync(RETRY_INTERVAL_MS * 4);
      expect(ticks2).toBe(1);

      const h3 = createHarness({ timer: realTimer });
      h3.net.online = false;
      await h3.sync.saveRecord(record('c1'));
      h3.net.online = true;
      h3.sync.startAutoRetry(); // onTick なし
      await jest.advanceTimersByTimeAsync(RETRY_INTERVAL_MS + 2);
      expect(h3.table.inserts).toHaveLength(1);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('U6 XT-06〜XT-08 U8 が読む recordState・購読・書き込み', () => {
  it('U6-XT-06: C1・C3：recordState は、通信・保存を待たず、メモリから返す。saveRecord の返事の前（送る頼みの中）で、もう kept になっている', async () => {
    const h = createHarness();
    const during: string[] = [];
    h.table.onInsert = () => {
      during.push(h.sync.recordState('c1'));
      return OK;
    };
    await h.sync.saveRecord(record('c1'));
    expect(during).toEqual(['kept']);
    expect(h.sync.recordState('c1')).toBe('sent');
    expect(h.sync.recordState('never-seen')).toBe('unknown');
  });

  it('U6-XT-06: C2：sent・discarded は、あとから変わらない', async () => {
    const h = createHarness();
    await h.sync.saveRecord(record('c1'));
    h.net.online = false;
    await h.sync.saveRecord(record('c1')); // 同じ clientId をもう一度：すでに sent
    expect(h.sync.recordState('c1')).toBe('sent');
    const d = createHarness({ owner: { userId: undefined, accepting: false } });
    await d.sync.saveRecord(record('c2'));
    d.sync.currentOwner({ userId: USER_A, accepting: true });
    await d.sync.saveRecord(record('c2'));
    expect(d.sync.recordState('c2')).toBe('discarded');
  });

  it('U6-XT-06: C4：subscribe は、記録の状態が変わるたびに呼ぶ（状態の知らせに、件数・blocked が付く）。止める関数で止まる。聞き手が投げても、結果は変わらない', async () => {
    const h = createHarness();
    h.net.online = false;
    const events: Array<{ id?: string; state?: string; count: number }> = [];
    const stop = h.sync.subscribe((e) => events.push({ id: e.clientId, state: e.state, count: e.status.count }));
    h.sync.subscribe(() => {
      throw new Error('listener failed');
    });
    await h.sync.saveRecord(record('c1'));
    expect(events.some((e) => e.id === 'c1' && e.state === 'kept')).toBe(true);
    h.net.online = true;
    await h.sync.retry();
    expect(events.some((e) => e.id === 'c1' && e.state === 'sent' && e.count === 0)).toBe(true);
    stop();
    const n = events.length;
    await h.sync.saveRecord(record('c2'));
    expect(events.length).toBe(n);
  });

  it('U6-XT-06: C5：最後の新しい 20 件の様子を持つ。それより前は unknown（忘れる）', async () => {
    const h = createHarness();
    for (let i = 0; i < 25; i += 1) await h.sync.saveRecord(record(`c${i}`));
    expect(h.sync.recordState('c24')).toBe('sent');
    expect(h.sync.recordState('c5')).toBe('sent'); // 新しい 20 件：c5〜c24
    expect(h.sync.recordState('c4')).toBe('unknown');
    expect(h.sync.recordState('c0')).toBe('unknown');
  });

  it('U6-XT-07: C6：消す（reset）が書いている間に saveRecord が来ても、投げずに discarded。書かない（reset の窓の間は rejected）', async () => {
    const h = createHarness();
    h.net.online = false;
    await h.sync.saveRecord(record('c1'));
    const release = h.storage.hold();
    const clearing = h.sync.discardAll('device_deleted', USER_A);
    await Promise.resolve();
    h.sync.currentOwner({ userId: undefined, accepting: true }); // 持ち主を変える（閉じた持ち主は開く）
    const during = await h.sync.saveRecord(record('c2')); // reset の窓の間
    expect(during).toEqual({ clientId: 'c2', outcome: 'discarded' });
    release();
    await clearing;
    expect(h.sync.pendingRecords().map((r) => r.clientId)).toEqual([]);
    expect(JSON.parse(h.storage.disk.file(KEY) as string)).toEqual([]);
  });

  it('U6-XT-08: C7：走っている送り直しの通信が返らない間も、saveRecord の端末への書き込みは、通信の終わりを待たずに保存へ届く', async () => {
    const h = createHarness();
    h.net.online = false;
    await h.sync.saveRecord(record('slow'));
    h.net.online = true;
    let releaseNetwork!: (reply: TableReply) => void;
    h.table.onInsert = () =>
      new Promise<TableReply>((resolve) => {
        releaseNetwork = resolve;
      }) as unknown as TableReply; // 返らない通信（遅れた偽物）
    const retrying = h.sync.retry(); // 通信を待っている
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(h.table.inserts).toHaveLength(1);
    const before = countCalls(h.storage, 'setItem', KEY);
    const saving = h.sync.saveRecord(record('new')); // 書き込みは通信を待たない。そのあとの送りは、通信の列で待つ
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(countCalls(h.storage, 'setItem', KEY)).toBeGreaterThan(before); // 保存に届いた
    expect(JSON.parse(h.storage.disk.file(KEY) as string).map((r: { clientId: string }) => r.clientId)).toContain('new');
    expect(h.sync.recordState('new')).toBe('kept'); // 返事の前に、もう kept
    releaseNetwork(OK);
    h.table.onInsert = () => OK;
    await Promise.all([retrying, saving]);
    expect(h.sync.status().count).toBe(0);
  });
});

describe('U6 UT-43e 読めなかった記録のキー：全体の写しを書かない', () => {
  /** 起動 1：記録のキーの読みを失敗させ、続けて短いキーを書く。起動 2 の偽物 */
  async function launchWithUnreadableRecords() {
    const first = createIosLikeStorage();
    const seed = createHarness({ storage: first });
    seed.net.online = false;
    await seed.sync.saveRecord(record('disk1'));
    await seed.sync.saveRecord(record('disk2'));
    const run = first.restart();
    run.faults.unreadableFiles.add(KEY);
    return run;
  }

  it('U6-UT-43e: 読めなかった起動：メモリは空で始まり、saveRecord は、メモリに足して送ってみる。送れなければ failed（kept にしない）。ディスクのファイルを上書きしない', async () => {
    const run = await launchWithUnreadableRecords();
    const fileBefore = run.disk.file(KEY);
    const h = createHarness({ storage: run });
    h.table.onInsert = () => serverError;
    const out = await h.sync.saveRecord(record('mem1'));
    expect(out.outcome).toBe('failed');
    expect(h.sync.recordState('mem1')).toBe('unsaved');
    expect(h.sync.status().blocked).toBe(true);
    expect(run.disk.file(KEY)).toBe(fileBefore); // 上書きしない
    expect(countCalls(run, 'setItem', KEY)).toBe(0);
    expect(h.lines.filter((l) => l.includes('records_read_failed'))).toHaveLength(1);
  });

  it('U6-UT-43e: 読めなかった起動でも、送れたら sent（メモリだけの記録が、そのまま送れる）。ディスクは変わらない', async () => {
    const run = await launchWithUnreadableRecords();
    const fileBefore = run.disk.file(KEY);
    const h = createHarness({ storage: run });
    expect((await h.sync.saveRecord(record('mem1'))).outcome).toBe('sent');
    expect(run.disk.file(KEY)).toBe(fileBefore);
  });

  it('U6-UT-43e: 次の起動（表が、記録のキーを抜いたままディスクに書かれても）：null でも「読めなかった」。blocked。ディスクの記録は、そのまま', async () => {
    const run = await launchWithUnreadableRecords();
    const a = createHarness({ storage: run });
    await a.sync.init(); // 起動 1：読みが失敗し、印が書かれる
    await a.padded.whenMarksSettled();
    await run.setItem('other.key', 'x'); // ほかの書き手が、表を、記録のキーを抜いたまま書く
    const next = run.restart();
    const b = createHarness({ storage: next });
    await b.sync.init();
    expect(b.sync.status().blocked).toBe(true);
    b.table.onInsert = () => serverError;
    expect((await b.sync.saveRecord(record('mem2'))).outcome).toBe('failed');
    expect(next.disk.file(KEY)).toBeDefined(); // 記録のファイルは、上書きされていない
    expect(JSON.parse(next.disk.file(KEY) as string)).toHaveLength(2);
  });

  it('U6-UT-43e: 読みが直ると：ディスクの記録とメモリの写しを clientId で合わせ、そのとき初めて全体の写しを書く。印が消え、blocked が消える', async () => {
    const run = await launchWithUnreadableRecords();
    const h = createHarness({ storage: run });
    await h.padded.ensureMarkKey(); // 空の印を先に作る（GR13-d (1)）：印の書き込みが、表を、記録のキーを抜いて書かない
    h.table.onInsert = () => serverError;
    await h.sync.saveRecord(record('mem1'));
    run.faults.unreadableFiles.delete(KEY); // 読みが直る（iOS は、表から抜けたキーを、次の読みで null と返すので、起こし直して試す）
    const next = run.restart();
    const b = createHarness({ storage: next });
    b.table.onInsert = () => serverError;
    await b.sync.init();
    expect(b.sync.pendingRecords().map((r) => r.clientId)).toEqual(['disk1', 'disk2']);
    await b.sync.saveRecord(record('mem2')); // 読めている：ふつうに書く
    expect(JSON.parse(next.disk.file(KEY) as string).map((r: { clientId: string }) => r.clientId)).toEqual(['disk1', 'disk2', 'mem2']);
    expect(b.sync.status().blocked).toBe(false);
  });

  it('U6-UT-43e: 同じ起動の中では、iOS は null を返し続ける。読み直しても、値が読めるまで、全体の写しを書かない（ディスクの 2 件のまま）。一部を捨てる頼みは、あとに回したまま', async () => {
    const run = await launchWithUnreadableRecords();
    const h = createHarness({ storage: run });
    h.table.onInsert = () => serverError;
    await h.sync.saveRecord(record('mem1'));
    await h.sync.saveRecord(record('disk1')); // ディスクにもある clientId をメモリにも
    await h.sync.discardOwner(USER_B, 'expired_hold'); // 読めない間は、実行せず、あとに回す
    expect(h.sync.pendingRecords().map((r) => r.clientId).sort()).toEqual(['disk1', 'mem1']);
    run.faults.unreadableFiles.delete(KEY);
    await h.sync.retry();
    expect(JSON.parse(run.disk.file(KEY) as string)).toHaveLength(2); // ディスクの 2 件のまま
    expect(h.sync.status().blocked).toBe(true);
  });

  it('U6-UT-43e: 読みが同じ起動の中で直る形（Android を写した偽物）：ディスクとメモリを clientId で合わせ（同じ clientId は 1 件）、そのとき初めて全体の写しを書く。あとに回した、一部を捨てる頼みも、そのとき実行する。印が消える', async () => {
    const droid = androidLikeStorage();
    await droid.setItem(
      KEY,
      JSON.stringify([
        { ...record('disk1'), ownerUserId: USER_A, failures: 0 },
        { ...record('disk2'), ownerUserId: USER_B, failures: 1 },
      ]),
    );
    const seededWrites = droid.calls.filter((c) => c.op === 'setItem' && c.key === KEY).length;
    droid.faults.failNextGet(KEY); // 起動の読みが 1 回失敗する（次の機会の読み直しでは、直っている）
    const h = createHarness({ storage: droid as unknown as IosLikeStorage });
    h.net.online = false;
    expect((await h.sync.saveRecord(record('mem1'))).outcome).toBe('failed'); // メモリだけ（送れない）
    await h.sync.saveRecord(record('disk1', undefined, { durationMs: 9 })); // ディスクにもある clientId
    expect(h.sync.status().blocked).toBe(true);
    const before = droid.calls.filter((c) => c.op === 'setItem' && c.key === KEY).length;
    expect(before - seededWrites).toBe(0); // 読めない間は、全体の写しを書かない
    await h.sync.discardOwner(USER_B, 'expired_hold'); // あとに回す
    expect(JSON.parse(droid.rows()[KEY])).toHaveLength(2); // ディスクは、そのまま
    await h.sync.retry(); // 読み直し：Android は、同じ行を読み直して値を返す
    const ids = h.sync.pendingRecords().map((r) => r.clientId).sort();
    expect(ids).toEqual(['disk1', 'mem1']); // 同じ clientId は 1 件。disk2（B の記録）は、あとに回した捨てる頼みで消えた
    const written = JSON.parse(droid.rows()[KEY]) as Array<{ clientId: string }>;
    expect(written.map((r) => r.clientId).sort()).toEqual(['disk1', 'mem1']); // そのとき初めて、全体の写しを書いた
    expect(h.sync.status().blocked).toBe(false);
    expect(h.padded.health()).toEqual([]); // 印が消えた
  });

  it('U6-UT-43e: 記録のキーが壊れている（JSON でない）：触らない（上書きしない）。メモリで受け、blocked。警告が 1 つ', async () => {
    const storage = createIosLikeStorage();
    await storage.setItem(KEY, `not json${' '.repeat(PAD_MIN_LENGTH)}`);
    const run = storage.restart();
    const h = createHarness({ storage: run });
    h.table.onInsert = () => serverError;
    expect((await h.sync.saveRecord(record('mem1'))).outcome).toBe('failed');
    expect(h.sync.status().blocked).toBe(true);
    expect(countCalls(run, 'setItem', KEY)).toBe(0);
    expect(h.lines.filter((l) => l.includes('records_corrupt'))).toHaveLength(1);
  });

  it('U6-UT-43e: 読めなかった起動でも、discardAll(device_deleted)（reset）は書ける。書けたら印が消え、そのあとは、ふつうに書く', async () => {
    const run = await launchWithUnreadableRecords();
    const h = createHarness({ storage: run });
    await h.sync.init();
    await h.sync.discardAll('device_deleted', USER_A);
    expect(JSON.parse(run.disk.file(KEY) as string)).toEqual([]);
    expect(h.sync.status().blocked).toBe(false);
    h.net.online = false;
    expect((await h.sync.saveRecord(record('closed'))).outcome).toBe('discarded'); // 今の持ち主は、閉じた持ち主になった
    h.sync.currentOwner({ userId: undefined, accepting: true }); // AccountService が、持ち主を変えた
    expect((await h.sync.saveRecord(record('after'))).outcome).toBe('kept');
    expect(JSON.parse(run.disk.file(KEY) as string).map((r: { clientId: string }) => r.clientId)).toEqual(['after']);
  });
});

describe('U6 UT-04 持ち主の頼み（discardOwner・discardAll・clearOwner・閉じた持ち主）', () => {
  async function withTwoOwners() {
    const h = createHarness({ userId: USER_A });
    h.net.online = false;
    await h.sync.saveRecord(record('a1'));
    h.sync.currentOwner({ userId: USER_B, accepting: true });
    await h.sync.saveRecord(record('b1'));
    h.sync.currentOwner({ userId: undefined, accepting: true });
    await h.sync.saveRecord(record('n1')); // 持ち主なし
    return h;
  }

  it('U6-UT-04: discardOwner は、その持ち主の記録だけを捨て、閉じた持ち主にする。別の持ち主の write は rejected にならず、書かれる', async () => {
    const h = await withTwoOwners();
    await h.sync.discardOwner(USER_A, 'expired_hold');
    expect(h.sync.pendingRecords().map((r) => r.clientId).sort()).toEqual(['b1', 'n1']);
    expect(h.sync.recordState('a1')).toBe('discarded');
    h.sync.currentOwner({ userId: USER_A, accepting: true });
    expect((await h.sync.saveRecord(record('a2'))).outcome).toBe('discarded'); // 閉じた持ち主
    h.sync.currentOwner({ userId: USER_B, accepting: true });
    expect((await h.sync.saveRecord(record('b2'))).outcome).toBe('kept'); // 名指しされなかった持ち主：ふつうに書く
  });

  it('U6-UT-04（U5 で直した）: discardAll(account_gone, owner) は、owner の記録と持ち主なしの記録だけを捨てて、ほかの持ち主の記録を残す。owner がなければ、持ち主なしだけ（BR3.5・NFR4.6）', async () => {
    const h = await withTwoOwners();
    await h.sync.discardAll('account_gone', USER_A);
    expect(h.sync.pendingRecords().map((r) => r.clientId)).toEqual(['b1']);
    const none = await withTwoOwners();
    await none.sync.discardAll('account_gone', undefined);
    expect(none.sync.pendingRecords().map((r) => r.clientId).sort()).toEqual(['a1', 'b1']);
  });

  it('U6-UT-04（U5 で直した）: clearOwner は、記録を捨てずに、指した持ち主の記録だけ持ち主を空にする。ほかの持ち主の記録は変えない。閉じた持ち主は作らない（BR3.6）', async () => {
    const h = await withTwoOwners();
    await h.sync.clearOwner(USER_A);
    const owners = Object.fromEntries(h.sync.pendingRecords().map((r) => [r.clientId, r.ownerUserId]));
    expect(owners).toEqual({ a1: undefined, b1: USER_B, n1: undefined });
    h.sync.currentOwner({ userId: USER_A, accepting: true });
    expect((await h.sync.saveRecord(record('a2'))).outcome).toBe('kept'); // 閉じた持ち主は作られていない
    await h.sync.clearOwner(USER_B);
    expect(h.sync.pendingRecords().find((r) => r.clientId === 'b1')?.ownerUserId).toBeUndefined();
  });

  it('U6-UT-04: assignOwner は、持ち主のない記録だけに持ち主を入れる（すでにある持ち主は変えない）', async () => {
    const h = await withTwoOwners();
    await h.sync.assignOwner('user-new');
    const owners = Object.fromEntries(h.sync.pendingRecords().map((r) => [r.clientId, r.ownerUserId]));
    expect(owners).toEqual({ a1: USER_A, b1: USER_B, n1: 'user-new' });
  });

  it('U6-UT-04: flushOwned は、今のアカウントの分を全部送り、全部送れたかを返す。送れないものがあれば false', async () => {
    const h = createHarness({ userId: USER_A });
    h.net.online = false;
    await h.sync.saveRecord(record('a1'));
    await h.sync.saveRecord(record('a2'));
    h.net.online = true;
    expect(await h.sync.flushOwned()).toBe(true);
    expect(h.sync.status().count).toBe(0);
    h.net.online = false;
    await h.sync.saveRecord(record('a3'));
    h.net.online = true;
    h.table.onInsert = () => serverError;
    expect(await h.sync.flushOwned()).toBe(false);
  });

  it('U6-UT-04（U5 で直した）: discardAll(device_deleted, owner) のあと、保存の中身は、ほかの持ち主の記録だけ。消した持ち主だけが閉じる（ほかの持ち主は閉じない。BR3.4）', async () => {
    const h = await withTwoOwners();
    await h.sync.discardAll('device_deleted', USER_A);
    expect(JSON.parse(h.storage.disk.file(KEY) as string).map((r: { clientId: string }) => r.clientId)).toEqual(['b1']);
    expect(['a1', 'n1'].map((id) => h.sync.recordState(id))).toEqual(['discarded', 'discarded']);
    expect(h.sync.recordState('b1')).toBe('kept');
    h.sync.currentOwner({ userId: USER_A, accepting: true });
    expect((await h.sync.saveRecord(record('a2'))).outcome).toBe('discarded'); // 消した持ち主は閉じる
    h.sync.currentOwner({ userId: USER_B, accepting: true });
    expect((await h.sync.saveRecord(record('b2'))).outcome).toBe('kept'); // ほかの持ち主は閉じない
  });
});

// 0.3.1（B-10）：仮の記録（saveDraft）。遊びが後ろに回ったとき、遊びが続くかもしれないので、先に端末へ置く。送らない。
// サーバーは、同じ (user_id, client_id) の 2 回目を「できた」とするだけで、先に入った行を残す（`0001_records.sql`・`replyMapper.ts` 155 行）。
// だから、仮を送ると、あとの長い本物が書き換えられない。仮は、本物に置き換わるか、次の起動で本物になるまで、送らない。
describe('U6 B-10: 仮の記録（saveDraft）', () => {
  const drafted = (id: string, durationMs = 20_000) => record(id, '2026-01-01T00:00:00.000Z', { durationMs, elapsedMs: durationMs });
  const onDisk = (h: ReturnType<typeof createHarness>) =>
    JSON.parse(h.storage.disk.file(KEY) as string) as Array<{ clientId: string; draft?: boolean; durationMs: number; ownerUserId?: string }>;

  it('B-10: 仮は、draft の印つきで端末に書かれ、送らない（通信がある・使えるセッションがあっても）。件数・一覧に出ない', async () => {
    const h = createHarness();
    await h.sync.saveDraft(drafted('d1'));
    expect(onDisk(h)).toEqual([expect.objectContaining({ clientId: 'd1', draft: true, durationMs: 20_000, ownerUserId: USER_A })]);
    expect(h.table.inserts).toHaveLength(0);
    expect(h.sync.status()).toEqual({ count: 0, hasFailed: false, blocked: false });
    const listed = await h.sync.listRecords();
    expect(listed.ok && listed.records).toEqual([]);
    expect(h.sync.recordState('d1')).toBe('unknown'); // 記録の様子（S5 の保存の文）には、まだ出ない
  });

  it('B-10: retry・flushOwned も、仮を送らない（attempt の先頭で止まる）。失敗に数えない。まとめの前の送りは、この起動の仮が残るので false（遊びの途中は、S9 を開けない）', async () => {
    const h = createHarness();
    await h.sync.saveDraft(drafted('d1'));
    await h.sync.retry();
    expect(await h.sync.flushOwned()).toBe(false);
    await h.sync.retry();
    expect(h.table.inserts).toHaveLength(0);
    expect(h.sync.pendingRecords()[0]).toMatchObject({ clientId: 'd1', failures: 0, draft: true });
  });

  it('B-10: 同じ clientId の saveRecord が、仮を置き換える。列は 1 件で、仮の印がなく、中身は新しい（二重にならない）。送られるのは本物 1 回', async () => {
    const h = createHarness();
    await h.sync.saveDraft(drafted('c1', 20_000));
    h.net.online = false;
    expect(await h.sync.saveRecord(drafted('c1', 90_000))).toEqual({ clientId: 'c1', outcome: 'kept' });
    expect(onDisk(h)).toHaveLength(1);
    expect(onDisk(h)[0]).toMatchObject({ clientId: 'c1', durationMs: 90_000 });
    expect('draft' in onDisk(h)[0]).toBe(false);
    h.net.online = true;
    await h.sync.retry();
    expect(h.table.inserts.map((r) => [r.client_id, r.duration_ms])).toEqual([['c1', 90_000]]);
    expect(h.sync.pendingRecords()).toHaveLength(0);
  });

  it('B-10: 後ろに回って戻り、また後ろに回ると、同じ clientId の仮を置き直す（列は 1 件のまま）', async () => {
    const h = createHarness();
    await h.sync.saveDraft(drafted('d1', 20_000));
    await h.sync.saveDraft(drafted('d1', 45_000));
    expect(onDisk(h)).toHaveLength(1);
    expect(onDisk(h)[0]).toMatchObject({ clientId: 'd1', draft: true, durationMs: 45_000 });
  });

  it('B-10: 殺されて、次の起動：仮の印が外れて本物になり、送り直しで 1 回送られる。送られた仮の中身は、置いたときのまま', async () => {
    const first = createHarness();
    await first.sync.saveDraft(drafted('d1', 20_000));
    const second = createHarness({ storage: first.storage.restart() });
    await second.sync.init();
    expect(second.sync.pendingRecords()).toHaveLength(1);
    expect('draft' in second.sync.pendingRecords()[0]).toBe(false);
    expect(second.sync.status().count).toBe(1);
    await second.sync.retry();
    expect(second.table.inserts.map((r) => [r.client_id, r.duration_ms])).toEqual([['d1', 20_000]]);
    expect(second.sync.pendingRecords()).toHaveLength(0);
  });

  it('B-10: この起動で書いた仮は、起動の「仮の印を外す」で外さない（遊びの途中の仮を、送ってしまわない）。前の起動の仮だけ外れる', async () => {
    const first = createHarness();
    await first.sync.saveDraft(drafted('old', 20_000));
    const second = createHarness({ storage: first.storage.restart() });
    await second.sync.saveDraft(drafted('now', 5_000)); // この起動の最初の呼び出し（init もここで走る）
    const byId = Object.fromEntries(second.sync.pendingRecords().map((r) => [r.clientId, r]));
    expect('draft' in byId.old).toBe(false);
    expect(byId.now.draft).toBe(true);
    await second.sync.retry();
    await second.sync.flushOwned();
    expect(second.table.inserts.map((r) => r.client_id)).toEqual(['old']); // この起動の仮は、送られない
    expect(second.sync.pendingRecords().map((r) => r.clientId)).toEqual(['now']);
  });

  it('B-10: 読めなかった起動でも、次に読めたとき（retry の reconcile）に、前の起動の仮の印が外れる。flushOwned の先頭でも外れる（まとめが止まらない）', async () => {
    const first = createHarness();
    await first.sync.saveDraft(drafted('d1', 20_000));
    const storage = first.storage.restart();
    storage.faults.rejectGet.add(KEY); // この起動は、記録のキーが読めない
    const second = createHarness({ storage });
    await second.sync.init();
    expect(second.sync.status().blocked).toBe(true);
    storage.faults.rejectGet.delete(KEY);
    await second.sync.retry(); // 読み直せた：ディスクの仮が見え、印が外れる
    expect(second.sync.pendingRecords().filter((r) => r.draft)).toHaveLength(0);
    expect(second.table.inserts.map((r) => r.client_id)).toEqual(['d1']);
  });

  it('B-10: 本物に置き換わらなかった前の遊びの仮（同じ起動の中で、新しい仮に代わった）は、flushOwned の先頭で本物になって送られる（まとめが仮で止まらない）。今の遊びの仮は、そのまま', async () => {
    const h = createHarness();
    await h.sync.saveDraft(drafted('p1', 20_000)); // 遊びの画面が、本物を置かずに外れた（まれ）
    await h.sync.saveDraft(drafted('p2', 5_000)); // 次の遊びの仮（今の仮）
    expect(await h.sync.flushOwned()).toBe(false); // 今の遊びの仮が残る（遊びの途中は、S9 を開けない）
    expect(h.table.inserts.map((r) => r.client_id)).toEqual(['p1']);
    expect(h.sync.pendingRecords().map((r) => [r.clientId, r.draft === true])).toEqual([['p2', true]]);
  });

  it('B-10: 受けない持ち主（accepting: false）のときは、仮を書かない。持ち主を変える・捨てる道は、仮にも効く', async () => {
    const closed = createHarness({ owner: { userId: USER_A, accepting: false } });
    await closed.sync.saveDraft(drafted('d1'));
    expect(closed.sync.pendingRecords()).toHaveLength(0);

    const h = createHarness({ userId: undefined, owner: { accepting: true } });
    await h.sync.saveDraft(drafted('d2'));
    expect(h.sync.pendingRecords()[0].ownerUserId).toBeUndefined();
    await h.sync.assignOwner(USER_A);
    expect(h.sync.pendingRecords()[0]).toMatchObject({ ownerUserId: USER_A, draft: true });
    await h.sync.discardAll('device_deleted', USER_A);
    expect(JSON.parse(h.storage.disk.file(KEY) as string)).toEqual([]);
  });

  it('B-10: 仮を置くときの最初の非同期の仕事は、端末への書き込み（通信を待たない）。送り直しの通信が返らなくても、書き込みが届く', async () => {
    const h = createHarness();
    h.net.online = false;
    await h.sync.saveRecord(drafted('slow'));
    h.net.online = true;
    h.table.onInsert = () => new Promise<TableReply>(() => undefined) as unknown as TableReply; // 通信が返らない
    void h.sync.retry();
    await new Promise((resolve) => setTimeout(resolve, 0));
    const before = countCalls(h.storage, 'setItem', KEY);
    await h.sync.saveDraft(drafted('d1'));
    expect(countCalls(h.storage, 'setItem', KEY)).toBeGreaterThan(before);
    expect(onDisk(h).some((r) => r.clientId === 'd1' && r.draft)).toBe(true);
  });
});
