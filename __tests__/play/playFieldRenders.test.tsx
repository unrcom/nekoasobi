/**
 * U8-PT-02：S3 の描き直しの数（PD2）。数えるのは `PlayField` の描き直し（偽物の包みで数える。中身は本物）。
 * tick・見分けの結果（飽きの合図が同じ）を 1,000 回送っても 0 回。メニューの開閉と飽きの合図の変わり目で、その回数だけ。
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
import { running } from '../helpers/u8/fakeLookFeed';
import { lookHost } from '../helpers/u8/fakeLookHost';
import { alphaStroke } from '../fixtures/strokes';

jest.mock('expo-router', () => require('../helpers/routerMock'));
jest.mock('../../src/ui/LookDetection', () => require('../helpers/u8/fakeLookHost'));
jest.mock('../../src/ui/PlayField', () => {
  const actual = jest.requireActual('../../src/ui/PlayField');
  const react = require('react');
  const counter = { renders: 0 };
  // 本物の PlayField（`React.memo` の中の関数）を、同じ memo の包みの中で数える
  const Counting = react.memo(function PlayField(props: Record<string, unknown>) {
    counter.renders += 1;
    return react.createElement(actual.PlayField.type, props);
  });
  return { ...actual, PlayField: Counting, __counter: counter };
});

const counter = (jest.requireMock('../../src/ui/PlayField') as { __counter: { renders: number } }).__counter;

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

describe('U8-PT-02: S3 の描き直しの数', () => {
  it('U8-PT-02: tick と、飽きの合図が同じままの見分けの結果を 1,000 回送っても、PlayField は描き直さない。メニューの開閉・飽きの合図の変わり目で、その回数だけ', async () => {
    const h = makeHarness();
    const base = defaults(TEST_CATALOG);
    // U4：見分けの結果（飽きの合図）を送る遊びなので、設定のカメラを ON にする（OFF の遊びは、橋を置かない）
    h.settings.setRead({ status: 'ok', settings: { ...base, playPreferences: { ...base.playPreferences, playCapMinutes: 'unlimited', cameraOn: true } } });
    jest.spyOn(AppState, 'addEventListener').mockImplementation(createU8AppState().addEventListener as never);
    await renderWithApp(<PlayScreen />, h);
    // 最初の「飽きの合図」を決める（iOS 相当：見ているかを見分ける端末）
    await act(async () => lookHost.set(running('visible', 'absent', Date.now())));
    const baseline = counter.renders;

    for (let i = 0; i < 1000; i++) {
      await act(async () => {
        lookHost.set(running('visible', 'absent', Date.now()));
        jest.advanceTimersByTime(250);
      });
    }
    expect(counter.renders).toBe(baseline);

    // 飽きの合図が変わる（visible → looking）：1 回
    await act(async () => lookHost.set(running('looking', 'absent', Date.now())));
    expect(counter.renders).toBe(baseline + 1);

    // メニューを開く：1 回。メニューの残り秒の更新では描き直さない。閉じる：1 回
    await drawStroke(screen.getByTestId('play-field'), alphaStroke(), 1);
    expect(counter.renders).toBe(baseline + 2);
    await act(async () => {
      jest.advanceTimersByTime(5_000);
    });
    expect(counter.renders).toBe(baseline + 2);
    await act(async () => {
      jest.advanceTimersByTime(6_000);
    });
    expect(counter.renders).toBe(baseline + 3);
  });
});
