/**
 * 初めの値に戻す・消す頼みの窓（WF8・SD6・0 章。BR12.1〜BR12.3。GR02＝R02-a〜R02-e）。
 * 「消えた（0）」を見る確かめは、先に「ある（1）」を見る（project.md の学び）。
 */
import { DEBUG_FLAGS_KEY, SETTINGS_KEY_V2 } from '../../src/settings/constants';
import { defaults } from '../../src/settings/defaults';
import type { KeyValueStorage } from '../../src/settings/keyValueStorage';
import { createIosLikeStorage, setOrder } from '../helpers/iosLikeStorage';
import { createHarness, longestSettings, shortestSettings, TEST_CATALOG } from '../helpers/settingsHarness';

const V2 = SETTINGS_KEY_V2;

describe('U3 消す・初めの値に戻す（WF8。BR12）', () => {
  it('U3-BR12.2: 消すと、保存がなくなり（先に、あることを確かめる）、次に読むと fresh で初めの値', async () => {
    const storage = createIosLikeStorage();
    const h = createHarness({ storage });
    await h.store.saveSettings(longestSettings());
    expect(storage.disk.file(V2)).toBeDefined(); // 先に「ある」
    const out = await h.store.resetDeviceSettings();
    expect(out).toEqual({ ok: true, lastSaved: defaults(TEST_CATALOG) });
    expect(storage.disk.file(V2)).toBeUndefined();
    expect(storage.disk.manifest()).not.toHaveProperty(V2);
    const read = await createHarness({ storage: storage.restart() }).store.loadSettings();
    expect(read.status).toBe('fresh');
    expect(read.settings).toEqual(defaults(TEST_CATALOG));
    expect(read.notice).toBe(false);
  });

  it('U3-BR12.2: 取り除けない偽物で、失敗（ok = false）と初めの値を返す。保存は前のまま。投げない', async () => {
    const storage = createIosLikeStorage();
    const h = createHarness({ storage });
    const saved = shortestSettings();
    await h.store.saveSettings(saved);
    storage.faults.rejectRemove.add(V2);
    const out = await h.store.resetDeviceSettings();
    expect(out.ok).toBe(false);
    expect(out.lastSaved).toEqual(defaults(TEST_CATALOG));
    expect(storage.disk.file(V2)).toBeDefined();
    expect(h.logs.some((l) => l.startsWith('[settings] reset_failed'))).toBe(true);
  });

  it('U3-BR12.3: 確かめ用の表示（nekoui.debugFlags.v1）は、消しても残る（取り除かない・読まない・書かない）', async () => {
    const storage = createIosLikeStorage();
    await storage.setItem(DEBUG_FLAGS_KEY, JSON.stringify({ cameraDebugOn: true }));
    const run = storage.restart();
    const h = createHarness({ storage: run });
    await h.store.saveSettings(shortestSettings());
    await h.store.resetDeviceSettings();
    expect(run.calls.filter((c) => c.key === DEBUG_FLAGS_KEY)).toEqual([]);
    expect(await run.getItem(DEBUG_FLAGS_KEY)).toBe(JSON.stringify({ cameraDebugOn: true }));
  });

  it('U3-BR12.1: 設定の保存の形に、アカウントの ID・メールがない（前の記録を戻す・つなぐのあとも、同じ中身）', async () => {
    const storage = createIosLikeStorage();
    const h = createHarness({ storage });
    await h.store.saveSettings(longestSettings());
    const before = storage.disk.file(V2);
    // 前の記録を戻す・つなぐ・まとめるは、別のキー（U6）だけを触る。ここでは別のキーを書き、設定の保存が変わらないことを見る
    await storage.setItem('nekoui.account.v1', JSON.stringify({ userId: 'u-1', linkedEmail: 'a@example.com' }));
    expect(storage.disk.file(V2)).toBe(before);
    expect(before).not.toMatch(/userId|email|a@example\.com|u-1/);
  });

  it('U3-BR12.2: 消したあとの保存は、ふつうに書かれる（窓が残らない）', async () => {
    const storage = createIosLikeStorage();
    const h = createHarness({ storage });
    await h.store.saveSettings(longestSettings());
    await h.store.resetDeviceSettings();
    const after = shortestSettings();
    expect((await h.store.saveSettings(after)).ok).toBe(true);
    expect((await createHarness({ storage: storage.restart() }).store.loadSettings()).settings).toEqual(after);
  });
});

describe('U3 GR02：消す頼みの間に来た保存（R-02）', () => {
  it('U3-R02-a: 保存 S1 を書いている間に、消す頼み R を呼び、その結果が返る前に保存 S2 を呼ぶ。全部終わったあと、v2 を読むと fresh。S2 は ok = false・superseded_by_reset。R のあとの setItem がない', async () => {
    const storage = createIosLikeStorage();
    const h = createHarness({ storage });
    const release = storage.hold();
    const s1 = h.store.saveSettings(longestSettings()); // 書いている
    const r = h.store.resetDeviceSettings(); // 消す頼み（列の最後に並ぶ）
    const s2 = h.store.saveSettings(shortestSettings()); // R の結果が返る前に来た保存
    release();
    const [o1, or, o2] = await Promise.all([s1, r, s2]);
    expect(o1.ok).toBe(true);
    expect(or.ok).toBe(true);
    expect(o2).toMatchObject({ ok: false, error: 'superseded_by_reset' });
    expect(o2.lastSaved).toEqual(defaults(TEST_CATALOG));
    const order = storage.calls.filter((c) => c.key === V2).map((c) => c.op);
    expect(order).toEqual(['setItem', 'removeItem']); // R のあとの setItem がない
    expect((await createHarness({ storage: storage.restart() }).store.loadSettings()).status).toBe('fresh');
  });

  it('U3-R02-b: R の結果が返ったあとの保存 S3 は書かれる。読むと S3 の設定', async () => {
    const storage = createIosLikeStorage();
    const h = createHarness({ storage });
    await h.store.saveSettings(longestSettings());
    await h.store.resetDeviceSettings();
    const s3 = shortestSettings();
    expect((await h.store.saveSettings(s3)).ok).toBe(true);
    expect((await createHarness({ storage: storage.restart() }).store.loadSettings()).settings).toEqual(s3);
  });

  it('U3-R02-c: R が来たとき、まだ書き始めていない保存は捨てられ、呼び手に superseded_by_reset。書いている保存は、R の前に終わる', async () => {
    const storage = createIosLikeStorage();
    const h = createHarness({ storage });
    const release = storage.hold();
    const writing = h.store.saveSettings(longestSettings()); // 書いている（止まっている）
    const waiting = h.store.saveSettings(shortestSettings()); // まだ書き始めていない
    const reset = h.store.resetDeviceSettings(); // 待っている保存を捨てる
    release();
    const [w, q, r] = await Promise.all([writing, waiting, reset]);
    expect(w.ok).toBe(true);
    expect(q).toMatchObject({ ok: false, error: 'superseded_by_reset' });
    expect(r.ok).toBe(true);
    expect(storage.calls.filter((c) => c.op === 'setItem' && c.key === V2)).toHaveLength(1); // 捨てられた保存は書かれていない
    expect(setOrder(storage)).toEqual([V2]);
  });

  it('U3-R02-d: R が失敗する（取り除けない偽物）：R は ok = false。v2 は S1 のまま。窓の間の S2 は書かれていない。R の結果が返ったあとの保存は書かれる（窓が残らない）', async () => {
    const storage = createIosLikeStorage();
    const h = createHarness({ storage });
    const s1settings = longestSettings();
    await h.store.saveSettings(s1settings);
    storage.faults.rejectRemove.add(V2);
    const release = storage.hold();
    const r = h.store.resetDeviceSettings();
    const s2 = h.store.saveSettings(shortestSettings()); // 窓の間
    release();
    const [or, o2] = await Promise.all([r, s2]);
    expect(or.ok).toBe(false);
    expect(o2).toMatchObject({ ok: false, error: 'superseded_by_reset' });
    expect((await createHarness({ storage: storage.restart() }).store.loadSettings()).settings).toEqual(s1settings);
    storage.faults.rejectRemove.clear();
    const after = shortestSettings();
    expect((await h.store.saveSettings(after)).ok).toBe(true); // 窓は閉じている
    expect((await createHarness({ storage: storage.restart() }).store.loadSettings()).settings).toEqual(after);
  });

  it('U3-R02-e: R を呼ぶ関数が、すぐ投げる偽物でも、窓が閉じる。次の保存が書かれる', async () => {
    const real = createIosLikeStorage();
    let throwOnRemove = true;
    const storage: KeyValueStorage = {
      getItem: (k) => real.getItem(k),
      setItem: (k, v) => real.setItem(k, v),
      removeItem: (k) => {
        if (throwOnRemove) throw new Error('sync throw');
        return real.removeItem(k);
      },
    };
    const h = createHarness({ storage });
    const out = await h.store.resetDeviceSettings();
    expect(out.ok).toBe(false);
    throwOnRemove = false;
    const next = shortestSettings();
    expect((await h.store.saveSettings(next)).ok).toBe(true);
    expect((await createHarness({ storage: real.restart() }).store.loadSettings()).settings).toEqual(next);
  });

  it('U3-R02-a: 消す頼みの窓の間に来た保存を、何度頼んでも、書かれない（呼び手ごとに superseded_by_reset）', async () => {
    const storage = createIosLikeStorage();
    const h = createHarness({ storage });
    await h.store.saveSettings(longestSettings());
    const release = storage.hold();
    const r = h.store.resetDeviceSettings();
    const late = [1, 2, 3].map(() => h.store.saveSettings(shortestSettings()));
    release();
    const results = await Promise.all(late);
    await r;
    for (const o of results) expect(o).toMatchObject({ ok: false, error: 'superseded_by_reset' });
    expect(storage.calls.filter((c) => c.op === 'setItem' && c.key === V2)).toHaveLength(1);
  });
});
