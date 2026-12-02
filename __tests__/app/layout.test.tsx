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
import { AppState, Text } from 'react-native';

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
