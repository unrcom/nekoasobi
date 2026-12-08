/**
 * UT-18: 本物の `app/_layout.tsx` を描き、`AppState.addEventListener` に登録された受け手に background と active を 3 回送る。
 * `auth.startAutoRefresh`・`stopAutoRefresh` の呼ばれた数が、どちらも 0（NFR3.2。自動の更新の呼び出しは、U6 だけが持つ）。
 * **直す前の `_layout.tsx` では落ちる**（Step 14 で、落ちることを `code-summary.md` に記録した）。
 * 本物の `expo-router`（`renderRouter`）で描く（`jest.config.js` の `standard-navigation` の足しが前提）。
 * Step 24 で、`_layout.tsx` は新しい provider（`AppStateProvider`）と `RootNavigator` に切りかわった。組み立て（`createDefaultAppServices`）だけを偽物にする。
 */
import { waitFor } from '@testing-library/react-native';
import { renderRouter, screen } from 'expo-router/testing-library';
import React from 'react';
import * as ScreenOrientation from 'expo-screen-orientation';
import { AppState, Dimensions, Platform, Text } from 'react-native';

import RootLayout from '../../app/_layout';
import { createFakeAppState } from '../helpers/u7/fakePorts';
import { createRig, flush, type TestRig } from '../helpers/u7/services';

// 偽の Supabase のクライアント：自動の更新の呼び出しを数える（本物の通信・保存には触れない）。ここを通る道は、今はない（0 回のまま）
const mockAuth = { startAutoRefresh: jest.fn(), stopAutoRefresh: jest.fn() };
jest.mock('../../src/data/supabase', () => ({
  getSupabase: () => ({ auth: mockAuth }),
  createSupabaseClient: () => ({ auth: mockAuth }),
  SupabaseConfigError: class SupabaseConfigError extends Error {},
}));

// 組み立てだけを偽物にする（本物の AppStateProvider・controller・RootNavigator は、そのまま使う）
let mockRig: TestRig;
const mockCreateDefaultAppServices = jest.fn();
jest.mock('../../src/state/defaultServices', () => ({
  createDefaultAppServices: (...args: unknown[]) => mockCreateDefaultAppServices(...args),
}));

const screens = Object.fromEntries(
  ['welcome', 'index', 'guide', 'play', 'result', 'records', 'settings', 'camera-probe'].map((name) => [name, () => <Text>{name}</Text>]),
);

describe('UT-18: 自動の更新の呼び出しがない', () => {
  beforeEach(() => {
    mockAuth.startAutoRefresh.mockClear();
    mockAuth.stopAutoRefresh.mockClear();
    mockRig = createRig();
    mockCreateDefaultAppServices.mockReset();
    mockCreateDefaultAppServices.mockImplementation(() => mockRig.services);
  });
  afterEach(() => jest.restoreAllMocks());

  // Step 14：直す前の形では落ちた（`code-summary.md` の 3.10）。Step 15 で `_layout.tsx` の自動の更新をなくして通常の `it` に直し、Step 24 で新しい provider に切りかえた
  it('UT-18: background・active を 3 回送っても、startAutoRefresh・stopAutoRefresh が 0 回', async () => {
    const fake = createFakeAppState();
    jest.spyOn(AppState, 'addEventListener').mockImplementation(fake.addEventListener as never);
    await renderRouter({ _layout: RootLayout, ...screens });
    mockRig.account.setView({ readStatus: 'ok', phase: 'anonymous' });
    await flush();
    // 本物の _layout が描けている（空の確かめにならない）：アカウントが anonymous なので、振り分けはホーム（index）を出す
    await waitFor(() => expect(screen.getByText('index')).toBeTruthy());
    // 聞き耳は、provider の中の 1 つだけ（UT-23）。`_layout.tsx` 自身は持たない（直す前は、ここに 1 つあって、active のたびに startAutoRefresh を呼んでいた）
    expect(fake.addCalls()).toBe(1);
    for (let i = 0; i < 3; i += 1) {
      fake.emit('background');
      fake.emit('active');
    }
    expect(mockAuth.startAutoRefresh).not.toHaveBeenCalled();
    expect(mockAuth.stopAutoRefresh).not.toHaveBeenCalled();
  });

  it('UT-18: 組み立てには、使う環境変数の名前を 1 つずつ書いた値を渡す（本番のビルドで値が空にならない）', async () => {
    await renderRouter({ _layout: RootLayout, ...screens });
    expect(mockCreateDefaultAppServices).toHaveBeenCalledTimes(1);
    const [env, platform] = mockCreateDefaultAppServices.mock.calls[0] as [Record<string, unknown>, string];
    expect(Object.keys(env).sort()).toEqual([
      'EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID',
      'EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID',
      'EXPO_PUBLIC_SUPABASE_ANON_KEY',
      'EXPO_PUBLIC_SUPABASE_URL',
    ]);
    expect(['ios', 'android']).toContain(platform);
  });
});

// ======================================================================
// Step 25（Build and Test の戻り 1）：起動して最初の 1 回、向きの部品を通しておく（iPad 実機：起動して最初の遊びだけ固定されなかった）
// 偽物が見せられるのは、頼みの種類と順だけ。直ったかどうかは、実機（診断なしのビルドの、起動して最初の遊び）で見る
// ======================================================================
describe('Step 25：起動して最初の 1 回、向きの部品を通す（iOS だけ）', () => {
  const read = ScreenOrientation.getOrientationAsync as jest.Mock;
  const lock = ScreenOrientation.lockAsync as jest.Mock;
  const unlock = ScreenOrientation.unlockAsync as jest.Mock;
  const { Orientation, OrientationLock } = ScreenOrientation;

  function windowSize(size: { width: number; height: number }) {
    const original = Dimensions.get.bind(Dimensions);
    jest.spyOn(Dimensions, 'get').mockImplementation(((which: 'window' | 'screen') =>
      which === 'window' ? { ...size, scale: 2, fontScale: 1 } : original(which)) as typeof Dimensions.get);
  }

  beforeEach(() => {
    mockRig = createRig();
    mockCreateDefaultAppServices.mockReset();
    mockCreateDefaultAppServices.mockImplementation(() => mockRig.services);
    read.mockClear();
    lock.mockClear();
    unlock.mockClear();
    // この環境の既定は iOS。ずれたら、下の iOS の確かめが空振りにならないよう、ここで気づく
    expect(Platform.OS).toBe('ios');
  });
  afterEach(() => jest.restoreAllMocks());

  it('iOS：起動すると、窓の形で固定を頼み、そのあと固定を解く（この順で 1 回ずつ）。部品の向きは読まない', async () => {
    windowSize({ width: 820, height: 1180 });
    await renderRouter({ _layout: RootLayout, ...screens });
    await flush();
    expect(lock.mock.calls).toEqual([[OrientationLock.PORTRAIT]]);
    expect(unlock).toHaveBeenCalledTimes(1);
    expect(read).not.toHaveBeenCalled();
    expect(lock.mock.invocationCallOrder[0]).toBeLessThan(unlock.mock.invocationCallOrder[0]);
  });

  it('iOS：横で持って起動したときは、横（左右どちらも可）で固定を頼む。縦へ強制しない（裸の解く頼みだけにしない）。片側だけの固定は頼まない', async () => {
    windowSize({ width: 1180, height: 820 });
    await renderRouter({ _layout: RootLayout, ...screens });
    await flush();
    expect(lock.mock.calls).toEqual([[OrientationLock.LANDSCAPE]]);
    expect(lock.mock.calls.map((c) => c[0])).not.toEqual(expect.arrayContaining([OrientationLock.LANDSCAPE_LEFT]));
    expect(unlock).toHaveBeenCalledTimes(1);
  });

  it('R-17 iOS：縦を端末が断っても（iPhone でも、ホームボタンのない iPad でも）、縦（上）で頼み直して、固定を解く。失敗の記録は出さない', async () => {
    windowSize({ width: 820, height: 1180 });
    lock.mockImplementation((requested: number) => (requested === OrientationLock.PORTRAIT ? Promise.reject(new Error('refused')) : Promise.resolve()));
    await renderRouter({ _layout: RootLayout, ...screens });
    await flush();
    expect(lock.mock.calls).toEqual([[OrientationLock.PORTRAIT], [OrientationLock.PORTRAIT_UP]]);
    expect(unlock).toHaveBeenCalledTimes(1);
    expect(mockRig.log.count('orientation_lock_failed')).toBe(0);
    lock.mockReset().mockImplementation(() => Promise.resolve());
  });

  it('Android：向きの部品を、1 つも呼ばない（Android は変えない）', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    await renderRouter({ _layout: RootLayout, ...screens });
    await flush();
    expect(read).not.toHaveBeenCalled();
    expect(lock).not.toHaveBeenCalled();
    expect(unlock).not.toHaveBeenCalled();
  });

  it('固定の頼みが失敗しても、固定を解く頼みは出す。失敗は記録に残る（place は launch）。起動は止まらず、ホームが出る', async () => {
    // 縦の頼み直しも断られる（横の窓なら、頼み直しは無い）。どちらでも、失敗は記録に残る
    lock.mockImplementation(() => Promise.reject(new Error('lock')));
    await renderRouter({ _layout: RootLayout, ...screens });
    mockRig.account.setView({ readStatus: 'ok', phase: 'anonymous' });
    await flush();
    lock.mockReset().mockImplementation(() => Promise.resolve());
    expect(unlock).toHaveBeenCalledTimes(1);
    expect(mockRig.log.reports).toContainEqual({ event: 'orientation_lock_failed', fields: { place: 'launch', kind: 'lock' } });
    await waitFor(() => expect(screen.getByText('index')).toBeTruthy());
  });

});
