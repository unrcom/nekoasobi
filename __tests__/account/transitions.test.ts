/**
 * U6 状態の移り方（BR1.2。UT-45）：phase が変わる書き込みは、4.1 の表（`functional-spec.md`）と照らす。
 * 表にない移り方は、状態を書かず、警告を 1 つ記録する（作りの誤り。NFR11.3）。状態を書く場所は `writeState` の 1 か所（BR1.1）。
 * 1. 表そのもの：5 つの phase の 25 通りの組が、表のとおりか（表の行は、`policy.ts` を写さず、4.1 から書いた＋Step 32 で足した 2 行）。
 * 2. コードの表に足した 2 行（Step 32。BR1.4）：linked → anonymous・pending → linked は、Auth の答えのとおりに書かれ、警告が出ない。
 * 3. 表にない移り方（Step 31）：消す手順（記録を捨てる・ログインを消す）の前に表で見て、だめなら何も消さずに止め、警告を 1 つ。
 * 4. 書く場所が 1 か所：`accountService.ts` の `slot.mutate`・`slot.reset` は、`writeState` の中だけ。
 */
import * as fs from 'fs';
import * as path from 'path';
import { ACCOUNT_KEY, PENDING_KEY_V2, isAllowedPhaseChange } from '../../src/account/policy';
import type { AccountPhase } from '../../src/account/types';
import { androidLikeStorage } from '../helpers/account/androidLikeStorage';
import { USER_A, createAccountHarness, reopen } from '../helpers/account/accountHarness';
import type { AccountHarness } from '../helpers/account/accountHarness';
import { record } from '../helpers/account/recordHarness';

const PHASES: AccountPhase[] = ['not_started', 'pending', 'anonymous', 'linked', 'gone'];

/** 4.1 の表と図の、phase が変わる移り方（同じ phase のままの書きかえは、いつも許す） */
const TABLE: Array<[AccountPhase, AccountPhase]> = [
  ['not_started', 'anonymous'], // はじめる（作れた）
  ['not_started', 'pending'], // はじめる（通信がない）
  ['not_started', 'linked'], // 前の記録を戻す（S0）
  ['gone', 'anonymous'],
  ['gone', 'pending'],
  ['gone', 'linked'],
  ['pending', 'anonymous'], // 作り直せた
  ['anonymous', 'linked'], // つないだ・まとめた
  ['anonymous', 'not_started'], // この端末で消した・まとめの途中で閉じた
  ['anonymous', 'pending'], // ログインの情報が使えない
  ['anonymous', 'gone'], // 消されていた
  ['linked', 'not_started'], // この端末で消した・ログインの情報が使えない
  ['linked', 'gone'], // 消されていた
  // ここから 3 行は、4.1（凍結）にない。コードの表に足した（BR1.4：Auth のつながりの答えに従う。本人の決め (b)：メッセージ 3cc98850）
  ['linked', 'anonymous'], // Auth が「つながっていない」と返した
  ['pending', 'linked'], // 作り直しが済んだセッションが、つないだ相手を持っていた
  ['pending', 'not_started'], // この端末で消した・まとめた：S0 に戻す（M54 の形 (b)。本人の決め：メッセージ 1bc88625）
];

const invalidLines = (h: AccountHarness) => h.lines.filter((l) => l.includes('invalid_transition'));

async function open(h: AccountHarness) {
  await h.account.checkOnOpen();
  await h.account.settled();
}

describe('U6 UT-45 状態の移り方（BR1.2）', () => {
  it('U6-UT-45: 5 つの phase の 25 通りの組が、表のとおり（同じ phase は許す。4.1 の 13 行＋足した 3 行。表にない 4 通りは許さない）', () => {
    let allowed = 0;
    for (const from of PHASES) {
      for (const to of PHASES) {
        const expected = from === to || TABLE.some(([f, t]) => f === from && t === to);
        expect(`${from}>${to}:${isAllowedPhaseChange(from, to)}`).toBe(`${from}>${to}:${expected}`);
        if (isAllowedPhaseChange(from, to)) allowed++;
      }
    }
    expect(allowed).toBe(5 + TABLE.length); // 同じ 5 通り＋表の 16 通り（空の入力で通らないように、数も見る）
    expect(TABLE).toHaveLength(16);
    expect(PHASES.length * PHASES.length - allowed).toBe(4);
    // 表にない 4 通り（どれも、書かれない）
    for (const [from, to] of [['not_started', 'gone'], ['pending', 'gone'], ['linked', 'pending'], ['gone', 'not_started']] as const) {
      expect(isAllowedPhaseChange(from, to)).toBe(false);
    }
  });

  it('U6-UT-45: 表にある移り方は、警告なしで書ける（not_started → anonymous。「はじめる」）', async () => {
    const ok = createAccountHarness();
    await open(ok);
    expect(await ok.account.start()).toMatchObject({ kind: 'start', status: 'succeeded' });
    expect(ok.account.state().phase).toBe('anonymous');
    expect(JSON.parse(ok.storage.disk.file(ACCOUNT_KEY) as string)).toMatchObject({ phase: 'anonymous' });
    expect(invalidLines(ok)).toEqual([]);
  });

  describe('消す手順の前の守り（Step 31）と、コードの表に足した 2 行（Step 32。BR1.4・本人の決め (b)）', () => {
    const goneReply = { type: 'json' as const, status: 200, body: { ok: false, error: { kind: 'account_gone' } } };
    const fresh = { type: 'fresh' as const, accessToken: 't', userId: USER_A, expiresAt: 0 };
    const pendingLines = (h: AccountHarness) => invalidLines(h).map((l) => l.replace('[account] invalid_transition phase=', ''));

    /** 保存の状態が pending で、置いている記録が 1 件ある端末（まだアカウントがない） */
    async function pendingWithRecord() {
      const seed = createAccountHarness();
      await seed.putState({ phase: 'pending' });
      seed.table.onInsert = () => ({ type: 'no_reply' }); // 送れない形：記録は端末に残る
      seed.auth.signInResult = async () => ({ reply: { type: 'no_reply' } }); // 作り直せない形：pending のまま
      await open(seed);
      expect((await seed.records.saveRecord(record('r1'))).outcome).toBe('kept');
      return seed;
    }
    const diskRecords = (h: AccountHarness) => JSON.parse(h.storage.disk.file(PENDING_KEY_V2) as string) as unknown[];

    /**
     * `enterGone` の「止める」側（Step 33）。`enterGone` が not_started で呼ばれる本物の道は、ない（Step 32 のあと）ので、偽の保存に、表の外になる状態を先に置いて始める：
     * 保存は not_started・セッションあり・記録 1 件（持ち主は USER_A）。記録の持ち主の知らせだけ、偽で与える（本物の `publish` は、not_started に `userId` を付けない）。
     * 記録を送って「アカウントがない」と言われる（BR3.8）→ `onAccountGone` → `enterGone`。
     */
    async function notStartedWithOwnedRecord() {
      const seed = createAccountHarness();
      await seed.putSession();
      await seed.putState({ phase: 'anonymous', userId: USER_A });
      seed.table.onInsert = () => ({ type: 'no_reply' }); // 送れない形：記録は端末に残る
      seed.gate.next = fresh;
      await open(seed);
      expect((await seed.records.saveRecord(record('r1'))).outcome).toBe('kept'); // 持ち主は USER_A
      const h = reopen(seed);
      // 表の外になる状態を、先に置く（not_started → gone は表にない）。U5：「アカウントがない」の知らせは、持ち主が今のアカウントと違えば何もしない（承認の場の点 2）ので、
      // 偽の保存には、記録と同じ userId を持たせる（本物の not_started には userId がない。この試験は、`enterGone` の止める側だけを見る偽の形）
      await h.putState({ phase: 'not_started', userId: USER_A });
      h.table.onInsert = () => ({ type: 'result', status: 409, code: '23503' }); // 送ると「アカウントがない」
      h.gate.next = fresh;
      await h.account.initForUpgrade(); // 状態を読むだけ（確かめも、ログインの片付けもしない）
      h.records.currentOwner({ userId: USER_A, accepting: true }); // 偽の持ち主の知らせ
      return h;
    }

    it('U6-UT-45: enterGone の「止める」側：保存が not_started のとき、記録を送って「アカウントがない」と言われても、gone へ移らない。記録もログインも消さず、警告は not_started>gone の 1 つ', async () => {
      const h = await notStartedWithOwnedRecord();
      expect(h.account.state().phase).toBe('not_started'); // 始めの状態
      expect(diskRecords(h)).toHaveLength(1);

      await h.records.retry(); // 送る → 「アカウントがない」→ onAccountGone → enterGone
      await h.account.settled();

      expect(h.account.state().phase).toBe('not_started'); // gone になっていない
      expect(diskRecords(h)).toHaveLength(1); // 記録は、捨てていない
      expect((await h.session.read()).status).toBe('session'); // ログインは、消していない
      expect(pendingLines(h)).toEqual(['not_started>gone']); // 消す手順の前に、1 つ
      expect(JSON.parse(h.storage.disk.file(ACCOUNT_KEY) as string)).toMatchObject({ phase: 'not_started' });
    });

    it('U6-UT-45: enterGone の「止める」側の対照：保存が anonymous なら、同じ流れで gone になり、記録を捨て、ログインを消す（警告なし）', async () => {
      const seed = createAccountHarness();
      await seed.putSession();
      await seed.putState({ phase: 'anonymous', userId: USER_A });
      seed.table.onInsert = () => ({ type: 'no_reply' });
      seed.gate.next = fresh;
      await open(seed);
      await seed.records.saveRecord(record('r1'));
      const h = reopen(seed);
      h.table.onInsert = () => ({ type: 'result', status: 409, code: '23503' });
      h.gate.next = fresh;
      await h.account.initForUpgrade();
      h.records.currentOwner({ userId: USER_A, accepting: true });
      await h.records.retry();
      await h.account.settled();

      expect(h.account.state()).toMatchObject({ phase: 'gone', goneReason: 'inactive' });
      expect(diskRecords(h)).toEqual([]);
      expect((await h.session.read()).status).toBe('none');
      expect(invalidLines(h)).toEqual([]);
    });

    const EMAIL = 'relay@example.com';

    it('U6-UT-45: linked → anonymous（BR1.4）：保存はつないだ・Auth は「つながっていない」→ 状態は Auth の答えのとおり anonymous。つないだ相手もアドレスも消え、警告は出ない', async () => {
      const h = createAccountHarness();
      await h.putSession();
      await h.putState({ phase: 'linked', userId: USER_A, linkedProvider: 'apple' });
      h.auth.linkedProvider = 'apple';
      h.auth.linkedEmail = EMAIL;
      await open(h);
      expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_A, linkedProvider: 'apple', linkedEmail: EMAIL }); // 初め：つないでいる

      h.auth.linkedProvider = undefined; // Auth が「つながっていない」と返す
      h.auth.linkedEmail = undefined;
      await h.account.checkOnForeground();
      await h.account.settled();

      const now = h.account.state();
      expect(now).toMatchObject({ phase: 'anonymous', userId: USER_A });
      expect(now.linkedProvider).toBeUndefined(); // つないだ相手が消えた
      expect(now.linkedEmail).toBeUndefined(); // アドレスが消えた
      const saved = JSON.parse(h.storage.disk.file(ACCOUNT_KEY) as string);
      expect(saved).toMatchObject({ phase: 'anonymous', userId: USER_A });
      expect(saved.linkedProvider).toBeUndefined();
      expect(JSON.stringify(saved)).not.toContain(EMAIL); // 保存にアドレスはない（SD6）
      expect(h.views[h.views.length - 1].linkedEmail).toBeUndefined();
      expect(invalidLines(h)).toEqual([]);
    });

    it('U6-UT-45: pending → linked（BR1.4）：保存は pending・セッションあり・Auth は「つないだ」→ 状態は Auth の答えのとおり linked（相手とアドレスも）。警告は出ない', async () => {
      const seed = await pendingWithRecord();
      const h = reopen(seed);
      await h.putSession(); // 作り直しが済んだのに、状態を書く前に閉じた形（BR1.5 の (3)）
      h.auth.linkedProvider = 'google';
      h.auth.linkedEmail = EMAIL;
      await open(h);

      expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_A, linkedProvider: 'google', linkedEmail: EMAIL });
      expect(JSON.parse(h.storage.disk.file(ACCOUNT_KEY) as string)).toMatchObject({ phase: 'linked', userId: USER_A, linkedProvider: 'google' });
      expect(invalidLines(h)).toEqual([]);
    });

    describe('足した 2 つの道のあとも、消す手順の前の守りが邪魔をしない（表で見て、通る）', () => {
      /** 送れていない記録が 1 件ある、つないだ（または匿名の）端末 */
      async function withRecord(phase: 'linked' | 'anonymous') {
        const seed = createAccountHarness();
        await seed.putSession();
        await seed.putState({ phase, userId: USER_A, ...(phase === 'linked' ? { linkedProvider: 'apple' as const } : {}) });
        if (phase === 'linked') seed.auth.linkedProvider = 'apple';
        seed.table.onInsert = () => ({ type: 'no_reply' });
        await open(seed);
        expect((await seed.records.saveRecord(record('r1'))).outcome).toBe('kept');
        return seed;
      }

      it.each([
        ['linked → anonymous のあと、消されていた（anonymous → gone。enterGone）', 'unlink'],
        ['pending → linked のあと、消されていた（linked → gone。enterGone）', 'pending'],
      ] as const)('U6-UT-45: %s：記録を捨て、ログインを消し、gone になる。警告なし', async (_name, how) => {
        let h: AccountHarness;
        if (how === 'unlink') {
          const seed = await withRecord('linked');
          h = reopen(seed);
          h.auth.linkedProvider = undefined; // Auth は「つながっていない」
        } else {
          const seed = await pendingWithRecord();
          h = reopen(seed);
          await h.putSession();
          h.auth.linkedProvider = 'apple';
        }
        h.ops.reply = (op) => (op === 'report_activity' ? goneReply : { type: 'json', status: 200, body: { ok: true, data: {} } });
        await open(h);

        expect(h.account.state()).toMatchObject({ phase: 'gone' });
        expect(h.account.state().goneReason).toBe(how === 'unlink' ? 'inactive' : 'other_device'); // 匿名なら inactive・つないだなら other_device
        expect(diskRecords(h)).toEqual([]); // 記録を捨てた（BR8.3）
        expect((await h.session.read()).status).toBe('none'); // ログインを消した
        expect(invalidLines(h)).toEqual([]);
      });

      it.each([
        ['linked → anonymous のあと、この端末で消した（anonymous → not_started。finishDeleteCleanup）', 'unlink'],
        ['pending → linked のあと、この端末で消した（linked → not_started。finishDeleteCleanup）', 'pending'],
      ] as const)('U6-UT-45: %s：記録を捨て、ログインを消し、「この端末で消した」を知らせる。警告なし', async (_name, how) => {
        let h: AccountHarness;
        if (how === 'unlink') {
          const seed = await withRecord('linked');
          h = reopen(seed);
          h.auth.linkedProvider = undefined;
        } else {
          const seed = await pendingWithRecord();
          h = reopen(seed);
          await h.putSession();
          h.auth.linkedProvider = 'apple';
        }
        await open(h);
        expect(h.account.state().phase).toBe(how === 'unlink' ? 'anonymous' : 'linked');
        let notified = 0;
        h.account.onDeviceDeleted(() => {
          notified++;
        });
        expect(await h.account.deleteAccount()).toEqual({ kind: 'delete', status: 'succeeded' });

        expect(h.account.state()).toMatchObject({ phase: 'not_started' });
        expect(diskRecords(h)).toEqual([]);
        expect((await h.session.read()).status).toBe('none');
        expect(notified).toBe(1);
        expect(invalidLines(h)).toEqual([]);
      });
    });

    it('U6-UT-45: 読み直し（reread）の後片付け：保存の状態が pending（まだアカウントのない形）で、メモもない。gone を書こうとせず、止めを下ろす（M54 の形 (a)）。記録もログインも消さず、警告も出ない。何度読み直しても止まらない', async () => {
      const droid = androidLikeStorage();
      const h = createAccountHarness({ android: droid });
      await h.putSession();
      await h.putState({ phase: 'anonymous', userId: USER_A });
      h.table.onInsert = () => ({ type: 'no_reply' });
      h.gate.next = fresh;
      await open(h);
      await h.records.saveRecord(record('disk1'));
      const second = createAccountHarness({ android: droid, keyStore: h.keyStore });
      second.gate.next = fresh;
      second.ops.reply = () => goneReply;
      droid.faults.failNextGet(ACCOUNT_KEY); // 開いたときの 1 回だけ読めない
      await open(second);
      expect(second.account.state()).toMatchObject({ phase: 'gone', cleanupPending: true });

      await h.putState({ phase: 'pending' }); // 読めるようになったとき、保存の状態は pending（表では gone へ行けない）
      second.ops.reply = () => ({ type: 'json', status: 200, body: { ok: true, data: {} } }); // このあとのふつうの確かめでは、アカウントがある
      second.table.onInsert = () => ({ type: 'no_reply' }); // ふつうの確かめが送りを始めても、記録は端末に残る（捨てられていないことを見る）
      await second.account.reread();
      await second.account.settled();

      expect(second.account.state().cleanupPending).toBe(false); // 止めが外れた（止まり続けない）
      expect(JSON.parse(droid.rows()[PENDING_KEY_V2])).toHaveLength(1); // 記録は、捨てていない
      expect((await second.session.read()).status).toBe('session'); // ログインは、消していない
      expect(pendingLines(second)).toEqual([]); // 警告は出ない

      await second.account.reread(); // 30 秒ごとの読み直しが来ても、空振りも警告もない
      await second.account.settled();
      expect(second.account.state().cleanupPending).toBe(false);
      expect(pendingLines(second)).toEqual([]);
    });

    /** M54 の形 (a) の下ごしらえ：読めない起動で gone（片付けの途中）になり、そのあと保存を読むと pending（メモなし）。ログインは残る */
    async function formA() {
      const droid = androidLikeStorage();
      const h = createAccountHarness({ android: droid });
      await h.putSession();
      await h.putState({ phase: 'anonymous', userId: USER_A });
      h.table.onInsert = () => ({ type: 'no_reply' });
      h.gate.next = fresh;
      await open(h);
      await h.records.saveRecord(record('disk1'));
      const second = createAccountHarness({ android: droid, keyStore: h.keyStore });
      second.gate.next = fresh;
      second.ops.reply = () => goneReply;
      droid.faults.failNextGet(ACCOUNT_KEY);
      await open(second);
      expect(second.account.state()).toMatchObject({ phase: 'gone', cleanupPending: true });
      await h.putState({ phase: 'pending' });
      second.table.onInsert = () => ({ type: 'no_reply' });
      return { second };
    }

    it('U6-UT-45: 形 (a)・止めを始めた「アカウントがない」が本当だった（ログインが死んでいる）：死んだログインを消してから止めを下ろす。見えない止まりにならない（cleanupPending は偽・警告なし・ログインは消える）', async () => {
      const { second } = await formA();
      second.gate.next = { type: 'gone' }; // 残っているログインは、アカウントがない
      await second.account.reread();
      await second.account.settled();
      expect(second.account.state().cleanupPending).toBe(false);
      expect(second.auth.signIns).toBe(1); // 死んだログインを消したので、pending を作り直す道（reconcile）が、新しい匿名のアカウントを作った
      expect(second.account.state()).toMatchObject({ phase: 'anonymous', cleanupPending: false });
      expect(pendingLines(second)).toEqual([]);
      second.gate.next = fresh;
    });

    it('U6-UT-45: 形 (a)・鍵の残りが長く、窓口は通信せずに fresh を返す形（止めを始めた「アカウントがない」は、使えた鍵での確かめから来た）：サーバーへ 1 回確かめて、死んでいれば、ログインを消して作り直す。見えない止まりにならない', async () => {
      const { second } = await formA();
      second.gate.next = fresh; // 窓口は、今も fresh（本物の `sessionGate` は、鍵が新しいと通信せずに fresh を返す）
      let activityCalls = 0;
      second.ops.reply = (op) => {
        if (op !== 'report_activity') return { type: 'json', status: 200, body: { ok: true, data: {} } };
        activityCalls += 1;
        return activityCalls === 1 ? goneReply : { type: 'json', status: 200, body: { ok: true, data: {} } }; // 最初の確かめ（probeLogin）だけ「アカウントがない」。作り直したあとは、アカウントがある
      };
      await second.account.reread();
      await second.account.settled();
      expect(activityCalls).toBeGreaterThanOrEqual(1); // サーバーへ確かめた
      expect(second.auth.signIns).toBe(1); // 死んだログインを消したので、pending を作り直す道が、新しい匿名のアカウントを作った
      expect(second.account.state()).toMatchObject({ phase: 'anonymous', cleanupPending: false });
      expect(pendingLines(second)).toEqual([]);
    });

    it('U6-UT-45: 形 (a)・ログインが生きているか確かめられない（通信がない）：止めは下ろさず、ログインも消さない。通信が戻った次の読み直しで片付く', async () => {
      const { second } = await formA();
      second.gate.next = { type: 'transient' };
      await second.account.reread();
      await second.account.settled();
      expect(second.account.state()).toMatchObject({ phase: 'gone', cleanupPending: true }); // 止めのまま（画面は gone）
      expect((await second.session.read()).status).toBe('session');
      expect(pendingLines(second)).toEqual([]);
      second.gate.next = fresh;
      second.ops.reply = () => ({ type: 'json', status: 200, body: { ok: true, data: {} } });
      await second.account.reread();
      await second.account.settled();
      expect(second.account.state().cleanupPending).toBe(false);
      expect(pendingLines(second)).toEqual([]);
    });

    it('U6-UT-45: 「消せた」の印のあるメモの後片付け（finishDeleteCleanup）：保存の phase がすでに gone（アカウントのない形）なら、phase は変えず（gone → not_started を足さない）、記録を捨て・ログインを消し・「この端末で消した」を知らせ・メモを消す。警告なし（M54 の形 (b)）', async () => {
      const seed = await pendingWithRecord();
      const h = reopen(seed);
      await h.putSession();
      await h.putState({
        phase: 'gone',
        goneReason: 'inactive',
        operationNote: { kind: 'delete', state: 'running', startedAt: 1, fromUserId: USER_A, launchId: 'old', serverConfirmed: true },
      });
      let notified = 0;
      h.account.onDeviceDeleted(() => {
        notified++;
      });
      await open(h);

      expect(h.account.state()).toMatchObject({ phase: 'gone', goneReason: 'inactive', cleanupPending: false }); // phase は変わらない
      expect(h.account.state().operationNote).toBeUndefined(); // メモは終わった
      expect(diskRecords(h)).toEqual([]);
      expect((await h.session.read()).status).toBe('none');
      expect(notified).toBe(1);
      expect(pendingLines(h)).toEqual([]);
    });

    it('U6-UT-45: まとめは済んだとみる道（enterMerged）：保存の phase がすでに gone なら、phase も gone の理由も変えず、持ち主を空にし、ログインを消し、メモを消す。警告なし（M54 の形 (b)）', async () => {
      const seed = await pendingWithRecord();
      const h = reopen(seed);
      await h.putSession();
      await h.putState({
        phase: 'gone',
        goneReason: 'inactive',
        operationNote: { kind: 'merge', state: 'unsettled', startedAt: 1, fromUserId: USER_A, launchId: 'old' },
      });
      h.gate.next = { type: 'gone' }; // メモのアカウントは、もうない
      await open(h);

      expect(h.account.state()).toMatchObject({ phase: 'gone', goneReason: 'inactive', cleanupPending: false });
      expect(h.account.state().operationNote).toBeUndefined();
      expect((await h.session.read()).status).toBe('none');
      expect(pendingLines(h)).toEqual([]);
    });
  });

  it('U6-UT-45: 状態を書く場所は 1 か所：`accountService.ts` の `slot.mutate` と `slot.reset` は、1 つずつで、`writeState` の中だけ', () => {
    const code = fs
      .readFileSync(path.join(__dirname, '../../src/account/accountService.ts'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|\s)\/\/.*$/gm, '$1');
    const start = code.indexOf('const writeState = async');
    const end = code.indexOf('const commit = async');
    expect(start).toBeGreaterThan(0); // 探す範囲が空でない
    expect(end).toBeGreaterThan(start);
    const inside = code.slice(start, end);
    const writes = (text: string) => [...text.matchAll(/\bslot\.(mutate|reset|set)\s*\(/g)].map((m) => m[1]);
    expect(writes(code)).toEqual(['reset', 'mutate']); // 全体で 2 つだけ（書く順）
    expect(writes(inside)).toEqual(['reset', 'mutate']); // その 2 つが、writeState の中
  });
});
