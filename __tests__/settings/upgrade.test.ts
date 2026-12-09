/**
 * v0.2 からの読み替え（WF5。BR10.1〜BR10.9。SD1〜SD3）。T01・T05・T06・R07-g と、機能の仕様の 9 章の BR10 の行。
 */
import { LEGACY_SETTINGS_KEY_V1, READFAIL_MARK_KEY, SETTINGS_KEY_V2 } from '../../src/settings/constants';
import { defaults } from '../../src/settings/defaults';
import { convertLegacy } from '../../src/settings/legacy';
import { decideStartupSettings } from '../../src/settings/startup';
import { createIosLikeStorage, countCalls, setOrder, type IosLikeStorage } from '../helpers/iosLikeStorage';
import { countsOf, createHarness, longestSettings, selectedOf, selectedTotal, shortestSettings, TEST_CATALOG } from '../helpers/settingsHarness';

const V1 = LEGACY_SETTINGS_KEY_V1;
const V2 = SETTINGS_KEY_V2;

/** v0.2 の保存（キー v1）を用意して、起こし直した偽物を返す */
async function withV1(value: unknown, extra?: (s: IosLikeStorage) => Promise<void>): Promise<IosLikeStorage> {
  const storage = createIosLikeStorage();
  await storage.setItem(V1, typeof value === 'string' ? value : JSON.stringify(value));
  if (extra) await extra(storage);
  return storage.restart();
}

const V02_PLAY = { idleSeconds: 60, soundOn: false, background: 'light', boredSeconds: 30, lookGraceSeconds: 300, playCapMinutes: 10 };

describe('U3 読み替えの結果（BR10。例 1・例 2）', () => {
  it('U3-BR10.1: v0.2 の保存がないと、何も書かず no_legacy（もう読み替えた設定を、初めの値で上書きしない）', async () => {
    const storage = createIosLikeStorage();
    const h = createHarness({ storage });
    expect(await h.store.upgradeFromV2()).toEqual({ result: 'no_legacy', legacyRemoved: false });
    expect(setOrder(storage)).toEqual([]);
  });

  it('U3-BR10.3: 例 1（5 種類を 10 匹ずつ）は 10・10・10・9・9・1・1 になり、遊びの 5 つの値が v0.2 と同じで、途切れの値がない。v2 を書いて v1 を取り除く', async () => {
    const storage = await withV1({ preyCounts: { string: 10, tail: 10, teaser: 10, mouse: 10, bird: 10 }, ...V02_PLAY });
    const h = createHarness({ storage });
    const out = await h.store.upgradeFromV2();
    expect(out.result).toBe('converted');
    expect(out.legacyRemoved).toBe(true);
    const read = out.readResult;
    expect(read?.status).toBe('ok');
    expect(read?.notice).toBe(false);
    expect(Object.values(countsOf(read!.settings))).toEqual([10, 10, 10, 9, 9, 1, 1]);
    expect(Object.values(selectedOf(read!.settings))).toEqual([true, true, true, true, true, true, true]);
    // U1（v0.4.0）：カメラ（cameraOn。初め OFF）が足されたので、見込みに足した（BR8.2）。v0.2 の 5 つの値は同じ
    expect(read!.settings.playPreferences).toEqual({ playCapMinutes: 10, absentEndSeconds: 60, boredSeconds: 30, soundOn: false, background: 'light', cameraOn: false });
    expect(read!.settings.preySetups[3]).toMatchObject({ intervalSec: 6, spreadSec: 2, sizeScale: 1, speedScale: 1 }); // 初めの値（BR10.6）
    expect(await storage.getItem(V1)).toBeNull();
    const loaded = await createHarness({ storage: storage.restart() }).store.loadSettings();
    expect(loaded.settings).toEqual(read!.settings);
  });

  it('U3-BR10.3: 例 2（ネズミ 25 匹・小鳥 0 匹）は、ネズミ 20・小鳥は「✓」なし・1 匹・新しい 2 種類は「✓」・1 匹。合計 37 で減らさない', async () => {
    const storage = await withV1({ preyCounts: { string: 5, tail: 5, teaser: 5, mouse: 25, bird: 0 } });
    const out = await createHarness({ storage }).store.upgradeFromV2();
    const s = out.readResult!.settings;
    expect(Object.values(countsOf(s))).toEqual([5, 5, 5, 20, 1, 1, 1]);
    expect(Object.values(selectedOf(s))).toEqual([true, true, true, true, false, true, true]);
    expect(selectedTotal(s)).toBe(37);
    expect(out.readResult!.notice).toBe(false); // 25 を 20 にするのは、知らせなし
  });

  it('U3-BR10.5: v1 に、はねるボール・けだまが 0 匹と書いてあっても（ほかの版のビルドが書いた）、読み替えの結果は変わらず「✓」・1 匹（U2 のレビュー R-02）', async () => {
    const plain = convertLegacy(JSON.stringify({ preyCounts: { string: 3, tail: 2, teaser: 0, mouse: 1, bird: 4 } }), TEST_CATALOG);
    const written = convertLegacy(JSON.stringify({ preyCounts: { string: 3, tail: 2, teaser: 0, mouse: 1, bird: 4, ball: 0, kedama: 0 } }), TEST_CATALOG);
    const bigger = convertLegacy(JSON.stringify({ preyCounts: { string: 3, tail: 2, teaser: 0, mouse: 1, bird: 4, ball: 99, kedama: -5 } }), TEST_CATALOG);
    expect(written).toEqual(plain);
    expect(bigger).toEqual(plain);
    expect(plain.result.settings.preySetups[5]).toMatchObject({ kindId: 'ball', selected: true, count: 1 });
    expect(plain.result.settings.preySetups[6]).toMatchObject({ kindId: 'kedama', selected: true, count: 1 });
  });

  it('U3-BR10.4: 5 種類とも 0 匹（v0.2 では起きないはずの保存）は、5 種類は「✓」なし・1 匹、新しい 2 種類は「✓」・1 匹', () => {
    const { result } = convertLegacy(JSON.stringify({ preyCounts: { string: 0, tail: 0, teaser: 0, mouse: 0, bird: 0 } }), TEST_CATALOG);
    expect(Object.values(selectedOf(result.settings))).toEqual([false, false, false, false, false, true, true]);
    expect(Object.values(countsOf(result.settings))).toEqual([1, 1, 1, 1, 1, 1, 1]);
  });

  it('U3-BR10.2: v0.1 のころの保存（preyCount だけ）は、5 種類に同じ数ずつ分ける（15 なら 3 匹ずつ）', () => {
    const { result } = convertLegacy(JSON.stringify({ preyCount: 15 }), TEST_CATALOG);
    expect(Object.values(countsOf(result.settings))).toEqual([3, 3, 3, 3, 3, 1, 1]);
    expect(result.status).toBe('ok');
  });

  it('U3-BR10.8: 5〜50 の 5 刻みでない preyCount（12 など）は、5 種類とも「✓」・1 匹にし、知らせを残す', () => {
    const { result } = convertLegacy(JSON.stringify({ preyCount: 12 }), TEST_CATALOG);
    expect(Object.values(countsOf(result.settings))).toEqual([1, 1, 1, 1, 1, 1, 1]);
    expect(result.notice).toBe(true);
    expect(result.status).toBe('repaired');
  });

  it('U3-BR10.5: v0.1 の preyCount が 50 のとき（10 匹ずつ＋新しい 2 種類）は、合計 52 を同じ割合で減らして 50 にする', () => {
    const { result } = convertLegacy(JSON.stringify({ preyCount: 50 }), TEST_CATALOG);
    expect(Object.values(countsOf(result.settings))).toEqual([10, 10, 10, 9, 9, 1, 1]);
  });

  it('U3-BR10.2: preyCounts も preyCount もない保存は、5 種類とも 1 匹（知らせなし）', () => {
    const { result } = convertLegacy(JSON.stringify({ soundOn: true }), TEST_CATALOG);
    expect(Object.values(countsOf(result.settings))).toEqual([1, 1, 1, 1, 1, 1, 1]);
    expect(result.notice).toBe(false);
  });

  it('U3-BR10.7: v0.1 の保存にない値（上限・飽き）は初めの値で、知らせは出さない。途切れの長さは捨てる', () => {
    const { result } = convertLegacy(JSON.stringify({ preyCount: 5, idleSeconds: 120, lookGraceSeconds: 30 }), TEST_CATALOG);
    expect(result.settings.playPreferences).toEqual({ playCapMinutes: 5, absentEndSeconds: 120, boredSeconds: 10, soundOn: true, background: 'light', cameraOn: false }); // U1（v0.4.0）：cameraOn を足した（BR8.2）。背景の保存がない v0.1 の値は初めの値。0.3.1 で初めの値が「白」になった
    expect(result.notice).toBe(false);
  });

  it('U3-BR10.8: 一部が壊れた v0.2（ネズミ −3・いなくなってから終わるまで 45）は、直して repaired・知らせあり。60 秒に合わせる', () => {
    const { result } = convertLegacy(JSON.stringify({ preyCounts: { string: 2, tail: 2, teaser: 2, mouse: -3, bird: 2 }, idleSeconds: 45 }), TEST_CATALOG);
    expect(result.status).toBe('repaired');
    expect(result.notice).toBe(true);
    expect(result.settings.preySetups[3]).toMatchObject({ selected: false, count: 1 });
    expect(result.settings.playPreferences.absentEndSeconds).toBe(60);
    expect(result.repairedParts).toEqual(expect.arrayContaining(['mouse.count', 'play.absentEndSeconds']));
  });

  it('U3-BR10.8: 数でない数は、その種類を「✓」・1 匹にする。preyCounts がまとまりでないときは 5 種類とも 1 匹で知らせあり', () => {
    const a = convertLegacy(JSON.stringify({ preyCounts: { string: 'x', tail: 3, teaser: 0, mouse: 0, bird: 0 } }), TEST_CATALOG);
    expect(a.result.settings.preySetups[0]).toMatchObject({ selected: true, count: 1 });
    expect(a.result.notice).toBe(true);
    const b = convertLegacy(JSON.stringify({ preyCounts: [1, 2, 3] }), TEST_CATALOG);
    expect(Object.values(countsOf(b.result.settings))).toEqual([1, 1, 1, 1, 1, 1, 1]);
    expect(b.result.notice).toBe(true);
  });

  it('U3-BR10.8: v0.2 の保存がまとまりとして読めない（壊れた文字・配列）ときは、全部初めの値・unreadable・知らせあり。そのまま v2 に書いて converted', async () => {
    for (const bad of ['{ broken', '[1,2]', '"x"']) {
      const storage = await withV1(bad);
      const out = await createHarness({ storage }).store.upgradeFromV2();
      expect(out.result).toBe('converted');
      expect(out.readResult?.status).toBe('unreadable');
      expect(out.readResult?.notice).toBe(true);
      expect(out.readResult?.settings).toEqual(defaults(TEST_CATALOG));
    }
  });

  it('U3-BR10.9: 同じ v0.2 の保存から 2 回走らせても、同じ答え（書けない偽物で、2 回とも failed・同じ読み替えた設定）', async () => {
    const storage = await withV1({ preyCounts: { string: 7, tail: 3, teaser: 1, mouse: 2, bird: 9 }, ...V02_PLAY });
    storage.faults.rejectSet.add(V2);
    const h = createHarness({ storage });
    const first = await h.store.upgradeFromV2();
    const second = await h.store.upgradeFromV2();
    expect(first.result).toBe('failed');
    expect(second).toEqual(first);
  });
});

describe('U3 失敗とやり直し（SD1〜SD3。T01・T05・T06）', () => {
  it('U3-T01: v1 を読めない偽物：v2 は書かれず、v1 が残り、結果は legacy_unreadable。読める偽物で走らせると、ふつうの読み替えと同じ設定', async () => {
    const storage = await withV1({ preyCounts: { string: 4, tail: 4, teaser: 4, mouse: 4, bird: 4 } });
    storage.faults.rejectGet.add(V1);
    const h = createHarness({ storage });
    const out = await h.store.upgradeFromV2();
    expect(out).toEqual({ result: 'legacy_unreadable', legacyRemoved: false });
    expect(setOrder(storage).filter((k) => k === V2)).toEqual([]);
    storage.faults.rejectGet.clear();
    expect(await storage.getItem(V1)).not.toBeNull(); // v1 が残っている
    const again = await createHarness({ storage: storage.restart() }).store.upgradeFromV2();
    const reference = await createHarness({ storage: await withV1({ preyCounts: { string: 4, tail: 4, teaser: 4, mouse: 4, bird: 4 } }) }).store.upgradeFromV2();
    expect(again.result).toBe('converted');
    expect(again.readResult?.settings).toEqual(reference.readResult?.settings);
  });

  it('U3-T05: v1 の取り除きは、いつも v2 の書き込みの成功のあと。v2 に書けないときは、取り除きを呼ばない（v1 は残る）', async () => {
    const storage = await withV1({ preyCounts: { string: 1, tail: 1, teaser: 1, mouse: 1, bird: 1 } });
    storage.faults.rejectSet.add(V2);
    const out = await createHarness({ storage }).store.upgradeFromV2();
    expect(out.result).toBe('failed');
    expect(out.readResult).toBeDefined();
    expect(storage.calls.filter((c) => c.op === 'removeItem')).toEqual([]);
    expect(await storage.getItem(V1)).not.toBeNull();
  });

  it('U3-T05: 書けたあとに取り除く。呼んだ順は、v2 の書き込み → v1 の取り除き', async () => {
    const storage = await withV1({ preyCounts: { string: 1, tail: 1, teaser: 1, mouse: 1, bird: 1 } });
    await createHarness({ storage }).store.upgradeFromV2();
    const ops = storage.calls.filter((c) => (c.op === 'setItem' && c.key === V2) || (c.op === 'removeItem' && c.key === V1)).map((c) => `${c.op}:${c.key}`);
    expect(ops).toEqual([`setItem:${V2}`, `removeItem:${V1}`]);
  });

  it('U3-T05: v1 を取り除けない偽物は converted・legacyRemoved = false（警告が出る）', async () => {
    const storage = await withV1({ preyCounts: { string: 1, tail: 1, teaser: 1, mouse: 1, bird: 1 } });
    storage.faults.rejectRemove.add(V1);
    const h = createHarness({ storage });
    const out = await h.store.upgradeFromV2();
    expect(out.result).toBe('converted');
    expect(out.legacyRemoved).toBe(false);
    expect(h.logs.some((l) => l.startsWith('[settings] legacy_remove_failed'))).toBe(true);
  });

  it('U3-T06: 失敗した起動のあとに、飼い主が保存してから読み替えを走らせると already_converted で、v2 は飼い主の設定・v1 は残る', async () => {
    const storage = await withV1({ preyCounts: { string: 6, tail: 6, teaser: 6, mouse: 6, bird: 6 } });
    storage.faults.rejectSet.add(V2);
    const h = createHarness({ storage });
    expect((await h.store.upgradeFromV2()).result).toBe('failed');
    storage.faults.rejectSet.clear();
    const owners = longestSettings();
    expect((await h.store.saveSettings(owners)).ok).toBe(true);
    const second = await h.store.upgradeFromV2();
    expect(second).toEqual({ result: 'already_converted', legacyRemoved: false });
    const loaded = await createHarness({ storage: storage.restart() }).store.loadSettings();
    expect(loaded.settings).toEqual(owners);
    expect(await storage.getItem(V1)).not.toBeNull();
  });

  it('U3-T06: converted（v1 を取り除けない）→ 設定を変えて保存 → もう一度走らせても、飼い主の設定のまま（already_converted）', async () => {
    const storage = await withV1({ preyCounts: { string: 2, tail: 2, teaser: 2, mouse: 2, bird: 2 } });
    storage.faults.rejectRemove.add(V1);
    const h = createHarness({ storage });
    expect((await h.store.upgradeFromV2()).result).toBe('converted');
    const owners = shortestSettings();
    expect((await h.store.saveSettings(owners)).ok).toBe(true);
    expect((await h.store.upgradeFromV2()).result).toBe('already_converted');
    expect((await createHarness({ storage: storage.restart() }).store.loadSettings()).settings).toEqual(owners);
  });

  it('U3-SD3: 新しいキーが壊れた中身でも、何かが入っていれば、何も書かず v1 も取り除かず already_converted', async () => {
    const storage = await withV1({ preyCounts: { string: 1, tail: 1, teaser: 1, mouse: 1, bird: 1 } }, async (s) => s.setItem(V2, '{ broken'));
    const out = await createHarness({ storage }).store.upgradeFromV2();
    expect(out.result).toBe('already_converted');
    expect(setOrder(storage)).toEqual([]);
    expect(storage.calls.filter((c) => c.op === 'removeItem')).toEqual([]);
  });

  it('U3-T12: upgradeFromV2 は v1 を 1 回読み、v1 があれば v2 を 1 回読み、v2 を多くて 1 回書き、v1 を多くて 1 回取り除く', async () => {
    const storage = await withV1({ preyCounts: { string: 1, tail: 1, teaser: 1, mouse: 1, bird: 1 } });
    await createHarness({ storage }).store.upgradeFromV2();
    expect(countCalls(storage, 'getItem', V1)).toBe(1);
    expect(countCalls(storage, 'getItem', V2)).toBe(1);
    expect(countCalls(storage, 'setItem', V2)).toBe(1);
    expect(countCalls(storage, 'removeItem', V1)).toBe(1);
    const none = createIosLikeStorage();
    await createHarness({ storage: none }).store.upgradeFromV2();
    expect(countCalls(none, 'getItem', V1)).toBe(1);
    expect(countCalls(none, 'getItem', V2)).toBe(0);
  });
});

describe('U3 R07-g：読み替えの「v2 の確かめ」の読みが失敗したとき', () => {
  it('U3-R07-g: 確かめの読みが失敗する → failed で何も書かず v1 を残す。そのあとの loadSettings は null（iOS の写し）を信じず、decideStartupSettings は読み替えた値と notice = true。v2 には何も書かれない', async () => {
    const first = createIosLikeStorage();
    await first.setItem(V1, JSON.stringify({ preyCounts: { string: 3, tail: 3, teaser: 3, mouse: 3, bird: 3 } }));
    await createHarness({ storage: first }).store.saveSettings(longestSettings()); // v2 が、ファイルに置かれている
    const run = first.restart();
    run.faults.unreadableFiles.add(V2);
    const h = createHarness({ storage: run });
    const outcome = await h.store.upgradeFromV2();
    expect(outcome.result).toBe('failed');
    expect(outcome.readResult).toBeDefined();
    expect(run.calls.filter((c) => c.op === 'setItem' && c.key === V2)).toEqual([]);
    expect(run.calls.filter((c) => c.op === 'removeItem')).toEqual([]);
    expect(await run.getItem(V1)).not.toBeNull();
    const read = await h.store.loadSettings(); // iOS の写しでは、v2 は null になる
    expect(read.status).toBe('unreadable');
    const decided = decideStartupSettings(outcome, read);
    expect(decided.settings).toEqual(outcome.readResult!.settings);
    expect(decided.notice).toBe(true);
    expect(setOrder(run).every((k) => k === READFAIL_MARK_KEY)).toBe(true);
  });
});

const stepOf = (kindId: string, count = 1, displaySeconds = 30) => ({ kindId, count, displaySeconds });
const ALL_SEVEN_AT_30 = TEST_CATALOG.map((k) => stepOf(k.id));

describe('V4 v0.2 の読み替えでも、順番を作る（BR7.2・BR7.3・BR7.4）', () => {
  it('V4-BR7.2: 例 1（5 種類を 10 匹ずつ）は、順番が 7 段。数は 5 に切りつめ（5・5・5・5・5・1・1）、時間は 30 秒', () => {
    const { result } = convertLegacy(JSON.stringify({ preyCounts: { string: 10, tail: 10, teaser: 10, mouse: 10, bird: 10 }, ...V02_PLAY }), TEST_CATALOG);
    expect(result.settings.preyOrder).toEqual([stepOf('string', 5), stepOf('tail', 5), stepOf('teaser', 5), stepOf('mouse', 5), stepOf('bird', 5), stepOf('ball'), stepOf('kedama')]);
  });

  it('V4-BR7.2: 一部の種類だけを書いた v0.2 は、書いた種類（数 1 以上）と新しい 2 種類だけが、並びの順に 1 段ずつ', () => {
    const { result } = convertLegacy(JSON.stringify({ preyCounts: { string: 3, tail: 0, mouse: 2 } }), TEST_CATALOG);
    expect(result.settings.preyOrder).toEqual([stepOf('string', 3), stepOf('mouse', 2), stepOf('ball'), stepOf('kedama')]);
  });

  it('V4-BR7.2: 5 種類とも 0 匹の v0.2 でも、新しい 2 種類（はねるボール・けだま）は「✓」なので、順番は 2 段', () => {
    const { result } = convertLegacy(JSON.stringify({ preyCounts: { string: 0, tail: 0, teaser: 0, mouse: 0, bird: 0 } }), TEST_CATALOG);
    expect(result.settings.preyOrder).toEqual([stepOf('ball'), stepOf('kedama')]);
  });

  it('V4-BR7.2: v0.1 のころの合計（25 匹）は、5 種類に 5 匹ずつ分けてから、順番にする（5 匹・新しい 2 種類は 1 匹）', () => {
    const { result } = convertLegacy(JSON.stringify({ preyCount: 25 }), TEST_CATALOG);
    expect(result.settings.preyOrder).toEqual([stepOf('string', 5), stepOf('tail', 5), stepOf('teaser', 5), stepOf('mouse', 5), stepOf('bird', 5), stepOf('ball'), stepOf('kedama')]);
  });

  it('V4-BR7.2: どちらも書いていない v0.2 は、5 種類とも 1 匹なので、順番は初めの順番と同じ。カメラ OFF・回数 0・印「まだ決めていない」', () => {
    const { result } = convertLegacy(JSON.stringify({ soundOn: true }), TEST_CATALOG);
    expect(result.settings.preyOrder).toEqual(ALL_SEVEN_AT_30);
    expect(result.settings.playPreferences.cameraOn).toBe(false);
    expect(result.settings.cameraInvitation).toEqual({ playCount: 0, legacyCameraUserMark: 'unmarked' });
  });

  it('V4-BR7.2: 読めない v0.2（JSON でない・まとまりでない）は、順番も初めの順番（BR4.9）。知らせあり', () => {
    for (const text of ['{ nope', '[1,2]', 'null']) {
      const { result } = convertLegacy(text, TEST_CATALOG);
      expect(result.status).toBe('unreadable');
      expect(result.settings).toEqual(defaults(TEST_CATALOG));
      expect(result.settings.preyOrder).toEqual(ALL_SEVEN_AT_30);
    }
  });

  it('V4-BR7.2: 読み替えて書いた新しい保存には、順番（order）がある。読み直すと同じ設定（順番も）で、v1 は取り除かれる', async () => {
    const storage = await withV1({ preyCounts: { string: 4, tail: 1, mouse: 0 } });
    const h = createHarness({ storage });
    const out = await h.store.upgradeFromV2();
    expect(out.result).toBe('converted');
    const stored = JSON.parse(String(storage.disk.file(V2)).trim());
    expect(stored.order).toEqual([stepOf('string', 4), stepOf('tail'), stepOf('ball'), stepOf('kedama')]);
    expect(await storage.getItem(V1)).toBeNull();
    const loaded = await createHarness({ storage: storage.restart() }).store.loadSettings();
    expect(loaded.status).toBe('ok');
    expect(loaded.settings).toEqual(out.readResult!.settings);
  });

  it('V4-BR7.3: 同じ v0.2 の保存からは、何度読み替えても、同じ設定（順番も）ができる', () => {
    const text = JSON.stringify({ preyCounts: { string: 7, teaser: 2, bird: 12 }, idleSeconds: 120 });
    const a = convertLegacy(text, TEST_CATALOG);
    const b = convertLegacy(text, TEST_CATALOG);
    expect(a).toEqual(b);
    expect(a.result.settings.preyOrder).toEqual([stepOf('string', 5), stepOf('teaser', 2), stepOf('bird', 5), stepOf('ball'), stepOf('kedama')]);
  });

  it('V4-BR7.3: 書けなくて止まっても、次の起動でもう一度走ると、同じ順番ができる（v1 は残り、新しい保存は 1 度も書かれない）', async () => {
    const storage = await withV1({ preyCounts: { string: 6, tail: 3 } });
    storage.faults.rejectSet.add(V2);
    const first = await createHarness({ storage }).store.upgradeFromV2();
    expect(first.result).toBe('failed');
    expect(await storage.getItem(V1)).not.toBeNull();
    storage.faults.rejectSet.delete(V2);
    const second = await createHarness({ storage: storage.restart() }).store.upgradeFromV2();
    expect(second.result).toBe('converted');
    expect(second.readResult!.settings.preyOrder).toEqual(first.readResult!.settings.preyOrder);
    expect(second.readResult!.settings.preyOrder).toEqual([stepOf('string', 5), stepOf('tail', 3), stepOf('ball'), stepOf('kedama')]);
  });

  it('V4-BR7.4: 順番を作っただけなら、読み替えは ok・知らせなし。v0.2 の中に直す所があれば、今までどおり知らせ（順番は作られる）', () => {
    const plain = convertLegacy(JSON.stringify({ preyCounts: { string: 2, tail: 2, teaser: 2, mouse: 2, bird: 2 } }), TEST_CATALOG).result;
    expect(plain.status).toBe('ok');
    expect(plain.notice).toBe(false);
    expect(plain.settings.preyOrder).toHaveLength(7);
    const broken = convertLegacy(JSON.stringify({ preyCounts: { string: 2, mouse: -3 }, idleSeconds: 45 }), TEST_CATALOG).result;
    expect(broken.status).toBe('repaired');
    expect(broken.notice).toBe(true);
    expect(broken.repairedParts.some((p) => p.startsWith('order'))).toBe(false);
    expect(broken.settings.preyOrder.map((s) => s.kindId)).toEqual(['string', 'ball', 'kedama']);
  });
});
