/**
 * U4 回数を足すのは 1 回だけ（BR3.1・NFR8.3）：遊びの画面が描き直されても、足す関数の入れ物（参照）が変わっても、効果が走り直されても、2 回足さない。
 * 厳しい描き（StrictMode）の効果の二重の呼びは、この試験の道具（react-test-renderer）では起きないので、同じことを、「足す関数の参照が描くたびに変わる」形で起こす
 * （効果の依存が変わると、効果が走り直される。1 回だけ足す印がないと、足し直す）。本物の StrictMode の二重の呼びは、ここでは確かめられない。
 * 名前の頭の `V4U4-NFR8.3:` は、どの要件の試験かを示す。
 */
import { act, screen } from '@testing-library/react-native';
import React from 'react';
import { AppState } from 'react-native';

import PlayScreen from '../../app/play';
import { defaults } from '../../src/settings';
import { clearLatestResult } from '../../src/state/resultStore';
import { drawStroke, makeHarness, renderWithApp } from '../helpers/appHarness';
import { resetRouter } from '../helpers/routerMock';
import { TEST_CATALOG } from '../helpers/settingsHarness';
import { createU8AppState } from '../helpers/u8/fakeAppState';
import { lookHost } from '../helpers/u8/fakeLookHost';
import { alphaStroke } from '../fixtures/strokes';

jest.mock('expo-router', () => require('../helpers/routerMock'));
jest.mock('../../src/ui/LookDetection', () => require('../helpers/u8/fakeLookHost'));

/** 足す関数が呼ばれた数（描き直すたびに別の関数を渡しても、数は 1 つに集まる） */
const mockAdds = { calls: 0 };
jest.mock('../../src/state/AppStateProvider', () => {
  const actual = jest.requireActual('../../src/state/AppStateProvider');
  return {
    ...actual,
    usePlay: () => {
      const play = actual.usePlay();
      // 描くたびに、新しい関数（参照が違う）を渡す。足す効果は、依存が変わるたびに走り直される
      return {
        ...play,
        addPlayCount: () => {
          mockAdds.calls += 1;
        },
      };
    },
  };
});

beforeEach(() => {
  jest.useFakeTimers();
  resetRouter();
  clearLatestResult();
  lookHost.reset();
  mockAdds.calls = 0;
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

async function start(strict: boolean) {
  const h = makeHarness();
  const base = defaults(TEST_CATALOG);
  h.settings.setRead({
    status: 'ok',
    settings: { ...base, playPreferences: { ...base.playPreferences, playCapMinutes: 'unlimited' }, cameraInvitation: { playCount: 3, legacyCameraUserMark: 'new' } },
  });
  jest.spyOn(AppState, 'addEventListener').mockImplementation(createU8AppState().addEventListener as never);
  const screenElement = strict ? (
    <React.StrictMode>
      <PlayScreen />
    </React.StrictMode>
  ) : (
    <PlayScreen />
  );
  return renderWithApp(screenElement, h);
}

describe('V4U4-NFR8.3: 回数は 1 回しか足さない（1 回だけ足す印）', () => {
  it('V4U4-NFR8.3: 開くと 1 回足す。足す関数の参照が描くたびに変わり、メニューの開閉・時間の経過で描き直されても、足すのは 1 回のまま', async () => {
    await start(false);
    expect(mockAdds.calls).toBe(1);
    await drawStroke(screen.getByTestId('play-field'), alphaStroke(), 1); // メニューを開く（描き直し）
    await act(async () => {
      jest.advanceTimersByTime(11_000); // メニューが閉じる（描き直し）
    });
    await act(async () => {
      jest.advanceTimersByTime(5_000);
    });
    expect(mockAdds.calls).toBe(1);
  });

  it('V4U4-NFR8.3: 厳しい描き（StrictMode）の中でも、描き直しても、足すのは 1 回', async () => {
    await start(true);
    await drawStroke(screen.getByTestId('play-field'), alphaStroke(), 1);
    await act(async () => {
      jest.advanceTimersByTime(11_000);
    });
    expect(mockAdds.calls).toBe(1);
  });
});
