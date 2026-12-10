/**
 * U6 ソースを調べるテスト（G9。Step 27）：UT-26（ソースの決まり）・UT-35（保存にあるキー）。
 * UT-26：`src/account/` のファイルを、コメントを除いて読み、決まりに反する書き方がないことを確かめる。
 * **調べるファイルの一覧が空でないことも、同じテストで確かめる**（一覧が空だと、何を調べても通ってしまうため）。
 * UT-35：どの流れのあとも、端末の保存（AsyncStorage の写し）にあるキーが、決めたものだけ・暗号の鍵の置き場のキーが 1 つだけ・状態にアドレスがない。
 */
import * as fs from 'fs';
import * as path from 'path';
import {
  ACCOUNT_KEY,
  LEGACY_PENDING_KEY_V1,
  PENDING_KEY_V2,
  SESSION_CIPHER_KEY,
  SESSION_KEY,
  UPGRADE_KEY,
} from '../../src/account/policy';
import { READFAIL_MARK_KEY } from '../../src/settings/constants';
import { createLegacyUpgrade } from '../../src/account/legacyUpgrade';
import { createAccountLogPort } from '../../src/account/logPort';
import { DAY, NOW, USER_A, createAccountHarness, reopen } from '../helpers/account/accountHarness';
import type { AccountHarness } from '../helpers/account/accountHarness';
import { record } from '../helpers/account/recordHarness';

const SRC = path.join(__dirname, '../../src/account');

/** コメント（`/* … *\/` と、行頭・空白のあとの `//`）を除く。`https://` の `//` は、空白のあとでないので残る */
function stripComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');
}

const FILES = fs
  .readdirSync(SRC)
  .filter((name) => name.endsWith('.ts'))
  .sort()
  .map((name) => ({ name, code: stripComments(fs.readFileSync(path.join(SRC, name), 'utf8')) }));

const importsOf = (code: string): string[] => [...code.matchAll(/(?:from|require\()\s*['"]([^'"]+)['"]/g)].map((m) => m[1]);
const filesWith = (pattern: RegExp) => FILES.filter((f) => pattern.test(f.code)).map((f) => f.name);

describe('U6 UT-26 ソースの決まり（src/account/）', () => {
  it('U6-UT-26: 調べるファイルの一覧が空でない（主なファイルが入っている）', () => {
    expect(FILES.length).toBeGreaterThanOrEqual(20);
    const names = FILES.map((f) => f.name);
    for (const expected of ['accountService.ts', 'recordSync.ts', 'legacyUpgrade.ts', 'sessionStorage.ts', 'sessionGate.ts', 'replyMapper.ts', 'logPort.ts', 'index.ts']) {
      expect(names).toContain(expected);
    }
    expect(FILES.every((f) => f.code.trim().length > 0)).toBe(true);
  });

  it('U6-UT-26: `console.warn` の呼び出しは、出し口（logPort.ts）の 1 か所だけ。ほかの console は使わない', () => {
    const calls = FILES.flatMap((f) => [...f.code.matchAll(/\bconsole\.(\w+)\s*\(/g)].map((m) => `${f.name}:${m[1]}`));
    expect(calls).toEqual(['logPort.ts:warn']);
  });

  it('U6-UT-26: ログを外へ送る部品（不具合の知らせ・分析の部品）を、import していない', () => {
    const senders = /sentry|crashlytics|firebase|analytics|bugsnag|amplitude|posthog|datadog|mixpanel|logrocket|segment/i;
    const bad = FILES.flatMap((f) => importsOf(f.code).filter((spec) => senders.test(spec)).map((spec) => `${f.name}:${spec}`));
    expect(bad).toEqual([]);
  });

  it('U6-UT-26: 管理の鍵・環境変数・`.env` を読んでいない（接続先は、引数で受け取る）', () => {
    expect(filesWith(/process\.env|service_role|SERVICE_ROLE|sb_secret|EXPO_PUBLIC_|\.env\b|dotenv/)).toEqual([]);
  });

  it('U6-UT-26: `AsyncStorage` を直接 import していない（保存は、U3 の包みだけを通る）。ファイルを直接読む部品（expo-file-system）も使っていない（Q-B の A）', () => {
    const bad = FILES.flatMap((f) => importsOf(f.code).filter((spec) => /async-storage|expo-file-system/.test(spec)).map((spec) => `${f.name}:${spec}`));
    expect(bad).toEqual([]);
  });

  it('U6-UT-26: 保存の `getItem`・`setItem`・`removeItem` を、直接呼んでいない（読み書きは、包みの `read`・`write`・`remove` だけ。U3 のレビューの約束：短い値を、包みの外から書かない）', () => {
    // （`SessionStorage` 自身の `clear`・`read`・`write` は、U6 の部品の口で、対象外。鍵置き場の `getItemAsync` などは、別の名前）
    // 例外は、LegacyUpgrade が、渡されたキー一覧の窓口（`StorageKeysPort`）を呼ぶ 1 か所だけ（本物は U7 が渡す）
    expect(filesWith(/\.(getItem|setItem|removeItem|multiSet|multiGet|multiRemove|getAllKeys)\s*\(/)).toEqual(['legacyUpgrade.ts']);
    expect(FILES.find((f) => f.name === 'legacyUpgrade.ts')?.code.match(/\.(getItem|setItem|removeItem|multiSet|multiGet|multiRemove)\s*\(/)).toBeNull();
  });

  it('U6-UT-26: 時計・タイマー・乱数・通信を、直接使うのは、本物の窓口（adapters.ts）と、組み立ての `fetch` の既定（index.ts）だけ。`Math.random` はどこにもない', () => {
    const direct = /\bDate\.now\s*\(|\bnew Date\s*\(|\bsetTimeout\s*\(|\bsetInterval\s*\(|\bclearTimeout\s*\(|\bclearInterval\s*\(/;
    expect(filesWith(direct)).toEqual(['adapters.ts']);
    expect(filesWith(/(?<![.\w])fetch\s*\(/)).toEqual(['index.ts']);
    expect(filesWith(/Math\.random\s*\(/)).toEqual([]);
  });

  it('U6-UT-26: PendingRecord・NewRecord に、画像・コマ（映像）の項目がない（端末の保存・サーバーに映像を持たない。NFR1.1）', () => {
    const records = stripComments(fs.readFileSync(path.join(__dirname, '../../src/domain/records.ts'), 'utf8'));
    const typesCode = FILES.find((f) => f.name === 'types.ts')?.code ?? '';
    const block = (code: string, name: string) => code.match(new RegExp(`export type ${name}\\s*=\\s*[^;]*?;`, 's'))?.[0] ?? '';
    const newRecord = block(records, 'NewRecord');
    const pendingRecord = block(typesCode, 'PendingRecord');
    expect(newRecord.length).toBeGreaterThan(20); // 型の中身を、ちゃんと取り出せている
    expect(pendingRecord.length).toBeGreaterThan(20);
    const forbidden = /image|frame|photo|video|bitmap|thumbnail|blob|camera(?!Used)|capture|snapshot|pixel|buffer/i;
    expect(newRecord).not.toMatch(forbidden);
    expect(pendingRecord).not.toMatch(forbidden);
  });

  it('U6-UT-26: 純粋な部品（返事の読み替え・メモの決め・文字の変換・定数）は、ほかの部品・保存・通信・時計を呼ばない（import は、型と定数だけ。async も使わない）', () => {
    const pure: Record<string, string[]> = {
      'replyMapper.ts': ['./types'],
      'unverifiedNote.ts': ['./policy', './types'],
      'utf8.ts': [],
      'policy.ts': ['../settings/constants', './types'], // './types' は型だけ（phase の名前。BR1.2 の移り方の表）
    };
    for (const [name, allowed] of Object.entries(pure)) {
      const file = FILES.find((f) => f.name === name);
      expect(file).toBeDefined();
      expect(importsOf(file?.code ?? '').sort()).toEqual([...allowed].sort());
      // 副作用のある呼び出し（保存・通信・時計・タイマー・ログ・乱数）がない
      expect(file?.code).not.toMatch(/\basync\b|\bawait\b|\bfetch\s*\(|\bDate\s*[.(]|\bsetTimeout|\bsetInterval|\bpadded\b|\bAsyncStorage\b|\bconsole\.|\brandom\w*\s*\(/);
    }
  });

  it('U6-UT-26: 部品の輪を作らない：RecordSync は、AccountService・SessionGate・クライアントを import しない（組み立てが、関数 2 つを渡す）。LegacyUpgrade は、AccountService の型だけ', () => {
    const recordSync = importsOf(FILES.find((f) => f.name === 'recordSync.ts')?.code ?? '');
    for (const forbidden of ['./accountService', './sessionGate', './clients', './legacyUpgrade', './index']) expect(recordSync).not.toContain(forbidden);
    const legacy = importsOf(FILES.find((f) => f.name === 'legacyUpgrade.ts')?.code ?? '');
    expect(legacy).not.toContain('./accountService');
  });
});

describe('U6 UT-35 どの流れのあとも、保存にあるキーが決めたものだけ', () => {
  /** 決めたキー（NFR3.8）。暗号の鍵は、AsyncStorage ではなく、鍵置き場（SecureStore）に置く */
  const ALLOWED = new Set([ACCOUNT_KEY, PENDING_KEY_V2, UPGRADE_KEY, SESSION_KEY, READFAIL_MARK_KEY]);
  const LEGACY_PLANTED = new Set([LEGACY_PENDING_KEY_V1, 'nekoui.settings.v1', 'sb-oldprojectref-auth-token']);
  const EMAIL = 'relay@example.com';

  const ok = (data: unknown = {}) => ({ type: 'json' as const, status: 200, body: { ok: true, data } });
  const keysOf = (h: AccountHarness) => Object.keys(h.storage.disk.manifest());
  const expectOnlyDecided = (h: AccountHarness, planted: ReadonlySet<string> = new Set()) => {
    const unexpected = keysOf(h).filter((k) => !ALLOWED.has(k) && !planted.has(k));
    expect(unexpected).toEqual([]);
    const secureKeys = [...h.keyStore.values.keys()];
    expect(secureKeys.every((k) => k === SESSION_CIPHER_KEY)).toBe(true); // 鍵置き場には、暗号の鍵だけ
  };
  const stateOnDisk = (h: AccountHarness) => (h.storage.disk.file(ACCOUNT_KEY) ? (h.storage.disk.file(ACCOUNT_KEY) as string) : '');

  async function open(h: AccountHarness) {
    await h.records.init();
    await h.account.checkOnOpen();
    await h.account.settled();
  }
  const NO_REPLY = { type: 'no_reply' as const };
  async function keep(h: AccountHarness, ...ids: string[]) {
    h.table.onInsert = () => NO_REPLY;
    for (const id of ids) await h.records.saveRecord(record(id));
    h.table.onInsert = () => ({ type: 'result', status: 201 });
  }

  it('U6-UT-35: はじめる・記録を保存・つなぐ（Google）・消す：どの時点でも、キーは決めたものだけ。つないだあとも、状態にアドレスが入らない（`linkedEmail` がない）', async () => {
    const h = createAccountHarness({ time: NOW });
    h.auth.linkedEmail = EMAIL;
    await h.padded.ensureMarkKey();
    await open(h);
    expectOnlyDecided(h);
    await h.account.start();
    await h.account.settled();
    await keep(h, 'r1');
    expectOnlyDecided(h);
    h.auth.linkedProvider = 'google';
    expect((await h.account.link('google')).status).toBe('succeeded');
    expect(h.account.state().linkedEmail).toBe(EMAIL); // 画面に出す分は、メモリの状態だけが持つ
    expectOnlyDecided(h);
    expect(stateOnDisk(h)).not.toContain('linkedEmail');
    expect(stateOnDisk(h)).not.toContain(EMAIL);
    expect(JSON.stringify(h.storage.disk.manifest())).not.toContain(EMAIL);
    h.account.onDeviceDeleted(() => undefined);
    expect((await h.account.deleteAccount()).status).toBe('succeeded');
    expectOnlyDecided(h);
  });

  it('U6-UT-35: S0 で戻す・まとめる・確かめられないメモ・承認のある回復：どの時点でも、キーは決めたものだけ。アドレスは状態に入らない', async () => {
    const welcome = createAccountHarness({ time: NOW });
    welcome.auth.linkedProvider = 'apple';
    welcome.auth.linkedEmail = EMAIL;
    await welcome.putState({ phase: 'not_started' });
    await open(welcome);
    welcome.ops.reply = (op) => (op === 'check_linked' ? ok({ linked: true }) : ok());
    await welcome.account.restoreFromWelcome('apple');
    await welcome.account.settled();
    expect(welcome.account.state()).toMatchObject({ phase: 'linked', linkedEmail: EMAIL });
    expectOnlyDecided(welcome);
    expect(stateOnDisk(welcome)).not.toContain('linkedEmail');
    expect(stateOnDisk(welcome)).not.toContain(EMAIL);

    const merge = createAccountHarness({ time: NOW });
    merge.auth.linkedProvider = 'google';
    merge.auth.linkedEmail = EMAIL;
    await merge.putSession();
    await merge.putState({ phase: 'anonymous', userId: USER_A, lastServerContactAt: NOW });
    await open(merge);
    await keep(merge, 'r1', 'r2');
    await merge.account.restoreIntoLinked('google');
    await merge.account.settled();
    expectOnlyDecided(merge);
    expect(stateOnDisk(merge)).not.toContain(EMAIL);

    // 確かめられないメモ・読めない形・承認のある回復
    const seed = createAccountHarness({ time: NOW });
    await seed.putSession();
    await seed.putState({ phase: 'anonymous', userId: USER_A, lastServerContactAt: NOW });
    await open(seed);
    await keep(seed, 'd1');
    await seed.putState({
      phase: 'anonymous',
      userId: USER_A,
      lastServerContactAt: NOW,
      operationNote: { kind: 'delete', state: 'running', startedAt: NOW - DAY, fromUserId: USER_A, launchId: 'older-launch' },
    });
    seed.keyStore.values.clear();
    const held = reopen(seed, (s) => s.faults.unreadableFiles.add(SESSION_KEY));
    await held.padded.ensureMarkKey();
    await open(held);
    expectOnlyDecided(held);
    held.storage.faults.unreadableFiles.clear();
    await held.account.acknowledgeLoss('session');
    await held.account.settled();
    expectOnlyDecided(held);
  });

  it('U5-NFR4.1: ログアウト・切り替え・入り直し：どの時点でも、キーは決めたものだけ（新しい保存のキーを足さない）。状態にアドレス・しるしが入らない', async () => {
    const h = createAccountHarness({ time: NOW });
    h.auth.linkedProvider = 'google';
    h.auth.linkedEmail = EMAIL;
    await h.padded.ensureMarkKey();
    await h.putSession({ userId: USER_A });
    await h.putState({ phase: 'linked', userId: USER_A, linkedProvider: 'google', lastServerContactAt: NOW });
    h.ops.reply = (op) => (op === 'check_linked' ? ok({ linked: true }) : ok());
    await open(h);
    await keep(h, 'r1');
    expectOnlyDecided(h);
    // 切り替え（B へ）→ ログアウト → 同じアカウント（B）で入り直す
    expect((await h.account.switchAccount('google')).status).toBe('succeeded');
    await h.account.settled();
    expectOnlyDecided(h);
    expect((await h.account.logout()).status).toBe('succeeded');
    await h.account.settled();
    expectOnlyDecided(h);
    expect(stateOnDisk(h)).toContain('logged_out');
    expect((await h.account.restoreFromWelcome('google')).status).toBe('succeeded');
    await h.account.settled();
    expectOnlyDecided(h);
    expect(stateOnDisk(h)).not.toContain(EMAIL);
    expect(JSON.stringify(h.storage.disk.manifest())).not.toContain(EMAIL);
  });

  it('U6-UT-35: 引き継ぎ：v0.2 のキー（置いたもの）は消え、残るのは、決めたキーと、今のプロジェクトのログインのキー・U3 の新しい設定のキーだけ', async () => {
    const h = createAccountHarness({ time: NOW });
    await h.padded.ensureMarkKey();
    await h.storage.setItem('sb-oldprojectref-auth-token', 'x'.repeat(1500));
    await h.storage.setItem(LEGACY_PENDING_KEY_V1, 'y'.repeat(1500));
    await h.storage.setItem('nekoui.settings.v1', 'z'.repeat(1500));
    const upgrade = createLegacyUpgrade({
      padded: h.padded,
      settings: { upgradeFromV2: async () => ({ result: 'converted', legacyRemoved: true }) }, // 読み替えて、v1 を取り除いた（U3 の動き）
      records: h.records,
      account: h.account,
      keys: { getAllKeys: async () => keysOf(h) },
      currentAuthKey: 'sb-currentref-auth-token',
      clock: h.clock,
      log: createAccountLogPort(() => undefined),
    });
    await h.storage.removeItem('nekoui.settings.v1'); // U3 の取り除き（偽物の中で、v1 を消した形）
    expect((await upgrade.run()).completed).toBe(true);
    await h.account.checkOnOpen();
    const planted = new Set<string>();
    expect(keysOf(h).filter((k) => LEGACY_PLANTED.has(k))).toEqual([]);
    expectOnlyDecided(h, planted);
  });

  it('U6-UT-35: 読めない形・止まったプロジェクト・失敗の流れのあとも、新しいキーが増えない', async () => {
    const seed = createAccountHarness({ time: NOW });
    await seed.putSession();
    await seed.putState({ phase: 'anonymous', userId: USER_A, lastServerContactAt: NOW });
    await seed.padded.ensureMarkKey();
    await open(seed);
    await keep(seed, 'r1');
    const h = reopen(seed, (s) => {
      s.faults.unreadableFiles.add(ACCOUNT_KEY);
      s.faults.unreadableFiles.add(PENDING_KEY_V2);
    });
    h.keyStore.failGet();
    h.ops.reply = () => NO_REPLY;
    await open(h);
    await h.account.checkOnForeground();
    await h.account.deleteAccount();
    await h.account.link('google');
    await h.records.retry();
    expectOnlyDecided(h);
    h.keyStore.heal();
    h.storage.faults.unreadableFiles.clear();
    await h.account.acknowledgeLoss('state');
    await h.account.acknowledgeLoss('records');
    await h.account.settled();
    expectOnlyDecided(h);
  });
});
