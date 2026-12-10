/**
 * U8 Step 12（GR01-b・GR08-c）：U6 の本物の RecordSync（端末の保存＝U3 の iOS の写し・通信・セッションだけ偽物）に、
 * 本物の PlayFlow の `finish`（`app/play.tsx`）と S5（`app/result.tsx`）をつなぐ。
 * `U8-IT-01:`〜`U8-IT-03:`・`U8-UT-10:` の (a)〜(e)。
 *
 * 偽物と本物で違う所（本物の AsyncStorage・本物の通信・OS が後ろに回ったアプリを止めること）は、
 * `code-summary.md` の 3.9 に書いたとおり、ここでは「確かめた」にしない（Build and Test の実機へ）。
 */
import { act, screen } from '@testing-library/react-native';
import React from 'react';
import { AppState } from 'react-native';

import PlayScreen from '../../app/play';
import ResultScreen from '../../app/result';
import { defaults } from '../../src/settings';
import { PENDING_KEY_V2 } from '../../src/account/policy';
import { SCREEN_TEXT } from '../../src/shell/screenTexts';
import { clearLatestResult, getLatestResult } from '../../src/state/resultStore';
import { drawStroke, makeHarness, renderWithApp } from '../helpers/appHarness';
import { createHarness, OK, record } from '../helpers/account/recordHarness';
import { createIosLikeStorage, countCalls } from '../helpers/iosLikeStorage';
import { mockRouter, resetRouter } from '../helpers/routerMock';
import { TEST_CATALOG } from '../helpers/settingsHarness';
import { createU8AppState } from '../helpers/u8/fakeAppState';
import { lookHost } from '../helpers/u8/fakeLookHost';
import { flush } from '../helpers/u7/services';
import { lineStroke } from '../fixtures/strokes';
import type { IosLikeStorage } from '../helpers/iosLikeStorage';
import type { TableReply } from '../../src/account/replyMapper';

jest.mock('expo-router', () => require('../helpers/routerMock'));
jest.mock('../../src/ui/LookDetection', () => require('../helpers/u8/fakeLookHost'));

const KEY = PENDING_KEY_V2;
const SAVED_TEXT = '記録しました';
const KEPT_TEXT = '保存待ち（通信が戻ったら自動で送ります）';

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

/** 本物の RecordSync を、アプリの部品の `records` に差して、遊びの画面を出す */
async function startWithReal(options: { storage?: IosLikeStorage; userId?: string | undefined } = {}) {
  const real = createHarness({ storage: options.storage, ...('userId' in options ? { userId: options.userId } : {}) });
  const h = makeHarness();
  (h.services as { records: unknown }).records = real.sync;
  const base = defaults(TEST_CATALOG);
  h.settings.setRead({ status: 'ok', settings: { ...base, playPreferences: { ...base.playPreferences, playCapMinutes: 1 } } });
  const os = createU8AppState();
  jest.spyOn(AppState, 'addEventListener').mockImplementation(os.addEventListener as never);
  const view = await renderWithApp(React.createElement(PlayScreen), h);
  const touch = async (id = 1) => drawStroke(screen.getByTestId('play-field'), lineStroke(), id);
  return { real, h, os, view, touch };
}

/** 遊びを上限で終わらせて、S5 へ（本物の finish）。そのあと S5 を出す */
async function playToResult(ctx: Awaited<ReturnType<typeof startWithReal>>) {
  await ctx.touch();
  await advance(61_000);
  expect(mockRouter.replace).toHaveBeenCalledWith('/result');
  await ctx.view.unmount();
  const result = await renderWithApp(React.createElement(ResultScreen), ctx.h);
  await act(async () => flush());
  return result;
}

const statusText = () => screen.getByTestId('result-save-status');

describe('U8-IT-01: 送り直しの通信を遅らせた本物の上で、後ろに回った知らせの中の saveRecord', () => {
  it('U8-IT-01: 通信の返事を進めないまま、端末の保存への書き込みが届く。recordState は返事の前に kept', async () => {
    const ctx = await startWithReal();
    const { real, os, touch } = ctx;
    // 先に、送れていない記録を 1 つ置き、その送り直しの通信を返さない
    real.net.online = false;
    await act(async () => void (await real.sync.saveRecord(record('slow'))));
    real.net.online = true;
    let releaseNetwork!: (reply: TableReply) => void;
    real.table.onInsert = () =>
      new Promise<TableReply>((resolve) => {
        releaseNetwork = resolve;
      }) as unknown as TableReply;
    let retrying!: Promise<unknown>;
    await act(async () => {
      retrying = real.sync.retry(); // 通信を待っている
      await flush(40);
    });
    expect(real.table.inserts).toHaveLength(1);

    await touch();
    await advance(2_000);
    const before = countCalls(real.storage, 'setItem', KEY);
    // 0.3.1（B-10）で変えた：後ろに回った知らせの同じ呼び出しの中で頼むのは、仮の記録（saveDraft）。結果の画面へは移さず、送りの通信にも並ばない
    await act(async () => os.goBackground('ios'));
    await act(async () => flush(40));
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(countCalls(real.storage, 'setItem', KEY)).toBeGreaterThan(before); // 通信の返事を進める前に、保存に届いた
    const stored = JSON.parse(real.storage.disk.file(KEY) as string) as Array<{ clientId: string; draft?: boolean }>;
    const drafts = stored.filter((r) => r.draft === true);
    expect(drafts).toHaveLength(1); // 仮が、印つきで、端末に置かれた
    expect(real.table.inserts).toHaveLength(1); // 仮は送らない（送りの通信は、前に始めた 1 件だけ）
    // 180 秒を超えて戻ると、同じ clientId の本物が、仮を置き換えて、結果の画面へ。返事の前に kept
    jest.setSystemTime(Date.now() + 181_000);
    await act(async () => os.comeBack('ios'));
    await act(async () => flush(40));
    expect(mockRouter.replace).toHaveBeenCalledWith('/result');
    const result = getLatestResult();
    const clientId = result?.recorded ? result.record.clientId : '';
    expect(clientId).toBe(drafts[0].clientId);
    const storedAfter = JSON.parse(real.storage.disk.file(KEY) as string) as Array<{ clientId: string; draft?: boolean }>;
    expect(storedAfter.filter((r) => r.clientId === clientId)).toHaveLength(1); // 二重にならない
    expect(storedAfter.some((r) => r.draft === true)).toBe(false);
    expect(real.sync.recordState(clientId)).toBe('kept'); // 返事の前に kept

    real.table.onInsert = () => OK;
    await act(async () => {
      releaseNetwork(OK);
      await retrying;
      await flush(60);
    });
  });
});

describe('U8-IT-02: 端末に書けない保存の上で', () => {
  it('U8-IT-02: 書き込みが失敗する保存 → recordState は unsaved（kept でない）。S5 に M62、「保存待ち」は出ない', async () => {
    const storage = createIosLikeStorage();
    storage.faults.rejectSet.add(KEY);
    const ctx = await startWithReal({ storage });
    ctx.real.table.onInsert = () => ({ type: 'result', status: 500 });
    await playToResult(ctx);
    const clientId = (() => {
      const r = getLatestResult();
      return r?.recorded ? r.record.clientId : '';
    })();
    expect(ctx.real.sync.recordState(clientId)).toBe('unsaved');
    expect(statusText()).toHaveTextContent(new RegExp(SCREEN_TEXT.M62));
    expect(screen.queryByText(KEPT_TEXT)).toBeNull();
    expect(screen.queryByText(/再試行/)).toBeNull();
  });
});

describe('U8-IT-03: 記録のキーを読めない保存の上で', () => {
  /** 起動 1 で記録を置き、起動 2 でそのキーのファイルを読めなくする */
  async function unreadableStorage(): Promise<IosLikeStorage> {
    const first = createIosLikeStorage();
    const seed = createHarness({ storage: first });
    seed.net.online = false;
    await seed.sync.saveRecord(record('disk1'));
    await seed.sync.saveRecord(record('disk2'));
    const run = first.restart();
    run.faults.unreadableFiles.add(KEY);
    return run;
  }

  it('U8-IT-03: 読めない保存 → 返事は failed・recordState は unsaved → M62 が出て、「保存待ち」も failed の文も出ない', async () => {
    const ctx = await startWithReal({ storage: await unreadableStorage() });
    ctx.real.table.onInsert = () => ({ type: 'result', status: 500 });
    await playToResult(ctx);
    const r = getLatestResult();
    expect(r?.recorded && r.save).toBe('failed'); // 返事は failed
    expect(r?.recorded && ctx.real.sync.recordState(r.record.clientId)).toBe('unsaved');
    expect(statusText()).toHaveTextContent(new RegExp(SCREEN_TEXT.M62));
    expect(screen.queryByText(KEPT_TEXT)).toBeNull();
    expect(screen.queryByText(/保存できていない記録があります/)).toBeNull();
  });

  it('U8-IT-03: unsaved のあと sent → 「記録しました」', async () => {
    const ctx = await startWithReal({ storage: await unreadableStorage() });
    ctx.real.table.onInsert = () => ({ type: 'result', status: 500 });
    await playToResult(ctx);
    expect(statusText()).toHaveTextContent(new RegExp(SCREEN_TEXT.M62));
    const r = getLatestResult();
    const clientId = r?.recorded ? r.record.clientId : '';
    // 通信が戻って、メモリにある記録が送れる（本物の retry）
    ctx.real.table.onInsert = () => OK;
    await act(async () => ctx.real.sync.retry());
    await act(async () => flush(40));
    expect(ctx.real.sync.recordState(clientId)).toBe('sent');
    expect(statusText()).toHaveTextContent(SAVED_TEXT);
  });

  it('U8-IT-03: kept → 「保存待ち」（通信がない）。discarded → M31 だけ', async () => {
    const ctx = await startWithReal();
    ctx.real.net.online = false;
    await playToResult(ctx);
    expect(statusText()).toHaveTextContent(KEPT_TEXT);
    // アカウントがなくなって捨てる（account_gone。対象のアカウントを指す。U5・NFR4.6）
    await act(async () => ctx.real.sync.discardAll('account_gone', 'user-a'));
    await act(async () => flush(40));
    expect(statusText()).toHaveTextContent(new RegExp(SCREEN_TEXT.M31));
    expect(screen.queryByText(/再試行/)).toBeNull();
    expect(screen.queryByText(KEPT_TEXT)).toBeNull();
  });
});

describe('U8-UT-10: 遊びの記録が、U6 の本物の中で、どう動くか', () => {
  it('U8-UT-10: (a) アカウントなしで kept → discardAll(account_gone) → M31 だけ（再試行の案内なし）', async () => {
    // アカウントなし（セッションなし・持ち主なし）で始める。通信は切らない（アカウントの有無だけを見る）
    const ctx = await startWithReal({ userId: undefined });
    await playToResult(ctx);
    const r = getLatestResult();
    const clientId = r?.recorded ? r.record.clientId : '';
    expect(ctx.real.table.inserts).toHaveLength(0); // アカウントがないので送っていない
    expect(ctx.real.sync.recordState(clientId)).toBe('kept'); // 先に「ある（kept）」を見る
    await act(async () => ctx.real.sync.discardAll('account_gone', undefined)); // アカウントなし：持ち主なしの記録が対象
    await act(async () => flush(40));
    expect(ctx.real.sync.recordState(clientId)).toBe('discarded');
    expect(statusText()).toHaveTextContent(new RegExp(SCREEN_TEXT.M31));
    expect(screen.queryByText(/再試行|保存待ち/)).toBeNull();
  });

  it('U8-UT-10: (b) kept → 通信を戻して送れる → 「記録しました」', async () => {
    const ctx = await startWithReal();
    ctx.real.net.online = false;
    await playToResult(ctx);
    expect(statusText()).toHaveTextContent(KEPT_TEXT);
    ctx.real.net.online = true;
    await act(async () => ctx.real.sync.retry());
    await act(async () => flush(40));
    expect(statusText()).toHaveTextContent(SAVED_TEXT);
    expect(ctx.real.table.inserts).toHaveLength(1);
  });

  it('U8-UT-10: (c) 送りの失敗が続いて failed → 通信が直れば、retry で送れて「記録しました」', async () => {
    const ctx = await startWithReal();
    ctx.real.table.onInsert = () => ({ type: 'result', status: 500 });
    await playToResult(ctx);
    const r = getLatestResult();
    const clientId = r?.recorded ? r.record.clientId : '';
    for (let i = 0; i < 5; i += 1) await act(async () => ctx.real.sync.retry()); // 失敗を重ねる
    await act(async () => flush(40));
    expect(ctx.real.sync.recordState(clientId)).toBe('failed');
    expect(statusText()).toHaveTextContent(/保存できていない記録があります/);
    ctx.real.table.onInsert = () => OK;
    await act(async () => ctx.real.sync.retry());
    await act(async () => flush(40));
    expect(ctx.real.sync.recordState(clientId)).toBe('sent');
    expect(statusText()).toHaveTextContent(SAVED_TEXT);
  });

  it('U8-UT-10: (d) 記録のキーを読めない保存では、ディスクのファイルを上書きしない（unsaved のまま）', async () => {
    const first = createIosLikeStorage();
    const seed = createHarness({ storage: first });
    seed.net.online = false;
    await seed.sync.saveRecord(record('disk1'));
    const run = first.restart();
    run.faults.unreadableFiles.add(KEY);
    const before = run.disk.file(KEY);
    const ctx = await startWithReal({ storage: run });
    ctx.real.table.onInsert = () => ({ type: 'result', status: 500 });
    await playToResult(ctx);
    const r = getLatestResult();
    expect(r?.recorded && ctx.real.sync.recordState(r.record.clientId)).toBe('unsaved');
    expect(run.disk.file(KEY)).toBe(before);
  });

  it('U8-UT-10: (e) 書き込みが失敗する保存でも、送れれば sent（「記録しました」）（送れない場合の unsaved は U8-IT-02 で見る）', async () => {
    const storage = createIosLikeStorage();
    storage.faults.rejectSet.add(KEY);
    const ctx = await startWithReal({ storage });
    await playToResult(ctx); // 送れる（既定）
    const r = getLatestResult();
    expect(r?.recorded && ctx.real.sync.recordState(r.record.clientId)).toBe('sent');
    expect(statusText()).toHaveTextContent(SAVED_TEXT);
  });
});

// 型の確かめ：`TableReply` を使う（使われない import を残さない）
export type { TableReply };
