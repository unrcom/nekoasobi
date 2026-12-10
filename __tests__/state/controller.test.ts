/**
 * AppState の controller（`src/state/appController.ts`）：起動の順・読めなかった画面・前面と通信・遊び・操作・設定の保存・消したあと。
 * UT-03〜UT-07・UT-09〜UT-12・PT-06・PT-09〜PT-12（画面の部分を除く）・CT-01・CT-06・CT-07・CT-10・CT-12〜CT-15。
 * **UT-25 の I-1〜I-7（本物の SettingsStore・LegacyUpgrade を偽物の端末の保存でつなぐ）は、まだ作っていない**（`code-summary.md` の 3.11）。
 * 下の「起動の設定と知らせ」は、controller が `decideStartupSettings` を正しく使うことを、偽物で見るもので、U3 の I-1〜I-7 ではない。
 * 偽物だけで動かす（`helpers/u7/services.ts`）。React は使わない。時計は、偽の時計（jest の fake timers）で進める。
 */
import { NO_LEGACY_OUTCOME, defaults } from '../../src/settings';
import type { DeviceSettings, SettingsReadResult } from '../../src/settings';
import { MESSAGES } from '../../src/shell/operationMessages';
import { SCREEN_TEXT } from '../../src/shell/screenTexts';
import { TEST_CATALOG } from '../helpers/settingsHarness';
import { createRig, flush, type TestRig } from '../helpers/u7/services';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const changed = (n: number): DeviceSettings => ({
  ...defaults(TEST_CATALOG),
  playPreferences: { ...defaults(TEST_CATALOG).playPreferences, bored: n } as never,
});
const read = (status: SettingsReadResult['status'], notice: boolean): Partial<SettingsReadResult> => ({ status, notice });
/** 「この端末で消した」のあとの設定：初めの値に戻り、印だけ「そうでない」（新しく入れた端末と同じ扱い。U4 の R-01・本人の指示 2026-12-10。カメラは OFF のまま） */
const afterDeviceDeleted = (): DeviceSettings => {
  const base = defaults(TEST_CATALOG);
  return { ...base, cameraInvitation: { ...base.cameraInvitation, legacyCameraUserMark: 'new' } };
};

describe('CT-10: ・CT-12: 起動の順（C-S1・C-S3。PD5）', () => {
  it('CT-10: ensureMarkKey を止めておくと、終わるまで loadSettings も U6 の読み（reread・checkOnOpen）も 1 回も呼ばれず、終わると始まる', async () => {
    const rig = createRig();
    const hold = rig.padded.holdMarkKey();
    const booting = rig.controller.boot();
    await flush();
    expect(rig.order).toEqual(['padded.ensureMarkKey']);
    expect(rig.settings.counts.load).toBe(0);
    expect(rig.account.counts.checkOnOpen).toBeUndefined();
    hold.finish('ok');
    await booting;
    expect(rig.order.indexOf('padded.ensureMarkKey')).toBeLessThan(rig.order.indexOf('settings.loadSettings'));
    expect(rig.order.indexOf('padded.ensureMarkKey')).toBeLessThan(rig.order.indexOf('account.checkOnOpen'));
    expect(rig.settings.counts.load).toBe(1);
  });

  it('CT-10: （R-03）ensureMarkKey を止めている間に通信が切りかわっても、retry・onNetworkRestored は 0 回。起動の順が終わってから、通信の聞き耳が付く', async () => {
    const rig = createRig();
    const hold = rig.padded.holdMarkKey();
    const booting = rig.controller.boot();
    await flush();
    expect(rig.net.listenerCount()).toBe(0); // 起動の順の途中は、聞き耳がまだない
    rig.net.setOnline(false);
    rig.net.setOnline(true);
    await flush();
    expect(rig.records.counts.retry).toBe(0);
    expect(rig.account.counts.onNetworkRestored).toBeUndefined();
    hold.finish('ok');
    await booting;
    expect(rig.net.listenerCount()).toBe(1);
    expect(rig.records.counts.retry).toBe(0); // 起動の途中の知らせは受けない（開いたときの確かめと送り直しが受け持つ）
    rig.net.setOnline(false);
    rig.net.setOnline(true);
    await flush();
    expect(rig.records.counts.retry).toBe(1);
    expect(rig.account.counts.onNetworkRestored).toBe(1);
  });

  it('CT-10: （R-03）dispose のあとに起動が終わっても、通信の聞き耳を付けない', async () => {
    const rig = createRig();
    const hold = rig.padded.holdMarkKey();
    const booting = rig.controller.boot();
    await flush();
    rig.controller.dispose();
    hold.finish('ok');
    await booting;
    expect(rig.net.listenerCount()).toBe(0);
  });

  it('CT-10: ensureMarkKey が failed（印を保存できない）でも、起動は続く', async () => {
    const rig = createRig();
    const hold = rig.padded.holdMarkKey();
    const booting = rig.controller.boot();
    hold.finish('failed');
    await booting;
    expect(rig.settings.counts.load).toBe(1);
    expect(rig.order).toContain('account.checkOnOpen');
  });

  it('CT-12: 順は 引き継ぎ → 設定 → 聞き手の登録 → checkOnOpen → 送り直しを始める。聞き手は checkOnOpen より先', async () => {
    const rig = createRig();
    await rig.controller.boot();
    expect(rig.order).toEqual([
      'padded.ensureMarkKey',
      'legacy.run',
      'settings.loadSettings',
      'account.onDeviceDeleted',
      'account.checkOnOpen',
      'records.startAutoRetry',
    ]);
    expect(rig.account.deviceDeletedListenerCount()).toBe(1);
  });

  it('CT-12: 起動は 1 回だけ。2 回目の boot は何もしない（聞き手・送り直しが 2 つにならない）', async () => {
    const rig = createRig();
    await rig.controller.boot();
    await rig.controller.boot();
    expect(rig.account.deviceDeletedListenerCount()).toBe(1);
    expect(rig.records.activeAutoRetries()).toBe(1);
    expect(rig.records.counts.startAutoRetry).toBe(1);
  });
});

describe('起動の設定と知らせ（U3 の I-1〜I-7 ではない。偽物で、controller の使い方を見る。decideStartupSettings に、引き継ぎの結果と読みの結果をそのまま渡す）', () => {
  it('fresh（初めて開いた）：知らせなし。repaired・unreadable：S7・S8・S9 に M32 の印', async () => {
    for (const [status, expected] of [
      ['fresh', false],
      ['ok', false],
      ['repaired', true],
      ['unreadable', true],
    ] as const) {
      const rig = createRig();
      rig.settings.setRead(read(status, status === 'repaired' || status === 'unreadable'));
      await rig.bootReady();
      expect(rig.controller.getSlice('screen').notices).toEqual({ S7: expected, S8: expected, S9: expected });
    }
  });

  it('引き継ぎが converted で、読み直した結果の notice が真なら、読みの結果（ok）で消さない', async () => {
    const rig = createRig();
    rig.legacy.setResult({ outcome: { result: 'converted', legacyRemoved: true, readResult: { status: 'repaired', settings: changed(30), notice: true, repairedParts: ['x'] } } });
    rig.settings.setRead(read('ok', false));
    await rig.bootReady();
    expect(rig.controller.getSlice('screen').notices.S9).toBe(true);
    expect(rig.controller.getSlice('play').settings).toEqual(changed(30)); // 読み替えた値で始まる
  });

  it('UT-25: I-9（偽物でだけ確かめた）U3 の R-04: 画面と知らせは、decideStartupSettings の答えだけで決める（readResult.status が ok でも、notice が真なら M32）', async () => {
    const rig = createRig();
    rig.legacy.setResult({ outcome: { result: 'failed', legacyRemoved: false, readResult: { status: 'ok', settings: changed(60), notice: true, repairedParts: [] } } });
    rig.settings.setRead(read('fresh', false));
    await rig.bootReady();
    expect(rig.controller.getSlice('screen').notices.S7).toBe(true);
  });

  it('引き継ぎが投げても、先へ進む（警告 legacy_upgrade_threw）。設定は、引き継ぎなしの形で決める', async () => {
    const rig = createRig();
    rig.legacy.throwOnRun();
    rig.settings.setRead(read('ok', false));
    await rig.bootReady();
    expect(rig.log.count('legacy_upgrade_threw')).toBe(1);
    expect(rig.controller.getSlice('screen').ready).toBe(true);
    expect(rig.controller.getSlice('screen').notices).toEqual({ S7: false, S8: false, S9: false });
  });

  it('loadSettings が投げたら、初めの値で始め、3 つの画面に M32 の印を立て、警告 load_settings_threw', async () => {
    const rig = createRig();
    rig.settings.loadSettings = async () => {
      throw new Error('load down');
    };
    await rig.bootReady();
    expect(rig.controller.getSlice('screen').notices).toEqual({ S7: true, S8: true, S9: true });
    expect(rig.log.count('load_settings_threw')).toBe(1);
    expect(rig.controller.getSlice('play').settings).toEqual(defaults(TEST_CATALOG));
  });

  it('確かめ用の旗を読む（cameraProbeOn に反映）。読めなければオフで始め、警告 debug_flags_failed', async () => {
    const rig = createRig();
    rig.flags.loaded = { cameraDebugOn: true };
    await rig.bootReady();
    expect(rig.controller.getSlice('play').debugFlags).toEqual({ cameraDebugOn: true });
    expect(rig.controller.getSlice('screen').cameraProbeOn).toBe(true);
    const bad = createRig();
    bad.services.debugFlags.load = async () => {
      throw new Error('flags down');
    };
    await bad.bootReady();
    expect(bad.controller.getSlice('play').debugFlags).toEqual({ cameraDebugOn: false });
    expect(bad.log.count('debug_flags_failed')).toBe(1);
  });

  it('アカウントの状態が unreadable でも、設定は読めていて、設定の知らせは保たれる', async () => {
    const rig = createRig();
    rig.settings.setRead(read('repaired', true));
    await rig.bootReady({ readStatus: 'unreadable' });
    expect(rig.controller.getSlice('screen').route).toBe('unreadable');
    expect(rig.controller.getSlice('screen').notices).toEqual({ S7: true, S8: true, S9: true });
  });

  it('確かめ用の旗を押すと、すぐ切りかわり、保存を頼む。保存が投げても画面は戻さない（弱みとして受ける）', async () => {
    const rig = createRig();
    await rig.bootReady();
    rig.controller.toggleCameraDebug();
    expect(rig.controller.getSlice('play').debugFlags.cameraDebugOn).toBe(true);
    await flush();
    expect(rig.flags.saved).toEqual([{ cameraDebugOn: true }]);
    rig.services.debugFlags.save = async () => {
      throw new Error('flags save down');
    };
    rig.controller.toggleCameraDebug();
    await flush();
    expect(rig.controller.getSlice('play').debugFlags.cameraDebugOn).toBe(false);
    expect(rig.log.count('debug_flags_failed')).toBe(1);
  });
});

describe('PT-09: ・CT-01: 最初の知らせで ready。時計で打ち切らない。readStatus はすべての知らせで見る', () => {
  it('PT-09: 最初の知らせが来ない偽物では ready が false のまま（10 分進めても）。時計も置かない', async () => {
    const rig = createRig();
    await rig.controller.boot();
    jest.advanceTimersByTime(10 * 60 * 1000);
    await flush();
    expect(rig.controller.getSlice('screen')).toMatchObject({ ready: false, route: 'loading' });
  });

  it('PT-09: 最初の知らせのあと、phase に応じて S0（welcome）か S2 以降（home）が出る', async () => {
    for (const [phase, route] of [
      ['not_started', 'welcome'],
      ['gone', 'welcome'],
      ['pending', 'home'],
      ['anonymous', 'home'],
      ['linked', 'home'],
    ] as const) {
      const rig = createRig();
      await rig.bootReady({ phase });
      expect(rig.controller.getSlice('screen')).toMatchObject({ ready: true, route });
    }
  });

  it('CT-01: readStatus が付いていない・知らない値の知らせは、unreadable（S0 にも S2 にも進まない）。そのあと ok が来れば進む', async () => {
    const rig = createRig();
    await rig.controller.boot();
    for (const bad of [undefined, 'maybe', null, 3]) {
      rig.account.setView({ readStatus: bad as never, phase: 'not_started' });
      expect(rig.controller.getSlice('screen').route).toBe('unreadable');
    }
    rig.account.setView({ readStatus: 'ok', phase: 'not_started' });
    expect(rig.controller.getSlice('screen').route).toBe('welcome');
  });

  it('CT-01: 使っている途中に読めなくなった知らせでも、読めなかった画面になる（最初の知らせだけではない）', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'anonymous' });
    expect(rig.controller.getSlice('screen').route).toBe('home');
    rig.account.setView({ readStatus: 'unreadable' });
    expect(rig.controller.getSlice('screen').route).toBe('unreadable');
  });
});

describe('UT-03: ・UT-06: ・CT-13: 遊び・前面・通信（C-S4・Q-F・案 A）', () => {
  it('UT-03: 遊び中に gone を送っても、route は変わらない。前面に戻っても checkOnForeground は 0 回。leavePlay で S0', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'anonymous' });
    rig.controller.enterPlay();
    rig.account.setView({ phase: 'gone', goneReason: 'other_device' });
    expect(rig.controller.getSlice('screen').route).toBe('home');
    rig.appState.emit('background');
    rig.appState.emit('active');
    await flush();
    expect(rig.account.counts.checkOnForeground).toBeUndefined();
    await rig.controller.leavePlay();
    expect(rig.controller.getSlice('screen').route).toBe('welcome');
    expect(rig.controller.getSlice('account').account.goneReason).toBe('other_device');
  });

  it('UT-06: 遊びでないとき、前面に戻るたびに checkOnForeground が 1 回ずつ。inactive・background では何も呼ばない', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'anonymous' });
    for (let i = 0; i < 3; i += 1) {
      rig.appState.emit('inactive');
      rig.appState.emit('background');
      rig.appState.emit('active');
      await flush();
    }
    expect(rig.account.counts.checkOnForeground).toBe(3);
  });

  it('UT-06: 準備ができていない（ready が false）間・操作が走っている間は、前面に戻っても呼ばない', async () => {
    const rig = createRig();
    await rig.controller.boot();
    rig.appState.emit('active');
    await flush();
    expect(rig.account.counts.checkOnForeground).toBeUndefined();
    rig.account.setView({ readStatus: 'ok', phase: 'anonymous' });
    const hold = rig.account.holdNextOperation('link');
    void rig.controller.link('google');
    await flush();
    rig.appState.emit('active');
    await flush();
    expect(rig.account.counts.checkOnForeground).toBeUndefined();
    hold.finish();
    await flush();
    rig.appState.emit('active');
    await flush();
    expect(rig.account.counts.checkOnForeground).toBe(1);
  });

  it('PT-06: playing の間に偽の時計で 10 分進め、通信と AppState を 5 回ずつ切りかえても、checkOnForeground・onNetworkRestored・retry は 0 回。遊びを出ると 1 回ずつ', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'anonymous' });
    rig.controller.enterPlay();
    jest.advanceTimersByTime(10 * 60 * 1000);
    for (let i = 0; i < 5; i += 1) {
      rig.net.setOnline(false);
      rig.net.setOnline(true);
      rig.appState.emit('background');
      rig.appState.emit('active');
    }
    await flush();
    expect(rig.account.counts.checkOnForeground).toBeUndefined();
    expect(rig.account.counts.onNetworkRestored).toBeUndefined();
    expect(rig.records.counts.retry).toBe(0);
    await rig.controller.leavePlay();
    await flush();
    expect(rig.account.counts.onNetworkRestored).toBe(1);
    expect(rig.records.counts.retry).toBe(1);
  });

  it('CT-13: （C-S4）遊びでないとき、通信がつながるたびに onNetworkRestored と retry が 1 回ずつ。聞き耳は 1 つで、壊すと外れる', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'anonymous' });
    expect(rig.net.listenerCount()).toBe(1);
    for (let i = 1; i <= 3; i += 1) {
      rig.net.setOnline(false);
      rig.net.setOnline(true);
      await flush();
      expect(rig.account.counts.onNetworkRestored).toBe(i);
      expect(rig.records.counts.retry).toBe(i);
    }
    rig.controller.dispose();
    expect(rig.net.listenerCount()).toBe(0);
    expect(rig.appState.listenerCount()).toBe(0);
  });

  // R-01（レビュー 1 回目の Major）：片付けを止めている間（cleanupPending が真）に S0 へ出ると、止めを外せるのは「次の reread」だけ。
  // 前面に戻ったときと通信が戻ったときに、checkOnForeground・onNetworkRestored・retry の代わりに reread を呼ぶ
  /** reread が、止めを外す（cleanupPending を偽にする）偽物にする */
  const rereadReleasesHold = (rig: TestRig) => {
    const original = rig.account.core.reread.bind(rig.account.core);
    rig.account.core.reread = async () => {
      await original();
      rig.account.setView({ cleanupPending: false });
    };
  };

  it('CT-13: （R-01）止めの間（S0・cleanupPending が真）に通信が戻ると、reread が 1 回。onNetworkRestored・retry は呼ばない。止めが外れて、S0 の帯が消える', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'gone', cleanupPending: true });
    rereadReleasesHold(rig);
    expect(rig.controller.getSlice('screen').route).toBe('welcome');
    expect(rig.controller.getSlice('account').account.cleanupPending).toBe(true);
    const rereadsBefore = rig.account.counts.reread ?? 0;
    rig.net.setOnline(false);
    rig.net.setOnline(true);
    await flush();
    expect(rig.account.counts.reread).toBe(rereadsBefore + 1);
    expect(rig.account.counts.onNetworkRestored).toBeUndefined();
    expect(rig.records.counts.retry).toBe(0);
    expect(rig.controller.getSlice('account').account.cleanupPending).toBe(false);
    expect(rig.controller.getSlice('screen').route).toBe('welcome'); // gone のままなので、S0（帯だけが消える）
    // 止めが外れたあとは、今までどおり onNetworkRestored・retry
    rig.net.setOnline(false);
    rig.net.setOnline(true);
    await flush();
    expect(rig.account.counts.reread).toBe(rereadsBefore + 1);
    expect(rig.account.counts.onNetworkRestored).toBe(1);
    expect(rig.records.counts.retry).toBe(1);
  });

  it('UT-06: （R-01）止めの間に前面に戻ると、reread が 1 回。checkOnForeground は呼ばない。止めが外れたあとは今までどおり checkOnForeground', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'gone', cleanupPending: true });
    rereadReleasesHold(rig);
    const rereadsBefore = rig.account.counts.reread ?? 0;
    rig.appState.emit('background');
    rig.appState.emit('active');
    await flush();
    expect(rig.account.counts.reread).toBe(rereadsBefore + 1);
    expect(rig.account.counts.checkOnForeground).toBeUndefined();
    expect(rig.controller.getSlice('account').account.cleanupPending).toBe(false);
    rig.appState.emit('background');
    rig.appState.emit('active');
    await flush();
    expect(rig.account.counts.reread).toBe(rereadsBefore + 1);
    expect(rig.account.counts.checkOnForeground).toBe(1);
  });

  it('UT-06: （R-01）止めの間でも、読み直し中・操作中は、通信・前面で 2 本目の reread を始めない（警告も出さない）。止めのままなら、終わったあとの知らせで 1 回', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'gone', cleanupPending: true });
    const before = rig.account.counts.reread ?? 0;
    const hold = rig.account.holdNextReread();
    rig.net.setOnline(false);
    rig.net.setOnline(true); // reread が走り始める（止めてある）
    await flush();
    expect(rig.account.counts.reread).toBe(before + 1);
    // 読み直し中に、通信も前面も、もう一度来る
    rig.net.setOnline(false);
    rig.net.setOnline(true);
    rig.appState.emit('background');
    rig.appState.emit('active');
    await flush();
    expect(rig.account.counts.reread).toBe(before + 1);
    expect(rig.log.count('request_dropped')).toBe(0);
    hold.finish();
    await flush();
    // 終わったあと、止めがまだ続いているなら、次の知らせで 1 回
    rig.net.setOnline(false);
    rig.net.setOnline(true);
    await flush();
    expect(rig.account.counts.reread).toBe(before + 2);
    expect(rig.account.counts.onNetworkRestored).toBeUndefined();
  });

  it('CT-13: （R-01）止めの間に遊びを出る（leavePlay）と、onNetworkRestored・retry の代わりに reread が 1 回', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'anonymous' });
    rig.controller.enterPlay();
    rig.account.setView({ phase: 'gone', goneReason: 'other_device', cleanupPending: true });
    await flush();
    const before = rig.account.counts.reread ?? 0;
    await rig.controller.leavePlay();
    await flush();
    expect(rig.account.counts.reread).toBe(before + 1);
    expect(rig.account.counts.onNetworkRestored).toBeUndefined();
    expect(rig.records.counts.retry).toBe(0);
  });

  it('CT-13: （R-01）読めなかった（unreadable）間に cleanupPending が真でも、今までの道のまま（reread は「もう一度」と前面で。通信では呼ばない）', async () => {
    const rig = createRig();
    await rig.bootReady({ readStatus: 'unreadable', cleanupPending: true });
    const before = rig.account.counts.reread ?? 0;
    rig.net.setOnline(false);
    rig.net.setOnline(true);
    await flush();
    expect(rig.account.counts.reread ?? 0).toBe(before);
    expect(rig.account.counts.onNetworkRestored).toBe(1);
  });

  // 拍（本人の決め：メッセージ 4ccce587）：通信はあるのにサーバーが失敗している間は、通信が戻る変わり目も前面に戻る動きもない。
  // 30 秒ごとの送り直しの拍（U6 の `startAutoRetry(onTick)`）にも、止めの間は reread を呼ぶ。時計は U7 に置かない
  it('CT-13: （R-01・拍）通信はあるがサーバーが失敗している間：30 秒の拍ごとに reread が 1 回。サーバーが直った拍で止めが外れ、帯が消える。そのあとの拍では呼ばない', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'gone', cleanupPending: true });
    let serverUp = false;
    const original = rig.account.core.reread.bind(rig.account.core);
    rig.account.core.reread = async () => {
      await original();
      if (serverUp) rig.account.setView({ cleanupPending: false }); // サーバーが直っていれば、メモを決められて、止めが外れる
    };
    const before = rig.account.counts.reread ?? 0;
    expect(rig.records.activeAutoRetries()).toBe(1);
    rig.records.tick(); // 30 秒後（サーバーはまだ失敗）
    await flush();
    expect(rig.account.counts.reread).toBe(before + 1);
    expect(rig.controller.getSlice('account').account.cleanupPending).toBe(true);
    rig.records.tick(); // もう 30 秒後（まだ失敗）
    await flush();
    expect(rig.account.counts.reread).toBe(before + 2);
    expect(rig.controller.getSlice('account').account.cleanupPending).toBe(true);
    serverUp = true;
    rig.records.tick(); // サーバーが直った
    await flush();
    expect(rig.account.counts.reread).toBe(before + 3);
    expect(rig.controller.getSlice('account').account.cleanupPending).toBe(false); // 帯が消える
    rig.records.tick(); // 止めが外れたあとは、拍で reread を呼ばない
    await flush();
    expect(rig.account.counts.reread).toBe(before + 3);
    expect(rig.account.counts.checkOnForeground).toBeUndefined();
    expect(rig.account.counts.onNetworkRestored).toBeUndefined();
  });

  it('CT-13: （R-01・拍）止めでないふつうの間は、拍で reread を呼ばない', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'anonymous' });
    const before = rig.account.counts.reread ?? 0;
    rig.records.tick();
    rig.records.tick();
    await flush();
    expect(rig.account.counts.reread ?? 0).toBe(before);
  });

  it('CT-13: （R-01・拍）遊びの間は拍が来ない（送り直しを止める）。遊びを出ると、また拍で reread を呼ぶ。dispose のあとは呼ばない', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'anonymous' });
    rig.controller.enterPlay();
    rig.account.setView({ phase: 'gone', goneReason: 'other_device', cleanupPending: true });
    await flush();
    const before = rig.account.counts.reread ?? 0;
    expect(rig.records.activeAutoRetries()).toBe(0);
    rig.records.tick(); // 止まっているので何も起きない
    await flush();
    expect(rig.account.counts.reread ?? 0).toBe(before);
    await rig.controller.leavePlay(); // 遊びを出る：通信の呼びの代わりに reread が 1 回（先の決め）。送り直しがまた始まる
    await flush();
    expect(rig.account.counts.reread).toBe(before + 1);
    expect(rig.records.activeAutoRetries()).toBe(1);
    rig.records.tick();
    await flush();
    expect(rig.account.counts.reread).toBe(before + 2);
    rig.controller.dispose();
    rig.records.tick();
    await flush();
    expect(rig.account.counts.reread).toBe(before + 2);
  });

  it('CT-13: （R-01・拍）読み直し中・操作中は、拍で 2 本目の reread を始めない（警告も出さない）', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'gone', cleanupPending: true });
    const before = rig.account.counts.reread ?? 0;
    const hold = rig.account.holdNextReread();
    rig.records.tick();
    await flush();
    expect(rig.account.counts.reread).toBe(before + 1);
    rig.records.tick(); // 読み直し中の拍
    await flush();
    expect(rig.account.counts.reread).toBe(before + 1);
    hold.finish();
    await flush();
    // 操作中：はじめる（止めの間は U6 が network を返す）を止めておき、その間の拍
    const op = rig.account.holdNextOperation('start');
    void rig.controller.start();
    await flush();
    rig.records.tick();
    await flush();
    expect(rig.account.counts.reread).toBe(before + 1);
    expect(rig.log.count('request_dropped')).toBe(0);
    op.finish();
    await flush();
  });

  it('案 A: 起動のあと送り直しを 1 回始める／enterPlay で止める／leavePlay で 1 回呼んでから、また始める／dispose で止める。二重に始めない', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'anonymous' });
    expect(rig.records.activeAutoRetries()).toBe(1);
    rig.controller.enterPlay();
    expect(rig.records.activeAutoRetries()).toBe(0);
    expect(rig.records.counts.stopAutoRetry).toBe(1);
    await rig.controller.leavePlay();
    expect(rig.records.counts.startAutoRetry).toBe(2);
    expect(rig.records.activeAutoRetries()).toBe(1);
    // retry・onNetworkRestored のあとに、また始める
    expect(rig.order.lastIndexOf('account.onNetworkRestored')).toBeLessThan(rig.order.lastIndexOf('records.startAutoRetry'));
    expect(rig.order.lastIndexOf('records.retry')).toBeLessThan(rig.order.lastIndexOf('records.startAutoRetry'));
    await rig.controller.leavePlay(); // 遊んでいないときの leavePlay は何もしない
    rig.controller.enterPlay();
    rig.controller.enterPlay(); // 2 回目の enterPlay も何もしない
    expect(rig.records.counts.stopAutoRetry).toBe(2);
    rig.controller.dispose();
    expect(rig.records.activeAutoRetries()).toBe(0);
  });
});

describe('UT-05: ・UT-06: ・UT-07: 読めなかった画面', () => {
  it('UT-05: 「もう一度」を続けて押しても、読み直しは 1 回（走っている間の 2 回目は新しい読みを始めない）。まだ読めなければ M46 の印（rereadFailed）', async () => {
    const rig = createRig();
    await rig.bootReady({ readStatus: 'unreadable' });
    const hold = rig.account.holdNextReread();
    void rig.controller.rereadAccountState();
    void rig.controller.rereadAccountState();
    await flush();
    expect(rig.controller.getSlice('account').rereading).toBe(true);
    expect(rig.account.counts.reread).toBe(1);
    hold.finish();
    await flush();
    expect(rig.controller.getSlice('account')).toMatchObject({ rereading: false, rereadFailed: true });
    jest.advanceTimersByTime(10 * 60 * 1000);
    expect(rig.account.counts.reread).toBe(1); // 時計で読み直さない
  });

  it('UT-05: 読み直しが成功（ok の知らせ）すると、rereadFailed が消えて、S0 か S2 に進む', async () => {
    const rig = createRig();
    await rig.bootReady({ readStatus: 'unreadable', phase: 'not_started' });
    const hold = rig.account.holdNextReread();
    const p = rig.controller.rereadAccountState();
    await flush();
    rig.account.setView({ readStatus: 'ok', phase: 'anonymous' });
    hold.finish();
    await p;
    expect(rig.controller.getSlice('account')).toMatchObject({ rereading: false, rereadFailed: false });
    expect(rig.controller.getSlice('screen').route).toBe('home');
  });

  it('UT-06: 読めなかった画面で前面に戻ると、読み直しが 1 回。読み直しの最中の 2 回の active は捨てる。M46 は出さない（rereadFailed が偽のまま）', async () => {
    const rig = createRig();
    await rig.bootReady({ readStatus: 'unreadable' });
    const hold = rig.account.holdNextReread();
    rig.appState.emit('active');
    await flush();
    rig.appState.emit('active');
    rig.appState.emit('active');
    await flush();
    expect(rig.account.counts.reread).toBe(1);
    hold.finish();
    await flush();
    expect(rig.controller.getSlice('account').rereadFailed).toBe(false);
    expect(rig.account.counts.checkOnForeground).toBeUndefined();
  });

  it('UT-07: 読めなかった間は、書く関数（start・link・restoreAtWelcome・restoreIntoLinked・deleteAccount・retryPending・leaveWelcome）が U6 を呼ばず、警告を残す', async () => {
    const rig = createRig();
    await rig.bootReady({ readStatus: 'unreadable' });
    await rig.controller.start();
    await rig.controller.link('google');
    await rig.controller.restoreAtWelcome('google');
    await rig.controller.restoreIntoLinked('google');
    await rig.controller.deleteAccount(true);
    expect(await rig.controller.retryPending()).toEqual({ ok: false });
    await rig.controller.leaveWelcome();
    for (const name of ['start', 'link', 'restoreFromWelcome', 'restoreIntoLinked', 'deleteAccount']) expect(rig.account.counts[name]).toBeUndefined();
    expect(rig.records.counts.retry).toBe(0);
    expect(rig.legacy.counts.dismiss).toBe(0);
    expect(rig.log.count('request_dropped')).toBe(7);
  });

  it('UT-05: （部品の約束）読めなかったときの reread は、U6 の知らせだけで route が変わる（U7 は phase を決めない）', async () => {
    const rig = createRig();
    await rig.bootReady({ readStatus: 'unreadable', phase: 'gone' });
    expect(rig.controller.getSlice('screen').route).toBe('unreadable');
    expect(rig.controller.getSlice('account').storageKinds).toEqual([]);
    rig.account.setStorageHealth({ kinds: [{ kind: 'records', nulls: 1 }, { kind: 'state', nulls: 2 }] });
    rig.account.setView({ readStatus: 'unreadable' });
    expect(rig.controller.getSlice('account').storageKinds).toEqual(['state', 'records']);
  });
});

describe('UT-09: ・UT-10: 操作は 1 つずつ。結果の文', () => {
  it('UT-09: 操作が走っている間の 2 つ目は、U6 を呼ばず、警告 request_dropped。終わるとまた動く', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'anonymous' });
    const hold = rig.account.holdNextOperation('link');
    void rig.controller.link('google');
    await flush();
    expect(rig.controller.getSlice('account').operation).toMatchObject({ kind: 'link', status: 'running' });
    await rig.controller.restoreIntoLinked('google');
    await rig.controller.deleteAccount();
    expect(rig.account.counts.restoreIntoLinked).toBeUndefined();
    expect(rig.account.counts.deleteAccount).toBeUndefined();
    expect(rig.log.count('request_dropped')).toBe(2);
    hold.finish();
    await flush();
    expect(rig.controller.getSlice('account').operation).toMatchObject({ kind: 'link', status: 'succeeded' });
    await rig.controller.restoreIntoLinked('google');
    expect(rig.account.counts.restoreIntoLinked).toBe(1);
  });

  it('UT-15: 「消すのが済んでいなかった」の知らない印（notice）を足した成功でも、ふつうの成功。S2 へ進み、文は出さず、警告は 1 つ', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'not_started' });
    rig.account.nextResult('start', { kind: 'start', status: 'succeeded', notice: 'cleanup_not_finished' } as never);
    await rig.controller.start();
    await flush();
    expect(rig.controller.getSlice('account').result).toMatchObject({ kind: 'start', effect: 'to_home', tone: 'none' });
    expect(rig.controller.getSlice('account').result?.message).toBeUndefined();
    expect(rig.log.count('unknown_value')).toBe(1);
  });

  it('UT-09: 読み直しの間も、操作は始めない（busy）', async () => {
    const rig = createRig();
    await rig.bootReady({ readStatus: 'ok', phase: 'anonymous' });
    const hold = rig.account.holdNextReread();
    void rig.controller.rereadAccountState();
    await flush();
    await rig.controller.start();
    expect(rig.account.counts.start).toBeUndefined();
    hold.finish();
    await flush();
  });

  it('UT-09: 後ろに回している間に結果が届いても、状態はすぐ変わるが読み上げは前面に戻ったときの 1 回だけ。さらに 2 回切りかえても増えない', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'anonymous' });
    const hold = rig.account.holdNextOperation('link');
    void rig.controller.link('google');
    await flush();
    rig.appState.emit('background');
    hold.finish({ kind: 'link', status: 'failed', error: { kind: 'network' } });
    await flush();
    expect(rig.controller.getSlice('account').result).toMatchObject({ message: 'M8', tone: 'error' });
    expect(rig.spoken).toEqual([]);
    rig.appState.emit('active');
    expect(rig.spoken).toEqual([MESSAGES.M8]);
    for (let i = 0; i < 2; i += 1) {
      rig.appState.emit('background');
      rig.appState.emit('active');
    }
    expect(rig.spoken).toEqual([MESSAGES.M8]);
  });

  it('UT-10: / PT-12: 結果の表（5.2）：S0 の前の記録を戻すで rate_limited は M42。S0 に残り、時計を 2 時間進めても頼みは増えない。network は M8', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'not_started' });
    rig.account.nextResult('restore_welcome', { kind: 'restore_welcome', status: 'failed', error: { kind: 'rate_limited' } });
    await rig.controller.restoreAtWelcome('google');
    expect(rig.controller.getSlice('account').result).toMatchObject({ message: 'M42', effect: 'stay', kind: 'restore_welcome' });
    expect(rig.spoken).toEqual([MESSAGES.M42]);
    jest.advanceTimersByTime(2 * 60 * 60 * 1000);
    await flush();
    expect(rig.account.counts.restoreFromWelcome).toBe(1);
    expect(rig.controller.getSlice('screen').route).toBe('welcome');
    rig.account.nextResult('restore_welcome', { kind: 'restore_welcome', status: 'failed', error: { kind: 'network' } });
    await rig.controller.restoreAtWelcome('google');
    expect(rig.controller.getSlice('account').result).toMatchObject({ message: 'M8' });
  });

  it('UT-10: 知らない種類のまちがいは、その操作の「そのほか」の文。busy が返ったら警告 busy_returned。S0 には移さない', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'anonymous' });
    rig.account.nextResult('link', { kind: 'link', status: 'failed', error: { kind: 'brand_new' as never } });
    await rig.controller.link('google');
    expect(rig.controller.getSlice('account').result).toMatchObject({ message: 'M10', warn: 'unknown_error' });
    rig.account.nextResult('link', { kind: 'link', status: 'failed', error: { kind: 'busy' } });
    await rig.controller.link('google');
    expect(rig.log.count('busy_returned')).toBe(1);
    expect(rig.controller.getSlice('screen').route).toBe('home');
  });

  it('UT-10: 「はじめる」の結果：できたら effect が to_home。次の操作を始めると、前の結果の文は消える（result が undefined）', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'not_started' });
    await rig.controller.start();
    expect(rig.controller.getSlice('account').result).toMatchObject({ effect: 'to_home', kind: 'start' });
    const hold = rig.account.holdNextOperation('start');
    void rig.controller.start();
    await flush();
    expect(rig.controller.getSlice('account').result).toBeUndefined();
    hold.finish();
    await flush();
  });

  it('S0 を離れるとき（leaveWelcome）：M12 を出していれば dismissLegacyNotice を 1 回呼び、印を消す。出していなければ呼ばない', async () => {
    const rig = createRig();
    rig.legacy.setResult({ showLegacyNotice: true });
    await rig.bootReady({ phase: 'not_started' });
    expect(rig.controller.getSlice('account').showLegacyNotice).toBe(true);
    await rig.controller.leaveWelcome();
    await rig.controller.leaveWelcome();
    expect(rig.legacy.counts.dismiss).toBe(1);
    expect(rig.controller.getSlice('account').showLegacyNotice).toBe(false);
    const none = createRig();
    await none.bootReady({ phase: 'not_started' });
    await none.controller.leaveWelcome();
    expect(none.legacy.counts.dismiss).toBe(0);
  });

  it('retryPending：1 回の呼び出しで records.retry を 1 回。送れていない記録が残らなければ ok', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'anonymous' });
    rig.records.setStatus({ count: 1, hasFailed: true, blocked: false });
    expect(await rig.controller.retryPending()).toEqual({ ok: false });
    rig.records.setStatus({ count: 0, hasFailed: false, blocked: false });
    expect(await rig.controller.retryPending()).toEqual({ ok: true });
    expect(rig.records.counts.retry).toBe(2);
  });
});

describe('UT-11: ・CT-14: 設定の保存（番号つきの頼み。SD6）', () => {
  const NEXT = [changed(10), changed(20), changed(30)];

  it('UT-11 (1つ目だけ失敗): あとの頼みが保存できたなら、画面の値はそのまま。M22 は出さない（保存の偽物の中身と画面が同じ）', async () => {
    const rig = createRig();
    await rig.bootReady();
    rig.controller.setScreenPresence('S9', true);
    const h1 = rig.settings.holdNextSave();
    rig.controller.updateSettings(NEXT[0], 'S9', 'playCap');
    await flush();
    rig.controller.updateSettings(NEXT[1], 'S9', 'playCap');
    h1.finish({ ok: false, error: 'save_failed' });
    await flush();
    expect(rig.controller.getSlice('play').settings).toEqual(NEXT[1]);
    expect(rig.controller.getSlice('screen').saveError).toEqual({});
    expect(rig.settings.saved[rig.settings.saved.length - 1]).toEqual(NEXT[1]);
  });

  it('UT-11 (3回目だけ失敗): 最後に保存できた値（2 回目）に戻し、頼んだ項目の下に M22（項目の名前を切らずに）。読み上げは 1 回', async () => {
    const rig = createRig();
    await rig.bootReady();
    rig.controller.setScreenPresence('S8', true);
    rig.controller.updateSettings(NEXT[0], 'S8', 'mouse.count');
    await flush();
    rig.controller.updateSettings(NEXT[1], 'S8', 'mouse.count');
    await flush();
    rig.settings.failNextSave('save_failed');
    rig.controller.updateSettings(NEXT[2], 'S8', 'mouse.count');
    expect(rig.controller.getSlice('play').settings).toEqual(NEXT[2]); // 画面の値を先に変える（NFR6.10）
    await flush();
    expect(rig.controller.getSlice('play').settings).toEqual(NEXT[1]);
    expect(rig.controller.getSlice('screen').saveError).toEqual({ S8: 'mouse.count' });
    expect(rig.spoken).toEqual([SCREEN_TEXT.M22]);
    // 次の頼みで M22 が消え、成功すると「なし」のまま
    rig.controller.updateSettings(NEXT[0], 'S8', 'mouse.count');
    expect(rig.controller.getSlice('screen').saveError).toEqual({});
    await flush();
    expect(rig.controller.getSlice('screen').saveError).toEqual({});
  });

  it('UT-11 (結果の前に画面を離れた): 値は戻すが、M22 は出さず、警告 save_failed_after_leave', async () => {
    const rig = createRig();
    await rig.bootReady();
    rig.controller.setScreenPresence('S9', true);
    const hold = rig.settings.holdNextSave();
    rig.controller.updateSettings(NEXT[0], 'S9', 'playCap');
    await flush();
    rig.controller.setScreenPresence('S9', false);
    hold.finish({ ok: false, error: 'save_failed' });
    await flush();
    expect(rig.controller.getSlice('screen').saveError).toEqual({});
    expect(rig.log.count('save_failed_after_leave')).toBe(1);
    expect(rig.controller.getSlice('play').settings).toEqual(defaults(TEST_CATALOG)); // 戻す先＝起動のときの設定
    expect(rig.spoken).toEqual([]);
  });

  it('UT-11 (まだ 1 回も保存できていない): 起動のときに読んだ設定に戻す', async () => {
    const rig = createRig();
    rig.settings.setRead({ status: 'ok', settings: changed(55), notice: false });
    await rig.bootReady();
    rig.controller.setScreenPresence('S9', true);
    rig.settings.failNextSave('save_failed');
    rig.controller.updateSettings(NEXT[0], 'S9', 'playCap');
    await flush();
    expect(rig.controller.getSlice('play').settings).toEqual(changed(55));
  });

  it('UT-11: 保存の成功で、頼んだ画面の M32 の印が消える。ほかの画面の印は残る', async () => {
    const rig = createRig();
    rig.settings.setRead(read('repaired', true));
    await rig.bootReady();
    rig.controller.updateSettings(NEXT[0], 'S9', 'playCap');
    await flush();
    expect(rig.controller.getSlice('screen').notices).toEqual({ S7: true, S8: true, S9: false });
  });

  it('CT-14: （C-S5）marks_unsaved で断られたとき、M56 を出し（M22 は出さない）、画面の値は戻さない。次の保存が通ると消える', async () => {
    const rig = createRig();
    await rig.bootReady();
    rig.controller.setScreenPresence('S9', true);
    const hold = rig.settings.holdNextSave();
    rig.controller.updateSettings(NEXT[0], 'S9', 'playCap');
    await flush();
    hold.finish({ ok: false, error: 'marks_unsaved' });
    await flush();
    expect(rig.controller.getSlice('screen')).toMatchObject({ saveBlocked: true, saveError: {} });
    expect(rig.controller.getSlice('play').settings).toEqual(NEXT[0]);
    // 読み上げの関数では読まない（C-S5・CT-14 の合格：読み上げが 0 回。R-02 で、計画どおりに戻した）。帯は画面が出す（screens/settings.test.tsx）
    expect(rig.spoken).toEqual([]);
    expect(rig.spoken).not.toContain(SCREEN_TEXT.M56);
    expect(rig.spoken).not.toContain(SCREEN_TEXT.M22);
    rig.controller.updateSettings(NEXT[1], 'S9', 'playCap');
    await flush();
    expect(rig.controller.getSlice('screen').saveBlocked).toBe(false);
  });

  it('CT-14: ふつうの失敗では M22 が出て、M56 は出ない', async () => {
    const rig = createRig();
    await rig.bootReady();
    rig.controller.setScreenPresence('S9', true);
    rig.settings.failNextSave('save_failed');
    rig.controller.updateSettings(NEXT[0], 'S9', 'playCap');
    await flush();
    expect(rig.controller.getSlice('screen')).toMatchObject({ saveBlocked: false, saveError: { S9: 'playCap' } });
    expect(rig.spoken).toEqual([SCREEN_TEXT.M22]);
  });

  it('保存が投げても（偽物が投げる）、画面は壊れず、失敗として扱う', async () => {
    const rig = createRig();
    await rig.bootReady();
    rig.controller.setScreenPresence('S9', true);
    rig.settings.saveSettings = async () => {
      throw new Error('save down');
    };
    rig.controller.updateSettings(NEXT[0], 'S9', 'playCap');
    await flush();
    expect(rig.controller.getSlice('screen').saveError).toEqual({ S9: 'playCap' });
  });
});

describe('UT-12: ・CT-12: 消したあと（SD6・C-S3）', () => {
  const DEFAULTS = afterDeviceDeleted(); // 初めの値＋印「そうでない」（消したあとは、新しく入れた端末と同じ）

  it('gone（ほかの端末で消された・使われなくて消えた）では、設定を戻さない（resetDeviceSettings が 0 回）', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'anonymous' });
    rig.account.setView({ phase: 'gone', goneReason: 'other_device' });
    rig.account.setView({ phase: 'gone', goneReason: 'inactive' });
    await flush();
    expect(rig.settings.counts.reset).toBe(0);
  });

  it('「この端末で消した」で resetDeviceSettings が 1 回。設定は初めの値、M22・M32・頼みの番号は消える', async () => {
    const rig = createRig();
    rig.settings.setRead(read('repaired', true));
    await rig.bootReady();
    rig.controller.updateSettings(changed(10), 'S9', 'playCap');
    await flush();
    await rig.account.deviceDeleted();
    expect(rig.settings.counts.reset).toBe(1);
    expect(rig.controller.getSlice('play').settings).toEqual(DEFAULTS);
    expect(rig.controller.getSlice('screen')).toMatchObject({ notices: { S7: false, S8: false, S9: false }, saveError: {}, saveBlocked: false });
  });

  it('UT-12 (2): 1 回失敗したら、もう 1 回呼ぶ（合計 2 回）。2 回とも失敗なら、画面は初めの値にしたうえで、警告 reset_failed を 1 つ残し、聞き手が投げる', async () => {
    const one = createRig();
    await one.bootReady();
    one.settings.failResets(1);
    await one.account.deviceDeleted();
    expect(one.settings.counts.reset).toBe(2);
    expect(one.log.count('reset_failed')).toBe(0);
    const both = createRig();
    await both.bootReady();
    both.settings.failResets(2);
    await expect(both.account.deviceDeleted()).rejects.toThrow();
    expect(both.settings.counts.reset).toBe(2);
    expect(both.log.count('reset_failed')).toBe(1);
    expect(both.controller.getSlice('play').settings).toEqual(DEFAULTS);
  });

  it('UT-12 (3): 「この端末で消した」を 2 回届けても、結果は同じ（初めの値）', async () => {
    const rig = createRig();
    await rig.bootReady();
    await rig.account.deviceDeleted();
    const first = rig.controller.getSlice('play').settings;
    await rig.account.deviceDeleted();
    expect(rig.controller.getSlice('play').settings).toEqual(first);
    expect(rig.settings.counts.reset).toBe(2);
  });

  it('UT-12 (4): 窓の間（消す途中）に来た設定の頼みは、U3 の saveSettings を呼ばず、警告 update_dropped_during_reset', async () => {
    const rig = createRig();
    await rig.bootReady();
    let release: () => void = () => undefined;
    rig.settings.resetDeviceSettings = async () => {
      await new Promise<void>((resolve) => (release = resolve));
      return { ok: true, lastSaved: DEFAULTS };
    };
    const deleting = rig.account.deviceDeleted();
    await flush();
    const before = rig.settings.counts.save;
    rig.controller.updateSettings(changed(40), 'S9', 'playCap');
    expect(rig.settings.counts.save).toBe(before);
    expect(rig.log.count('update_dropped_during_reset')).toBe(1);
    release();
    await deleting;
    expect(rig.controller.getSlice('play').settings).toEqual(DEFAULTS);
  });

  it('UT-12 (5): 消す前の保存の結果が、消したあとに失敗で届いても、画面も M22 も変わらない', async () => {
    const rig = createRig();
    await rig.bootReady();
    rig.controller.setScreenPresence('S9', true);
    const hold = rig.settings.holdNextSave();
    rig.controller.updateSettings(changed(10), 'S9', 'playCap');
    await flush();
    await rig.account.deviceDeleted();
    hold.finish({ ok: false, error: 'save_failed' });
    await flush();
    expect(rig.controller.getSlice('play').settings).toEqual(DEFAULTS);
    expect(rig.controller.getSlice('screen').saveError).toEqual({});
    expect(rig.spoken).toEqual([]);
  });

  it('UT-12 (1): 消したあとに S9 で保存が失敗したら、戻す先は初めの値（消す前の値に戻らない）。保存が 1 回成功したあとは、その値', async () => {
    const rig = createRig();
    rig.settings.setRead({ status: 'ok', settings: changed(70), notice: false });
    await rig.bootReady();
    rig.controller.setScreenPresence('S9', true);
    await rig.account.deviceDeleted();
    rig.settings.failNextSave('save_failed');
    rig.controller.updateSettings(changed(11), 'S9', 'playCap');
    await flush();
    expect(rig.controller.getSlice('play').settings).toEqual(DEFAULTS);
    rig.controller.updateSettings(changed(12), 'S9', 'playCap');
    await flush();
    rig.settings.failNextSave('save_failed');
    rig.controller.updateSettings(changed(13), 'S9', 'playCap');
    await flush();
    expect(rig.controller.getSlice('play').settings).toEqual(changed(12));
  });
});

describe('CT-06: ・CT-07: ・CT-15: ・UT-23: 知らせの受け取り', () => {
  it('CT-06: 送れていない記録の知らせ。blocked だけが変わった知らせも届く。同じ中身の知らせでは、束の参照が変わらない', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'anonymous' });
    const seen: unknown[] = [];
    rig.controller.subscribe('account', () => seen.push(rig.controller.getSlice('account')));
    rig.records.emit({ status: { count: 2, hasFailed: false, blocked: false } });
    const first = rig.controller.getSlice('account');
    rig.records.emit({ status: { count: 2, hasFailed: false, blocked: false } });
    rig.records.emit({ status: { count: 2, hasFailed: false, blocked: false } });
    expect(rig.controller.getSlice('account')).toBe(first);
    rig.records.emit({ status: { count: 2, hasFailed: false, blocked: true } });
    expect(rig.controller.getSlice('account').pendingStatus.blocked).toBe(true);
    expect(seen).toHaveLength(2);
  });

  it('CT-07: loginRestore は、none・decrypted・discarded だけ。知らない値は none にして警告', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'anonymous' });
    rig.account.setLoginRestore('decrypted');
    rig.account.emit();
    expect(rig.controller.getSlice('account').loginRestore).toBe('decrypted');
    rig.account.setLoginRestore('weird' as never);
    rig.account.emit();
    expect(rig.controller.getSlice('account').loginRestore).toBe('none');
    expect(rig.log.count('unknown_value')).toBeGreaterThan(0);
  });

  it('CT-15: phase が linked → anonymous に変わっても、route は S0 へ移さない（home のまま）。S9 の表示は phase に従う', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'linked', linkedProvider: 'google' });
    expect(rig.controller.getSlice('screen').route).toBe('home');
    rig.account.setView({ phase: 'anonymous', linkedProvider: undefined });
    expect(rig.controller.getSlice('screen').route).toBe('home');
    expect(rig.controller.getSlice('account').account.phase).toBe('anonymous');
  });

  it('CT-05: cleanupPending：真のとき、account の項目に出る（route は gone のまま S0）。ない・真偽でない値は偽で警告', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'gone', cleanupPending: true });
    expect(rig.controller.getSlice('account').account.cleanupPending).toBe(true);
    expect(rig.controller.getSlice('screen').route).toBe('welcome');
    rig.account.setView({ cleanupPending: 'x' as never });
    expect(rig.controller.getSlice('account').account.cleanupPending).toBe(false);
  });

  it('同じ中身の account の知らせでは、束の参照が変わらない（描き直しの元を作らない）', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'anonymous' });
    const before = rig.controller.getSlice('account');
    rig.account.emit();
    rig.account.emit();
    expect(rig.controller.getSlice('account')).toBe(before);
  });

  it('UT-23: dispose すると、AppState の聞き耳・通信の聞き耳・聞き手・送り直しが全部外れる。時計は残らない', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'anonymous' });
    expect(rig.appState.listenerCount()).toBe(1);
    expect(rig.account.listenerCount()).toBe(1);
    rig.controller.dispose();
    expect(rig.appState.listenerCount()).toBe(0);
    expect(rig.net.listenerCount()).toBe(0);
    expect(rig.account.listenerCount()).toBe(0);
    expect(rig.account.deviceDeletedListenerCount()).toBe(0);
    expect(rig.records.activeAutoRetries()).toBe(0);
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe('失ったことを認める（C-A4。acknowledgeLoss）：読めなかった画面からだけ・1 回の押しで 1 回', () => {
  it('読めなかったとき、押した種類を、そのまま U6 に渡して 1 回。続けて押しても、走っている間の 2 回目は呼ばない', async () => {
    const rig = createRig();
    await rig.bootReady({ readStatus: 'unreadable' });
    const [a, b] = await Promise.all([rig.controller.acknowledgeLoss('records'), rig.controller.acknowledgeLoss('records')]);
    expect(rig.account.counts.acknowledgeLoss).toBe(1);
    expect([a.ok, b.ok].sort()).toEqual([false, true]);
    expect(rig.controller.getSlice('account')).toMatchObject({ acknowledging: false, acknowledgeFailed: false });
  });

  it('U6 が失敗を返す（印が残る）と、acknowledgeFailed（M52）。次の頼みで消える。読めなかった画面のまま', async () => {
    const rig = createRig();
    await rig.bootReady({ readStatus: 'unreadable' });
    rig.account.setAcknowledge('session', { ok: false, reason: 'failed' });
    expect(await rig.controller.acknowledgeLoss('session')).toEqual({ ok: false });
    expect(rig.controller.getSlice('account').acknowledgeFailed).toBe(true);
    expect(rig.controller.getSlice('screen').route).toBe('unreadable');
    expect(await rig.controller.acknowledgeLoss('records')).toEqual({ ok: true });
    expect(rig.controller.getSlice('account').acknowledgeFailed).toBe(false);
  });

  it('読めているとき・読み直しの最中・開いたときの確かめの最中は、U6 を呼ばず、警告 request_dropped', async () => {
    const readable = createRig();
    await readable.bootReady({ phase: 'anonymous' });
    expect(await readable.controller.acknowledgeLoss('state')).toEqual({ ok: false });
    expect(readable.account.counts.acknowledgeLoss).toBeUndefined();

    const rereading = createRig();
    await rereading.bootReady({ readStatus: 'unreadable' });
    const hold = rereading.account.holdNextReread();
    void rereading.controller.rereadAccountState();
    await flush();
    await rereading.controller.acknowledgeLoss('state');
    expect(rereading.account.counts.acknowledgeLoss).toBeUndefined();
    hold.finish();
    await flush();

    const opening = createRig();
    opening.account.core.checkOnOpen = () => new Promise<void>(() => undefined);
    await opening.controller.boot();
    opening.account.setView({ readStatus: 'unreadable' });
    await opening.controller.acknowledgeLoss('state');
    expect(opening.account.counts.acknowledgeLoss).toBeUndefined();
    expect(readable.log.count('request_dropped') + rereading.log.count('request_dropped') + opening.log.count('request_dropped')).toBe(3);
  });

  it('records を手放す前に、読み直しの機会（records.retry）を 1 回挟む。ほかの種類（state・session・upgrade）では挟まない', async () => {
    const rig = createRig();
    await rig.bootReady({ readStatus: 'unreadable' });
    const original = rig.account.core.acknowledgeLoss;
    rig.account.core.acknowledgeLoss = (k) => {
      rig.order.push(`account.acknowledgeLoss(${k})`);
      return original(k);
    };
    await rig.controller.acknowledgeLoss('records');
    expect(rig.order.filter((x) => x === 'records.retry' || x.startsWith('account.acknowledgeLoss'))).toEqual(['records.retry', 'account.acknowledgeLoss(records)']);
    expect(rig.records.counts.retry).toBe(1);
    for (const kind of ['state', 'session', 'upgrade'] as const) await rig.controller.acknowledgeLoss(kind);
    expect(rig.records.counts.retry).toBe(1); // 増えない
  });

  it('retry を待つ間も「手放しています」（acknowledging）。二度押しは U6 を呼ばない。retry が終わってから手放しに進む', async () => {
    const rig = createRig();
    await rig.bootReady({ readStatus: 'unreadable' });
    let finishRetry: () => void = () => undefined;
    rig.records.service.retry = () => new Promise<void>((resolve) => (finishRetry = resolve));
    const first = rig.controller.acknowledgeLoss('records');
    await flush();
    expect(rig.controller.getSlice('account').acknowledging).toBe(true);
    expect(rig.account.counts.acknowledgeLoss).toBeUndefined(); // retry の間は、まだ手放さない
    expect(await rig.controller.acknowledgeLoss('records')).toEqual({ ok: false }); // 二度押し
    finishRetry();
    expect(await first).toEqual({ ok: true });
    expect(rig.account.counts.acknowledgeLoss).toBe(1);
    expect(rig.controller.getSlice('account').acknowledging).toBe(false);
  });

  it('手放す前の読み直しで、印が自動で外れていたとき（U6 が not_marked を返す）は、失敗にしない。ok として扱い、読み直して画面を最新にする', async () => {
    const rig = createRig();
    await rig.bootReady({ readStatus: 'unreadable' });
    rig.account.setAcknowledge('records', { ok: false, reason: 'not_marked' });
    expect(await rig.controller.acknowledgeLoss('records')).toEqual({ ok: true });
    expect(rig.controller.getSlice('account').acknowledgeFailed).toBe(false); // M52 を出さない
    await flush();
    expect(rig.account.counts.reread).toBe(1);
    // ほかの失敗（failed）は、これまでどおり失敗
    rig.account.setAcknowledge('state', { ok: false, reason: 'failed' });
    expect(await rig.controller.acknowledgeLoss('state')).toEqual({ ok: false });
    expect(rig.controller.getSlice('account').acknowledgeFailed).toBe(true);
  });

  it('retry が投げても、今までどおり手放しに進む', async () => {
    const rig = createRig();
    await rig.bootReady({ readStatus: 'unreadable' });
    rig.records.service.retry = async () => {
      throw new Error('retry down');
    };
    expect(await rig.controller.acknowledgeLoss('records')).toEqual({ ok: true });
    expect(rig.account.counts.acknowledgeLoss).toBe(1);
  });

  it('storageRepeated：いずれかの種類の null の数が 1 以上なら真（M58）。すべて 0 なら偽（M57・M59）。読めているときは偽', async () => {
    const rig = createRig();
    await rig.bootReady({ readStatus: 'unreadable' });
    rig.account.setStorageHealth({ kinds: [{ kind: 'state', nulls: 0 }, { kind: 'records', nulls: 0 }] });
    rig.account.setView({ readStatus: 'unreadable' });
    expect(rig.controller.getSlice('account')).toMatchObject({ storageKinds: ['state', 'records'], storageRepeated: false });
    rig.account.setStorageHealth({ kinds: [{ kind: 'state', nulls: 0 }, { kind: 'records', nulls: 1 }] });
    rig.account.setView({ readStatus: 'unreadable' });
    expect(rig.controller.getSlice('account').storageRepeated).toBe(true);
    rig.account.setView({ readStatus: 'ok', phase: 'anonymous' });
    expect(rig.controller.getSlice('account')).toMatchObject({ storageKinds: [], storageRepeated: false });
  });

  it('acknowledgeLoss の間は、ほかの操作・読み直しを始めない（busy）', async () => {
    const rig = createRig();
    await rig.bootReady({ readStatus: 'unreadable' });
    let finish: () => void = () => undefined;
    rig.account.core.acknowledgeLoss = () => new Promise((resolve) => (finish = () => resolve({ ok: true, kind: 'state' })));
    void rig.controller.acknowledgeLoss('state');
    await flush();
    expect(rig.controller.getSlice('account').acknowledging).toBe(true);
    await rig.controller.rereadAccountState();
    expect(rig.account.counts.reread).toBeUndefined();
    finish();
    await flush();
    expect(rig.controller.getSlice('account').acknowledging).toBe(false);
  });
});

describe('6 章の約束（U6 → U7）：聞き手は状態を読まない・読み直しの間・開いた直後の確かめが終わるまで', () => {
  it('聞き手（onDeviceDeleted）は、アカウントの状態（state()・知らせの束）を読まず、呼ばれたことだけで動く。止めている間（gone に見える形）でも同じ', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'anonymous' });
    const stateCalls = jest.spyOn(rig.account.core, 'state');
    rig.account.setView({ phase: 'gone', goneReason: 'inactive', cleanupPending: true }); // 止めている間の見え方
    stateCalls.mockClear();
    await rig.account.deviceDeleted();
    expect(stateCalls).not.toHaveBeenCalled();
    expect(rig.settings.counts.reset).toBe(1);
    expect(rig.controller.getSlice('play').settings).toEqual(afterDeviceDeleted()); // 止めている間（gone）でも、印は「そうでない」
  });

  it('開いた直後の確かめ（checkOnOpen）が終わるまで、読み直しを始めない（押しても、前面に戻っても）。終わると始められる', async () => {
    const rig = createRig();
    let finishOpen: () => void = () => undefined;
    rig.account.core.checkOnOpen = () => new Promise<void>((resolve) => (finishOpen = resolve));
    await rig.controller.boot();
    rig.account.setView({ readStatus: 'unreadable' });
    expect(rig.controller.getSlice('account').checkingOpen).toBe(true);
    await rig.controller.rereadAccountState();
    rig.appState.emit('active');
    await flush();
    expect(rig.account.counts.reread).toBeUndefined();
    expect(rig.log.count('request_dropped')).toBeGreaterThan(0);
    finishOpen();
    await flush();
    expect(rig.controller.getSlice('account').checkingOpen).toBe(false);
    await rig.controller.rereadAccountState();
    expect(rig.account.counts.reread).toBe(1);
  });

  it('checkOnOpen が投げても・失敗の約束を返しても、確かめ中は終わる（読み直しがずっと止まらない）', async () => {
    const rig = createRig();
    rig.account.core.checkOnOpen = async () => {
      throw new Error('open check down');
    };
    await rig.controller.boot();
    await flush();
    expect(rig.controller.getSlice('account').checkingOpen).toBe(false);
    const sync = createRig();
    sync.account.core.checkOnOpen = () => {
      throw new Error('sync down');
    };
    await sync.controller.boot();
    await flush();
    expect(sync.controller.getSlice('account').checkingOpen).toBe(false);
  });

  it('読み直しの間は「確かめ中」：rereading が真で、操作は始めない。終わると戻る（画面は、これを見て「もう一度」を押せなくする）', async () => {
    const rig = createRig();
    await rig.bootReady({ readStatus: 'unreadable' });
    const hold = rig.account.holdNextReread();
    void rig.controller.rereadAccountState();
    await flush();
    expect(rig.controller.getSlice('account').rereading).toBe(true);
    hold.finish();
    await flush();
    expect(rig.controller.getSlice('account').rereading).toBe(false);
  });
});

describe('U5（0.4.0）: logout・switchAccount（BR1.5・BR2.1・BR4.3・BR4.5・BR5.1・NFR6.6）', () => {
  it('U5-BR1.5: logout は、U6 の logout を 1 回だけ頼む。成功は文を出さず、道に任せる（effect は route）。読み上げもない', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'linked', linkedProvider: 'google' });
    await rig.controller.logout();
    expect(rig.account.counts.logout).toBe(1);
    expect(rig.controller.getSlice('account').result).toMatchObject({ kind: 'logout', effect: 'route', tone: 'none' });
    expect(rig.controller.getSlice('account').result?.message).toBeUndefined();
    expect(rig.spoken).toEqual([]);
    expect(rig.controller.getSlice('account').operation).toMatchObject({ kind: 'logout', status: 'succeeded' });
  });

  it('U5-BR4.3: logout の失敗は M69（赤。すぐ読み上げる。画面に残る）。account_gone は文を出さず、道に任せる', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'linked' });
    rig.account.nextResult('logout', { kind: 'logout', status: 'failed', error: { kind: 'server_error' } });
    await rig.controller.logout();
    expect(rig.controller.getSlice('account').result).toMatchObject({ kind: 'logout', message: 'M69', tone: 'error', effect: 'stay' });
    expect(rig.spoken).toEqual([MESSAGES.M69]);
    rig.account.nextResult('logout', { kind: 'logout', status: 'failed', error: { kind: 'account_gone' } });
    await rig.controller.logout();
    expect(rig.controller.getSlice('account').result).toMatchObject({ kind: 'logout', tone: 'none', effect: 'route' });
    expect(rig.controller.getSlice('account').result?.message).toBeUndefined();
    expect(rig.spoken).toEqual([MESSAGES.M69]); // 増えない
  });

  it('U5-BR2.1: switchAccount は、U6 の switchAccount に、選んだ相手（Apple・Google）をそのまま渡して、1 回だけ頼む', async () => {
    const rig = createRig({ platform: 'ios' });
    await rig.bootReady({ phase: 'linked', linkedProvider: 'google' });
    await rig.controller.switchAccount('apple');
    expect(rig.account.counts.switchAccount).toBe(1);
    expect(rig.account.lastSwitchProvider).toBe('apple');
    await rig.controller.switchAccount('google');
    expect(rig.account.counts.switchAccount).toBe(2);
    expect(rig.account.lastSwitchProvider).toBe('google');
  });

  it.each([
    ['成功', { kind: 'switch', status: 'succeeded' }, 'M65', 'info'],
    ['同じアカウント', { kind: 'switch', status: 'succeeded', notice: 'same_account' }, 'M66', 'info'],
    ['つながっていない ID', { kind: 'switch', status: 'failed', error: { kind: 'not_linked' } }, 'M67', 'error'],
    ['通信がない', { kind: 'switch', status: 'failed', error: { kind: 'network' } }, 'M8', 'error'],
    ['数の上限', { kind: 'switch', status: 'failed', error: { kind: 'rate_limited' } }, 'M42', 'error'],
    ['同じメールのアカウント', { kind: 'switch', status: 'failed', error: { kind: 'email_exists' } }, 'M63', 'error'],
    ['そのほかの失敗', { kind: 'switch', status: 'failed', error: { kind: 'server_error' } }, 'M68', 'error'],
  ] as const)('U5-BR4.3: switchAccount の結果（%s）の文は %s。表の文を、1 回読み上げる。S9 に残る', async (_name, result, message, tone) => {
    const rig = createRig();
    await rig.bootReady({ phase: 'linked' });
    rig.account.nextResult('switch', result as never);
    await rig.controller.switchAccount('google');
    expect(rig.controller.getSlice('account').result).toMatchObject({ kind: 'switch', message, tone, effect: 'stay' });
    expect(rig.spoken).toEqual([MESSAGES[message]]);
  });

  it('U5-BR2.4: switchAccount をやめた（cancelled）：文を出さず、出している文を変えない（keep）。読み上げもない', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'linked' });
    rig.account.nextResult('switch', { kind: 'switch', status: 'failed', error: { kind: 'cancelled' } });
    await rig.controller.switchAccount('google');
    expect(rig.controller.getSlice('account').result).toMatchObject({ kind: 'switch', tone: 'none', effect: 'keep' });
    expect(rig.spoken).toEqual([]);
  });

  it('U5-BR5.1: logout・switchAccount は、設定・回数・印に触れない（設定の保存の頼みが 0 回。「この端末で消した」の知らせも出さない）', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'linked' });
    const saved = rig.settings.counts.save;
    const reset = rig.settings.counts.reset;
    const settings = rig.controller.getSlice('play').settings;
    await rig.controller.switchAccount('google');
    await rig.controller.logout();
    expect(rig.settings.counts.save).toBe(saved);
    expect(rig.settings.counts.reset).toBe(reset);
    expect(rig.controller.getSlice('play').settings).toBe(settings);
  });

  it('U5-NFR6.6: 走っている間の 2 つ目（logout・switchAccount・ほかの操作）は、U6 を呼ばず、警告 request_dropped。終わるとまた動く', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'linked' });
    const hold = rig.account.holdNextOperation('logout');
    void rig.controller.logout();
    await flush();
    expect(rig.controller.getSlice('account').operation).toMatchObject({ kind: 'logout', status: 'running' });
    await rig.controller.logout();
    await rig.controller.switchAccount('google');
    await rig.controller.deleteAccount();
    expect(rig.account.counts.logout).toBe(1);
    expect(rig.account.counts.switchAccount).toBeUndefined();
    expect(rig.account.counts.deleteAccount).toBeUndefined();
    expect(rig.log.count('request_dropped')).toBe(3);
    hold.finish();
    await flush();
    await rig.controller.switchAccount('google');
    expect(rig.account.counts.switchAccount).toBe(1);
  });

  it('U5-UT-07: 読めなかった間は、logout・switchAccount も U6 を呼ばず、警告を残す', async () => {
    const rig = createRig();
    await rig.bootReady({ readStatus: 'unreadable' });
    await rig.controller.logout();
    await rig.controller.switchAccount('google');
    expect(rig.account.counts.logout).toBeUndefined();
    expect(rig.account.counts.switchAccount).toBeUndefined();
    expect(rig.log.count('request_dropped')).toBe(2);
  });

  it('U5-BR4.5: U6 が投げても、logout は server_error 相当の失敗（M69）として終わる。画面は壊れず、操作は終わったものになる', async () => {
    const rig = createRig();
    await rig.bootReady({ phase: 'linked' });
    rig.account.core.logout = async () => {
      throw new Error('fake logout threw');
    };
    await rig.controller.logout();
    expect(rig.controller.getSlice('account').result).toMatchObject({ kind: 'logout', message: 'M69', tone: 'error' });
    expect(rig.controller.getSlice('account').operation.status).toBe('failed');
  });
});

export type { TestRig };
export { NO_LEGACY_OUTCOME };
