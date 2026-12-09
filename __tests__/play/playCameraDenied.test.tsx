/**
 * U4 遊びの画面（`app/play.tsx`）が、許可を断られた知らせ（`onPermissionDenied`）を受ける側の守り（BR6.1）：
 * 知らせが何度来ても、設定のカメラを OFF にする頼みは 1 回。頼む関数が投げても、遊びは止まらない。
 * 橋（`PlayLookBridge`）は偽物（知らせを、決めた回数だけ出す）。橋が 1 回しか知らせないことは、`playLookBridge.test.tsx` が見る。
 * 名前の頭の `V4U4-BR<番号>:` は、どの決まりの試験かを示す。
 */
import { act, screen } from '@testing-library/react-native';
import React from 'react';
import { AppState } from 'react-native';

import PlayScreen from '../../app/play';
import { defaults } from '../../src/settings';
import { clearLatestResult } from '../../src/state/resultStore';
import { makeHarness, renderWithApp } from '../helpers/appHarness';
import { mockRouter, resetRouter } from '../helpers/routerMock';
import { TEST_CATALOG } from '../helpers/settingsHarness';
import { createU8AppState } from '../helpers/u8/fakeAppState';
import { lookHost } from '../helpers/u8/fakeLookHost';

jest.mock('expo-router', () => require('../helpers/routerMock'));
jest.mock('../../src/ui/LookDetection', () => require('../helpers/u8/fakeLookHost'));

/** 偽の橋：受け取った `onPermissionDenied` を、`mockBridge.times` 回、続けて呼ぶ（描くたびに 1 回ずつ。`mockBridge.rendered` は描かれた数） */
const mockBridge = { times: 3, rendered: 0 };
jest.mock('../../src/play/PlayLookBridge', () => {
  const react = require('react');
  return {
    LOOK_TICK_MS: 250,
    PlayLookBridge: ({ onPermissionDenied }: { onPermissionDenied?: () => void }) => {
      mockBridge.rendered += 1;
      react.useEffect(() => {
        for (let i = 0; i < mockBridge.times; i += 1) onPermissionDenied?.();
      });
      return null;
    },
  };
});

beforeEach(() => {
  jest.useFakeTimers();
  resetRouter();
  clearLatestResult();
  lookHost.reset();
  mockBridge.times = 3;
  mockBridge.rendered = 0;
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

async function start() {
  const h = makeHarness();
  const base = defaults(TEST_CATALOG);
  h.settings.setRead({
    status: 'ok',
    settings: { ...base, playPreferences: { ...base.playPreferences, cameraOn: true, playCapMinutes: 'unlimited' }, cameraInvitation: { playCount: 3, legacyCameraUserMark: 'legacy' } },
  });
  jest.spyOn(AppState, 'addEventListener').mockImplementation(createU8AppState().addEventListener as never);
  await renderWithApp(<PlayScreen />, h);
  return h;
}

describe('V4U4-BR6.1: 断られた知らせを、何度受けても、OFF の頼みは 1 回', () => {
  it('V4U4-BR6.1: 知らせが 3 回来て、描き直されても、設定のカメラを OFF にする保存は 1 回（回数は印「そう」なので足さない）。ログも 1 回', async () => {
    const h = await start();
    await act(async () => undefined);
    await act(async () => {
      jest.advanceTimersByTime(3_000);
    });
    expect(mockBridge.rendered).toBeGreaterThan(0);
    expect(h.settings.counts.save).toBe(1);
    expect(h.settings.saved[0].playPreferences.cameraOn).toBe(false);
    expect(h.log.count('camera_off_by_denial')).toBe(1);
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(screen.getByTestId('play-field')).toBeOnTheScreen();
  });

  it('V4U4-BR6.1: 知らせが来ても、その知らせの前に何も書かれていなければ、ほかの保存は起きない（OFF の 1 回だけ）', async () => {
    mockBridge.times = 1;
    const h = await start();
    await act(async () => undefined);
    expect(h.settings.counts.save).toBe(1);
  });
});
