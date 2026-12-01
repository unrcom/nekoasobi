/**
 * U6 状態の移り方（BR1.2。UT-45）：phase が変わる書き込みは、4.1 の表（`functional-spec.md`）と照らす。
 * 表にない移り方は、状態を書かず、警告を 1 つ記録する（作りの誤り。NFR11.3）。状態を書く場所は `writeState` の 1 か所（BR1.1）。
 * 1. 表そのもの：5 つの phase の 25 通りの組が、表のとおりか（表の行は、`policy.ts` を写さず、4.1 から書いた）。
 * 2. 本物の道：保存が「つないだ（linked）」で、Auth が「つながっていない」と返す（BR1.4 の読み直しが anonymous を書こうとする）。表にない linked → anonymous。
 * 3. 書く場所が 1 か所：`accountService.ts` の `slot.mutate`・`slot.reset` は、`writeState` の中だけ。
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
];

const invalidLines = (h: AccountHarness) => h.lines.filter((l) => l.includes('invalid_transition'));

async function open(h: AccountHarness) {
  await h.account.checkOnOpen();
  await h.account.settled();
}

describe('U6 UT-45 状態の移り方（BR1.2）', () => {
  it('U6-UT-45: 5 つの phase の 25 通りの組が、4.1 の表のとおり（同じ phase は許す。表にない 7 通りは許さない）', () => {
    let allowed = 0;
    for (const from of PHASES) {
      for (const to of PHASES) {
        const expected = from === to || TABLE.some(([f, t]) => f === from && t === to);
        expect(`${from}>${to}:${isAllowedPhaseChange(from, to)}`).toBe(`${from}>${to}:${expected}`);
        if (isAllowedPhaseChange(from, to)) allowed++;
      }
    }
    expect(allowed).toBe(5 + TABLE.length); // 同じ 5 通り＋表の 13 通り（空の入力で通らないように、数も見る）
    expect(PHASES.length * PHASES.length - allowed).toBe(7);
  });

  it('U6-UT-45: 表にない移り方（linked → anonymous）は、状態を変えず、警告を 1 つ記録する。メモリも保存も、つないだまま', async () => {
    const h = createAccountHarness();
    await h.putSession();
    await h.putState({ phase: 'linked', userId: USER_A, linkedProvider: 'apple' });
    h.auth.linksResult = () => ({ reply: { type: 'ok' }, userId: USER_A, provider: undefined }); // Auth は「つながっていない」と返す
    await open(h);

    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_A, linkedProvider: 'apple' }); // 変わっていない
    expect(JSON.parse(h.storage.disk.file(ACCOUNT_KEY) as string)).toMatchObject({ phase: 'linked', userId: USER_A, linkedProvider: 'apple' });
    expect(invalidLines(h)).toEqual(['[account] invalid_transition phase=linked>anonymous']); // ちょうど 1 つ。項目は、移り方の名前だけ
    expect(h.views.every((v) => v.phase === 'linked')).toBe(true); // 知らせにも、anonymous は出ていない
  });

  it('U6-UT-45: 頼まれるたびに警告が 1 つ（2 回目の確かめで 2 つ）。表にある移り方は、警告なしで書ける', async () => {
    const h = createAccountHarness();
    await h.putSession();
    await h.putState({ phase: 'linked', userId: USER_A, linkedProvider: 'apple' });
    h.auth.linksResult = () => ({ reply: { type: 'ok' }, userId: USER_A, provider: undefined });
    await open(h);
    expect(invalidLines(h)).toHaveLength(1);
    await h.account.checkOnForeground();
    await h.account.settled();
    expect(invalidLines(h)).toHaveLength(2);
    expect(h.account.state().phase).toBe('linked');

    // 表にある移り方（not_started → anonymous。「はじめる」）は書けて、警告は出ない
    const ok = createAccountHarness();
    await open(ok);
    expect(await ok.account.start()).toMatchObject({ kind: 'start', status: 'succeeded' });
    expect(ok.account.state().phase).toBe('anonymous');
    expect(JSON.parse(ok.storage.disk.file(ACCOUNT_KEY) as string)).toMatchObject({ phase: 'anonymous' });
    expect(invalidLines(ok)).toEqual([]);
  });

  describe('消す手順の前に、表で見る（Step 31）：表にない移り方のとき、記録もログインも消えず、警告が 1 つ', () => {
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

    it('U6-UT-45: gone へ移る道（enterGone）：pending → gone は表にない。記録もログインも消さず、警告は pending>gone の 1 つ', async () => {
      const seed = await pendingWithRecord();
      const h = reopen(seed);
      await h.putSession(); // 保存の状態は pending なのに、セッションがある（作り直しが済んで、状態を書く前に閉じた形）
      h.auth.linkedProvider = 'apple'; // Auth は「つないだ」と返す：pending → linked も表にない（ここでは書かれない）
      let n = 0;
      h.gate.ensureFresh = async () => (++n === 1 ? fresh : { type: 'gone' }); // 1 回目：つながりを読む。2 回目：「アカウントがない」
      await open(h);

      expect(h.account.state().phase).toBe('pending'); // gone になっていない
      expect(diskRecords(h)).toHaveLength(1); // 記録は、捨てていない
      expect((await h.session.read()).status).toBe('session'); // ログインは、消していない
      expect(pendingLines(h)).toEqual(['pending>linked', 'pending>gone']); // 断られた移り方ごとに 1 つ。gone のほうは、消す手順の前に出た
    });

    it('U6-UT-45: 読み直し（reread）の後片付け：保存の状態が pending だと gone へ移れない。記録もログインも消さず、cleanupPending はそのまま', async () => {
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
      await second.account.reread();
      await second.account.settled();

      expect(second.account.state()).toMatchObject({ phase: 'pending', cleanupPending: true });
      expect(JSON.parse(droid.rows()[PENDING_KEY_V2])).toHaveLength(1); // 記録は、捨てていない
      expect((await second.session.read()).status).toBe('session'); // ログインは、消していない
      expect(pendingLines(second)).toEqual(['pending>gone']);
    });

    it('U6-UT-45: 「消せた」の印のあるメモの後片付け（finishDeleteCleanup）：gone → not_started は表にない。記録もログインも消さず、「この端末で消した」も知らせない', async () => {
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

      expect(h.account.state()).toMatchObject({ phase: 'gone', operationNote: { serverConfirmed: true } }); // 変わっていない
      expect(diskRecords(h)).toHaveLength(1);
      expect((await h.session.read()).status).toBe('session');
      expect(notified).toBe(0);
      expect(pendingLines(h)).toEqual(['gone>not_started']);
    });

    it('U6-UT-45: まとめは済んだとみる道（enterMerged）：gone → not_started は表にない。ログインを消さず、持ち主も空にしない', async () => {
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

      expect(h.account.state()).toMatchObject({ phase: 'gone', operationNote: { kind: 'merge' } });
      expect((await h.session.read()).status).toBe('session');
      expect(pendingLines(h)).toEqual(['gone>not_started']);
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
