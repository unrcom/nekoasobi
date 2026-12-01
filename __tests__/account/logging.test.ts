/**
 * U6 ログの出し口（`src/account/logPort.ts`。LC8・SD14）：UT-24・UT-25 の、保存・ログの分。
 * 残り（すべての流れ・試しの値を入れた偽物）は、Step 27 で、この同じファイルに足す。
 */
import { createIosLikeStorage } from '../helpers/iosLikeStorage';
import { createLogPort as createSettingsLogPort } from '../../src/settings/logPort';
import { createPaddedStore } from '../../src/settings/paddedStore';
import { createAccountLogPort } from '../../src/account/logPort';
import type { AccountLogPort } from '../../src/account/logPort';
import { createKeyedSlot } from '../../src/account/keyedStore';
import { RETRY_INTERVAL_MS } from '../../src/account/policy';
import type { KeyValueStorage } from '../../src/settings/keyValueStorage';
import { createLegacyUpgrade } from '../../src/account/legacyUpgrade';
import { ACCOUNT_KEY, PENDING_KEY_V2 } from '../../src/account/policy';
import { DAY, NOW, SECRET_AUTH_CODE, SECRET_ID_TOKEN, USER_A, createAccountHarness, reopen } from '../helpers/account/accountHarness';
import type { AccountHarness } from '../helpers/account/accountHarness';
import { record } from '../helpers/account/recordHarness';

const TEN_MINUTES = 10 * 60 * 1000;
const SECRET = 'SECRET-sign-token-nonce-user@example.com-7f3a';

function lines() {
  const out: string[] = [];
  return { out, sink: (line: string) => out.push(line) };
}

describe('U6 UT-24 出し口が投げても、結果が変わらない', () => {
  it('U6-UT-24: 出し口が投げる偽物でも、保存の書き込み・読み・reset の結果は、投げないときと同じ（書けた保存が failed に見えない）', async () => {
    const run = async (sink: (line: string) => void) => {
      const storage = createIosLikeStorage();
      const log = createAccountLogPort(sink);
      const padded = createPaddedStore(storage, { log });
      const slot = createKeyedSlot<{ items: string[] }>({
        key: 'nekoui.pending.v2',
        padded,
        initial: { items: [] },
        decode: (raw) => (Array.isArray((raw as { items?: unknown })?.items) ? (raw as { items: string[] }) : undefined),
        onEvent: (event, fields) => log.emit(event === 'read_failed' ? 'records_read_failed' : 'records_write_failed', fields),
      });
      const set = await slot.set({ items: ['a'] });
      storage.faults.rejectSet.add('nekoui.pending.v2');
      const failed = await slot.set({ items: ['a', 'b'] });
      storage.faults.rejectSet.delete('nekoui.pending.v2');
      const reset = await slot.reset({ items: [] });
      const load = await slot.load();
      return { set, failed, reset, load };
    };
    const normal = await run(() => undefined);
    const throwing = await run(() => {
      throw new Error(`sink failed ${SECRET}`);
    });
    expect(throwing).toEqual(normal);
    expect(normal.set.status).toBe('ok');
    expect(normal.failed.status).toBe('failed');
  });
});

describe('U6 UT-25 ログの形', () => {
  it('U6-UT-25: 許可の一覧にない名前（しるし・nonce・アドレス・アカウントの ID・返事の本文）は、値があっても、出ない', () => {
    const { out, sink } = lines();
    const log: AccountLogPort = createAccountLogPort(sink);
    log.emit('operation_failed', {
      kind: 'link',
      reason: 'network',
      // 型では入らない名前を、型を外して無理に渡しても、実行時に捨てる
      ...({ idToken: SECRET, nonce: SECRET, email: SECRET, userId: SECRET, body: SECRET } as Record<string, string>),
    });
    expect(out).toEqual(['[account] operation_failed kind=link reason=network']);
    expect(out.join('\n')).not.toContain(SECRET);
  });

  it('U6-UT-25: 型の確かめ：許可の一覧にない名前は、型の誤りになる', () => {
    const log = createAccountLogPort(() => undefined);
    // @ts-expect-error idToken は許可の一覧にない
    log.emit('operation_failed', { idToken: 'x' });
    // @ts-expect-error email は許可の一覧にない
    log.emit('operation_failed', { email: 'x' });
    expect(true).toBe(true);
  });

  it('U6-UT-25: 値は 40 文字で切る。値が文字・数・真偽でないもの（オブジェクト）は出ない', () => {
    const { out, sink } = lines();
    const log = createAccountLogPort(sink);
    log.emit('send_failed', { cause: 'x'.repeat(100) });
    log.emit('send_failed', ...([{ cause: { nested: SECRET } }] as unknown as [never]));
    expect(out[0]).toBe(`[account] send_failed cause=${'x'.repeat(40)}…`);
    expect(out[1]).toBe('[account] send_failed');
    expect(out.join('\n')).not.toContain(SECRET);
  });

  it('U6-UT-25: 警告の場面ごとに、ちょうど 1 つ（emit は呼ぶたびに 1 つ。emitOnce は同じ key で 1 つ）', () => {
    const { out, sink } = lines();
    const log = createAccountLogPort(sink);
    log.emit('state_corrupt');
    log.emitOnce('records_corrupt', 'k');
    log.emitOnce('records_corrupt', 'k');
    log.emitOnce('records_corrupt', 'other');
    expect(out).toEqual(['[account] state_corrupt', '[account] records_corrupt', '[account] records_corrupt']);
  });

  it('U6-UT-25: 失敗が続く間は 1 つ（同じ種類）。種類が変わると 1 つ。成功して覚えを消すと、またもう 1 つ', () => {
    const { out, sink } = lines();
    const log = createAccountLogPort(sink);
    for (let i = 0; i < 5; i += 1) log.emitWhileFailing('session_unavailable', 'unavailable');
    expect(out).toHaveLength(1);
    log.emitWhileFailing('session_unavailable', 'other_kind');
    expect(out).toHaveLength(2);
    log.clearFailing('session_unavailable');
    log.emitWhileFailing('session_unavailable', 'other_kind');
    expect(out).toHaveLength(3);
  });

  it('U6-UT-25: 時刻の偽物で、10 分の送り直しのあいだに、ログが 1 つ。10 分を過ぎると、また 1 つ（送れたあとにまた失敗すれば、clearFailing のあと、もう 1 つ）', () => {
    const { out, sink } = lines();
    let clock = 0;
    const log = createAccountLogPort(sink, () => clock);
    // 30 秒ごとの送り直しの失敗を、10 分のあいだ続ける（20 回）
    for (clock = 0; clock < TEN_MINUTES; clock += RETRY_INTERVAL_MS) log.emitThrottled('send_failed', 'retry', TEN_MINUTES, { cause: 'network' });
    expect(out).toHaveLength(1);
    clock = TEN_MINUTES;
    log.emitThrottled('send_failed', 'retry', TEN_MINUTES, { cause: 'network' });
    expect(out).toHaveLength(2);
  });

  it('U6-UT-25: 保存の包み（U3 の共有）に渡しても、読めなかった印のログは、[account] の 1 つの出し口から、決まった名前だけで出る', async () => {
    const { out, sink } = lines();
    const log = createAccountLogPort(sink);
    const first = createIosLikeStorage();
    await first.setItem('K', 'k'.repeat(1500));
    const run = first.restart();
    run.faults.unreadableFiles.add('K');
    run.faults.rejectSet.add('nekoui.readfail.v1');
    const padded = createPaddedStore(run, { log });
    await padded.read('K');
    await padded.whenMarksSettled();
    expect(out.some((l) => l.startsWith('[account] mark_write_failed'))).toBe(true);
    expect(out.every((l) => l.startsWith('[account] '))).toBe(true);
    expect(out.join('\n')).not.toContain('k'.repeat(50)); // 保存の中身が出ない
  });

  it('U6-UT-25: U3 の LogPort の形に合う（共有の包みに、そのまま渡せる）', () => {
    const asSettings: ReturnType<typeof createSettingsLogPort> = createAccountLogPort(() => undefined);
    const storage: KeyValueStorage = createIosLikeStorage();
    expect(createPaddedStore(storage, { log: asSettings })).toBeDefined();
  });
});

/**
 * UT-24・UT-25 の、すべての流れの分（Step 27）：試しの値（しるし・印・nonce・アドレス・アカウントの ID・返事の本文）を入れた偽物で、
 * つなぐ・戻す・まとめる・消す・確かめられないメモ・読めない形・承認のある回復・引き継ぎを走らせ、ログの全部の行に、試しの値が一度も出ない。
 */
describe('U6 UT-24・UT-25 すべての流れで、ログに秘密が出ない（NFR11.1・NFR11.2）', () => {
  const REPLY_SECRET = 'REPLY-BODY-SECRET-5d1e';
  const EMAIL = 'relay@example.com';
  const ok = (data: unknown = {}) => ({ type: 'json' as const, status: 200, body: { ok: true, data } });
  const bad = (kind: string, status = 200) => ({ type: 'json' as const, status, body: { ok: false, error: { kind, message: REPLY_SECRET } } });
  const NO_REPLY = { type: 'no_reply' as const };

  async function open(h: AccountHarness) {
    await h.records.init();
    await h.account.checkOnOpen();
    await h.account.settled();
  }
  async function keep(h: AccountHarness, ...ids: string[]) {
    h.table.onInsert = () => NO_REPLY;
    for (const id of ids) await h.records.saveRecord(record(id));
    h.table.onInsert = () => ({ type: 'result', status: 201 });
  }
  const anonymous = async () => {
    const h = createAccountHarness({ time: NOW });
    h.auth.linkedEmail = EMAIL;
    await h.putSession();
    await h.putState({ phase: 'anonymous', userId: USER_A, lastServerContactAt: NOW });
    await open(h);
    return h;
  };

  /** 流れごとに、ログの全部の行を集める */
  async function collectLines(): Promise<string[]> {
    const all: string[] = [];
    const take = (h: AccountHarness) => all.push(...h.lines);

    // 1 つなぐ（Apple・Google）：できた・まちがい・知らない返事
    const link = await anonymous();
    link.ops.reply = (op) => (op === 'register_apple_credential' ? bad('already_linked') : ok());
    await link.account.link('apple');
    link.auth.linkedProvider = 'google';
    await link.account.link('google');
    link.ops.reply = () => ({ type: 'json', status: 200, body: { unexpected: REPLY_SECRET } });
    await link.account.checkOnForeground();
    take(link);

    // 2 S0 で戻す：できた・not_linked・サーバーのまちがい
    for (const reply of [ok({ linked: true }), ok({ linked: false }), bad('server_error', 500), NO_REPLY] as const) {
      const h = createAccountHarness({ time: NOW });
      h.auth.linkedProvider = 'apple';
      h.auth.linkedEmail = EMAIL;
      await h.putState({ phase: 'not_started' });
      await open(h);
      h.ops.reply = (op) => (op === 'check_linked' ? (reply as never) : ok());
      await h.account.restoreFromWelcome('apple');
      await h.account.settled();
      take(h);
    }

    // 3 まとめる：できた・incomplete・サーバーのまちがい・サインインできない
    for (const mode of ['ok', 'incomplete', 'server_error', 'signin_fails'] as const) {
      const h = await anonymous();
      await keep(h, 'r1');
      h.auth.linkedProvider = 'apple';
      h.ops.reply = (op) => (op !== 'merge_into_linked' ? ok() : mode === 'incomplete' ? bad('incomplete') : mode === 'server_error' ? bad('server_error', 500) : ok());
      if (mode === 'signin_fails') h.auth.idTokenSignInResult = () => ({ reply: { type: 'error', status: 500, code: 'unexpected_failure' } });
      await h.account.restoreIntoLinked('apple');
      await h.account.settled();
      take(h);
    }

    // 4 消す：できた・apple_reauth_required・サーバーのまちがい・返事なし
    for (const mode of ['ok', 'reauth', 'server_error', 'no_reply'] as const) {
      const h = await anonymous();
      h.account.onDeviceDeleted(() => undefined);
      h.ops.reply = (op) => (op !== 'delete_account' ? ok() : mode === 'reauth' ? bad('apple_reauth_required') : mode === 'server_error' ? bad('server_error', 500) : mode === 'no_reply' ? NO_REPLY : ok());
      await h.account.deleteAccount();
      if (mode === 'reauth') await h.account.deleteAccount(true);
      await h.account.settled();
      take(h);
    }

    // 5 確かめられないメモ：消す途中で閉じ、ログインが解けなくなった形から、はじめる・account_gone
    {
      const seed = await anonymous();
      await keep(seed, 'r1', 'r2');
      await seed.putState({
        phase: 'anonymous',
        userId: USER_A,
        lastServerContactAt: NOW,
        operationNote: { kind: 'delete', state: 'running', startedAt: NOW - DAY, fromUserId: USER_A, launchId: 'older-launch' },
      });
      seed.keyStore.values.clear();
      const h = reopen(seed);
      await open(h);
      h.ops.reply = (op) => (op === 'report_activity' ? bad('account_gone') : ok());
      await h.account.checkOnForeground();
      await h.account.settled();
      take(h);
    }

    // 6 読めない形：ログインの値の置き場・状態・記録のキー。承認のある回復
    {
      const seed = await anonymous();
      await keep(seed, 'r1');
      const h = reopen(seed, (s) => {
        s.faults.unreadableFiles.add(ACCOUNT_KEY);
        s.faults.unreadableFiles.add(PENDING_KEY_V2);
      });
      h.keyStore.failGet();
      await open(h);
      await h.account.checkOnForeground();
      h.keyStore.heal();
      h.storage.faults.unreadableFiles.clear();
      await h.account.acknowledgeLoss('state');
      await h.account.acknowledgeLoss('records');
      await h.account.settled();
      take(h);
    }

    // 7 引き継ぎ：前のプロジェクトのログイン・v0.2 の記録
    {
      const h = createAccountHarness({ time: NOW });
      const lines: string[] = [];
      await h.storage.setItem('sb-oldprojectref-auth-token', 'x'.repeat(1500));
      await h.storage.setItem('nekoui.pending.v1', 'y'.repeat(1500));
      h.storage.faults.rejectRemove.add('sb-oldprojectref-auth-token');
      const upgrade = createLegacyUpgrade({
        padded: h.padded,
        settings: { upgradeFromV2: async () => ({ result: 'failed', legacyRemoved: false }) },
        records: h.records,
        account: h.account,
        keys: { getAllKeys: async () => Object.keys(h.storage.disk.manifest()) },
        clock: h.clock,
        log: createAccountLogPort((l) => lines.push(l), () => h.clock.t),
      });
      await upgrade.run();
      all.push(...lines);
    }
    return all;
  }

  it('U6-UT-24: すべての流れのログの全部の行に、しるし・印・nonce・アドレス・アカウントの ID・返事の本文・保存のセッションの文字が、一度も出ない。ログは、ちゃんと出ている', async () => {
    const lines = await collectLines();
    // 空振りでない：行が出ていて、出来事の種類も複数ある
    expect(lines.length).toBeGreaterThanOrEqual(5);
    expect(new Set(lines.map((l) => l.split(' ')[1])).size).toBeGreaterThanOrEqual(3);
    const text = lines.join('\n');
    for (const secret of [SECRET_ID_TOKEN, SECRET_AUTH_CODE, REPLY_SECRET, EMAIL, 'ACCESS-', 'REFRESH-', 'Bearer', 'older-launch']) {
      expect(text).not.toContain(secret);
    }
    expect(text).not.toMatch(/NONCE-\d/);
    expect(text).not.toMatch(/user-(a|b|new|anon)|held-user/); // アカウントの ID
  });

  it('U6-UT-25: すべての行が `[account] ` で始まり、決まった名前の出来事だけ。1 行に複数の行を詰めない', async () => {
    const lines = await collectLines();
    expect(lines.length).toBeGreaterThanOrEqual(5);
    for (const line of lines) {
      expect(line).toMatch(/^\[account\] [a-z_]+( [a-z]+=[^\s]{0,40})*$/);
      expect(line).not.toContain('\n');
    }
  });
});
