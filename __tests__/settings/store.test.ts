/**
 * 保存・書き手の列・印・ログ（LC5〜LC7。SD6・SD7・SD10・SD12・SD14。BR8・BR9）。
 * GR01（R01-a〜e）・GR07（R07-a〜f・X1）・T03・T07・T10〜T12・T15・T16・LOG1〜LOG3。
 */
import { PAD_MIN_LENGTH, READFAIL_MARK_KEY, SETTINGS_KEY_V2, LEGACY_SETTINGS_KEY_V1 } from '../../src/settings/constants';
import { createLogPort } from '../../src/settings/logPort';
import { padText } from '../../src/settings/paddedStore';
import { check, apply } from '../../src/settings/rules';
import { createSettingsStore } from '../../src/settings/store';
import type { KeyValueStorage } from '../../src/settings/keyValueStorage';
import { defaults } from '../../src/settings/defaults';
import type { DeviceSettings } from '../../src/settings/types';
import { createIosLikeStorage, countCalls, INLINE_LIMIT, setOrder } from '../helpers/iosLikeStorage';
import { createHarness, longestSettings, shortestSettings, storedText, TEST_CATALOG } from '../helpers/settingsHarness';

const V2 = SETTINGS_KEY_V2;
const MARK = READFAIL_MARK_KEY;

/** 呼び出しを素通しにしつつ、キーごとに先に失敗させられる包み */
function flaky(inner: KeyValueStorage, plan: { getFailures?: Record<string, number>; setFailures?: Record<string, number> }): KeyValueStorage {
  const getFailures = { ...(plan.getFailures ?? {}) };
  const setFailures = { ...(plan.setFailures ?? {}) };
  return {
    getItem: (key) => {
      if ((getFailures[key] ?? 0) > 0) {
        getFailures[key] -= 1;
        return Promise.reject(new Error('flaky get'));
      }
      return inner.getItem(key);
    },
    setItem: (key, value) => {
      if ((setFailures[key] ?? 0) > 0) {
        setFailures[key] -= 1;
        return Promise.reject(new Error('flaky set'));
      }
      return inner.setItem(key, value);
    },
    removeItem: (key) => inner.removeItem(key),
  };
}

/** 長いキー K を、読めない形で用意した起動（起こし直した偽物）を返す */
async function launchWithUnreadableV2() {
  const first = createIosLikeStorage();
  const h0 = createHarness({ storage: first });
  expect((await h0.store.saveSettings(longestSettings())).ok).toBe(true);
  const next = first.restart();
  next.faults.unreadableFiles.add(V2);
  return next;
}

describe('U3 保存（BR8・SD12。T03）', () => {
  it('U3-BR8.1: 変えた設定を保存し、起こし直して読み直すと、同じ設定（ok）', async () => {
    const storage = createIosLikeStorage();
    const h = createHarness({ storage });
    const settings = longestSettings();
    const out = await h.store.saveSettings(settings);
    expect(out).toEqual({ ok: true, lastSaved: settings });
    const read = await createHarness({ storage: storage.restart() }).store.loadSettings();
    expect(read.status).toBe('ok');
    expect(read.settings).toEqual(settings);
  });

  it('U3-BR8.2: 決まりを満たさない設定（ばらつき > 間）を頼むと、整えて書き、読み直すと ok。整えた所の警告が出る', async () => {
    const h = createHarness();
    const bad = defaults(TEST_CATALOG);
    const broken: DeviceSettings = {
      ...bad,
      preySetups: bad.preySetups.map((s, i) => (i === 3 ? { ...s, intervalSec: 4, spreadSec: 9 } : s)),
    };
    const out = await h.store.saveSettings(broken);
    expect(out.ok).toBe(true);
    expect(out.lastSaved?.preySetups[3].spreadSec).toBe(4);
    const read = await h.store.loadSettings();
    expect(read.status).toBe('ok');
    expect(read.settings.preySetups[3]).toMatchObject({ intervalSec: 4, spreadSec: 4 });
    expect(h.logs.filter((l) => l.startsWith('[settings] save_normalized'))).toHaveLength(1);
  });

  it('U3-T03: 書けない偽物：ok = false・lastSaved は前の設定・保存の中身は前のまま・投げない', async () => {
    const storage = createIosLikeStorage();
    const h = createHarness({ storage });
    const first = shortestSettings();
    expect((await h.store.saveSettings(first)).ok).toBe(true);
    const before = storage.disk.file(V2);
    storage.faults.rejectSet.add(V2);
    const out = await h.store.saveSettings(longestSettings());
    expect(out.ok).toBe(false);
    expect(out.lastSaved).toEqual(first);
    expect(out.error).toBe('Error');
    expect(storage.disk.file(V2)).toBe(before);
  });

  it('U3-T03: まだ 1 回も書けていないとき、失敗の lastSaved はなし', async () => {
    const storage = createIosLikeStorage();
    storage.faults.rejectSet.add(V2);
    const out = await createHarness({ storage }).store.saveSettings(shortestSettings());
    expect(out.ok).toBe(false);
    expect(out.lastSaved).toBeUndefined();
  });

  it('U3-T03: 書いた中身は、種類の id が見出しで、名前の文字がなく、1 回の保存で setItem は 1 回', async () => {
    const storage = createIosLikeStorage();
    await createHarness({ storage }).store.saveSettings(longestSettings());
    const writes = storage.calls.filter((c) => c.op === 'setItem' && c.key === V2);
    expect(writes).toHaveLength(1);
    const text = storage.disk.file(V2) as string;
    const parsed = JSON.parse(text);
    expect(Object.keys(parsed.prey)).toEqual(TEST_CATALOG.map((k) => k.id));
    expect(text).not.toMatch(/name|label/);
  });

  it('U3-T08: 決まりを満たさない設定を保存すると、整えて書き、読み直すと ok（NaN・「✓」なし・合計 140）', async () => {
    const h = createHarness();
    const base = defaults(TEST_CATALOG);
    const broken: DeviceSettings = {
      ...base,
      preySetups: base.preySetups.map((s) => ({ ...s, selected: false, count: Number.NaN })),
    };
    expect((await h.store.saveSettings(broken)).ok).toBe(true);
    const read = await h.store.loadSettings();
    expect(read.status).toBe('ok');
    expect(read.settings.preySetups.every((s) => s.selected && s.count === 1)).toBe(true);
  });
});

describe('U3 GR01：そろえて書く（R-01。SD14・Q-A の A）', () => {
  it('U3-R01-a: v2 に書く文字は、いつも 1,100 文字以上（最長・最短・初めの値・どの設定でも）', async () => {
    const storage = createIosLikeStorage();
    const h = createHarness({ storage });
    const mid = defaults(TEST_CATALOG);
    for (const s of [longestSettings(), shortestSettings(), mid]) await h.store.saveSettings(s);
    const lengths = storage.calls.filter((c) => c.op === 'setItem' && c.key === V2).map((c) => c.length as number);
    expect(lengths).toHaveLength(3);
    for (const n of lengths) expect(n).toBeGreaterThanOrEqual(PAD_MIN_LENGTH);
  });

  it('U3-R01-a: そろえる関数は、元の文字が 1,024・1,025・1,099・1,100・2,048 のどれでも、1,100 文字以上にし、JSON として読める', () => {
    for (const n of [0, 10, INLINE_LIMIT, INLINE_LIMIT + 1, 1099, 1100, 2048]) {
      const text = JSON.stringify({ v: 'x'.repeat(Math.max(0, n - 8)) });
      const padded = padText(text);
      expect(padded.length).toBeGreaterThanOrEqual(PAD_MIN_LENGTH);
      expect(padded.length).toBe(Math.max(text.length, PAD_MIN_LENGTH));
      expect(JSON.parse(padded)).toEqual(JSON.parse(text));
    }
  });

  it('U3-R01-b: 最長の設定を保存し、次に最短の設定を保存する（縮む）。2 回目の表の書き込みを失敗させても、起こし直したあとの読みは、前の設定か新しい設定（fresh にならない）', async () => {
    const storage = createIosLikeStorage();
    const h = createHarness({ storage });
    const longest = longestSettings();
    const shortest = shortestSettings();
    expect((await h.store.saveSettings(longest)).ok).toBe(true);
    storage.faults.manifestWrite = true;
    await h.store.saveSettings(shortest); // 表を書くかどうかにかかわらず、投げない
    const read = await createHarness({ storage: storage.restart() }).store.loadSettings();
    expect(read.status).toBe('ok');
    expect([JSON.stringify(longest), JSON.stringify(shortest)]).toContain(JSON.stringify(read.settings));
  });

  it('U3-R01-b: 縮む保存でも、ディスクの表は「ファイルにある」のままで、ファイルが消えない（境目をまたがない）', async () => {
    const storage = createIosLikeStorage();
    const h = createHarness({ storage });
    await h.store.saveSettings(longestSettings());
    await h.store.saveSettings(shortestSettings());
    expect(storage.disk.manifest()[V2]).toBeNull();
    expect(storage.disk.file(V2)?.length).toBeGreaterThanOrEqual(PAD_MIN_LENGTH);
  });

  it('U3-R01-c: そろえない古い値（この版より前に書かれた短い値）も、同じ読み方で読める', async () => {
    const storage = createIosLikeStorage();
    await storage.setItem(V2, storedText({ prey: { tail: { count: 6 } } })); // そろえていない短い値
    const read = await createHarness({ storage: storage.restart() }).store.loadSettings();
    expect(read.status).toBe('ok');
    expect(read.settings.preySetups[1].count).toBe(6);
  });

  it('U3-R01-d: 最長の設定で、そろえる前の文字が 2,048 文字以下。そろえたあとの文字が 1,100 以上', async () => {
    const storage = createIosLikeStorage();
    await createHarness({ storage }).store.saveSettings(longestSettings());
    const written = storage.disk.file(V2) as string;
    expect(written.trimEnd().length).toBeLessThanOrEqual(2048);
    expect(written.length).toBeGreaterThanOrEqual(PAD_MIN_LENGTH);
  });

  it('U3-R01-e: U3 は v1（v0.2 の保存）を書かない・そろえない（読む・取り除くだけ）', async () => {
    const storage = createIosLikeStorage();
    await storage.setItem(LEGACY_SETTINGS_KEY_V1, JSON.stringify({ soundOn: false }));
    const h = createHarness({ storage });
    await h.store.upgradeFromV2();
    await h.store.loadSettings();
    await h.store.saveSettings(shortestSettings());
    await h.store.resetDeviceSettings();
    const v1Sets = storage.calls.filter((c) => c.op === 'setItem' && c.key === LEGACY_SETTINGS_KEY_V1);
    expect(v1Sets).toHaveLength(1); // 最初の準備だけ（テストが書いた）
  });
});

describe('U3 GR07：読めなかったあとの null を信じない（R-07。SD7）', () => {
  it('U3-R07-a: 同じ起動：v2 の読みが失敗し、読み直しが null（iOS の写し）でも、unreadable・知らせあり・初めの値。fresh にならない。v2 は書かない・取り除かない', async () => {
    const storage = await launchWithUnreadableV2();
    const h = createHarness({ storage });
    const read = await h.store.loadSettings();
    expect(read.status).toBe('unreadable');
    expect(read.notice).toBe(true);
    expect(read.settings).toEqual(defaults(TEST_CATALOG));
    expect(storage.calls.filter((c) => c.op === 'removeItem')).toEqual([]);
    expect(setOrder(storage).every((k) => k === MARK)).toBe(true); // 書いたのは、印のキーだけ
    expect(countCalls(storage, 'getItem', V2)).toBeLessThanOrEqual(2);
  });

  it('U3-R07-b: 読みが失敗したら、ほかのどの書き込みより先に、印のキーが書かれる（そろえた長さ）。書き込みの順の記録で確かめる', async () => {
    const storage = await launchWithUnreadableV2();
    const h = createHarness({ storage });
    await h.store.loadSettings();
    await h.store.saveSettings(shortestSettings());
    const order = setOrder(storage);
    expect(order[0]).toBe(MARK);
    expect(order).toContain(V2);
    expect(order.indexOf(MARK)).toBeLessThan(order.indexOf(V2));
    const markWrite = storage.calls.find((c) => c.op === 'setItem' && c.key === MARK);
    expect(markWrite?.length).toBeGreaterThanOrEqual(PAD_MIN_LENGTH);
  });

  it('U3-R07-c: 次の起動：起動 1 で読みが失敗し、別の短いキーが書かれて表が v2 を抜いたままディスクに書かれても、起動 2 で v2 の null を信じず、unreadable・知らせあり。v2 は書かない', async () => {
    const storage = await launchWithUnreadableV2();
    const run1 = createHarness({ storage });
    expect((await run1.store.loadSettings()).status).toBe('unreadable');
    await run1.padded.whenMarksSettled();
    await storage.setItem('other.key', 'x'); // ほかの書き手。表を v2 抜きでディスクに書く（M5）
    expect(storage.disk.manifest()).not.toHaveProperty(V2);
    const next = storage.restart();
    const run2 = createHarness({ storage: next });
    const read = await run2.store.loadSettings();
    expect(read.status).toBe('unreadable');
    expect(read.notice).toBe(true);
    expect(next.calls.filter((c) => c.op === 'setItem' && c.key === V2)).toEqual([]);
  });

  it('U3-R07-c: 印がなければ（対の確かめ）、同じ形でも fresh になる。印が守っている', async () => {
    const first = createIosLikeStorage();
    await createHarness({ storage: first }).store.saveSettings(longestSettings());
    const run = first.restart();
    run.faults.unreadableFiles.add(V2);
    await expect(run.getItem(V2)).rejects.toThrow(); // 印を書かない（むき出しの読み）
    await run.setItem('other.key', 'x');
    const read = await createHarness({ storage: run.restart() }).store.loadSettings();
    expect(read.status).toBe('fresh');
  });

  it('U3-R07-d: 印の出口（a）：1 回目の読みだけ失敗し、読み直しで読めたら、ok になり、印が外れる', async () => {
    const base = createIosLikeStorage();
    await createHarness({ storage: base }).store.saveSettings(longestSettings());
    const run = base.restart();
    const h = createHarness({ storage: flaky(run, { getFailures: { [V2]: 1 } }) });
    const read = await h.store.loadSettings();
    expect(read.status).toBe('ok');
    await h.padded.whenMarksSettled();
    const marks = JSON.parse(run.disk.file(MARK) as string);
    expect(marks.keys).toEqual({}); // 読めたので、印は外れた
  });

  it('U3-R07-d: 印の出口（b、Q-D の A）：読めなかった起動で飼い主が保存すると、書いて、印を外す。次の起動は ok で、その設定', async () => {
    const storage = await launchWithUnreadableV2();
    const h = createHarness({ storage });
    expect((await h.store.loadSettings()).status).toBe('unreadable');
    const owners = shortestSettings();
    const out = await h.store.saveSettings(owners);
    expect(out.ok).toBe(true);
    await h.padded.whenMarksSettled();
    expect(JSON.parse(storage.disk.file(MARK) as string).keys).toEqual({});
    const read = await createHarness({ storage: storage.restart() }).store.loadSettings();
    expect(read.status).toBe('ok');
    expect(read.settings).toEqual(owners);
  });

  it('U3-R07-e: 印のキー自体が読めない：1 回読み直し、それでも失敗なら、その起動の間、v2 の null を信じない（unreadable・知らせあり）', async () => {
    const storage = createIosLikeStorage();
    const h = createHarness({ storage: flaky(storage, { getFailures: { [MARK]: 5 } }) });
    const read = await h.store.loadSettings();
    expect(read.status).toBe('unreadable');
    expect(read.notice).toBe(true);
    expect(countCalls(storage, 'getItem', V2)).toBe(1); // v2 は null が返った。読み直しは要らない
  });

  it('U3-R07-e: 印は読めなくても、v2 の値が読めれば、ふつうに ok', async () => {
    const storage = createIosLikeStorage();
    await createHarness({ storage }).store.saveSettings(shortestSettings());
    const h = createHarness({ storage: flaky(storage.restart(), { getFailures: { [MARK]: 5 } }) });
    expect((await h.store.loadSettings()).status).toBe('ok');
  });

  it('U3-R07-f: 初めて開いた端末（v2 も印もない）は、fresh・知らせなし。印を書かない（書き込みが 1 つもない）', async () => {
    const storage = createIosLikeStorage();
    const read = await createHarness({ storage }).store.loadSettings();
    expect(read.status).toBe('fresh');
    expect(read.notice).toBe(false);
    expect(read.settings).toEqual(defaults(TEST_CATALOG));
    expect(setOrder(storage)).toEqual([]);
  });

  it('U3-X1: キーをまたぐ順：ほかの長いキー K の読みが失敗したとき、印の書き込みが終わるまで、U3 の保存が待つ（印が先）', async () => {
    const storage = createIosLikeStorage();
    await storage.setItem('K', 'k'.repeat(1500)); // U6 のキーの代わり（ファイルに置かれる）
    const run = storage.restart();
    run.faults.unreadableFiles.add('K');
    // 印の書き込みを、手で終わらせるまで止めておく包み（書き込みの始まりと終わりを順に記録する）
    const events: string[] = [];
    let releaseMark!: () => void;
    const markGate = new Promise<void>((resolve) => {
      releaseMark = resolve;
    });
    const wrapped: KeyValueStorage = {
      getItem: (key) => run.getItem(key),
      setItem: async (key, value) => {
        events.push(`start:${key}`);
        if (key === MARK) await markGate;
        await run.setItem(key, value);
        events.push(`done:${key}`);
      },
      removeItem: (key) => run.removeItem(key),
    };
    const h = createHarness({ storage: wrapped });
    const readK = await h.padded.read('K'); // 読みが失敗する → 印の書き込みが始まる（止まっている）
    expect(readK.status).toBe('failed');
    const saved = h.store.saveSettings(shortestSettings()); // 印が終わるまで待つはず
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(events).toEqual([`start:${MARK}`]); // U3 の保存は、まだ書き始めていない
    releaseMark();
    expect((await saved).ok).toBe(true);
    expect(events).toEqual([`start:${MARK}`, `done:${MARK}`, `start:${V2}`, `done:${V2}`]);
  });
});

describe('U3 書き手の列（SD6。T07・T11）', () => {
  it('U3-T07: 書いている間に 3 つ頼むと、書くのは 2 回で、結果と保存の中身が合う（最後に書かれるのは 3 つ目）', async () => {
    const storage = createIosLikeStorage();
    const h = createHarness({ storage });
    const release = storage.hold();
    const a = shortestSettings();
    const b = defaults(TEST_CATALOG);
    const c = longestSettings();
    const pa = h.store.saveSettings(a);
    const pb = h.store.saveSettings(b);
    const pc = h.store.saveSettings(c);
    release();
    const [ra, rb, rc] = await Promise.all([pa, pb, pc]);
    expect([ra.ok, rb.ok, rc.ok]).toEqual([true, true, true]);
    expect(rb.lastSaved).toEqual(c); // 置きかえられた呼び手にも、そのあとに書いた結果を返す
    expect(storage.calls.filter((x) => x.op === 'setItem' && x.key === V2)).toHaveLength(2);
    const read = await createHarness({ storage: storage.restart() }).store.loadSettings();
    expect(read.settings).toEqual(c);
  });

  it('U3-T07: A を失敗・B を成功させたとき、結果のとおりに決めた画面の値と、保存の中身が同じ', async () => {
    const base = createIosLikeStorage();
    const storage = flaky(base, { setFailures: { [V2]: 1 } });
    const h = createHarness({ storage });
    const a = shortestSettings();
    const b = longestSettings();
    const pa = h.store.saveSettings(a);
    const ra = await pa;
    const rb = await h.store.saveSettings(b);
    expect(ra.ok).toBe(false);
    expect(rb.ok).toBe(true);
    // 偽の AppState：いちばん新しい自分の頼みの結果で、画面の値を決める
    const screen = rb.ok ? rb.lastSaved : ra.lastSaved;
    const read = await createHarness({ storage: base.restart() }).store.loadSettings();
    expect(read.settings).toEqual(screen);
  });

  it('U3-T11: 1 回の書き込みの間に 30 回頼むと、書く回数が 2 回で、最後に書かれるのが 30 回目の値', async () => {
    const storage = createIosLikeStorage();
    const h = createHarness({ storage });
    const release = storage.hold();
    const requests: Promise<unknown>[] = [];
    let last = defaults(TEST_CATALOG);
    for (let i = 1; i <= 30; i += 1) {
      const settings: DeviceSettings = {
        ...defaults(TEST_CATALOG),
        preySetups: defaults(TEST_CATALOG).preySetups.map((s, idx) => (idx === 0 ? { ...s, count: (i % 20) + 1 } : s)),
      };
      last = settings;
      requests.push(h.store.saveSettings(settings));
    }
    release();
    await Promise.all(requests);
    expect(storage.calls.filter((x) => x.op === 'setItem' && x.key === V2)).toHaveLength(2);
    const read = await createHarness({ storage: storage.restart() }).store.loadSettings();
    expect(read.settings).toEqual(last);
  });
});

describe('U3 呼んだ回数・保存の部品の失敗（T10・T12・T15・T16）', () => {
  it('U3-T12: loadSettings は、印のキーを 1 回・v2 を 1 回読む（書かない）', async () => {
    const storage = createIosLikeStorage();
    await createHarness({ storage }).store.saveSettings(shortestSettings());
    const run = storage.restart();
    await createHarness({ storage: run }).store.loadSettings();
    expect(countCalls(run, 'getItem', MARK)).toBe(1);
    expect(countCalls(run, 'getItem', V2)).toBe(1);
    expect(run.calls.filter((c) => c.op !== 'getItem')).toEqual([]);
  });

  it('U3-T12: v2 の読みが失敗したときだけ、もう 1 回読み、印の書き込みは 1 回', async () => {
    const storage = await launchWithUnreadableV2();
    await createHarness({ storage }).store.loadSettings();
    expect(countCalls(storage, 'getItem', V2)).toBe(2);
    expect(countCalls(storage, 'setItem', MARK)).toBe(1);
  });

  it('U3-T10: 呼ぶとすぐ投げる保存の store があっても、決まりの関数のテストが全部通る', () => {
    const throwing = createIosLikeStorage();
    throwing.faults.throwSync = true;
    createHarness({ storage: throwing });
    const s = defaults(TEST_CATALOG);
    expect(check(s, { type: 'setInterval', kindId: 'string', value: 7 }).allowed).toBe(true);
    expect(apply(s, { type: 'setInterval', kindId: 'string', value: 7 }).preySetups[0].intervalSec).toBe(7);
    expect(throwing.calls).toEqual([]);
  });

  it('U3-T15: U3 が触れるキーは、v2・v1・印の 3 つだけ（確かめ用の表示のキーは触れない）。保存の見出しに userId・email がない', async () => {
    const storage = createIosLikeStorage();
    await storage.setItem(LEGACY_SETTINGS_KEY_V1, JSON.stringify({ soundOn: true }));
    const run = storage.restart();
    const h = createHarness({ storage: run });
    await h.store.upgradeFromV2();
    await h.store.loadSettings();
    await h.store.saveSettings(longestSettings());
    await h.store.resetDeviceSettings();
    const keys = new Set(run.calls.map((c) => c.key));
    expect([...keys].every((k) => [V2, LEGACY_SETTINGS_KEY_V1, MARK].includes(k))).toBe(true);
    expect(keys.has('nekoui.debugFlags.v1')).toBe(false);
  });

  it('U3-T16: 約束を失敗させる保存・すぐ投げる保存でも、4 つの保存の関数が結果を返し、約束が失敗しない', async () => {
    const rejecting: KeyValueStorage = {
      getItem: () => Promise.reject(new Error('x')),
      setItem: () => Promise.reject(new Error('x')),
      removeItem: () => Promise.reject(new Error('x')),
    };
    const throwing: KeyValueStorage = {
      getItem: () => {
        throw new Error('x');
      },
      setItem: () => {
        throw new Error('x');
      },
      removeItem: () => {
        throw new Error('x');
      },
    };
    for (const storage of [rejecting, throwing]) {
      const store = createSettingsStore(storage, TEST_CATALOG, { logSink: () => undefined });
      const load = await store.loadSettings();
      expect(load.status).toBe('unreadable');
      expect(load.notice).toBe(true);
      const save = await store.saveSettings(shortestSettings());
      expect(save.ok).toBe(false);
      const upgrade = await store.upgradeFromV2();
      expect(upgrade.result).toBe('legacy_unreadable');
      const reset = await store.resetDeviceSettings();
      expect(reset.ok).toBe(false);
    }
  });
});

describe('U3 ログ（SD10。LOG1〜LOG3）', () => {
  it('U3-LOG1: 同じ整えを 100 回頼んでも、`save_normalized` は 1 回', async () => {
    const h = createHarness();
    const base = defaults(TEST_CATALOG);
    const broken: DeviceSettings = { ...base, preySetups: base.preySetups.map((s, i) => (i === 1 ? { ...s, intervalSec: 2, spreadSec: 9 } : s)) };
    for (let i = 0; i < 100; i += 1) await h.store.saveSettings(broken);
    expect(h.logs.filter((l) => l.startsWith('[settings] save_normalized'))).toHaveLength(1);
  });

  it('U3-LOG1: 書けない失敗が 5 回続いても `save_failed` は 1 回。書けたあとの失敗で、もう 1 回', async () => {
    const storage = createIosLikeStorage();
    const h = createHarness({ storage });
    storage.faults.rejectSet.add(V2);
    for (let i = 0; i < 5; i += 1) await h.store.saveSettings(shortestSettings());
    expect(h.logs.filter((l) => l.startsWith('[settings] save_failed'))).toHaveLength(1);
    storage.faults.rejectSet.clear();
    await h.store.saveSettings(shortestSettings());
    storage.faults.rejectSet.add(V2);
    await h.store.saveSettings(shortestSettings());
    expect(h.logs.filter((l) => l.startsWith('[settings] save_failed'))).toHaveLength(2);
  });

  it('U3-LOG1: 新しい store では、同じ整えでも、もう 1 回出る（覚えは store ごと）', async () => {
    const base = defaults(TEST_CATALOG);
    const broken: DeviceSettings = { ...base, preySetups: base.preySetups.map((s, i) => (i === 1 ? { ...s, intervalSec: 2, spreadSec: 9 } : s)) };
    const a = createHarness();
    const b = createHarness();
    await a.store.saveSettings(broken);
    await b.store.saveSettings(broken);
    expect(a.logs.filter((l) => l.includes('save_normalized'))).toHaveLength(1);
    expect(b.logs.filter((l) => l.includes('save_normalized'))).toHaveLength(1);
  });

  it('U3-LOG1: 読んだとき、形が読めない・直した・読めなかったの出来事が出て、保存の文字全体は付かない。値の文字は 40 文字まで', async () => {
    const storage = createIosLikeStorage();
    await storage.setItem(V2, '{ broken json ' + 'z'.repeat(100));
    const h = createHarness({ storage: storage.restart() });
    await h.store.loadSettings();
    expect(h.logs).toEqual(['[settings] read_bad_shape']);
    const lines: string[] = [];
    const port = createLogPort((l) => lines.push(l));
    port.emit('repaired', { parts: 'x'.repeat(200) });
    expect(lines[0].length).toBeLessThan('[settings] repaired parts='.length + 45);
    expect(lines[0]).toContain('…');

    const s2 = createIosLikeStorage();
    await s2.setItem(V2, storedText({ prey: { mouse: { count: -3 } } }));
    const h2 = createHarness({ storage: s2.restart() });
    await h2.store.loadSettings();
    expect(h2.logs).toEqual(['[settings] repaired parts=mouse.count']);
  });

  it('U3-LOG2: 投げる出し口でも、4 つの保存の関数の結果が同じ', async () => {
    const throwingSink = () => {
      throw new Error('sink');
    };
    const storage = createIosLikeStorage();
    await storage.setItem(LEGACY_SETTINGS_KEY_V1, JSON.stringify({ soundOn: false, preyCounts: { string: -2 } }));
    const store = createSettingsStore(storage.restart(), TEST_CATALOG, { logSink: throwingSink });
    const up = await store.upgradeFromV2();
    expect(up.result).toBe('converted');
    expect((await store.loadSettings()).status).toBe('ok');
    expect((await store.saveSettings(longestSettings())).ok).toBe(true);
    expect((await store.resetDeviceSettings()).ok).toBe(true);
  });

  it('U3-LOG3: 読めなかったあとの null（印のため）で出る出来事 `null_distrusted` が、1 回の読みで 1 つ', async () => {
    const storage = await launchWithUnreadableV2();
    const h = createHarness({ storage });
    await h.store.loadSettings();
    expect(h.logs.filter((l) => l.startsWith('[settings] null_distrusted'))).toHaveLength(1);
    expect(h.logs.filter((l) => l.startsWith('[settings] read_failed'))).toHaveLength(1);
  });
});

const stepOf = (kindId: string, count = 1, displaySeconds = 30) => ({ kindId, count, displaySeconds });
const ALL_SEVEN_AT_30 = TEST_CATALOG.map((k) => stepOf(k.id));

describe('V4 保存・読み直し：順番・カメラ・回数と印（BR4.1・BR4.4・BR4.6・BR4.7・BR4.8）', () => {
  it('V4-BR4.1: 新しい項目も、同じ保存のキー（nekoui.settings.v2）の 1 つの書き込みで書く。ほかのキーを書かない', async () => {
    const storage = createIosLikeStorage();
    await createHarness({ storage }).store.saveSettings(longestSettings());
    const writes = storage.calls.filter((c) => c.op === 'setItem');
    expect(writes.map((c) => c.key)).toEqual([V2]);
    expect(V2).toBe('nekoui.settings.v2');
    const parsed = JSON.parse(String(storage.disk.file(V2)).trim());
    expect(Object.keys(parsed).sort()).toEqual(['invitation', 'order', 'play', 'prey']);
  });

  it('V4-BR4.1: 書いて、起こし直して読み直すと、順番・カメラ・回数と印も、同じ設定（ok）', async () => {
    const storage = createIosLikeStorage();
    const settings = { ...longestSettings(), preyOrder: [stepOf('kedama', 3, 15), stepOf('string', 5, 120), stepOf('kedama', 1, 5)] };
    expect((await createHarness({ storage }).store.saveSettings(settings)).ok).toBe(true);
    const read = await createHarness({ storage: storage.restart() }).store.loadSettings();
    expect(read.status).toBe('ok');
    expect(read.settings).toEqual(settings);
  });

  it('V4-BR4.5: 0.3.1 までの保存（新しい項目がない文字）を読んでも、ok・知らせなし・ログなし。そのあと保存すると、新しい項目が書かれる', async () => {
    const storage = createIosLikeStorage();
    await storage.setItem(V2, padText(storedText({ prey: { bird: { selected: false } } })));
    const run = storage.restart();
    const h = createHarness({ storage: run });
    const read = await h.store.loadSettings();
    expect(read.status).toBe('ok');
    expect(read.notice).toBe(false);
    expect(h.logs).toEqual([]);
    expect(read.settings.preyOrder.map((s) => s.kindId)).toEqual(['string', 'tail', 'teaser', 'mouse', 'ball', 'kedama']);
    expect(String(run.disk.file(V2))).not.toMatch(/"order"/); // 読んだだけでは、書かない
    expect((await h.store.saveSettings(read.settings)).ok).toBe(true);
    expect(String(run.disk.file(V2))).toMatch(/"order":\[/);
    expect((await createHarness({ storage: run.restart() }).store.loadSettings()).settings).toEqual(read.settings);
  });

  it('V4-BR4.4: 空の順番を保存して読み直すと、空のまま（ok）。初めの順番に戻らない', async () => {
    const storage = createIosLikeStorage();
    const h = createHarness({ storage });
    const empty = { ...defaults(TEST_CATALOG), preyOrder: [] };
    expect(await h.store.saveSettings(empty)).toEqual({ ok: true, lastSaved: empty });
    const read = await createHarness({ storage: storage.restart() }).store.loadSettings();
    expect(read.status).toBe('ok');
    expect(read.settings.preyOrder).toEqual([]);
  });

  it('V4-BR4.4: 空の順番を保存したあとに、段を 1 つ足した設定を保存すると、その 1 段だけが書かれる', async () => {
    const storage = createIosLikeStorage();
    const h = createHarness({ storage });
    await h.store.saveSettings({ ...defaults(TEST_CATALOG), preyOrder: [] });
    await h.store.saveSettings({ ...defaults(TEST_CATALOG), preyOrder: [stepOf('mouse', 2, 10)] });
    expect((await createHarness({ storage: storage.restart() }).store.loadSettings()).settings.preyOrder).toEqual([stepOf('mouse', 2, 10)]);
  });

  it('V4-BR4.6: 15 段の順番を保存すると、14 段に整えて書く（返す設定も 14 段）。整えた所は、ログに 1 回だけ（order.length）', async () => {
    const h = createHarness();
    const fifteen = Array.from({ length: 15 }, (_, i) => stepOf(TEST_CATALOG[i % 7].id, 1 + (i % 5)));
    const out = await h.store.saveSettings({ ...defaults(TEST_CATALOG), preyOrder: fifteen });
    expect(out.ok).toBe(true);
    expect(out.lastSaved?.preyOrder).toEqual(fifteen.slice(0, 14));
    await h.store.saveSettings({ ...defaults(TEST_CATALOG), preyOrder: fifteen });
    expect(h.logs.filter((l) => l.startsWith('[settings] save_normalized'))).toEqual(['[settings] save_normalized part=order.length']);
    expect((await h.store.loadSettings()).settings.preyOrder).toEqual(fifteen.slice(0, 14));
  });

  it('V4-BR4.6: 範囲の外の匹数・時間・おかしなカメラ・回数を保存すると、整えて書く。読み直すと ok', async () => {
    const h = createHarness();
    const broken = {
      ...defaults(TEST_CATALOG),
      preyOrder: [stepOf('bird', 99, 1)],
      playPreferences: { ...defaults(TEST_CATALOG).playPreferences, cameraOn: 'yes' as unknown as boolean },
      cameraInvitation: { playCount: 5.5, legacyCameraUserMark: 'new' as const },
    };
    const out = await h.store.saveSettings(broken);
    expect(out.ok).toBe(true);
    expect(out.lastSaved?.preyOrder).toEqual([stepOf('bird', 5, 5)]);
    expect(out.lastSaved?.cameraInvitation.playCount).toBe(6);
    const read = await h.store.loadSettings();
    expect(read.status).toBe('ok');
    expect(read.settings).toEqual(out.lastSaved);
  });

  it('V4-BR4.7: いちばん大きい設定（14 段・カメラ ON・回数は上限・印）を書くと、書く文字は 1,100〜16,384 文字。読み直すと同じ（ok）', async () => {
    const storage = createIosLikeStorage();
    const h = createHarness({ storage });
    const settings = longestSettings();
    expect((await h.store.saveSettings(settings)).ok).toBe(true);
    const lengths = storage.calls.filter((c) => c.op === 'setItem' && c.key === V2).map((c) => c.length as number);
    expect(lengths).toHaveLength(1);
    expect(lengths[0]).toBeGreaterThanOrEqual(PAD_MIN_LENGTH);
    expect(lengths[0]).toBeLessThanOrEqual(16384);
    const read = await createHarness({ storage: storage.restart() }).store.loadSettings();
    expect(read.status).toBe('ok');
    expect(read.settings).toEqual(settings);
  });

  it('V4-BR4.7: 14 段の順番で、いちばん大きい設定の保存が、16,384 文字の半分に収まる（余裕がある）', async () => {
    const storage = createIosLikeStorage();
    await createHarness({ storage }).store.saveSettings(longestSettings());
    const length = (storage.calls.filter((c) => c.op === 'setItem' && c.key === V2)[0].length as number) ?? 0;
    expect(length).toBeLessThan(16384 / 2);
  });

  it('V4-BR4.7: 保存の上限を超える文字（新しい項目の文字を含む）は、読まずに unreadable。全部が初めの値（順番・回数と印も）', async () => {
    const storage = createIosLikeStorage();
    await storage.setItem(V2, storedText({ order: ALL_SEVEN_AT_30, invitation: { playCount: 9, legacyMark: 'new' } }) + ' '.repeat(16384));
    const h = createHarness({ storage: storage.restart() });
    const read = await h.store.loadSettings();
    expect(read.status).toBe('unreadable');
    expect(read.settings).toEqual(defaults(TEST_CATALOG));
    expect(read.settings.cameraInvitation.playCount).toBe(0);
  });

  it('V4-BR4.8: 書けなかったとき（回数を 1 足した設定の保存）は、最後に書けた設定（回数はそのまま）が返り、保存の中身は前のまま。投げない', async () => {
    const storage = createIosLikeStorage();
    const h = createHarness({ storage });
    const first = { ...defaults(TEST_CATALOG), cameraInvitation: { playCount: 4, legacyCameraUserMark: 'legacy' as const }, preyOrder: [stepOf('tail', 2, 20)] };
    expect((await h.store.saveSettings(first)).ok).toBe(true);
    const before = storage.disk.file(V2);
    storage.faults.rejectSet.add(V2);
    const out = await h.store.saveSettings({ ...first, cameraInvitation: { playCount: 5, legacyCameraUserMark: 'legacy' } });
    expect(out.ok).toBe(false);
    expect(out.lastSaved).toEqual(first);
    expect(out.lastSaved?.cameraInvitation.playCount).toBe(4);
    expect(storage.disk.file(V2)).toBe(before);
  });

  it('V4-BR4.8: 書けなかった回数のあと、書けるようになって、回数を足した設定を保存すると、その設定が書かれる（前の失敗が残らない）', async () => {
    const storage = createIosLikeStorage();
    const h = createHarness({ storage });
    const base = defaults(TEST_CATALOG);
    await h.store.saveSettings(base);
    storage.faults.rejectSet.add(V2);
    expect((await h.store.saveSettings({ ...base, cameraInvitation: { playCount: 1, legacyCameraUserMark: 'unmarked' } })).ok).toBe(false);
    storage.faults.rejectSet.delete(V2);
    const again = { ...base, cameraInvitation: { playCount: 2, legacyCameraUserMark: 'unmarked' as const } };
    expect(await h.store.saveSettings(again)).toEqual({ ok: true, lastSaved: again });
    expect((await createHarness({ storage: storage.restart() }).store.loadSettings()).settings.cameraInvitation.playCount).toBe(2);
  });

  it('V4-BR4.8: 続けて来た保存の頼みでは、最後の頼みの設定（回数・順番を含む）が、最後に書かれる', async () => {
    const storage = createIosLikeStorage();
    const h = createHarness({ storage });
    const mk = (n: number) => ({ ...defaults(TEST_CATALOG), cameraInvitation: { playCount: n, legacyCameraUserMark: 'new' as const }, preyOrder: [stepOf('ball', 1 + (n % 5))] });
    const results = await Promise.all([1, 2, 3, 4].map((n) => h.store.saveSettings(mk(n))));
    expect(results.every((r) => typeof r.ok === 'boolean')).toBe(true);
    const read = await createHarness({ storage: storage.restart() }).store.loadSettings();
    expect(read.settings.cameraInvitation.playCount).toBe(4);
    expect(read.settings.preyOrder).toEqual([stepOf('ball', 5)]);
  });

  it('V4-BR4.8: 読めなかった保存（読めないファイル）は、全部が初めの値（順番・カメラ・回数と印を含む）。知らせあり。投げない', async () => {
    const storage = await launchWithUnreadableV2();
    const read = await createHarness({ storage }).store.loadSettings();
    expect(read.status).toBe('unreadable');
    expect(read.notice).toBe(true);
    expect(read.settings).toEqual(defaults(TEST_CATALOG));
    expect(read.settings.preyOrder).toEqual(ALL_SEVEN_AT_30);
  });

  it('V4-BR4.9: 初めて開いた（保存がない）起動は、fresh・知らせなし・初めの値（順番は 7 段・カメラ OFF・回数 0）', async () => {
    const read = await createHarness().store.loadSettings();
    expect(read.status).toBe('fresh');
    expect(read.notice).toBe(false);
    expect(read.settings.preyOrder).toEqual(ALL_SEVEN_AT_30);
    expect(read.settings.playPreferences.cameraOn).toBe(false);
    expect(read.settings.cameraInvitation).toEqual({ playCount: 0, legacyCameraUserMark: 'unmarked' });
  });

  it('V4-BR5.1: 回数と印（上限の 99,999・「そうでない」）を保存して読み直すと、同じ。範囲の外の回数を読んだログに、値の文字が出ない', async () => {
    const storage = createIosLikeStorage();
    const s = { ...defaults(TEST_CATALOG), cameraInvitation: { playCount: 99999, legacyCameraUserMark: 'new' as const } };
    await createHarness({ storage }).store.saveSettings(s);
    expect((await createHarness({ storage: storage.restart() }).store.loadSettings()).settings.cameraInvitation).toEqual(s.cameraInvitation);
    const bad = createIosLikeStorage();
    await bad.setItem(V2, padText(storedText({ invitation: { playCount: 123456789, legacyMark: 'new' } })));
    const h = createHarness({ storage: bad.restart() });
    const read = await h.store.loadSettings();
    expect(read.settings.cameraInvitation.playCount).toBe(99999);
    expect(h.logs.join('\n')).toContain('invitation.playCount');
    expect(h.logs.join('\n')).not.toMatch(/123456789/);
  });

  it('V4-BR5.2: 印の 3 つの値を、順に保存して読み直すと、そのとおり。最後に「まだ決めていない」に戻す保存も書ける（操作では戻せないが、保存の形としては読める）', async () => {
    const storage = createIosLikeStorage();
    const h = createHarness({ storage });
    for (const mark of ['legacy', 'new', 'unmarked'] as const) {
      await h.store.saveSettings({ ...defaults(TEST_CATALOG), cameraInvitation: { playCount: 1, legacyCameraUserMark: mark } });
      expect((await createHarness({ storage: storage.restart() }).store.loadSettings()).settings.cameraInvitation.legacyCameraUserMark).toBe(mark);
    }
  });

  it('V4-BR6.1: カメラの ON・OFF を保存して読み直すと、そのとおり。ほかの遊びの設定は変わらない', async () => {
    const storage = createIosLikeStorage();
    const h = createHarness({ storage });
    const base = defaults(TEST_CATALOG);
    for (const cameraOn of [true, false]) {
      await h.store.saveSettings({ ...base, playPreferences: { ...base.playPreferences, cameraOn } });
      const read = (await createHarness({ storage: storage.restart() }).store.loadSettings()).settings;
      expect(read.playPreferences).toEqual({ ...base.playPreferences, cameraOn });
    }
  });

  it('V4-BR4.3: 読んだときの直した所のログに、保存の中身（種類の文字・匹数・時間の値）が出ない（部品の名前と番号だけ）', async () => {
    const storage = createIosLikeStorage();
    await storage.setItem(V2, padText(storedText({ order: [stepOf('SECRET-KIND-XYZ'), stepOf('string', 77777, 31337), 'SECRET-STRING', stepOf('tail')] })));
    const h = createHarness({ storage: storage.restart() });
    const read = await h.store.loadSettings();
    expect(read.status).toBe('repaired');
    expect(read.settings.preyOrder).toEqual([stepOf('string', 5, 120), stepOf('tail')]);
    const text = h.logs.join('\n');
    expect(text).toMatch(/order\.0/);
    expect(text).not.toMatch(/SECRET|77777|31337/);
  });
});
