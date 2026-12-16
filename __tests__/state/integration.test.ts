/**
 * UT-25: 本物をつなぐテスト（U3 の 8.2 の I-1〜I-7 と、U7 の I-8）。
 * **本物の U3 の SettingsStore・本物の U6 の LegacyUpgrade・`createAccountSystem`（本物の supabase-js ＋ 偽の fetch）・本物の `createAppServices`・
 * 本物の controller** を、偽の端末の保存（U3 の iOS の写し。`iosLikeStorage`）の上でつなぐ。偽物は、端末の保存・鍵置き場・暗号・乱数・通信（fetch）・
 * Apple と Google の画面・通信の有無・タイマー（動かない）だけ。本物のサーバー・実機には触れない。
 * あわせて、C-S1（包みは 1 つ・ensureMarkKey のあとに読む）と C-S3（起動の順）が、本物の部品でも守られることを見る。
 */
import { createHash, randomBytes } from 'crypto';

import { createAccountSystem } from '../../src/account';
import { createSessionStorage } from '../../src/account/sessionStorage';
import { createAccountLogPort } from '../../src/account/logPort';
import { ACCOUNT_KEY, PENDING_KEY_V2 } from '../../src/account/policy';
import { record } from '../helpers/account/recordHarness';
import { createPaddedStore, createSettingsStore, defaults } from '../../src/settings';
import type { DeviceSettings, PaddedStore } from '../../src/settings';
import { LEGACY_SETTINGS_KEY_V1, READFAIL_MARK_KEY, SETTINGS_KEY_V2 } from '../../src/settings/constants';
import { createAnnouncer } from '../../src/ui/announcer';
import { createAppController, type AppController } from '../../src/state/appController';
import { createAppServices, type AppServices } from '../../src/state/assemble';
import { createFakeKeyStore, createNodeCipher } from '../helpers/account/fakes';
import { FAKE_CONFIG, createFakeNet, json, sessionJson } from '../helpers/account/fakeNet';
import { createIosLikeStorage, type IosLikeStorage } from '../helpers/iosLikeStorage';
import { countsOf, selectedOf, TEST_CATALOG } from '../helpers/settingsHarness';
import { createFakeAppState, createFakeNetInfo, createFakePageOpener, createRecordingLogSink } from '../helpers/u7/fakePorts';
import { flush } from '../helpers/u7/services';

const V1 = LEGACY_SETTINGS_KEY_V1;
const V2 = SETTINGS_KEY_V2;

/** v0.2 の遊びの設定（v1。きれい） */
const V02_CLEAN = { preyCounts: { string: 3, tail: 2, teaser: 1, mouse: 4, bird: 5 }, idleSeconds: 60, soundOn: false, background: 'light', boredSeconds: 30, lookGraceSeconds: 300, playCapMinutes: 10 };
/** v0.2 の設定（v1）に、一部が壊れた値（ネズミの数が -3、いなくなってから終わるまでが 45） */
const V02_BROKEN = { ...V02_CLEAN, preyCounts: { ...V02_CLEAN.preyCounts, mouse: -3 }, idleSeconds: 45 };

const keysOf = (s: IosLikeStorage) => Object.keys(s.disk.manifest());
const changed = (settings: DeviceSettings, n: number): DeviceSettings => ({
  ...settings,
  playPreferences: { ...settings.playPreferences, boredSeconds: n as never },
});

type Real = {
  storage: IosLikeStorage;
  services: AppServices;
  controller: AppController;
  made: { padded: number; settingsGot: (PaddedStore | undefined)[]; accountGot: PaddedStore[] };
  order: string[];
  appState: ReturnType<typeof createFakeAppState>;
  spoken: string[];
  boot(): Promise<void>;
};

/**
 * 本物の部品を、`createAppServices`（本物の組み立て）でつなぐ。作る関数は、本物を呼ぶ包みで、作った数・渡された包みを数える。
 * 呼んだ順（引き継ぎ・設定・聞き手・確かめ・送り直し）と、保存の呼び出し（`storage.calls`）を記録する。
 */
type Shared = {
  keyStore: ReturnType<typeof createFakeKeyStore>;
  cipher: ReturnType<typeof createNodeCipher>;
  net: ReturnType<typeof createFakeNet>;
  netInfo: ReturnType<typeof createFakeNetInfo>;
};
/** 起こし直しても同じ鍵置き場・暗号・偽の通信・通信の有無を使う（暗号のログインは、同じ鍵でしか解けない） */
const newShared = (): Shared => ({ keyStore: createFakeKeyStore(), cipher: createNodeCipher(), net: createFakeNet(() => json(404, {})), netInfo: createFakeNetInfo() });

function buildReal(storage: IosLikeStorage, shared: Shared = newShared()): Real {
  const made = { padded: 0, settingsGot: [] as (PaddedStore | undefined)[], accountGot: [] as PaddedStore[] };
  const order: string[] = [];
  const { net, keyStore, cipher, netInfo } = shared;
  const lines: string[] = [];
  const accountLog = createAccountLogPort((l) => lines.push(l), () => Date.now());
  let n = 0;
  const services = createAppServices({
    platform: 'ios',
    catalog: TEST_CATALOG,
    storage,
    keys: { getAllKeys: async () => Object.keys(storage.disk.manifest()) },
    supabaseUrl: FAKE_CONFIG.url,
    account: {
      config: FAKE_CONFIG,
      platform: 'ios',
      keyStore,
      cipher,
      crypto: {
        randomHex: async (bytes) => randomBytes(bytes).toString('hex'),
        sha256Hex: async (text) => createHash('sha256').update(text).digest('hex'),
        sha256Base64Url: async (text) => createHash('sha256').update(text).digest('base64url'),
      },
      ids: { uuid: () => `launch-${(n += 1)}` },
      clock: { now: () => Date.now() },
      timer: { after: () => () => undefined },
      net: { isOnline: async () => true },
      apple: { signIn: async () => ({ type: 'cancelled' }) },
      google: { signIn: async () => ({ type: 'cancelled' }) },
      log: accountLog,
      fetch: net.fetch,
    },
    debugFlags: { load: async () => ({ cameraDebugOn: false }), save: async () => undefined },
    net: netInfo,
    cameraPermission: () => 'unreadable',
    page: { openPage: createFakePageOpener().open, isOnline: async () => true },
    log: createRecordingLogSink(),
    versionLabel: 'v0.3.0 (13)',
    factories: {
      createPaddedStore: (s) => {
        made.padded += 1;
        return createPaddedStore(s, { log: accountLog, now: () => Date.now() });
      },
      createSettingsStore: (s, catalog, options) => {
        made.settingsGot.push(options.padded);
        return createSettingsStore(s, catalog, { padded: options.padded, log: accountLog });
      },
      createAccountSystem: (deps) => {
        made.accountGot.push(deps.padded);
        return createAccountSystem(deps);
      },
    },
  });

  // 本物のメソッドを、呼んだ順を記録する包みに替える（中身は本物をそのまま呼ぶ）
  const wrap = <T extends object>(target: T, prefix: string, names: string[]) => {
    for (const name of names) {
      const original = (target as Record<string, unknown>)[name] as (...a: unknown[]) => unknown;
      (target as Record<string, unknown>)[name] = (...args: unknown[]) => {
        order.push(`${prefix}.${name}`);
        return original.apply(target, args);
      };
    }
  };
  wrap(services.padded, 'padded', ['ensureMarkKey']);
  wrap(services.legacyUpgrade, 'legacy', ['run']);
  wrap(services.settings, 'settings', ['loadSettings', 'upgradeFromV2']);
  wrap(services.account, 'account', ['onDeviceDeleted', 'checkOnOpen']);
  wrap(services.records, 'records', ['startAutoRetry']);

  const appState = createFakeAppState();
  const spoken: string[] = [];
  const controller = createAppController(services, createAnnouncer({ speak: (t) => void spoken.push(t) }), {
    appState: { currentState: 'active', addEventListener: (_t, l) => appState.addEventListener('change', l as never) },
  });
  return {
    storage,
    services,
    controller,
    made,
    order,
    appState,
    spoken,
    async boot() {
      await controller.boot();
      // 最初の状態の知らせ（ready）まで待つ。時計では待たない（偽物の連なりを進めるだけ）
      for (let i = 0; i < 50 && !controller.getSlice('screen').ready; i += 1) await flush();
      await services.account.settled();
      await flush();
    },
  };
}

/** 保存の中身（ディスクのファイルと表）の文字。「変わらない」を見るため */
const diskDump = (s: IosLikeStorage, key: string) => s.disk.file(key) ?? s.disk.manifest()[key] ?? null;

describe('C-S1・C-S3（本物の部品）：包みは 1 つ・ensureMarkKey のあとに読む・起動の順', () => {
  it('C-S1: 本物の組み立てで、包みを作った数が 1。本物の U3 の設定の保存と、本物の U6 の組み立てが、同じ物を受ける', () => {
    const r = buildReal(createIosLikeStorage());
    expect(r.made.padded).toBe(1);
    expect(r.made.settingsGot).toEqual([r.services.padded]);
    expect(r.made.accountGot).toEqual([r.services.padded]);
    expect(r.made.settingsGot[0]).toBe(r.made.accountGot[0]);
  });

  it('C-S1: 組み立てただけでは、端末の保存に何も読み書きしない（読むのは、起動の順のあと）', () => {
    const storage = createIosLikeStorage();
    buildReal(storage);
    expect(storage.calls).toEqual([]);
  });

  it('C-S1: ensureMarkKey（印のキー）が終わるまで、設定の保存も、U6 の状態も、一度も読まない。終わると始まる', async () => {
    const storage = createIosLikeStorage();
    await storage.setItem(V1, JSON.stringify(V02_CLEAN));
    const live = storage.restart();
    const release = live.hold(); // これ以降の保存の呼び出しを止める（最初の 1 つ＝印のキーの確かめも）
    const r = buildReal(live);
    const booting = r.controller.boot();
    for (let i = 0; i < 10; i += 1) await flush();
    // 止めている間に、保存に来た呼び出しは、印のキーだけ（設定・状態・引き継ぎ・ログインのキーには、一度も来ていない）
    const keysSeen = new Set(live.calls.map((c) => c.key));
    expect([...keysSeen].every((k) => k === READFAIL_MARK_KEY)).toBe(true);
    expect(r.order).toEqual(['padded.ensureMarkKey']);
    release();
    await booting;
    for (let i = 0; i < 50 && !r.controller.getSlice('screen').ready; i += 1) await flush();
    const first = (key: string) => live.calls.findIndex((c) => c.key === key);
    expect(first(READFAIL_MARK_KEY)).toBeGreaterThanOrEqual(0);
    for (const key of [V1, V2, ACCOUNT_KEY]) {
      const i = first(key);
      if (i >= 0) expect(first(READFAIL_MARK_KEY)).toBeLessThan(i);
    }
  });

  it('C-S3: 新しく入れた端末（v0.2 の保存がない）の順：引き継ぎは何もせず、読み替え（upgradeFromV2）は走らない。ほかの順は同じ', async () => {
    const r = buildReal(createIosLikeStorage());
    await r.boot();
    expect(r.order).toEqual([
      'padded.ensureMarkKey',
      'legacy.run',
      'settings.loadSettings',
      'account.onDeviceDeleted',
      'account.checkOnOpen',
      'records.startAutoRetry',
    ]);
    expect(r.controller.getSlice('screen').ready).toBe(true);
  });

  it('C-S3: 新しく入れた端末（アカウントもメモもない）では、片付け中（cleanupPending）が偽。S0 が出て、M54 の帯は出ない（本物の U6 の最初の起動）', async () => {
    const r = buildReal(createIosLikeStorage());
    await r.boot();
    const { account, screen } = r.controller.getState();
    expect(account.account).toMatchObject({ readStatus: 'ok', phase: 'not_started', cleanupPending: false });
    expect(screen.route).toBe('welcome');
    // 読み直しや前面・通信の知らせを重ねても、片付け中にならない
    r.appState.emit('background');
    r.appState.emit('active');
    await r.services.account.settled();
    await flush();
    expect(r.controller.getState().account.account.cleanupPending).toBe(false);
    expect(r.controller.getState().screen.route).toBe('welcome');
  });

  it('C-S3: 起動の順は、印のキー → 引き継ぎ（中で U3 の読み替え）→ 設定 → 聞き手の登録 → 開いたときの確かめ → 30 秒ごとの送り直し（v0.2 の保存がある端末。本物の部品を、記録する包みで見た）', async () => {
    const seed = createIosLikeStorage();
    await seed.setItem(V1, JSON.stringify(V02_CLEAN));
    const r = buildReal(seed.restart());
    await r.boot();
    expect(r.order).toEqual([
      'padded.ensureMarkKey',
      'legacy.run',
      'settings.upgradeFromV2', // 本物の引き継ぎの中で、U3 の読み替えが呼ばれる
      'settings.loadSettings',
      'account.onDeviceDeleted',
      'account.checkOnOpen',
      'records.startAutoRetry',
    ]);
    expect(r.controller.getSlice('screen').ready).toBe(true);
  });

  it('C-S3: 聞き手（onDeviceDeleted）の登録は、開いたときの確かめ（checkOnOpen）より先。起動は 1 回だけで、2 回目の boot では何も増えない', async () => {
    const seed = createIosLikeStorage();
    await seed.setItem(V1, JSON.stringify(V02_CLEAN));
    const r = buildReal(seed.restart());
    await r.boot();
    await r.controller.boot();
    expect(r.order.filter((x) => x === 'account.onDeviceDeleted')).toHaveLength(1);
    expect(r.order.indexOf('account.onDeviceDeleted')).toBeLessThan(r.order.indexOf('account.checkOnOpen'));
    expect(r.order.filter((x) => x === 'records.startAutoRetry')).toHaveLength(1);
  });
});

describe('UT-25: I-1〜I-7（U3 の 8.2）本物の SettingsStore・LegacyUpgrade・AppState', () => {
  const V2_MISSING = (s: IosLikeStorage) => !keysOf(s).includes(V2);

  it('I-1: v1 に、一部が壊れた設定。AppState が最初に持つ設定は、読み替えた設定で notice = true。読み直したあとも、画面の知らせは true のまま。v1 が取り除かれ、v2 がある', async () => {
    const storage = createIosLikeStorage();
    await storage.setItem(V1, JSON.stringify(V02_BROKEN));
    const r = buildReal(storage.restart());
    await r.boot();
    const play = r.controller.getSlice('play').settings;
    expect(play).not.toEqual(defaults(TEST_CATALOG)); // 初めの値ではなく、読み替えた設定
    expect(countsOf(play).mouse).toBeGreaterThan(0); // -3 は、そのまま使わない
    expect(r.controller.getSlice('screen').notices).toEqual({ S7: true, S8: true, S9: true });
    // 保存し直したあとの読み直しは、知らせなしを返す。それでも、画面の知らせは消さない（R-09 の形）
    const again = await r.services.settings.loadSettings();
    expect(again.notice).toBe(false);
    expect(r.controller.getSlice('screen').notices).toEqual({ S7: true, S8: true, S9: true });
    expect(keysOf(r.storage)).not.toContain(V1);
    expect(keysOf(r.storage)).toContain(V2);
  });

  it('I-2: v1 はきれい。v2 に書けない偽物。設定は、読み替えた値（初めの値ではない）。v1 が残る。引き継ぎの印がない。保存の中に v2 がない', async () => {
    const storage = createIosLikeStorage();
    await storage.setItem(V1, JSON.stringify(V02_CLEAN));
    const live = storage.restart();
    live.faults.rejectSet.add(V2);
    const r = buildReal(live);
    await r.boot();
    const play = r.controller.getSlice('play').settings;
    expect(play).not.toEqual(defaults(TEST_CATALOG));
    expect(play.playPreferences.soundOn).toBe(false); // v0.2 の値
    expect(keysOf(live)).toContain(V1);
    expect(r.services.legacyUpgrade.marker()?.status).not.toBe('completed'); // 印は「始めた」まで（終わった印がない）
    expect(V2_MISSING(live)).toBe(true);
  });

  it('I-3: I-2 のあと、偽物を書ける状態にして、同じ保存でもう一度起動。設定は I-2 と同じ。v2 がある。v1 が取り除かれる。印がある。3 回目の起動では、読み替えを走らせない', async () => {
    const storage = createIosLikeStorage();
    await storage.setItem(V1, JSON.stringify(V02_CLEAN));
    const first = storage.restart();
    first.faults.rejectSet.add(V2);
    const r1 = buildReal(first);
    await r1.boot();
    const settings1 = r1.controller.getSlice('play').settings;

    const second = first.restart(); // 書ける状態（偽物の失敗は、起こし直すと消える）
    const r2 = buildReal(second);
    await r2.boot();
    // U4：新しく入れた端末（アカウントがない）なので、起動で印が「そうでない」になる。それ以外は I-2 と同じ
    const marked = { ...settings1, cameraInvitation: { ...settings1.cameraInvitation, legacyCameraUserMark: 'new' as const } };
    expect(r2.controller.getSlice('play').settings).toEqual(marked);
    for (let i = 0; i < 10; i += 1) await flush();
    await r2.services.padded.whenMarksSettled();
    expect(keysOf(second)).toContain(V2);
    expect(keysOf(second)).not.toContain(V1);
    expect(r2.services.legacyUpgrade.marker()?.status).toBe('completed'); // 終わった印がある

    const third = second.restart();
    const r3 = buildReal(third);
    // 3 回目：LegacyUpgrade は、設定の読み替え（upgradeFromV2）を走らせない
    await r3.boot();
    expect(r3.order).not.toContain('settings.upgradeFromV2');
    expect(r3.controller.getSlice('play').settings).toEqual(marked); // 印は、保存に書かれている（もう決め直さない）
  });

  it('I-4: v1 を読めない偽物。設定は初めの値で notice = true（知らせなしの初めの値にならない）。v2 に何も書かれない。v1 が残る。印がない。偽物を直して起動すると、I-3 と同じに読み替わる', async () => {
    const storage = createIosLikeStorage();
    await storage.setItem(V1, JSON.stringify(V02_CLEAN));
    const bad = storage.restart();
    bad.faults.rejectGet.add(V1);
    const r1 = buildReal(bad);
    await r1.boot();
    expect(r1.controller.getSlice('play').settings).toEqual(defaults(TEST_CATALOG));
    expect(r1.controller.getSlice('screen').notices).toEqual({ S7: true, S8: true, S9: true });
    expect(V2_MISSING(bad)).toBe(true);
    expect(keysOf(bad)).toContain(V1);
    expect(r1.services.legacyUpgrade.marker()?.status).not.toBe('completed');

    const fixed = bad.restart();
    const r2 = buildReal(fixed);
    await r2.boot();
    expect(r2.controller.getSlice('play').settings).not.toEqual(defaults(TEST_CATALOG));
    expect(r2.controller.getSlice('play').settings.playPreferences.soundOn).toBe(false);
    expect(keysOf(fixed)).toContain(V2);
    expect(keysOf(fixed)).not.toContain(V1);
    expect(r2.services.legacyUpgrade.marker()?.status).toBe('completed');
  });

  it('I-5: I-2 のあと、書ける状態にして、飼い主が設定を変えて保存。もう一度起動しても、飼い主の設定のまま。v2 が変わらない。v1 は残る', async () => {
    const storage = createIosLikeStorage();
    await storage.setItem(V1, JSON.stringify(V02_CLEAN));
    const first = storage.restart();
    first.faults.rejectSet.add(V2);
    const r1 = buildReal(first);
    await r1.boot();

    const second = first.restart();
    // 2 回目の起動の前に、飼い主が設定を変える（読み替えが走る前の端末では、起動の中で決まる）。ここでは、読み替えの前に v2 へ飼い主の設定を置く
    const r2 = buildReal(second);
    await r2.boot();
    const mine = changed(r2.controller.getSlice('play').settings, 120);
    r2.controller.setScreenPresence('S9', true);
    r2.controller.updateSettings(mine, 'S9', 'boredSeconds');
    for (let i = 0; i < 10; i += 1) await flush();
    await r2.services.padded.whenMarksSettled();
    const v2Before = diskDump(second, V2);

    const third = second.restart();
    const r3 = buildReal(third);
    await r3.boot();
    expect(r3.controller.getSlice('play').settings).toEqual(mine);
    expect(diskDump(third, V2)).toBe(v2Before);
  });

  it('I-6: v1 も v2 もない（新しく入れた）。設定は初めの値で notice = false。知らせなしの初めの値になるのは、この道だけ。保存に書くのは、起動の印（「そうでない」）だけ（U4）', async () => {
    const storage = createIosLikeStorage();
    const r = buildReal(storage.restart());
    await r.boot();
    // U4：アカウントがない端末なので、起動で印が「そうでない」になる（ほかは、初めの値のまま）
    const fresh = defaults(TEST_CATALOG);
    expect(r.controller.getSlice('play').settings).toEqual({ ...fresh, cameraInvitation: { ...fresh.cameraInvitation, legacyCameraUserMark: 'new' } });
    expect(r.controller.getSlice('screen').notices).toEqual({ S7: false, S8: false, S9: false });
    for (let i = 0; i < 10; i += 1) await flush();
    await r.services.padded.whenMarksSettled();
    expect(keysOf(r.storage)).toContain(V2); // 印だけを書いた保存
    expect(keysOf(r.storage)).not.toContain(V1);
    const loaded = await r.services.settings.loadSettings();
    expect(loaded.status).toBe('ok');
    expect(loaded.settings.cameraInvitation).toEqual({ playCount: 0, legacyCameraUserMark: 'new' });
  });

  it('I-7: 読み替えは書けたが、v1 を取り除けない偽物。飼い主が設定を変えて保存し、もう一度起動すると、印があるので、読み替えは走らず、飼い主の設定のまま', async () => {
    const storage = createIosLikeStorage();
    await storage.setItem(V1, JSON.stringify(V02_CLEAN));
    const first = storage.restart();
    first.faults.rejectRemove.add(V1);
    const r1 = buildReal(first);
    await r1.boot();
    expect(keysOf(first)).toContain(V2); // 読み替えは書けた
    expect(keysOf(first)).toContain(V1); // v1 は取り除けていない
    expect(r1.services.legacyUpgrade.marker()?.status).toBe('completed'); // それでも、設定の分は終わっている（印がある）
    const mine = changed(r1.controller.getSlice('play').settings, 120);
    r1.controller.setScreenPresence('S9', true);
    r1.controller.updateSettings(mine, 'S9', 'boredSeconds');
    for (let i = 0; i < 10; i += 1) await flush();
    await r1.services.padded.whenMarksSettled();

    const second = first.restart();
    const r2 = buildReal(second);
    await r2.boot();
    expect(r2.order).not.toContain('settings.upgradeFromV2');
    expect(r2.controller.getSlice('play').settings).toEqual(mine);
  });
});

describe('UT-25: I-8（U7）アカウントの状態が unreadable で、設定は読めている', () => {
  it('アカウントの状態のキーを読めない起動：route は unreadable（S0 にも S2 にも進まない）。設定は読めていて、設定の知らせ（M32 の印）は保たれる。書く関数は U6 を呼ばない', async () => {
    const storage = createIosLikeStorage();
    await storage.setItem(V1, JSON.stringify(V02_BROKEN)); // 設定の知らせ（notice = true）を作る
    const live = storage.restart();
    live.faults.rejectGet.add(ACCOUNT_KEY);
    const r = buildReal(live);
    await r.boot();
    expect(r.controller.getSlice('account').account.readStatus).toBe('unreadable');
    expect(r.controller.getSlice('screen').route).toBe('unreadable');
    expect(r.controller.getSlice('play').settings).not.toEqual(defaults(TEST_CATALOG));
    expect(r.controller.getSlice('screen').notices).toEqual({ S7: true, S8: true, S9: true });
    // 読めなかった間は、書く関数が U6 を呼ばない
    const spy = jest.spyOn(r.services.account, 'start');
    await r.controller.start();
    expect(spy).not.toHaveBeenCalled();
  });

  it('保存が直って中身が無事なら、アプリを開き直すと、印が自動で外れて、読めた状態で始まる（失ったことを認めなくてよい。U6 の GR13-d：iOS では「次の起動」）', async () => {
    const seed = createIosLikeStorage();
    const r0 = buildReal(seed);
    await r0.services.padded.ensureMarkKey();
    await r0.services.padded.write(ACCOUNT_KEY, JSON.stringify({ phase: 'not_started' })); // 状態が保存にある端末
    await r0.services.padded.whenMarksSettled();

    const broken = seed.restart();
    broken.faults.rejectGet.add(ACCOUNT_KEY); // その起動だけ、読めない
    const r1 = buildReal(broken);
    await r1.boot();
    expect(r1.controller.getSlice('screen').route).toBe('unreadable');
    expect(r1.controller.getSlice('account').storageKinds).toEqual(['state']);

    const fixed = broken.restart(); // 保存が直った。同じ端末で、アプリを開き直す
    const r2 = buildReal(fixed);
    await r2.boot();
    expect(r2.controller.getSlice('account').account.readStatus).toBe('ok');
    expect(r2.controller.getSlice('account').storageKinds).toEqual([]);
    expect(r2.controller.getSlice('screen').route).toBe('welcome'); // 中身（not_started）が、そのまま読めた
    expect(r2.services.padded.health()).toEqual([]); // 印は、自動で外れている
  });

  /** 記録を 1 件、端末に置いた保存から始め、その起動だけ記録のキーを読めなくして、起動した形（本物の RecordSync） */
  async function recordsBrokenThisLaunch() {
    const seed = createIosLikeStorage();
    const r0 = buildReal(seed);
    await r0.services.padded.ensureMarkKey();
    await r0.services.records.saveRecord(record('c1')); // 通信もログインもない → 端末に置く（kept）
    await r0.services.padded.whenMarksSettled();
    expect(r0.services.records.pendingRecords().map((p) => p.clientId)).toEqual(['c1']);
    const broken = seed.restart();
    broken.faults.rejectGet.add(PENDING_KEY_V2);
    const r1 = buildReal(broken);
    await r1.boot();
    await r1.services.records.init();
    expect(r1.services.records.status().blocked).toBe(true);
    broken.faults.rejectGet.delete(PENDING_KEY_V2); // 同じ起動の中で、保存が直る
    return r1;
  }
  const ids = (r: Real) => r.services.records.pendingRecords().map((p) => p.clientId);

  it('記録（records）：保存が直ったあと、読み直しの機会（retry）を 1 回挟むと、無事な記録がメモリに戻り、「認める」でも消えない。印も外れる', async () => {
    const r1 = await recordsBrokenThisLaunch();
    await r1.services.records.retry();
    expect(ids(r1)).toEqual(['c1']); // 読み直しで戻った
    expect(await r1.services.records.acknowledgeLoss()).toEqual({ ok: true });
    expect(ids(r1)).toEqual(['c1']); // 認めても消えない
    expect(r1.services.records.status().blocked).toBe(false);
  });

  it('記録（records）：読み直しの機会を挟まずに「認める」と、保存が直っていて無事だった記録も、失う（メモリに戻っていないため）', async () => {
    const r1 = await recordsBrokenThisLaunch();
    expect(ids(r1)).toEqual([]); // まだ戻っていない
    expect(await r1.services.records.acknowledgeLoss()).toEqual({ ok: true });
    expect(ids(r1)).toEqual([]); // 無事だった c1 は、書き直した（空の）記録で上書きされた
  });

  /** 状態と記録の両方が、その起動だけ読めない形（読めなかった画面。種類は state と records）。記録は 1 件（c1）。controller は本物 */
  async function stateAndRecordsBroken() {
    const seed = createIosLikeStorage();
    const r0 = buildReal(seed);
    await r0.services.padded.ensureMarkKey();
    await r0.services.padded.write(ACCOUNT_KEY, JSON.stringify({ phase: 'not_started' }));
    await r0.services.records.saveRecord(record('c1'));
    await r0.services.padded.whenMarksSettled();
    const broken = seed.restart();
    broken.faults.rejectGet.add(ACCOUNT_KEY);
    broken.faults.rejectGet.add(PENDING_KEY_V2);
    const r = buildReal(broken);
    await r.boot();
    await r.services.records.init();
    expect(r.controller.getSlice('screen').route).toBe('unreadable');
    expect(r.services.account.storageHealth().kinds.map((k) => k.kind).sort()).toEqual(['records', 'state']);
    return { r, broken };
  }

  it('records を手放す（controller の acknowledgeLoss）：保存が直っていれば、手放す前の読み直し（retry）で、無事な記録が残る（挟むと残る）', async () => {
    const { r, broken } = await stateAndRecordsBroken();
    broken.faults.rejectGet.delete(PENDING_KEY_V2); // 記録の保存だけ、同じ起動の中で直る（状態は、読めないまま）
    const result = await r.controller.acknowledgeLoss('records');
    expect(result).toEqual({ ok: true });
    expect(ids(r)).toEqual(['c1']); // 無事な記録が残った
    expect(r.services.records.status().blocked).toBe(false);
    expect(r.controller.getSlice('screen').route).toBe('unreadable'); // 状態は、まだ読めない（records だけを手放した）
  });

  it('records を手放す：読み直しても読めないまま（保存が直っていない）なら、今までどおり手放しに進む（読めなかった分は、戻らない）', async () => {
    const { r } = await stateAndRecordsBroken(); // 記録のキーは、読めないまま
    const result = await r.controller.acknowledgeLoss('records');
    expect(result).toEqual({ ok: true });
    expect(ids(r)).toEqual([]);
    expect(r.services.records.status().blocked).toBe(false); // 印は外れた（手放せた）
  });

  it('開き直しても読めない形（保存の中身がなくなっていた）：印の「null の数」が 1 になり、storageHealth に出る。開き直しで直る形（0）と見分けられる', async () => {
    const seed = createIosLikeStorage();
    const r0 = buildReal(seed);
    await r0.services.padded.ensureMarkKey();
    await r0.services.padded.write(ACCOUNT_KEY, JSON.stringify({ phase: 'not_started' }));
    await r0.services.padded.whenMarksSettled();

    const first = seed.restart();
    first.faults.rejectGet.add(ACCOUNT_KEY); // 1 回目の起動：読めない（印が付く。null の数 0）
    const r1 = buildReal(first);
    await r1.boot();
    expect(r1.services.account.storageHealth().kinds).toEqual([{ kind: 'state', nulls: 0 }]);

    const second = first.restart();
    second.loseFile(ACCOUNT_KEY); // 2 回目の起動：保存の中身がなくなっている（表にはある）
    const r2 = buildReal(second);
    await r2.boot();
    expect(r2.controller.getSlice('screen').route).toBe('unreadable');
    expect(r2.services.account.storageHealth().kinds).toEqual([{ kind: 'state', nulls: 1 }]); // 開き直しても、読めなかった
  });

  it('本物の U6 の設計：読めなかったキーは「印」が付き、同じ起動の中では、保存が読めるようになっても、読み直し（reread）では戻らない。同じ起動の中の出口は、失ったことを認める（acknowledgeLoss(state)）だけ', async () => {
    const storage = createIosLikeStorage();
    const live = storage.restart();
    live.faults.rejectGet.add(ACCOUNT_KEY);
    const r = buildReal(live);
    await r.boot();
    expect(r.controller.getSlice('screen').route).toBe('unreadable');
    expect(r.controller.getSlice('account').storageKinds).toEqual(['state']);
    live.faults.rejectGet.delete(ACCOUNT_KEY); // 保存が読めるようになる
    await r.controller.rereadAccountState();
    await r.services.account.settled();
    // 本物の U6 は、印の付いたキーを、読み直しでは戻さない（読めなかった画面のまま。M46 の印）
    expect(r.controller.getSlice('screen').route).toBe('unreadable');
    expect(r.controller.getSlice('account').rereadFailed).toBe(true);
    // 出口：失ったことを認める（読めなかった画面からだけ。1 回の押しで U6 を 1 回）
    const acknowledged = await r.controller.acknowledgeLoss('state');
    await r.services.account.settled();
    for (let i = 0; i < 50 && r.controller.getSlice('screen').route === 'unreadable'; i += 1) await flush();
    expect(acknowledged).toEqual({ ok: true });
    expect(r.controller.getSlice('screen').route).toBe('welcome'); // not_started
    expect(r.controller.getSlice('account')).toMatchObject({ acknowledging: false, acknowledgeFailed: false, storageKinds: [] });
  });
});

describe('UT-25: I-9（U7 の R-08）止めが外れる道を、本物の U6 で通す', () => {
  const OWNER = 'user-a';
  const goneReply = () => json(200, { ok: false, error: { kind: 'account_gone' } });
  const isOps = (url: string) => url.includes('/functions/v1/account-ops');
  const userReply = () => json(200, { id: OWNER, aud: 'authenticated', role: 'authenticated', is_anonymous: true, app_metadata: {}, user_metadata: {}, identities: [], created_at: '2026-01-01T00:00:00Z' });
  /** 入口の関数（account-ops）への頼みの答えを `ops` で決め、ユーザーを読む頼み（つながりの読み直し）には、匿名のユーザーを返す */
  const respond = (ops: () => Response | Error) => (req: { url: string }) => (isOps(req.url) ? ops() : req.url.includes('/auth/v1/user') ? userReply() : json(404, {}));
  const NOTE = { kind: 'delete', state: 'unsettled', startedAt: 1, fromUserId: OWNER, launchId: 'older-launch' };

  /** 端末の写し：ログインと状態（anonymous か、決まっていない消すメモつき）を、本物の保存の部品で置く */
  async function seedDevice(shared: Shared, state: Record<string, unknown>) {
    const seed = createIosLikeStorage();
    const r0 = buildReal(seed, shared);
    await r0.services.padded.ensureMarkKey();
    const sessions = createSessionStorage({
      padded: r0.services.padded,
      keyStore: shared.keyStore,
      cipher: shared.cipher,
      log: createAccountLogPort(() => undefined, () => Date.now()),
    });
    await sessions.write(sessionJson(Date.now(), 3600, { userId: OWNER }));
    await r0.services.padded.write(ACCOUNT_KEY, JSON.stringify(state));
    await r0.services.padded.whenMarksSettled();
    return seed;
  }

  it('R-08：読めない起動 →「アカウントがない」→「もう一度」で読めたがメモを確かめられない（M54）→ 通信が戻る（reread が 1 回）→ メモが決まり、止めが外れて、M54 が消える。S0 に戻る', async () => {
    const shared = newShared();
    shared.net.setHandler(respond(goneReply));
    const seed = await seedDevice(shared, { phase: 'anonymous', userId: OWNER, operationNote: NOTE });
    const broken = seed.restart();
    broken.faults.rejectGet.add(ACCOUNT_KEY); // この起動だけ、状態を読めない
    const r = buildReal(broken, shared);
    const reread = jest.spyOn(r.services.account, 'reread');
    await r.boot();
    expect(r.controller.getSlice('account').account).toMatchObject({ readStatus: 'unreadable', phase: 'gone', cleanupPending: true }); // 「アカウントがない」を受けた

    // 「もう一度」：保存が読めるようになった。メモのアカウントを確かめる通信が落ちる
    broken.faults.rejectGet.delete(ACCOUNT_KEY);
    shared.net.setHandler(respond(() => new Error('offline')));
    await r.controller.rereadAccountState();
    await r.services.account.settled();
    await flush();
    expect(r.controller.getSlice('account').account).toMatchObject({ readStatus: 'ok', phase: 'gone', cleanupPending: true }); // M54（止め）のまま
    expect(r.controller.getSlice('screen').route).toBe('welcome');

    // 通信が戻る：通信が戻った知らせで、reread が 1 回。メモのアカウントは「もうない」
    shared.net.setHandler(respond(goneReply));
    const before = reread.mock.calls.length;
    shared.netInfo.setOnline(false);
    shared.netInfo.setOnline(true);
    for (let i = 0; i < 20; i += 1) await flush();
    await r.services.account.settled();
    expect(reread.mock.calls.length).toBe(before + 1);
    expect(r.controller.getSlice('account').account).toMatchObject({ phase: 'not_started', cleanupPending: false }); // 止めが外れた：S0（M54 は消える）
    expect((r.controller.getSlice('account').account as { operationNote?: unknown }).operationNote).toBeUndefined();
    expect(r.controller.getSlice('screen').route).toBe('welcome');
  });

  it('R-08（形 (a)）：保存が not_started で、残っているログインは死んでいる：止めが外れ、ログインが消えて、S0 のまま。止まり続けない', async () => {
    const shared = newShared();
    shared.net.setHandler(respond(goneReply));
    const seed = await seedDevice(shared, { phase: 'not_started' });
    const broken = seed.restart();
    broken.faults.rejectGet.add(ACCOUNT_KEY);
    const r = buildReal(broken, shared);
    await r.boot();
    expect(r.controller.getSlice('account').account).toMatchObject({ readStatus: 'unreadable', cleanupPending: true });
    broken.faults.rejectGet.delete(ACCOUNT_KEY);
    await r.controller.rereadAccountState();
    for (let i = 0; i < 20; i += 1) await flush();
    await r.services.account.settled();
    const account = r.controller.getSlice('account').account;
    expect(account).toMatchObject({ readStatus: 'ok', cleanupPending: false });
    expect(account.phase).toBe('not_started'); // 表にない gone を書いていない
    const sessions = createSessionStorage({ padded: r.services.padded, keyStore: shared.keyStore, cipher: shared.cipher, log: createAccountLogPort(() => undefined, () => Date.now()) });
    expect((await sessions.read()).status).toBe('none'); // 死んだログインを消した
    expect(r.controller.getSlice('screen').route).toBe('welcome');
  });
});

