/**
 * U6 保存の包み（LC7）。この版（計画の Step 7）は、U3 の共有の包み `src/settings/paddedStore.ts` に、U6 が足した・直した所のテスト。
 * （U3 のレビューの R-01・R-02。U6 の計画 Step 7・GR13-d (1)・R-15・R-16・`health`・`acknowledge`）。
 * Step 10 で、キーごとの列・`reset`・UT-01〜UT-05・UT-43・UT-44 を、この同じファイルに足す。
 */
import { createIosLikeStorage, countCalls, setOrder } from '../helpers/iosLikeStorage';
import type { IosLikeStorage } from '../helpers/iosLikeStorage';
import { PAD_MIN_LENGTH, READFAIL_MARK_KEY } from '../../src/settings/constants';
import type { KeyValueStorage } from '../../src/settings/keyValueStorage';
import { createLogPort } from '../../src/settings/logPort';
import { createPaddedStore } from '../../src/settings/paddedStore';

const MARK = READFAIL_MARK_KEY;
const LONG = 'k'.repeat(1500);

function makePadded(storage: KeyValueStorage) {
  const logs: string[] = [];
  const padded = createPaddedStore(storage, { log: createLogPort((line) => logs.push(line)) });
  return { padded, logs };
}

/** 長い（ファイルに置かれる）キーを置き、起こし直したあと、そのキーのファイルを読めなくする */
async function withUnreadable(...keys: string[]): Promise<IosLikeStorage> {
  const first = createIosLikeStorage();
  for (const key of keys) await first.setItem(key, LONG);
  const run = first.restart();
  for (const key of keys) run.faults.unreadableFiles.add(key);
  return run;
}

describe('U6 保存の包みの直し（U3 のレビュー R-01・R-02。Step 7）', () => {
  it('U6-P3-R01: 書き込みが印の書き込みを待っている間に、新しい印の書き込みが足されても、書き込みは、その印のあとに走る', async () => {
    const run = await withUnreadable('K', 'K2');
    const events: string[] = [];
    let releaseFirst!: () => void;
    const firstMarkGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let markWrites = 0;
    const wrapped: KeyValueStorage = {
      getItem: (key) => run.getItem(key),
      setItem: async (key, value) => {
        events.push(`start:${key}`);
        if (key === MARK && (markWrites += 1) === 1) await firstMarkGate;
        await run.setItem(key, value);
        events.push(`done:${key}`);
      },
      removeItem: (key) => run.removeItem(key),
    };
    const { padded } = makePadded(wrapped);

    expect((await padded.read('K')).status).toBe('failed'); // 1 つ目の印の書き込みが始まり、止まる
    const writing = padded.write('A', 'a'); // 1 つ目の印を待つ
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect((await padded.read('K2')).status).toBe('failed'); // 待っている間に、2 つ目の印の書き込みが足される
    releaseFirst();
    await writing;
    await padded.whenMarksSettled();

    expect(events).toEqual([`start:${MARK}`, `done:${MARK}`, `start:${MARK}`, `done:${MARK}`, 'start:A', 'done:A']);
  });

  it('U6-P3-R01: 対の確かめ：印の書き込みが足されなければ、書き込みは、すぐ走る', async () => {
    const storage = createIosLikeStorage();
    const { padded } = makePadded(storage);
    expect((await padded.write('A', 'a')).status).toBe('ok');
    expect(setOrder(storage)).toEqual(['A']);
  });

  it('U6-P3-R02: 印のキーが読めない起動で、別のキーの読みが失敗しても、前の起動の印を消さない（印のキーに書かない）', async () => {
    // 起動 1：記録のキーの読みが失敗して、印が保存される
    const first = await withUnreadable('nekoui.pending.v2');
    const run1 = makePadded(first);
    expect((await run1.padded.read('nekoui.pending.v2')).status).toBe('failed');
    await run1.padded.whenMarksSettled();
    expect(Object.keys(JSON.parse(first.disk.file(MARK) as string).keys)).toEqual(['nekoui.pending.v2']);

    // 起動 2：印のキーの読みが失敗する。別のキー K の読みも失敗する（K は起こし直してから読む。覚えを空にするため）
    const mid = first.restart();
    await mid.setItem('K', LONG);
    const run = mid.restart();
    const before = countCalls(run, 'setItem', MARK);
    run.faults.rejectGet.add(MARK);
    run.faults.unreadableFiles.add('K');
    const { padded, logs } = makePadded(run);
    expect((await padded.read('K')).status).toBe('failed');
    await padded.whenMarksSettled();
    expect(countCalls(run, 'setItem', MARK)).toBe(before); // 印のキーに書いていない
    expect(Object.keys(JSON.parse(run.disk.file(MARK) as string).keys)).toEqual(['nekoui.pending.v2']); // 前の印が残っている
    expect(logs.some((l) => l.includes('mark_write_failed'))).toBe(true);
    expect(padded.hasUnsavedMarks()).toBe(true);

    // 印のキーが読めるようになる：次の操作で、読んだ印とメモリの印を合わせて書く
    run.faults.rejectGet.delete(MARK);
    expect((await padded.read('other')).status).toBe('ok');
    await padded.whenMarksSettled();
    expect(Object.keys(JSON.parse(run.disk.file(MARK) as string).keys).sort()).toEqual(['K', 'nekoui.pending.v2']);
    expect(padded.hasUnsavedMarks()).toBe(false);
  });

  it('U6-P3-R02: 印のキーの読みが 1 回だけ失敗するなら、読み直しで読めて、ふつうに働く（印を書き直しても、前の印が消えない）', async () => {
    const first = await withUnreadable('nekoui.pending.v2');
    const run1 = makePadded(first);
    await run1.padded.read('nekoui.pending.v2');
    await run1.padded.whenMarksSettled();
    const mid = first.restart();
    await mid.setItem('K', LONG);
    const run = mid.restart();
    run.faults.unreadableFiles.add('K');
    let failures = 1;
    const flaky: KeyValueStorage = {
      getItem: async (key) => {
        if (key === MARK && failures-- > 0) throw new Error('flaky');
        return run.getItem(key);
      },
      setItem: (key, value) => run.setItem(key, value),
      removeItem: (key) => run.removeItem(key),
    };
    const { padded } = makePadded(flaky);
    expect((await padded.read('K')).status).toBe('failed');
    await padded.whenMarksSettled();
    expect(Object.keys(JSON.parse(run.disk.file(MARK) as string).keys).sort()).toEqual(['K', 'nekoui.pending.v2']);
  });

  it('U6-P3-R02: 印のキーの中身が壊れて読めないとき（前の印は失われている）は、その起動の null を信じず、新しい印で直す（R-16）', async () => {
    const storage = createIosLikeStorage();
    await storage.setItem(MARK, `{not json${' '.repeat(PAD_MIN_LENGTH)}`);
    const run = storage.restart();
    const { padded } = makePadded(run);
    const read = await padded.read('never.written');
    expect(read.status).toBe('failed'); // 印が分からないので、null を信じない
    await padded.whenMarksSettled();
    expect(JSON.parse(run.disk.file(MARK) as string)).toEqual({ keys: {} }); // 直した
  });
});

describe('U6 包みで 1,024 文字以下の値を書かない（U3 の 3 回目のレビューの Minor 1。U6・U7 の約束）', () => {
  it.each([1, 100, 1023, 1024, 1025, 1099])(
    'U6-P3-HO2-short: 包みで %i 文字の値を書くと、保存に届く長さは 1,100 文字以上で、表の中に入らない（ファイルに置かれる）',
    async (length) => {
      const storage = createIosLikeStorage();
      const { padded } = makePadded(storage);
      expect((await padded.write('K', 'x'.repeat(length))).status).toBe('ok');
      const sets = storage.calls.filter((c) => c.op === 'setItem' && c.key === 'K');
      expect(sets).toHaveLength(1);
      expect(sets[0].length).toBeGreaterThanOrEqual(PAD_MIN_LENGTH);
      expect(storage.disk.manifest().K).toBeNull(); // 「ファイルにある」。表の中の値ではない
    },
  );

  it('U6-P3-HO2-short: 穴の再現：包みの外で入った短い値のキー S（表の中）を、印のキーが読めない起動で、包みで読んで上書きすると、表が書かれ、印のキーが抜ける（だから、包みで読んでから上書きしない約束）', async () => {
    const run = await launchWithUnreadableMarkFile();
    const { padded } = makePadded(run);
    expect(await padded.read('S')).toEqual({ status: 'ok', value: 'short' });
    const before = run.manifestWrites();
    expect((await padded.write('S', 'overwritten')).status).toBe('ok'); // 案 (b) は、これを断らない（穴）
    expect(run.manifestWrites()).toBe(before + 1); // 表（メモリ）が、ディスクに書かれた
    expect(Object.keys(run.disk.manifest())).not.toContain(MARK); // 印のキーが、表から抜けた
    const next = makePadded(run.restart());
    expect(await next.padded.read('P')).toEqual({ status: 'ok', value: null }); // 前の印がなくなり、null を信じる
  });

  it('U6-P3-HO2-short: 対の確かめ：長い値のキー E の上書きなら、表は書かれず、印のキーが残る', async () => {
    const run = await launchWithUnreadableMarkFile();
    const { padded } = makePadded(run);
    expect((await padded.read('E')).status).toBe('ok');
    const before = run.manifestWrites();
    expect((await padded.write('E', 'overwritten')).status).toBe('ok');
    expect(run.manifestWrites()).toBe(before);
    expect(Object.keys(run.disk.manifest())).toContain(MARK);
  });
});

describe('U6 保存の包みの足し（GR13-d (1)・R-15・health・acknowledge）', () => {
  it('U6-GR13-d: ensureMarkKey は、印のキーがないとき、空の印を 1,100 文字にそろえて 1 回だけ作る。あとの印の書き込みは、表を書かない', async () => {
    const base = createIosLikeStorage();
    await base.setItem('K', LONG);
    const storage = base.restart();
    storage.faults.unreadableFiles.add('K');
    const { padded } = makePadded(storage);
    expect(await padded.ensureMarkKey()).toEqual({ status: 'ok', created: true });
    expect((storage.disk.file(MARK) as string).length).toBeGreaterThanOrEqual(PAD_MIN_LENGTH);
    expect(JSON.parse(storage.disk.file(MARK) as string)).toEqual({ keys: {} });
    expect(await padded.ensureMarkKey()).toEqual({ status: 'ok', created: false });
    expect(countCalls(storage, 'setItem', MARK)).toBe(1);

    // 長いキー K の読みが失敗して、印が書かれても、印の書き込みは表をディスクに書かない（`:639` の条件）
    const writesBefore = storage.manifestWrites();
    expect((await padded.read('K')).status).toBe('failed');
    await padded.whenMarksSettled();
    expect(countCalls(storage, 'setItem', MARK)).toBe(2);
    expect(storage.manifestWrites()).toBe(writesBefore);
    expect(storage.disk.manifest()).toHaveProperty('K'); // 表に K が残っている（抜けたまま書かれていない）
  });

  it('U6-GR13-d: 対の確かめ：空の印を先に作らないと、最初の印の書き込みが、K を抜いた表をディスクに書く（R-13）', async () => {
    const base = createIosLikeStorage();
    await base.setItem('K', LONG);
    const storage = base.restart();
    storage.faults.unreadableFiles.add('K');
    const { padded } = makePadded(storage);
    const writesBefore = storage.manifestWrites();
    expect((await padded.read('K')).status).toBe('failed');
    await padded.whenMarksSettled();
    expect(storage.manifestWrites()).toBe(writesBefore + 1);
    expect(storage.disk.manifest()).not.toHaveProperty('K'); // 抜けたままディスクに書かれた
  });

  it('U6-GR13-d: 対の確かめ：U3 の store が使うだけ（ensureMarkKey を呼ばない）なら、初めての端末で印のキーを書かない', async () => {
    const storage = createIosLikeStorage();
    const { padded } = makePadded(storage);
    expect((await padded.read('anything')).status).toBe('ok');
    expect(setOrder(storage)).toEqual([]);
  });

  it('U6-GR13-d: 印のキーが読めない起動では、ensureMarkKey は何もしない（前の印を消さない）', async () => {
    const storage = createIosLikeStorage();
    storage.faults.rejectGet.add(MARK);
    const { padded } = makePadded(storage);
    expect(await padded.ensureMarkKey()).toEqual({ status: 'ok', created: false });
    expect(setOrder(storage)).toEqual([]);
  });

  it('U6-R15: ほかのキーのまちがいと分かる読みは、保存した印を付けず、その起動の間だけメモリの印に入れる（読み直しの null を信じない）。まちがいにキーがないときは、保存した印も付ける', async () => {
    const storage = createIosLikeStorage();
    const foreign = Object.assign(new Error('table read failed'), { key: 'B' });
    let aFails = 1;
    const wrapped: KeyValueStorage = {
      getItem: (key) => {
        if (key === 'A' && aFails-- > 0) return Promise.reject(foreign);
        if (key === 'C') return Promise.reject(new Error('no key info'));
        return storage.getItem(key);
      },
      setItem: (key, value) => storage.setItem(key, value),
      removeItem: (key) => storage.removeItem(key),
    };
    const { padded } = makePadded(wrapped);
    const a = await padded.read('A');
    expect(a).toMatchObject({ status: 'failed', reason: 'storage_failed' });
    expect(padded.health()).toEqual([{ key: 'A', nulls: 0, since: 0, onDisk: false }]); // メモリの印だけ
    expect(countCalls(storage, 'setItem', MARK)).toBe(0); // 保存した印は付けない
    // U3 の loadSettings のように、すぐ読み直す：2 回目が null でも、信じない
    const again = await padded.read('A');
    expect(again).toMatchObject({ status: 'failed', reason: 'unreadable_this_launch' });

    const c = await padded.read('C');
    expect(c).toMatchObject({ status: 'failed', reason: 'storage_failed' });
    await padded.whenMarksSettled();
    expect(padded.health().map((h) => h.key).sort()).toEqual(['A', 'C']);
    expect(Object.keys(JSON.parse(storage.disk.file(MARK) as string).keys)).toEqual(['C']);
  });

  it('U6-HEALTH: health は、印の付いたキーと null の数を返し、保存した印に載ったら onDisk になる。hasUnsavedMarks は、載るまで true', async () => {
    const run = await withUnreadable('K');
    const { padded } = makePadded(run);
    expect(padded.health()).toEqual([]);
    expect(padded.hasUnsavedMarks()).toBe(false);
    await padded.read('K');
    expect(padded.hasUnsavedMarks()).toBe(true); // 書き込みが終わる前
    await padded.whenMarksSettled();
    expect(padded.health()).toEqual([{ key: 'K', nulls: 0, since: 0, onDisk: true }]);
    expect(padded.hasUnsavedMarks()).toBe(false);

    // 次の起動：null が続くと、nulls が 1 増える
    const next = makePadded(run.restart());
    expect((await next.padded.read('K')).status).toBe('failed');
    await next.padded.whenMarksSettled();
    expect(next.padded.health()).toEqual([{ key: 'K', nulls: 1, since: 0, onDisk: true }]);
  });

  it('U6-ACK: acknowledge は、印（メモリと保存）を外し、そのあとのキーの読み書きは、ふつうに戻る。印がなければ cleared は false', async () => {
    const run = await withUnreadable('K');
    const { padded } = makePadded(run);
    await padded.read('K');
    await padded.whenMarksSettled();
    expect((await padded.write('K', 'x')).status).toBe('rejected'); // 印のあるキーへの書き込みは断る
    expect(await padded.acknowledge('K')).toEqual({ status: 'ok', cleared: true });
    expect(JSON.parse(run.disk.file(MARK) as string)).toEqual({ keys: {} });
    expect(padded.health()).toEqual([]);
    expect((await padded.write('K', 'x')).status).toBe('ok');
    expect(await padded.acknowledge('K')).toEqual({ status: 'ok', cleared: false });
  });

  it('U6-ACK: 保存した印を外せないとき（印のキーを書けない）は、failed を返し、印が残る。印のキーが読めない起動も、外せたと言わない', async () => {
    const run = await withUnreadable('K');
    const { padded } = makePadded(run);
    await padded.read('K');
    await padded.whenMarksSettled();
    run.faults.rejectSet.add(MARK);
    expect(await padded.acknowledge('K')).toEqual({ status: 'failed', cause: 'mark_write_failed' });
    expect(padded.health().map((h) => h.key)).toEqual(['K']); // 印が残る
    expect((await padded.write('K', 'x')).status).toBe('rejected');

    const unreadableMarks = createIosLikeStorage();
    unreadableMarks.faults.rejectGet.add(MARK);
    const stuck = makePadded(unreadableMarks);
    expect(await stuck.padded.acknowledge('K')).toEqual({ status: 'failed', cause: 'marks_unreadable' });
  });
});

/** 前の起動の印 `{P}` があり、P のファイルは失われ、印のキーのファイルが読めない起動（iOS の写し。レビュー 2 回目の Major） */
async function launchWithUnreadableMarkFile(): Promise<IosLikeStorage> {
  const first = createIosLikeStorage();
  await first.setItem('E', LONG); // 読めるキー（ファイルにある）
  await first.setItem('S', 'short'); // 短い値のキー（iOS の表の中に入る。1,024 文字以下）
  await first.setItem('P', LONG);
  const prior = createPaddedStore(first, { log: createLogPort(() => undefined) });
  await prior.ensureMarkKey();
  const unreadableP = first.restart();
  unreadableP.faults.unreadableFiles.add('P');
  const run1 = createPaddedStore(unreadableP, { log: createLogPort(() => undefined) });
  expect((await run1.read('P')).status).toBe('failed'); // P に印が付く（保存される）
  await run1.whenMarksSettled();
  expect(Object.keys(JSON.parse(unreadableP.disk.file(MARK) as string).keys)).toEqual(['P']);
  unreadableP.loseFile('P'); // P のファイルが本当に失われた（表にはキーがある）
  const run = unreadableP.restart();
  run.faults.unreadableFiles.add(MARK); // この起動：印のキーのファイルが読めない
  return run;
}

describe('U6 印のキーのファイルが読めない起動（iOS の写し。U3 のレビュー 2 回目の R-02）', () => {
  it('U6-P3-R02-fake: 先に確かめる：偽物の iOS は、印のキーの 1 回目の読みはまちがい、2 回目以降は、まちがいなしの null を返す（表から抜ける）', async () => {
    const run = await launchWithUnreadableMarkFile();
    expect(run.memoryManifestHas(MARK)).toBe(true);
    await expect(run.getItem(MARK)).rejects.toThrow('file read failed');
    expect(run.memoryManifestHas(MARK)).toBe(false); // 表から抜けた
    await expect(run.getItem(MARK)).resolves.toBeNull(); // 2 回目：まちがいなしの null
    await expect(run.getItem(MARK)).resolves.toBeNull();
    expect(run.disk.file(MARK)).toBeDefined(); // ファイルはディスクにある
  });

  it('U6-P3-R02: 1 回目がまちがい・2 回目が null でも、「印がない」と読まない。前の印のあるキー P の null を信じない', async () => {
    const run = await launchWithUnreadableMarkFile();
    const { padded } = makePadded(run);
    const read = await padded.read('P');
    expect(read.status).toBe('failed');
    expect(countCalls(run, 'getItem', MARK)).toBe(2); // 1 回目まちがい・2 回目 null
  });

  it('U6-P3-R02: その起動で ensureMarkKey は、前の印を消さない（作らない）。印のキーに、何も書かない', async () => {
    const run = await launchWithUnreadableMarkFile();
    const { padded } = makePadded(run);
    expect(await padded.ensureMarkKey()).toEqual({ status: 'ok', created: false });
    expect(countCalls(run, 'setItem', MARK)).toBe(0);
    expect(Object.keys(JSON.parse(run.disk.file(MARK) as string).keys)).toEqual(['P']); // 前の印が残っている
    expect(padded.hasUnsavedMarks()).toBe(true);
  });

  it('U6-P3-R02: 別のキーの読みが失敗しても、印のキーに書かない（その分の印だけが残る形にならない）', async () => {
    const run = await launchWithUnreadableMarkFile();
    run.faults.unreadableFiles.add('E');
    const { padded } = makePadded(run);
    expect((await padded.read('E')).status).toBe('failed');
    await padded.whenMarksSettled();
    expect(countCalls(run, 'setItem', MARK)).toBe(0);
    expect(Object.keys(JSON.parse(run.disk.file(MARK) as string).keys)).toEqual(['P']);
  });

  it('U6-P3-R02: 案 (b)：印が保存できていない間は、取り除きと、新しいキーの最初の書き込み（表を変える頼み）を断る。読めたキーの上書きは通す', async () => {
    const run = await launchWithUnreadableMarkFile();
    const { padded } = makePadded(run);
    expect((await padded.read('E')).status).toBe('ok'); // E はファイルにある。読めた
    expect(await padded.remove('E')).toEqual({ status: 'rejected', reason: 'marks_unsaved' });
    expect(await padded.write('N', 'new')).toEqual({ status: 'rejected', reason: 'marks_unsaved' }); // 新しいキー
    expect((await padded.write('E', 'overwritten')).status).toBe('ok'); // 読めたキー：ファイルの上書き（表を書かない）
    expect(countCalls(run, 'removeItem', 'E')).toBe(0);
    expect(countCalls(run, 'setItem', 'N')).toBe(0);
    expect(run.manifestWrites()).toBe(0);
  });

  it('U6-P3-R02: 案 (b) の対の確かめ：印が保存できているふつうの起動では、取り除きも新しいキーの書き込みも通る', async () => {
    const storage = createIosLikeStorage();
    const { padded } = makePadded(storage);
    expect((await padded.write('N', 'new')).status).toBe('ok');
    expect((await padded.remove('N')).status).toBe('ok');
  });

  it('U6-P3-R02: 次の起動：その起動で何も表に書かなかったので、前の印が残り、P の null を信じない（守りが次の起動に残る）', async () => {
    const run = await launchWithUnreadableMarkFile();
    const { padded } = makePadded(run);
    await padded.read('P');
    await padded.read('E');
    await padded.remove('E'); // 断られる
    await padded.write('X', 'new'); // 断られる
    await padded.whenMarksSettled();
    const next = run.restart(); // 起こし直す：印のキーは、また読める
    const after = makePadded(next);
    const read = await after.padded.read('P');
    expect(read).toMatchObject({ status: 'failed', reason: 'suspect_lost' });
    expect(Object.keys(JSON.parse(next.disk.file(MARK) as string).keys)).toEqual(['P']);
  });

  it('U6-P3-R02: 印のキーが読めない間に外した印（値が読めた）は、あとで印のキーが読めても、戻らない', async () => {
    const first = createIosLikeStorage();
    await first.setItem('P', 'p-value');
    await first.setItem(MARK, `${JSON.stringify({ keys: { P: { since: 0, nulls: 1 }, Z: { since: 0, nulls: 0 } } })}${' '.repeat(PAD_MIN_LENGTH)}`);
    const run = first.restart();
    let markFailures = 3; // 印のキーの読みは、3 回まちがい（起動の 2 回と、次の操作の読み直し 1 回）。そのあと読める
    const flaky: KeyValueStorage = {
      getItem: async (key) => {
        if (key === MARK && markFailures-- > 0) throw new Error('flaky');
        return run.getItem(key);
      },
      setItem: (key, value) => run.setItem(key, value),
      removeItem: (key) => run.removeItem(key),
    };
    const { padded } = makePadded(flaky);
    // 1 回目の操作：印のキーが読めない起動になる。P の値が読めたので、P の印を外す（メモリの上だけ）
    expect(await padded.read('P')).toEqual({ status: 'ok', value: 'p-value' });
    // 2 回目の操作：印のキーの読み直しがまだ失敗する（P 以外のキーを読む。P を読むと、また印を外してしまうため）
    expect(await padded.read('other')).toMatchObject({ status: 'failed', reason: 'unreadable_this_launch' }); // 印が分からない間は、null を信じない
    // 3 回目の操作：読み直しで、印のキーが読める。合わせても、外した P は戻らない。Z は残る
    expect(await padded.read('other')).toEqual({ status: 'ok', value: null });
    await padded.whenMarksSettled();
    expect(padded.health().map((h) => h.key)).toEqual(['Z']);
    expect(Object.keys(JSON.parse(run.disk.file(MARK) as string).keys)).toEqual(['Z']);
    expect((await padded.write('P', 'new-p')).status).toBe('ok'); // P への書き込みが、断られない
  });
});
