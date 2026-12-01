/**
 * U6 保存のキーごとの列（`src/account/keyedStore.ts`。LC7 の U6 の分）：UT-01〜UT-05・UT-43a〜UT-43d・UT-44a〜UT-44e（保存の包みの分）。
 * 偽物は、U3 の `iosLikeStorage.ts`（iOS の写し）と、Android を写した偽物（下）。時計・乱数・通信は使わない。
 * 記録・状態の持ち主の頼み（`discardOwner` など）の UT-04 の分は、`recordSync.test.ts`（Step 17）に足す。
 */
import { createIosLikeStorage, countCalls, setOrder } from '../helpers/iosLikeStorage';
import type { IosLikeStorage } from '../helpers/iosLikeStorage';
import { androidLikeStorage } from '../helpers/account/androidLikeStorage';
import { PAD_MIN_LENGTH, READFAIL_MARK_KEY } from '../../src/settings/constants';
import type { KeyValueStorage } from '../../src/settings/keyValueStorage';
import { createLogPort } from '../../src/settings/logPort';
import { createPaddedStore } from '../../src/settings/paddedStore';
import { createKeyedSlot } from '../../src/account/keyedStore';
import type { KeyedSlot } from '../../src/account/keyedStore';

const MARK = READFAIL_MARK_KEY;
const KEY = 'nekoui.pending.v2';

type Items = { items: string[] };
const EMPTY: Items = { items: [] };
const decode = (raw: unknown): Items | undefined => {
  const v = raw as Items | null;
  return v && Array.isArray(v.items) ? v : undefined;
};

function make(storage: KeyValueStorage, key = KEY) {
  const events: string[] = [];
  const padded = createPaddedStore(storage, { log: createLogPort(() => undefined) });
  const slot = createKeyedSlot<Items>({ key, padded, initial: EMPTY, decode, onEvent: (e, f) => events.push(`${e}:${f.reason ?? ''}`) });
  return { slot, padded, events };
}

const items = (n: number): Items => ({ items: Array.from({ length: n }, (_, i) => `record-${i}-${'x'.repeat(40)}`) });
const withItem = (text: string) => (current: Items) => ({ next: { items: [...current.items, text] } });

/** 長い（ファイルの）値を置き、起こし直す。そのキーのファイルを読めなくする（iOS の写し） */
async function launchWith(key: string, value: unknown, unreadable = false): Promise<IosLikeStorage> {
  const first = createIosLikeStorage();
  await first.setItem(key, JSON.stringify(value).padEnd(PAD_MIN_LENGTH, ' '));
  const run = first.restart();
  if (unreadable) run.faults.unreadableFiles.add(key);
  return run;
}

describe('U6 UT-01 保存の文字は、いつも 1,024 文字より長い（そろえる）', () => {
  it.each([[0], [10], [900], [1023], [1024], [1025], [1099], [1100], [3000]])(
    'U6-UT-01: 元の文字が %i 文字ほどの写しを書くと、保存に届く長さは 1,100 文字以上（1,100 文字以上はそのまま）',
    async (n) => {
      const storage = createIosLikeStorage();
      const { slot } = make(storage);
      const next = n === 0 ? EMPTY : { items: ['y'.repeat(Math.max(1, n - 12))] };
      expect((await slot.set(next)).status).toBe('ok');
      const sets = storage.calls.filter((c) => c.op === 'setItem' && c.key === KEY);
      expect(sets).toHaveLength(1);
      expect(sets[0].length).toBeGreaterThanOrEqual(PAD_MIN_LENGTH);
      const raw = JSON.stringify(next);
      expect(sets[0].length).toBe(Math.max(raw.length, PAD_MIN_LENGTH));
    },
  );

  it('U6-UT-01: 3,000 文字から空の写しへの書きかえで、表の書き込みを失敗させても、キーが「ない」と読まれない（前の値か新しい値が読める）', async () => {
    const storage = createIosLikeStorage();
    const a = make(storage);
    await a.slot.set({ items: ['z'.repeat(3000)] });
    const run = storage.restart();
    run.faults.manifestWrite = true;
    const b = make(run);
    expect((await b.slot.load()).status).toBe('ok');
    expect((await b.slot.set(EMPTY)).status).toBe('ok'); // ファイル → ファイルの上書き。境目をまたがない
    const after = make(run.restart());
    const read = await after.slot.load();
    expect(read).toEqual({ status: 'ok', value: EMPTY });
  });

  it('U6-UT-01: 1 回目の読みが失敗し、2 回目が null（iOS の写し）でも、2 回目も failed（印）。印のあるキーへの set は rejected・unreadable_key。reset は書ける', async () => {
    const run = await launchWith(KEY, items(3), true);
    const { slot } = make(run);
    const first = await slot.load();
    expect(first).toMatchObject({ status: 'failed', reason: 'storage_failed' });
    const second = await slot.load();
    expect(second).toMatchObject({ status: 'failed', reason: 'unreadable_this_launch' });
    expect(slot.isBlocked()).toBe(true);
    expect(await slot.set(items(1))).toEqual({ status: 'rejected', reason: 'unreadable_key' });
    expect(slot.isDirty()).toBe(true);
    expect(await slot.reset(EMPTY)).toEqual({ status: 'ok' });
    expect(slot.isBlocked()).toBe(false); // reset で書けたら、印が消える
  });
});

describe('U6 UT-02・UT-03 そろえていない値の読み・失敗は投げない', () => {
  it('U6-UT-02: そろえていない値（この版より前の形）を保存に置いても、読める。次に書くとそろう', async () => {
    const first = createIosLikeStorage();
    await first.setItem(KEY, JSON.stringify(items(2))); // そろえていない
    const { slot } = make(first.restart());
    const read = await slot.load();
    expect(read.status).toBe('ok');
    expect(slot.get()).toEqual(items(2));
    const run = first.restart();
    const b = make(run);
    await b.slot.load();
    await b.slot.set(items(3));
    expect(run.calls.find((c) => c.op === 'setItem' && c.key === KEY)?.length).toBeGreaterThanOrEqual(PAD_MIN_LENGTH);
  });

  it('U6-UT-03: すぐ投げる偽物・約束が失敗する偽物・JSON でない値・形が合わない値でも、load・set・reset は投げず、結果を返す。結果に保存の中身がない', async () => {
    const throwing: KeyValueStorage = {
      getItem: () => {
        throw new Error('sync throw SECRET-PAYLOAD');
      },
      setItem: () => {
        throw new Error('sync throw SECRET-PAYLOAD');
      },
      removeItem: () => {
        throw new Error('sync throw');
      },
    };
    const a = make(throwing);
    const load = await a.slot.load();
    expect(load.status).toBe('failed');
    expect(JSON.stringify(load)).not.toContain('SECRET-PAYLOAD');
    const set = await a.slot.set(items(1));
    expect(set.status === 'failed' || set.status === 'rejected').toBe(true);
    expect(JSON.stringify(set)).not.toContain('SECRET-PAYLOAD');
    expect((await a.slot.reset(EMPTY)).status).not.toBe('ok');

    const rejecting: KeyValueStorage = {
      getItem: () => Promise.reject(new Error('x')),
      setItem: () => Promise.reject(new Error('x')),
      removeItem: () => Promise.reject(new Error('x')),
    };
    const b = make(rejecting);
    expect((await b.slot.load()).status).toBe('failed');
    expect((await b.slot.set(items(1))).status).not.toBe('ok');

    const notJson = createIosLikeStorage();
    await notJson.setItem(KEY, `not json ${' '.repeat(PAD_MIN_LENGTH)}`);
    expect((await make(notJson.restart()).slot.load()).status).toBe('corrupt');
    const wrongShape = createIosLikeStorage();
    await wrongShape.setItem(KEY, `{"other":1}${' '.repeat(PAD_MIN_LENGTH)}`);
    const shaped = make(wrongShape.restart());
    expect(await shaped.slot.load()).toEqual({ status: 'corrupt' });
    expect(shaped.events).toContain('read_corrupt:');
  });

  it('U6-UT-03: 2 回目の null を、ok・値なしで返さない（failed）。印のキーが読めない起動の null も同じ', async () => {
    const run = await launchWith(KEY, items(2), true);
    const { slot } = make(run);
    await slot.load(); // 1 回目：まちがい
    const second = await slot.load(); // 2 回目：まちがいなしの null
    expect(second.status).toBe('failed');
  });
});

describe('U6 UT-04 列：reset と書き込み', () => {
  it('U6-UT-04: 書いている間に 3 つ set すると、書くのは 2 回（先に書き始めた 1 つと、まとまった 1 つ）で、最後の写しが残る。3 つとも ok', async () => {
    const storage = createIosLikeStorage();
    const { slot } = make(storage);
    const release = storage.hold();
    const p1 = slot.set(items(1));
    const p2 = slot.set(items(2));
    const p3 = slot.set(items(3));
    release();
    expect((await Promise.all([p1, p2, p3])).map((r) => r.status)).toEqual(['ok', 'ok', 'ok']);
    expect(countCalls(storage, 'setItem', KEY)).toBe(2);
    expect(make(storage.restart()).slot.load()).resolves.toMatchObject({ value: items(3) });
  });

  it('U6-UT-04: reset が待っている・書いている間の新しい set は rejected（reset_pending）で書かれない。待つ書き込みは rejected（superseded_by_reset）。書いている最中の 1 つは終わり、そのあとに reset が書かれる', async () => {
    const storage = createIosLikeStorage();
    const { slot } = make(storage);
    const release = storage.hold();
    const writing = slot.set(items(1)); // 書いている最中
    await Promise.resolve();
    const waiting = slot.set(items(2)); // 待つ
    const resetting = slot.reset(EMPTY);
    const during = await slot.set(items(9)); // reset の間
    expect(during).toEqual({ status: 'rejected', reason: 'reset_pending' });
    expect(await waiting).toEqual({ status: 'rejected', reason: 'superseded_by_reset' });
    release();
    expect((await writing).status).toBe('ok');
    expect((await resetting).status).toBe('ok');
    const order = storage.calls.filter((c) => c.op === 'setItem' && c.key === KEY);
    expect(order).toHaveLength(2); // 書いていた 1 つと、reset の 1 つ（待っていた写しは書かれない）
    const after = await make(storage.restart()).slot.load();
    expect(after).toEqual({ status: 'ok', value: EMPTY }); // 終わったあとの読みは、初めの値
    expect(slot.get()).toEqual(EMPTY);
  });

  it('U6-UT-04: reset が終わったあと、set はふつうに書く', async () => {
    const storage = createIosLikeStorage();
    const { slot } = make(storage);
    await slot.reset(EMPTY);
    expect((await slot.set(items(2))).status).toBe('ok');
    expect(await make(storage.restart()).slot.load()).toMatchObject({ status: 'ok', value: items(2) });
  });

  it('U6-UT-04: reset の書き込みが失敗しても、すぐ投げても、窓が閉じる（そのあとの set が reset_pending で止まり続けない）', async () => {
    const storage = createIosLikeStorage();
    const { slot } = make(storage);
    storage.faults.rejectSet.add(KEY);
    expect((await slot.reset(EMPTY)).status).toBe('failed');
    expect(slot.isDirty()).toBe(true);
    storage.faults.rejectSet.delete(KEY);
    expect((await slot.set(items(1))).status).toBe('ok');

    const throwing = createIosLikeStorage();
    const t = make(throwing);
    throwing.faults.throwSync = true;
    expect((await t.slot.reset(EMPTY)).status).not.toBe('ok'); // 印のキーが読めない起動なので、断られる（marks_unsaved）か、failed
    throwing.faults.throwSync = false;
    const afterWindow = await t.slot.set(items(1));
    expect(afterWindow).not.toEqual({ status: 'rejected', reason: 'reset_pending' });
  });

  it('U6-UT-04: 2 つの reset を続けて頼んでも、2 つ目は reset_pending（窓の中）。書き込みは 1 つ', async () => {
    const storage = createIosLikeStorage();
    const { slot } = make(storage);
    const release = storage.hold();
    const first = slot.reset(EMPTY);
    const second = await slot.reset(items(1));
    expect(second).toEqual({ status: 'rejected', reason: 'reset_pending' });
    release();
    expect((await first).status).toBe('ok');
    expect(countCalls(storage, 'setItem', KEY)).toBe(1);
  });
});

describe('U6 UT-05 一部だけ変える頼み（commit の形）：期待は受けたときに確かめる。メモリが正', () => {
  it('U6-UT-05: 期待が合わない頼みは、受けたときに rejected（stale）で、メモリの写しも変えず、書かない', async () => {
    const storage = createIosLikeStorage();
    const { slot } = make(storage);
    await slot.set(items(1));
    const before = countCalls(storage, 'setItem', KEY);
    const out = await slot.mutate(() => ({ rejected: 'stale' }));
    expect(out).toEqual({ status: 'rejected', reason: 'stale' });
    expect(slot.get()).toEqual(items(1));
    expect(countCalls(storage, 'setItem', KEY)).toBe(before);
  });

  it('U6-UT-05: 期待は、列の順番が来たときではなく、受けたときの、メモリの最新の写しに対して確かめる（書いている間に来た 2 つ目は、1 つ目の変えを見る）', async () => {
    const storage = createIosLikeStorage();
    const { slot } = make(storage);
    const release = storage.hold();
    const seen: number[] = [];
    const a = slot.mutate((c) => {
      seen.push(c.items.length);
      return { next: { items: [...c.items, 'a'] } };
    });
    const b = slot.mutate((c) => {
      seen.push(c.items.length);
      return { next: { items: [...c.items, 'b'] } };
    });
    expect(seen).toEqual([0, 1]); // どちらも、頼みを受けたとき（書き込みの前）に呼ばれた
    release();
    expect((await Promise.all([a, b])).map((r) => r.status)).toEqual(['ok', 'ok']);
    expect(slot.get().items).toHaveLength(2);
  });

  it('U6-UT-05: 期待が合う 2 つを続けて受け（1 回にまとまる）、まとめた write を失敗させても、メモリは戻らず、2 つの呼び手の両方に failed が返る。dirty が残る', async () => {
    const storage = createIosLikeStorage();
    // 1 つ目の書き込みだけ、手で終わらせるまで止める。2 つ目以降は失敗させる
    let releaseFirst!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    let writes = 0;
    const wrapped: KeyValueStorage = {
      getItem: (k) => storage.getItem(k),
      setItem: async (k, v) => {
        if (k !== KEY) return storage.setItem(k, v);
        writes += 1;
        if (writes === 1) {
          await gate;
          return storage.setItem(k, v);
        }
        throw new Error('set failed');
      },
      removeItem: (k) => storage.removeItem(k),
    };
    const { slot } = make(wrapped);
    const first = slot.set(items(1)); // 書き始める（止まっている。失敗させない）
    await new Promise((resolve) => setTimeout(resolve, 5));
    const a = slot.mutate(withItem('a')); // まだ書き始めていない書き込みに、2 つがまとまる
    const b = slot.mutate(withItem('b'));
    releaseFirst();
    expect((await first).status).toBe('ok');
    const [ra, rb] = await Promise.all([a, b]);
    expect(ra.status).toBe('failed');
    expect(rb.status).toBe('failed');
    expect(slot.get().items).toHaveLength(3); // メモリは戻さない
    expect(slot.isDirty()).toBe(true);
  });

  it('U6-UT-05: 失敗のあと、(a) ほかの頼みの書き込み、または (b) flush で、全体の写しを 1 回書き直す。書き直しが failed なら dirty のまま', async () => {
    const storage = createIosLikeStorage();
    const { slot } = make(storage);
    storage.faults.rejectSet.add(KEY);
    expect((await slot.set(items(2))).status).toBe('failed');
    expect(slot.isDirty()).toBe(true);
    expect((await slot.flush())?.status).toBe('failed'); // 書き直しも failed
    expect(slot.isDirty()).toBe(true);
    storage.faults.rejectSet.delete(KEY);
    const before = countCalls(storage, 'setItem', KEY);
    expect((await slot.flush())?.status).toBe('ok');
    expect(countCalls(storage, 'setItem', KEY)).toBe(before + 1);
    expect(slot.isDirty()).toBe(false);
    expect(await slot.flush()).toBeUndefined(); // 書くことがない

    storage.faults.rejectSet.add(KEY);
    await slot.set(items(3));
    storage.faults.rejectSet.delete(KEY);
    expect((await slot.mutate(withItem('c'))).status).toBe('ok'); // (a)
    expect(await make(storage.restart()).slot.load()).toMatchObject({ value: { items: expect.any(Array) } });
    expect(slot.isDirty()).toBe(false);
  });

  it('U6-UT-05: 書いている最中に来た頼みがあるとき、書き終わっても dirty は消えない（あとの写しがまだ書けていない）', async () => {
    const storage = createIosLikeStorage();
    const { slot } = make(storage);
    const release = storage.hold();
    const a = slot.set(items(1));
    await Promise.resolve();
    const b = slot.set(items(2));
    expect(slot.isDirty()).toBe(true);
    release();
    await Promise.all([a, b]);
    expect(slot.isDirty()).toBe(false);
  });

  it('U6-UT-05: 印のあるキーでは、flush は書き直さない（メモリの写しだけが正のまま）', async () => {
    const run = await launchWith(KEY, items(2), true);
    const { slot } = make(run);
    await slot.load();
    await slot.set(items(1)); // rejected・unreadable_key
    expect(slot.isDirty()).toBe(true);
    expect(await slot.flush()).toBeUndefined();
  });
});

describe('U6 UT-43 iOS の部品の動きを写した保存の偽物：読めなかった印（記録のキー）', () => {
  /** 起動 1：記録のキーの読みを失敗させ、続けて短いキーを 1 つ書く（表が、記録のキーを抜いたままディスクに書かれる）。起動 2 を返す */
  async function twoLaunches(options: { withEmptyMark: boolean } = { withEmptyMark: false }) {
    const first = createIosLikeStorage();
    await first.setItem(KEY, JSON.stringify(items(3)).padEnd(PAD_MIN_LENGTH, ' ')); // 3 件の記録（ファイルの側）
    const run1 = first.restart();
    run1.faults.unreadableFiles.add(KEY);
    const a = make(run1);
    if (options.withEmptyMark) await a.padded.ensureMarkKey();
    expect((await a.slot.load()).status).toBe('failed');
    await a.slot.settled();
    await run1.setItem('short.key', 'x'); // ほかの書き手（U3 の設定のような）。表を、記録のキーを抜いたままディスクに書く
    return { run1, next: run1.restart() };
  }

  it('U6-UT-43a: 起動 2 の読みは、null でも failed（suspect_lost）。全体の写しを書かない（ディスクのファイルが変わらない）。印のキーは、ほかのどの書き込みより先に書かれている', async () => {
    const { run1, next } = await twoLaunches();
    const order = setOrder(run1);
    expect(order[0]).toBe(MARK);
    expect(order.indexOf(MARK)).toBeLessThan(order.indexOf('short.key'));
    const fileBefore = next.disk.file(KEY);
    const b = make(next);
    const read = await b.slot.load();
    expect(read).toMatchObject({ status: 'failed', reason: 'suspect_lost' });
    expect(b.slot.isBlocked()).toBe(true);
    expect(await b.slot.set(items(1))).toEqual({ status: 'rejected', reason: 'unreadable_key' }); // 書かない
    expect(next.disk.file(KEY)).toBe(fileBefore); // ディスクのファイルが、上書きされていない
    expect(b.slot.nulls()).toBe(1);
  });

  it('U6-UT-43a: 印がない作りだと、起動 2 で記録のキーが空になり、上書きされる（この確かめが落ちる形。包みを通さない読み書きの対の確かめ）', async () => {
    const first = createIosLikeStorage();
    await first.setItem(KEY, JSON.stringify(items(3)).padEnd(PAD_MIN_LENGTH, ' '));
    const run1 = first.restart();
    run1.faults.unreadableFiles.add(KEY);
    await expect(run1.getItem(KEY)).rejects.toThrow(); // むき出しの読み：印を書かない
    await run1.setItem('short.key', 'x');
    const next = run1.restart();
    expect(await next.getItem(KEY)).toBeNull(); // まちがいなしの null：信じると、空として書いてしまう
  });

  it('U6-UT-43b: 同じで、ほかの書き込みがない。起動 2 で表がまだ古い形（キーあり）のまま：値が読め、印が消える（出口 (a)）。そのとき初めて、全体の写しが書ける', async () => {
    const first = createIosLikeStorage();
    await first.setItem(KEY, JSON.stringify(items(3)).padEnd(PAD_MIN_LENGTH, ' '));
    const run1 = first.restart();
    run1.faults.unreadableFiles.add(KEY);
    const a = make(run1);
    await a.padded.ensureMarkKey(); // 空の印を先に作る（GR13-d (1)）：印の書き込みが、表を変えない
    await a.slot.load();
    await a.slot.settled();
    const next = run1.restart(); // 他の書き込みがない。表は古い形のまま
    const b = make(next);
    expect(await b.slot.load()).toMatchObject({ status: 'ok', value: items(3) });
    await b.slot.settled();
    expect(b.slot.isBlocked()).toBe(false);
    expect(JSON.parse(next.disk.file(MARK) as string).keys).toEqual({});
    expect((await b.slot.set(items(4))).status).toBe('ok');
  });

  it('U6-UT-43b: 対の確かめ：空の印を先に作らないと、ほかの書き込みがなくても、最初の印の書き込みが、記録のキーを抜いた表を書くので、起動 2 は suspect_lost（R-13）', async () => {
    const first = createIosLikeStorage();
    await first.setItem(KEY, JSON.stringify(items(3)).padEnd(PAD_MIN_LENGTH, ' '));
    const run1 = first.restart();
    run1.faults.unreadableFiles.add(KEY);
    const a = make(run1);
    await a.slot.load();
    await a.slot.settled();
    const next = run1.restart();
    expect(await make(next).slot.load()).toMatchObject({ status: 'failed', reason: 'suspect_lost' });
  });

  it('U6-UT-43c: 同じ起動の中の 2 回目の読みは、null でも failed（メモリの印）。ファイルは読まれない', async () => {
    const run = await launchWith(KEY, items(2), true);
    const { slot } = make(run);
    await slot.load();
    const filesRead = countCalls(run, 'getItem', KEY);
    expect((await slot.load()).status).toBe('failed');
    expect(countCalls(run, 'getItem', KEY)).toBe(filesRead + 1); // 2 回目の getItem は呼ぶが、まちがいなしの null が返る（ファイルは読まれない）
  });

  it('U6-UT-43d: Android を写した偽物：読みのまちがいのあとも、次の読みは同じ行を読み直し、値が返る（表から抜けない）。メモリの印だけで足りる', async () => {
    const droid = androidLikeStorage();
    await droid.setItem(KEY, JSON.stringify(items(2)));
    droid.faults.failNextGet(KEY);
    const { slot, padded } = make(droid);
    const first = await slot.load();
    expect(first).toMatchObject({ status: 'failed', reason: 'storage_failed' });
    expect(slot.isBlocked()).toBe(true);
    await slot.settled();
    // 次の読み：行が残っているので、値が返る。印の出口 (a)
    const second = await padded.read(KEY);
    expect(second).toEqual({ status: 'ok', value: expect.any(String) });
    expect(padded.health()).toEqual([]);
  });
});

describe('U6 UT-44 印の出口と、ほかの形', () => {
  it('U6-UT-44a: 印の書き込みが失敗する：メモリの印だけで、その起動の記録のキーに書かない。保存した印には載らない', async () => {
    const run = await launchWith(KEY, items(2), true);
    run.faults.rejectSet.add(MARK);
    const { slot, padded } = make(run);
    expect((await slot.load()).status).toBe('failed');
    await slot.settled();
    expect(slot.isBlocked()).toBe(true);
    expect(await slot.set(items(1))).toEqual({ status: 'rejected', reason: 'unreadable_key' });
    expect(padded.hasUnsavedMarks()).toBe(true);
    expect(run.disk.file(MARK)).toBeUndefined();
  });

  it('U6-UT-44b: 印のキーの読みが 2 回とも失敗する：その起動の null を、すべて信じない（値が読めるときは ok）', async () => {
    const first = createIosLikeStorage();
    await first.setItem(KEY, JSON.stringify(items(2)).padEnd(PAD_MIN_LENGTH, ' '));
    const run = first.restart();
    run.faults.rejectGet.add(MARK);
    const { slot } = make(run);
    expect(await slot.load()).toMatchObject({ status: 'ok', value: items(2) }); // 値が読めるときは ok
    const other = make(run, 'nekoui.account.v1');
    expect(await other.slot.load()).toMatchObject({ status: 'failed', reason: 'unreadable_this_launch' }); // null は信じない
  });

  it('U6-UT-44c: 印が付いたあとファイルが本当になくなった（null が続く）：suspect_lost が続き、nulls が起動ごとに 1 増え、記録のキーは書けない', async () => {
    const first = createIosLikeStorage();
    await first.setItem(KEY, JSON.stringify(items(2)).padEnd(PAD_MIN_LENGTH, ' '));
    const run1 = first.restart();
    run1.faults.unreadableFiles.add(KEY);
    const a = make(run1);
    await a.slot.load();
    await a.slot.settled();
    run1.loseFile(KEY); // ファイルが本当になくなった
    let storage: IosLikeStorage = run1.restart();
    for (const expected of [1, 2, 3]) {
      const b = make(storage);
      expect(await b.slot.load()).toMatchObject({ status: 'failed', reason: 'suspect_lost' });
      await b.slot.settled();
      expect(b.slot.nulls()).toBe(expected);
      expect(await b.slot.set(items(1))).toEqual({ status: 'rejected', reason: 'unreadable_key' });
      storage = storage.restart();
    }
  });

  it('U6-UT-44d: 起動 2 で値が読める：印が消える。対の確かめ：印がなければ、null は ok で返る', async () => {
    const readable = await launchWith(KEY, items(2));
    const { slot } = make(readable);
    expect(await slot.load()).toMatchObject({ status: 'ok', value: items(2) });
    const empty = make(createIosLikeStorage());
    expect(await empty.slot.load()).toEqual({ status: 'ok', value: null });
  });

  it('U6-UT-44e: ファイルがなく、表にキーが残る形（まちがいなしの null）：印が付かず、null が ok で返る（守る物がない）', async () => {
    const first = createIosLikeStorage();
    await first.setItem(KEY, JSON.stringify(items(2)).padEnd(PAD_MIN_LENGTH, ' '));
    first.loseFile(KEY); // 表にキーがあり、ファイルがない
    const run = first.restart();
    const { slot } = make(run);
    expect(await slot.load()).toEqual({ status: 'ok', value: null });
    expect(slot.isBlocked()).toBe(false);
    expect(run.disk.file(MARK)).toBeUndefined(); // 印を書かない
  });

  it('U6-UT-44e: 表を読めない失敗（ほかのキーのまちがい）では、値のないキーに保存した印が付かない', async () => {
    const storage = createIosLikeStorage();
    const foreign = Object.assign(new Error('table'), { key: 'other' });
    const wrapped: KeyValueStorage = {
      getItem: (k) => (k === KEY ? Promise.reject(foreign) : storage.getItem(k)),
      setItem: (k, v) => storage.setItem(k, v),
      removeItem: (k) => storage.removeItem(k),
    };
    const { slot } = make(wrapped);
    expect((await slot.load()).status).toBe('failed');
    await slot.settled();
    expect(storage.disk.file(MARK)).toBeUndefined();
  });
});

export type { KeyedSlot };
