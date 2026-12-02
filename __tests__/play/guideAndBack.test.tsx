/**
 * U8 Step 14（LC7）：S2a の入り・戻る・遊び中の戻るボタン・読み上げ。`U8-FT-15:`〜`U8-FT-17:`。
 * 古い `__tests__/state/bridge.test.tsx`（UT-24 の (a)(b)）の観点を、ここへ移した。
 */
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import React, { useState } from 'react';
import { BackHandler, Text } from 'react-native';

import GuideScreen from '../../app/guide';
import PlayScreen from '../../app/play';
import ResultScreen from '../../app/result';
import { WelcomeScreen } from '../../src/screens/WelcomeScreen';
import { SCREEN_TEXT, WELCOME_TEXT } from '../../src/shell/screenTexts';
import { usePlay, useScreen } from '../../src/state/AppStateProvider';
import { clearLatestResult, setLatestResult } from '../../src/state/resultStore';
import { drawStroke, makeHarness, renderWithApp } from '../helpers/appHarness';
import { mockRouter, resetRouter } from '../helpers/routerMock';
import { flush } from '../helpers/u7/services';
import { lookHost } from '../helpers/u8/fakeLookHost';
import { alphaStroke } from '../fixtures/strokes';

jest.mock('expo-router', () => require('../helpers/routerMock'));
jest.mock('../../src/ui/LookDetection', () => require('../helpers/u8/fakeLookHost'));
jest.mock('expo-apple-authentication', () => {
  const ReactActual = require('react');
  const { Pressable } = require('react-native');
  return {
    AppleAuthenticationButtonType: { SIGN_IN: 0, CONTINUE: 1, SIGN_UP: 2 },
    AppleAuthenticationButtonStyle: { WHITE: 0, WHITE_OUTLINE: 1, BLACK: 2 },
    AppleAuthenticationButton: (props: { buttonType: number; onPress: () => void }) =>
      ReactActual.createElement(Pressable, { testID: `apple-native-${props.buttonType}`, onPress: props.onPress }),
  };
});

type Page = 'guide' | 'play' | 'result' | 'home';

/** 小さな入れもの：route が welcome なら S0、そうでなければ今のページ。playing と route を文字で出す */
function Shell({ start }: { start: Page }) {
  const [page, setPage] = useState<Page>(start);
  const { route } = useScreen();
  const { playing } = usePlay();
  mockRouter.replace.mockImplementation((path: string) => setPage(path === '/play' ? 'play' : path === '/result' ? 'result' : 'home'));
  mockRouter.back.mockImplementation(() => setPage('home'));
  return (
    <>
      <Text testID="probe-playing">{String(playing)}</Text>
      <Text testID="probe-route">{route}</Text>
      {route === 'welcome' ? (
        <WelcomeScreen focusHandleOf={() => 3} />
      ) : page === 'guide' ? (
        <GuideScreen />
      ) : page === 'play' ? (
        <PlayScreen />
      ) : page === 'result' ? (
        <ResultScreen />
      ) : null}
    </>
  );
}

const playing = () => screen.getByTestId('probe-playing').props.children as string;
const route = () => screen.getByTestId('probe-route').props.children as string;

beforeEach(() => {
  resetRouter();
  clearLatestResult();
  lookHost.reset();
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('U8-FT-15: S2a を開くと enterPlay・S5 の「α」で leavePlay・S2a から S3 へ進むときは呼ばない', () => {
  it('U8-FT-15: S2a を開くと playing が true（遊びの間の自動の送り直しは止まる）。「< 戻る」で false', async () => {
    const h = makeHarness();
    await renderWithApp(<Shell start="guide" />, h);
    await flush();
    expect(playing()).toBe('true');
    expect(h.records.activeAutoRetries()).toBe(0);
    await fireEvent.press(screen.getByTestId('guide-back-button'));
    await flush();
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(playing()).toBe('false');
  });

  it('U8-FT-15: 「すぐ始める」でも、5 秒数えても、S3 へ進むときは leavePlay を呼ばない（playing は true のまま）', async () => {
    const h = makeHarness();
    await renderWithApp(<Shell start="guide" />, h);
    await fireEvent.press(screen.getByTestId('guide-start-button'));
    await flush();
    expect(mockRouter.replace).toHaveBeenCalledWith('/play');
    expect(screen.getByTestId('play-screen')).toBeTruthy();
    expect(playing()).toBe('true');

    resetRouter();
    await renderWithApp(<Shell start="guide" />, makeHarness());
    await act(async () => {
      jest.advanceTimersByTime(5_000);
    });
    expect(mockRouter.replace).toHaveBeenCalledWith('/play');
    expect(playing()).toBe('true');
  });

  it('U8-FT-15: S5 の「α」で leavePlay のあと、ホームへ（playing は false・route は home）', async () => {
    const h = makeHarness();
    setLatestResult({ recorded: false });
    await renderWithApp(<Shell start="guide" />, h);
    await fireEvent.press(screen.getByTestId('guide-start-button'));
    await act(async () => mockRouter.replace('/result'));
    await flush();
    expect(playing()).toBe('true');
    await drawStroke(screen.getByTestId('result-screen'), alphaStroke(), 3);
    await flush();
    expect(playing()).toBe('false');
    expect(route()).toBe('home');
    expect(mockRouter.replace).toHaveBeenLastCalledWith('/');
  });

  it('U8-FT-15: 結果の画面で gone → 画面は結果のまま。α で S0 に移り、M26 が出る', async () => {
    const h = makeHarness();
    setLatestResult({ recorded: false });
    await renderWithApp(<Shell start="guide" />, h);
    await fireEvent.press(screen.getByTestId('guide-start-button'));
    await act(async () => mockRouter.replace('/result'));
    await flush();
    await act(async () => h.account.setView({ phase: 'gone', goneReason: 'other_device' }));
    await flush();
    expect(route()).toBe('home');
    expect(screen.getByTestId('result-screen')).toBeTruthy();
    expect(playing()).toBe('true');
    await drawStroke(screen.getByTestId('result-screen'), alphaStroke(), 3);
    await flush();
    expect(playing()).toBe('false');
    expect(route()).toBe('welcome');
    expect(screen.getByText(WELCOME_TEXT.M26)).toBeTruthy();
  });
});

describe('U8-FT-16: 戻る', () => {
  it('U8-FT-16: S2a で「< 戻る」を押すと S2 へ（router.back）。S2a には、戻るを止める仕組みを置かない', async () => {
    const add = jest.spyOn(BackHandler, 'addEventListener');
    await renderWithApp(<GuideScreen />, makeHarness());
    await fireEvent.press(screen.getByTestId('guide-back-button'));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(add.mock.calls.filter(([type]) => type === 'hardwareBackPress')).toHaveLength(0);
  });

  it('U8-FT-16: S3（遊び）と S5（結果）では、Android の戻るボタンを受け付けない（true を返して止める）', async () => {
    for (const element of [<PlayScreen key="p" />, <ResultScreen key="r" />]) {
      setLatestResult({ recorded: false });
      const handlers: Array<() => boolean> = [];
      jest.spyOn(BackHandler, 'addEventListener').mockImplementation(((type: string, handler: () => boolean) => {
        if (type === 'hardwareBackPress') handlers.push(handler);
        return { remove: () => undefined };
      }) as never);
      const view = await renderWithApp(element, makeHarness());
      expect(handlers.length).toBeGreaterThan(0);
      expect(handlers.every((handler) => handler() === true)).toBe(true);
      await view.unmount();
      jest.restoreAllMocks();
    }
  });
});

describe('U8-FT-17: 読み上げ', () => {
  it('U8-FT-17: S3 は「遊び中」の見出しだけ（ほかの読める文字がない）', async () => {
    await renderWithApp(<PlayScreen />, makeHarness());
    expect(screen.getByRole('header', { name: '遊び中' })).toBeOnTheScreen();
    expect(screen.queryAllByText(/.+/).map((el) => el.props.testID)).toEqual(['play-sr-heading']);
  });

  it('U8-FT-17: S5 で記録を捨てたとき、読み上げる文は M31 だけ。再試行の案内を読まない', async () => {
    setLatestResult({ recorded: true, record: { clientId: 'c1', playedAt: '2026-11-03T11:15:00.000Z', durationMs: 60_000, elapsedMs: 60_000, cameraUsed: false, catDurationMs: 0, humanDurationMs: 0, tapCount: 1, hitCounts: {} }, save: 'discarded' });
    const h = makeHarness();
    h.records.setRecordState('c1', 'discarded');
    await renderWithApp(<ResultScreen />, h);
    const status = await screen.findByTestId('result-save-status');
    expect(status.props.accessibilityLabel).toBe(SCREEN_TEXT.M31);
    expect(status.props.accessibilityLiveRegion).toBe('polite');
    expect(screen.queryByText(/再試行/)).toBeNull();
  });
});

describe('Q-H: S2a は横向きの低い画面でスクロールできる', () => {
  it('U8-FT-15: S2a の中身は ScrollView に入っていて、ボタンも見出しもその中にある', async () => {
    await renderWithApp(<GuideScreen />, makeHarness());
    const scroll = screen.getByTestId('guide-scroll');
    expect(scroll).toBeTruthy();
    expect(within(scroll).getByTestId('guide-start-button')).toBeTruthy();
    expect(within(scroll).getByTestId('guide-heading')).toBeTruthy();
  });
});
