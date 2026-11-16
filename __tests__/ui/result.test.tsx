import AsyncStorage from '@react-native-async-storage/async-storage';
import { screen } from '@testing-library/react-native';
import React from 'react';

import ResultScreen from '../../app/result';
import { PENDING_STORAGE_KEY } from '../../src/data/pendingQueue';
import { clearLatestResult, setLatestResult } from '../../src/state/resultStore';
import { drawStroke, makeHarness, renderWithApp } from '../helpers/appHarness';
import { mockRouter, resetRouter } from '../helpers/routerMock';
import { alphaStroke, lineStroke, tapStroke } from '../fixtures/strokes';

jest.mock('expo-router', () => require('../helpers/routerMock'));

const record = { clientId: 'session-1', playedAt: '2026-11-03T11:15:00.000Z', durationMs: 750_000 };

beforeEach(async () => {
  await AsyncStorage.clear();
  resetRouter();
  clearLatestResult();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

describe('S5 遊びの結果', () => {
  it('shows the played time and "記録しました" once saved (FR5.2, FR5.3)', async () => {
    setLatestResult({ recorded: true, record });
    const h = makeHarness();
    await renderWithApp(<ResultScreen />, h);

    expect(screen.getByRole('header', { name: '遊びが終わりました' })).toBeOnTheScreen();
    expect(screen.getByTestId('result-time')).toHaveTextContent('12分30秒');
    expect(await screen.findByText('記録しました')).toBeOnTheScreen();
    expect(h.send).toHaveBeenCalledTimes(1);
    expect(h.send).toHaveBeenCalledWith('user-1', record);
  });

  it('keeps the record on the device and shows "保存待ち" when offline (FR7.1)', async () => {
    setLatestResult({ recorded: true, record });
    const h = makeHarness({ online: false });
    await renderWithApp(<ResultScreen />, h);

    expect(await screen.findByText('保存待ち（通信が戻ったら自動で送ります）')).toBeOnTheScreen();
    expect(JSON.parse((await AsyncStorage.getItem(PENDING_STORAGE_KEY))!)).toEqual([
      expect.objectContaining({ clientId: 'session-1', userId: 'user-1' }),
    ]);
  });

  it('says "今回は遊びませんでした" and saves nothing for an untouched session (FR4.4)', async () => {
    setLatestResult({ recorded: false });
    const h = makeHarness();
    await renderWithApp(<ResultScreen />, h);

    expect(screen.getByText('今回は遊びませんでした')).toBeOnTheScreen();
    expect(screen.queryByTestId('result-time')).toBeNull();
    expect(h.send).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(PENDING_STORAGE_KEY)).toBeNull();
  });

  it('shows the cat and human watched time separately for a camera-driven session (FR9.1)', async () => {
    setLatestResult({
      recorded: true,
      record: { ...record, cameraUsed: true, catDurationMs: 500_000, humanDurationMs: 250_000 },
    });
    await renderWithApp(<ResultScreen />, makeHarness());

    expect(screen.getByTestId('result-cat-duration')).toHaveTextContent(/ネコ.*8分20秒/);
    expect(screen.getByTestId('result-human-duration')).toHaveTextContent(/人間.*4分10秒/);
    expect(screen.queryByTestId('result-no-split')).toBeNull();
  });

  it('shows "カメラを使わなかったので、ネコと人間は分けていません" for a camera-off session (FR3.3, FR9.1 ループバック2)', async () => {
    setLatestResult({ recorded: true, record: { ...record, cameraUsed: false } });
    await renderWithApp(<ResultScreen />, makeHarness());

    expect(screen.getByTestId('result-no-split')).toHaveTextContent('カメラを使わなかったので、ネコと人間は分けていません');
    expect(screen.queryByTestId('result-split-duration')).toBeNull();
  });

  it('shows the start-to-end elapsed time as the big number, using elapsedMs when present (FR4.1, FR9.1 ループバック2)', async () => {
    // elapsedMs（3分）が大きい数字。durationMs（触った時間 2分11秒相当）とは別でも elapsedMs を出す
    setLatestResult({
      recorded: true,
      record: { ...record, durationMs: 131_000, elapsedMs: 180_000, cameraUsed: false },
    });
    await renderWithApp(<ResultScreen />, makeHarness());

    expect(screen.getByTestId('result-time')).toHaveTextContent('3分00秒');
  });

  it('shows "上限（○分）まで遊んだ" when the session ended at the configured duration cap (FR2.3)', async () => {
    setLatestResult({ recorded: true, record: { ...record, cappedAtMinutes: 5 } });
    await renderWithApp(<ResultScreen />, makeHarness());

    expect(screen.getByTestId('result-capped')).toHaveTextContent('上限（5分）まで遊んだ');
  });

  it('does not show the capped message for a session that ended another way (FR2.3)', async () => {
    setLatestResult({ recorded: true, record });
    await renderWithApp(<ResultScreen />, makeHarness());

    expect(screen.queryByTestId('result-capped')).toBeNull();
  });

  it('distinguishes a denied camera permission from "nobody was there" (FR3.3, FR3.4)', async () => {
    setLatestResult({ recorded: false, cameraPermissionDenied: true });
    await renderWithApp(<ResultScreen />, makeHarness());

    expect(screen.getByTestId('result-camera-denied')).toHaveTextContent(/カメラの許可がなかった/);
    expect(screen.getByTestId('result-camera-denied-hint')).toHaveTextContent(/設定からいつでも許可できます/);
    expect(screen.queryByTestId('result-not-played')).toBeNull();
  });

  it('has no buttons; taps and strokes do nothing, only α returns home (FR3.3, NFR1)', async () => {
    setLatestResult({ recorded: false });
    await renderWithApp(<ResultScreen />, makeHarness());
    const surface = screen.getByTestId('result-screen');
    expect(screen.queryAllByRole('button')).toHaveLength(0);

    await drawStroke(surface, tapStroke(), 1);
    await drawStroke(surface, lineStroke(), 2);
    expect(mockRouter.replace).not.toHaveBeenCalled();

    await drawStroke(surface, alphaStroke(), 3);
    expect(mockRouter.replace).toHaveBeenCalledWith('/');
  });
});
