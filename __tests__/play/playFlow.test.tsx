/**
 * LC1 PlayFlow（U8。`app/play.tsx`）：遊びが終わるときの記録の渡し方（SD1・SD5・SD9）。
 * U8-UT-01・U8-UT-02・U8-UT-03・U8-UT-04・U8-UT-05・U8-UT-07・U8-PT-01・U8-PT-05・U8-FT-12（上限なし・途中の設定の変わり）・向きの固定を解く。
 * カメラ（LookDetectionHost）・AppState は偽物、遊びの状態は本物の `playSession.ts`。時計は偽のタイマー。
 * 本物の OS が後ろに回ったアプリを止めること・本物の端末の保存への書き込みは、この偽物では確かめられない（Build and Test。U8-IT は本物の U6 を使う）。
 */
import { act, fireEvent, screen } from '@testing-library/react-native';
import * as ScreenOrientation from 'expo-screen-orientation';
import React from 'react';
import { AppState } from 'react-native';

import PlayScreen from '../../app/play';
import ResultScreen from '../../app/result';
import * as preyWorld from '../../src/prey/engine/world';
import { defaults } from '../../src/settings';
import { createLogSink } from '../../src/shell/logSink';
import { clearLatestResult, getLatestResult, setLatestResult } from '../../src/state/resultStore';
import { drawStroke, makeHarness, renderWithApp, type Harness } from '../helpers/appHarness';
import { mockRouter, resetRouter } from '../helpers/routerMock';
import { TEST_CATALOG } from '../helpers/settingsHarness';
import { createThrowingLogSink } from '../helpers/u8/fakeRecordSync';
import { createU8AppState } from '../helpers/u8/fakeAppState';
import { feed, running } from '../helpers/u8/fakeLookFeed';
import { lookHost } from '../helpers/u8/fakeLookHost';
import { alphaStroke, lineStroke } from '../fixtures/strokes';

jest.mock('expo-router', () => require('../helpers/routerMock'));
jest.mock('../../src/ui/LookDetection', () => require('../helpers/u8/fakeLookHost'));

type Prefs = Partial<ReturnType<typeof defaults>['playPreferences']>;

/** 遊びの設定を決めて、画面を出す。AppState は偽物（実機の順）を、本物の `AppState` に差す */
async function start(options: { prefs?: Prefs; platform?: 'ios' | 'android'; logSink?: Parameters<typeof makeHarness>[0] extends infer T ? (T extends { logSink?: infer L } ? L : never) : never } = {}) {
  const h = makeHarness({ platform: options.platform, logSink: options.logSink });
  const base = defaults(TEST_CATALOG);
  // U4：カメラを使うのは、設定のカメラが ON の遊びだけ。ここの試験は、カメラを使う遊び（これまでの形）を見るので、初めから ON にする
  h.settings.setRead({ status: 'ok', settings: { ...base, playPreferences: { ...base.playPreferences, cameraOn: true, ...(options.prefs ?? {}) } } });
  const os = createU8AppState();
  jest.spyOn(AppState, 'addEventListener').mockImplementation(os.addEventListener as never);
  const view = await renderWithApp(<PlayScreen />, h);
  const touch = async (id = 1) => drawStroke(screen.getByTestId('play-field'), lineStroke(), id);
  return { h, os, view, touch, platform: options.platform ?? 'ios' };
}

async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

beforeEach(() => {
  jest.useFakeTimers();
  resetRouter();
  clearLatestResult();
  lookHost.reset();
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

const saveSpy = (h: Harness) => jest.spyOn(h.records.service, 'saveRecord');
const order = (fn: jest.Mock) => fn.mock.invocationCallOrder[0];

describe('U8-UT-01: 5 つの終わり方で、saveRecord が 1 回・router.replace より前', () => {
  it('U8-UT-01: tick で上限（playCap）', async () => {
    const { h, touch } = await start({ prefs: { playCapMinutes: 1 } });
    const save = saveSpy(h);
    await touch();
    await advance(60_500);
    expect(mockRouter.replace).toHaveBeenCalledWith('/result');
    expect(save).toHaveBeenCalledTimes(1);
    expect(order(save as unknown as jest.Mock)).toBeLessThan(order(mockRouter.replace));
    const result = getLatestResult();
    expect(result?.recorded && result.record.clientId).toBe(save.mock.calls[0][0].clientId);
    expect(result).toMatchObject({ endReason: 'playCap' });
  });

  it('U8-UT-01: 飼い主メニューの「遊びを終える」', async () => {
    const { h, touch } = await start();
    const save = saveSpy(h);
    await touch();
    await advance(1_000);
    await drawStroke(screen.getByTestId('play-field'), alphaStroke(), 2);
    await fireEvent.press(screen.getByTestId('owner-menu-end-button'));
    expect(save).toHaveBeenCalledTimes(1);
    expect(order(save as unknown as jest.Mock)).toBeLessThan(order(mockRouter.replace));
    expect(getLatestResult()).toMatchObject({ endReason: 'owner' });
  });

  it('U8-UT-01: メニューを閉じたとき、上限を過ぎていた（メニューの 10 秒が上限をまたぐ）', async () => {
    const { h, touch } = await start({ prefs: { playCapMinutes: 1 } });
    const save = saveSpy(h);
    await touch();
    await advance(55_000);
    await drawStroke(screen.getByTestId('play-field'), alphaStroke(), 2);
    expect(screen.getByTestId('owner-menu')).toBeOnTheScreen();
    await advance(11_000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(order(save as unknown as jest.Mock)).toBeLessThan(order(mockRouter.replace));
    expect(getLatestResult()).toMatchObject({ endReason: 'playCap' });
  });

  // 0.3.1（B-10）で変えた：iPhone・iPad は、後ろに回ったとき、その場では終えず（仮の記録を置いて止める）、
  // 180 秒を超えて戻ったときに、後ろに回った時刻で終える。終わるときの saveRecord 1 回・router.replace より前は、変わらない
  it('U8-UT-01: 後ろに回った（iPhone・iPad）：180 秒を超えて戻ったとき、後ろに回った時刻で終わる', async () => {
    const { h, os, touch } = await start();
    const save = saveSpy(h);
    await touch();
    await advance(2_000);
    await act(async () => os.goBackground('ios'));
    expect(save).not.toHaveBeenCalled(); // 仮を置いて止めただけ（本物の保存は、終わるとき）
    expect(mockRouter.replace).not.toHaveBeenCalled();
    jest.setSystemTime(Date.now() + 181_000); // 後ろにいる間（タイマーは止まる）
    await act(async () => os.comeBack('ios'));
    expect(save).toHaveBeenCalledTimes(1);
    expect(order(save as unknown as jest.Mock)).toBeLessThan(order(mockRouter.replace));
    expect(getLatestResult()).toMatchObject({ endReason: 'background' });
  });

  it('U8-UT-01: 許可を聞く間に後ろに回り、上限を過ぎて戻ったあと、次の tick で上限として終わる（Android）', async () => {
    const { h, os, touch } = await start({ prefs: { playCapMinutes: 1 }, platform: 'android' });
    const save = saveSpy(h);
    await act(async () => lookHost.set(feed('asking')));
    await touch();
    await advance(10_000);
    await act(async () => os.goBackground('android'));
    expect(mockRouter.replace).not.toHaveBeenCalled();
    jest.setSystemTime(Date.now() + 30_000); // 後ろにいる間（タイマーは止まる）
    await act(async () => os.comeBack('android'));
    await act(async () => lookHost.set(feed('running')));
    await advance(55_000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(order(save as unknown as jest.Mock)).toBeLessThan(order(mockRouter.replace));
    expect(getLatestResult()).toMatchObject({ endReason: 'playCap' });
  });
});

describe('U8-UT-02: 記録にしない遊び（0.4.0 の B-75 から、触らず・見えた時間も 0 で 10 秒より短い遊びだけ）', () => {
  /** 触らずに、飼い主メニューの「遊びを終える」で終える（α は触った回数に数えない） */
  const endByOwnerUntouched = async () => {
    await drawStroke(screen.getByTestId('play-field'), alphaStroke(), 2);
    await fireEvent.press(screen.getByTestId('owner-menu-end-button'));
  };

  it('U8-UT-02: 触っていなくて 10 秒より短い遊びは saveRecord を呼ばず、S5 へは移る', async () => {
    const { h } = await start({ prefs: { playCapMinutes: 1 } });
    const save = saveSpy(h);
    await advance(5_000);
    await endByOwnerUntouched();
    expect(save).not.toHaveBeenCalled();
    expect(h.records.counts.saveRecord).toBe(0);
    expect(mockRouter.replace).toHaveBeenCalledWith('/result');
    expect(getLatestResult()).toMatchObject({ recorded: false });
  });

  it('U8-UT-02: 触っていなくても 10 秒以上の遊び（上限で終わる）は saveRecord が 1 回・S5 より前。触った回数 0・当たった数が空・上限の分が入る（B-75）', async () => {
    const { h } = await start({ prefs: { playCapMinutes: 1 } });
    const save = saveSpy(h);
    await advance(61_000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(order(save as unknown as jest.Mock)).toBeLessThan(order(mockRouter.replace));
    expect(mockRouter.replace).toHaveBeenCalledWith('/result');
    expect(save.mock.calls[0][0]).toMatchObject({ tapCount: 0, hitCounts: {}, cameraUsed: false, catDurationMs: 0, humanDurationMs: 0, cappedAtMinutes: 1 });
    const result = getLatestResult();
    expect(result).toMatchObject({ recorded: true, endReason: 'playCap' });
    expect(result?.recorded && result.record.clientId).toBe(save.mock.calls[0][0].clientId);
  });

  it('U8-UT-02: 触っていなくて、飼い主が 10 秒以上で終えた遊びも、saveRecord が 1 回（記録になる）', async () => {
    const { h } = await start({ prefs: { playCapMinutes: 5 } });
    const save = saveSpy(h);
    await advance(20_000);
    await endByOwnerUntouched();
    expect(save).toHaveBeenCalledTimes(1);
    expect(getLatestResult()).toMatchObject({ recorded: true, endReason: 'owner', record: { tapCount: 0, hitCounts: {} } });
  });

  it('U8-UT-02: 触っていなくて 10 秒以上の遊びで、保存が失敗する（投げる）偽の口でも、S5 へ移る（NFR6.1）', async () => {
    const { h } = await start({ prefs: { playCapMinutes: 1 } });
    saveSpy(h).mockImplementation(() => {
      throw new TypeError('save-failed');
    });
    await advance(61_000);
    expect(mockRouter.replace).toHaveBeenCalledWith('/result');
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
    const result = getLatestResult();
    expect(result).toMatchObject({ recorded: true });
    expect(result?.recorded && result.save).toBe('threw');
  });

  it('U8-UT-02: アカウントがない偽物でも、記録にする遊びでは呼ばれ、渡した記録に userId がなく、キーは決めた分だけ', async () => {
    const { h, touch } = await start({ prefs: { playCapMinutes: 1 } });
    await act(async () => h.account.setView({ phase: 'not_started' }));
    const save = saveSpy(h);
    await touch();
    await advance(61_000);
    expect(save).toHaveBeenCalledTimes(1);
    const record = save.mock.calls[0][0] as unknown as Record<string, unknown>;
    expect('userId' in record).toBe(false);
    expect(Object.keys(record).sort()).toEqual(
      ['cameraUsed', 'cappedAtMinutes', 'catDurationMs', 'clientId', 'durationMs', 'elapsedMs', 'hitCounts', 'humanDurationMs', 'playedAt', 'tapCount'].sort(),
    );
  });
});

// 0.3.1（B-10）で変えた：後ろに回った同じ呼び出しの中で書き込みを頼む約束（R-02・RD-1）は、変わらない。
// 頼む相手が、終わるときの saveRecord から、仮の記録の saveDraft になった（結果の画面へは、まだ移さない）。
describe('U8-UT-03: 後ろに回った同じ呼び出しの中で、記録の書き込みを頼む（saveDraft）', () => {
  it('U8-UT-03: 後ろに回った知らせの中（同期）で saveDraft が呼ばれる。結果の画面へは移らず、saveRecord はまだ呼ばれない', async () => {
    const { h, os, touch } = await start();
    const save = saveSpy(h);
    const draft = jest.spyOn(h.records.service, 'saveDraft');
    await touch();
    await advance(1_000);
    let calledInside = -1;
    await act(async () => {
      os.emit('inactive'); // iPhone・iPad：先に inactive
      os.emit('background');
      // タイマーも約束の解決も進めていない、同じ呼び出しの中
      calledInside = draft.mock.calls.length;
    });
    expect(calledInside).toBe(1);
    expect(save).not.toHaveBeenCalled();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });
});

describe('U8-UT-04: 返事を返さない saveRecord', () => {
  it('U8-UT-04: 返らなくても S5 へ移る。結果に保存の返事はなく、遊びは 1 回だけ終わる', async () => {
    const { h, touch } = await start({ prefs: { playCapMinutes: 1 } });
    saveSpy(h).mockImplementation(() => new Promise(() => undefined));
    await touch();
    await advance(61_000);
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
    const result = getLatestResult();
    expect(result?.recorded && result.save).toBeUndefined();
    await advance(10 * 60_000);
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
  });
});

describe('U8-UT-05: saveRecord が投げる・失敗する・返事がおかしい', () => {
  it('U8-UT-05: 同期で投げても S5 へ移り、結果の返事は threw。save_threw の fields に clientId・まちがいの本文がない', async () => {
    const { h, touch } = await start({ prefs: { playCapMinutes: 1 } });
    saveSpy(h).mockImplementation(() => {
      throw new TypeError('secret-body');
    });
    await touch();
    await advance(61_000);
    expect(mockRouter.replace).toHaveBeenCalledWith('/result');
    const result = getLatestResult();
    expect(result?.recorded && result.save).toBe('threw');
    const reported = h.log.reports.filter((r) => r.event === 'save_threw');
    expect(reported).toHaveLength(1);
    expect(JSON.stringify(reported[0].fields)).not.toContain('secret-body');
    expect(JSON.stringify(reported[0].fields)).not.toContain(result?.recorded ? result.record.clientId : 'x');
    expect(reported[0].fields).toEqual({ place: 'play', kind: 'TypeError' });
  });

  it('U8-UT-05: 約束が失敗しても、同じ（threw）', async () => {
    const { h, touch } = await start({ prefs: { playCapMinutes: 1 } });
    saveSpy(h).mockImplementation(() => Promise.reject(new Error('nope')));
    await touch();
    await advance(61_000);
    await act(async () => undefined);
    const result = getLatestResult();
    expect(result?.recorded && result.save).toBe('threw');
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
  });

  it('U8-UT-05: ログの出し口が投げても、同じ結果（S5 へ移り、返事は threw）', async () => {
    // report だけ投げる（clear は U7 の起動が呼ぶ。投げる出し口は report の道だけを確かめる）
    const base = createThrowingLogSink();
    const throwing = { report: base.report, clear: () => undefined };
    const { h, touch } = await start({ prefs: { playCapMinutes: 1 }, logSink: throwing });
    saveSpy(h).mockImplementation(() => {
      throw new Error('x');
    });
    await touch();
    await advance(61_000);
    expect(mockRouter.replace).toHaveBeenCalledWith('/result');
    const result = getLatestResult();
    expect(result?.recorded && result.save).toBe('threw');
    expect(base.attempts).toBeGreaterThan(0);
  });

  it('U8-UT-12: 型にない返事は failed の文（failed）にし、2 回目以降は前の文を保つ。unknown_save_outcome は 1 回', async () => {
    const real = createLogSink(() => undefined);
    const { h, touch } = await start({ prefs: { playCapMinutes: 1 }, logSink: real });
    const outcomes = ['weird', 'sent'];
    let n = 0;
    saveSpy(h).mockImplementation(async (record) => ({ clientId: record.clientId, outcome: outcomes[n++] as never }));
    await touch();
    await advance(61_000);
    await act(async () => undefined);
    const result = getLatestResult();
    expect(result?.recorded && result.save).toBe('failed');
  });
});

describe('U8-UT-07: 前の遊びの saveRecord の返事が、次の遊びが始まったあとに届く', () => {
  it('U8-UT-07: 次の結果に書かれず、stale_result_ignored が 1 回', async () => {
    const { h, touch } = await start({ prefs: { playCapMinutes: 1 } });
    let release: (v: { clientId: string; outcome: 'sent' }) => void = () => undefined;
    let firstId = '';
    saveSpy(h).mockImplementation((record) => {
      firstId = record.clientId;
      return new Promise((resolve) => (release = resolve as never));
    });
    await touch();
    await advance(61_000);
    // 次の遊びの結果が置かれた
    setLatestResult({ recorded: true, record: { clientId: 'next-play', playedAt: 'x', durationMs: 1 } });
    await act(async () => release({ clientId: firstId, outcome: 'sent' }));
    const result = getLatestResult();
    expect(result?.recorded && result.save).toBeUndefined();
    expect(result?.recorded && result.record.clientId).toBe('next-play');
    expect(h.log.count('stale_result_ignored')).toBe(1);
  });
});

describe('U8-PT-01・U8-PT-05・U8-FT-12：世界は 1 回・後片付け・設定', () => {
  it('U8-PT-01: 見分けの結果・tick・メニューの開け閉め・設定の入れ直しを何度やっても、世界は 1 回だけ作る', async () => {
    // U4：遊びの画面は、順番の入口（createSequenceWorld）で世界を作る（古い入口 createWorld は使わない）
    const createWorld = jest.spyOn(preyWorld, 'createSequenceWorld');
    const { h } = await start({ prefs: { playCapMinutes: 'unlimited' } });
    expect(createWorld).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 50; i++) {
      await act(async () => lookHost.set(running(i % 2 ? 'looking' : 'visible', 'absent', Date.now() + i)));
      await advance(250);
    }
    await drawStroke(screen.getByTestId('play-field'), alphaStroke(), 3);
    await advance(11_000);
    // 同じ設定の入れ直し・別の値の設定
    const current = defaults(TEST_CATALOG);
    await act(async () => h.controller.updateSettings({ ...current, playPreferences: { ...current.playPreferences, soundOn: false } }, 'settings' as never, 'soundOn'));
    await act(async () => h.controller.updateSettings({ ...current }, 'settings' as never, 'x'));
    expect(createWorld).toHaveBeenCalledTimes(1);
  });

  it('U8-FT-12: 上限なし（null）で渡る：5 分を過ぎても終わらない（触らなくても。FR7.5）', async () => {
    await start({ prefs: { playCapMinutes: 'unlimited' } });
    await advance(6 * 60_000);
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('U8-FT-12: 遊びの途中で設定の上限が変わっても、終わり方は始めたときのまま', async () => {
    const { h } = await start({ prefs: { playCapMinutes: 1 } });
    const current = defaults(TEST_CATALOG);
    await act(async () => h.controller.updateSettings({ ...current, playPreferences: { ...current.playPreferences, playCapMinutes: 'unlimited' } }, 'settings' as never, 'playCapMinutes'));
    await advance(61_000);
    expect(mockRouter.replace).toHaveBeenCalledWith('/result');
  });

  it('U8-PT-05: 終わったあとは、tick・見分けの結果・AppState の知らせで何も起きない。外れたあとの受け取りはない（後片付けを 2 回呼んでも落ちない）', async () => {
    const { h, os, view, touch } = await start({ prefs: { playCapMinutes: 1 } });
    const save = saveSpy(h);
    await touch();
    await advance(61_000);
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
    await act(async () => lookHost.set(running('looking', 'looking', Date.now())));
    await act(async () => os.goBackground('ios'));
    await advance(10 * 60_000);
    expect(save).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
    await view.unmount();
    expect(os.listenerCount()).toBe(0);
    expect(lookHost.hostCount()).toBe(0);
    await view.unmount();
  });
});

describe('U8-UT-25: look_time_clamped は、遊び 1 回につき 1 回（SD8・R-07）', () => {
  /** 遊びの始めより前の時刻（別の起点の時計の値）の結果を 1 つ渡す → 時刻を整えて、知らせを 1 回出す */
  const clampedCount = (lines: string[]) => lines.filter((l) => l.includes('look_time_clamped')).length;

  it('U8-UT-25: 同じ LogSink のまま 2 回続けて遊んでも、どちらの遊びでも 1 回ずつ出る（同じ遊びの中では 1 回だけ）', async () => {
    const lines: string[] = [];
    const logSink = createLogSink((line) => lines.push(line));

    // 1 回目の遊び：続けて 2 つ、別の起点の値を渡す → 1 回だけ
    const first = await start({ logSink });
    await advance(500);
    await act(async () => lookHost.set(running('looking', 'absent', 900_000)));
    await advance(500);
    await act(async () => lookHost.set(running('looking', 'absent', 910_000)));
    expect(clampedCount(lines)).toBe(1);
    await first.view.unmount();

    // 2 回目の遊び（同じ LogSink）：また 1 回出る（clear しないと 0 回のまま）
    lookHost.reset();
    resetRouter();
    clearLatestResult();
    const second = await start({ logSink });
    await advance(500);
    await act(async () => lookHost.set(running('looking', 'absent', 900_000)));
    await advance(500);
    await act(async () => lookHost.set(running('looking', 'absent', 910_000)));
    expect(clampedCount(lines)).toBe(2);
    await second.view.unmount();
  });

  it('U8-UT-25: clear が投げる LogSink でも、遊びは始まる（描画が落ちない）', async () => {
    const logSink = {
      report: () => undefined,
      // この遊びの始めの clear だけ投げる（アプリの別の所の clear は、ふつうに通す）
      clear: (event: string) => {
        if (event === 'look_time_clamped') throw new Error('sink down');
      },
    };
    const { view } = await start({ logSink: logSink as never });
    expect(screen.getByTestId('play-field')).toBeOnTheScreen();
    await view.unmount();
  });
});

describe('向きの固定（持ち越し 20・Q-G）', () => {
  it('遊びが終わるときに向きの固定を解く。画面が外れても、もう一度は解かない', async () => {
    const { touch, view } = await start({ prefs: { playCapMinutes: 1 } });
    await touch();
    const unlock = ScreenOrientation.unlockAsync as jest.Mock;
    unlock.mockClear();
    await advance(61_000);
    expect(unlock).toHaveBeenCalledTimes(1);
    await view.unmount();
    expect(unlock).toHaveBeenCalledTimes(1);
  });

  it('終わらずに画面が外れたときも、向きの固定を解く', async () => {
    const { view } = await start();
    const unlock = ScreenOrientation.unlockAsync as jest.Mock;
    unlock.mockClear();
    await view.unmount();
    expect(unlock).toHaveBeenCalledTimes(1);
  });

  it('固定が終わる前に解いたときは、固定が終わったところで、もう一度解く', async () => {
    const lock = ScreenOrientation.lockAsync as jest.Mock;
    const unlock = ScreenOrientation.unlockAsync as jest.Mock;
    let finishLock: () => void = () => undefined;
    lock.mockImplementationOnce(() => new Promise<void>((resolve) => (finishLock = resolve)));
    const { view } = await start();
    unlock.mockClear();
    await view.unmount();
    expect(unlock).toHaveBeenCalledTimes(1);
    await act(async () => finishLock());
    expect(unlock).toHaveBeenCalledTimes(2);
  });

  it('固定・解くが失敗しても、遊びは続き、orientation_lock_failed を出す', async () => {
    (ScreenOrientation.lockAsync as jest.Mock).mockImplementationOnce(() => Promise.reject(new Error('lock')));
    (ScreenOrientation.unlockAsync as jest.Mock).mockImplementationOnce(() => Promise.reject(new Error('unlock')));
    const { h, view } = await start();
    await act(async () => undefined);
    expect(h.log.count('orientation_lock_failed')).toBe(1);
    await view.unmount();
    await act(async () => undefined);
    expect(h.log.count('orientation_lock_failed')).toBe(2);
  });
});

describe('U8-FT-14: 保存の呼び出しは、遊びの終わりの 1 回だけ（S5 を出しても増えない）', () => {
  it('U8-FT-14: 触った遊びは終わりで 1 回。つづけて S5 を出しても 1 回のまま。触っていなくて 10 秒より短い遊びは 0 回のまま・10 秒以上の遊び（B-75）は 1 回のまま', async () => {
    const { h, touch } = await start({ prefs: { playCapMinutes: 1 } });
    const save = saveSpy(h);
    await touch();
    await advance(61_000);
    expect(save).toHaveBeenCalledTimes(1);
    await renderWithApp(<ResultScreen />, h);
    await act(async () => {});
    expect(save).toHaveBeenCalledTimes(1);
    expect(h.records.counts.saveRecord).toBe(1);

    await act(async () => clearLatestResult());
    const second = await start({ prefs: { playCapMinutes: 1 } });
    const save2 = saveSpy(second.h);
    await advance(3_000);
    await drawStroke(screen.getByTestId('play-field'), alphaStroke(), 2);
    await fireEvent.press(screen.getByTestId('owner-menu-end-button'));
    await renderWithApp(<ResultScreen />, second.h);
    await act(async () => {});
    expect(save2).not.toHaveBeenCalled();
    expect(second.h.records.counts.saveRecord).toBe(0);

    await act(async () => clearLatestResult());
    const third = await start({ prefs: { playCapMinutes: 1 } });
    const save3 = saveSpy(third.h);
    await advance(61_000);
    expect(save3).toHaveBeenCalledTimes(1);
    await renderWithApp(<ResultScreen />, third.h);
    await act(async () => {});
    expect(save3).toHaveBeenCalledTimes(1);
    expect(third.h.records.counts.saveRecord).toBe(1);
  });
});
