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
