/**
 * UT-24: B7 の仮のつなぎ（`tech-stack-decisions.md` の NFR10.4 の (a)〜(c)。(d) は Step 24 の終わりの型と全部のテスト）。
 * 遊びの流れ（S2 → S2a 案内 → S3 遊び → S5 結果 → ホーム）が、新しい provider の下で動く。画面の移り先は、小さな入れものが作る（router の偽物の `replace`・`back` が決める）。
 * (a) 案内に入ると playing が true、S2a から戻ると false（遊びに進むときは、そのまま true）。
 * (b) 遊び中に account を gone にしても、遊びと結果の画面のまま。「ホームへ」（α）で S0 に移り、M26 が出る。
 * (c) 結果の画面で、RecordSync の偽物の保存が 1 回呼ばれ、遊んだ結果が入っている。その記録が S6 に出る。
 * 偽物の U3・U6・通信だけで、本物の provider・controller と本物の画面（`app/guide.tsx`・`play.tsx`・`result.tsx`・`records.tsx`）を動かす。
 */
import { act, fireEvent, screen } from '@testing-library/react-native';
import React, { useState } from 'react';
import { Text } from 'react-native';

import GuideScreen from '../../app/guide';
import PlayScreen from '../../app/play';
import Records from '../../app/records';
import ResultScreen from '../../app/result';
import type { ListedRecord } from '../../src/account/recordSyncTypes';
import type { NewRecord, PlayRecord } from '../../src/domain/records';
import { WelcomeScreen } from '../../src/screens/WelcomeScreen';
import { usePlay, useScreen } from '../../src/state/AppStateProvider';
import { clearLatestResult, setLatestResult } from '../../src/state/resultStore';
import { WELCOME_TEXT } from '../../src/shell/screenTexts';
import { drawStroke, makeHarness, renderWithApp } from '../helpers/appHarness';
import { mockRouter, resetRouter } from '../helpers/routerMock';
import { flush } from '../helpers/u7/services';
import { alphaStroke } from '../fixtures/strokes';

jest.mock('expo-router', () => require('../helpers/routerMock'));

// Apple の公式のボタン（ネイティブの部品）の偽物（S0 を出すため）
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

/** 小さな入れもの：route が welcome なら S0、そうでなければ、今のページ。playing と route を文字で出す */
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

const RECORD: NewRecord = {
  clientId: 'session-1',
  playedAt: '2026-11-03T11:15:00.000Z',
  durationMs: 750_000,
  elapsedMs: 750_000,
  cameraUsed: false,
  tapCount: 4,
  hitCounts: { mouse: 2 },
};

beforeEach(() => {
  resetRouter();
  clearLatestResult();
  jest.useFakeTimers();
});
afterEach(() => jest.useRealTimers());

describe('UT-24: (a) 案内に入ると遊び中・戻ると遊び中でない（NFR10.4 の (1)）', () => {
  it('UT-24: 案内に入ると playing が true。「< 戻る」で S2 に戻ると false', async () => {
    const h = makeHarness();
    await renderWithApp(<Shell start="guide" />, h);
    await flush();
    expect(playing()).toBe('true');
    await fireEvent.press(screen.getByTestId('guide-back-button'));
    await flush();
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(playing()).toBe('false');
  });

  it('UT-24: 「すぐ始める」で遊びに進むときは、案内が閉じても playing は true のまま', async () => {
    const h = makeHarness();
    await renderWithApp(<Shell start="guide" />, h);
    await fireEvent.press(screen.getByTestId('guide-start-button'));
    await flush();
    expect(mockRouter.replace).toHaveBeenCalledWith('/play');
    expect(screen.getByTestId('play-screen')).toBeTruthy();
    expect(playing()).toBe('true');
  });

  it('UT-24: 5 秒数えて遊びに進んでも playing は true。案内に入るたび、遊び中を重ねない（enterPlay は 1 回の効果）', async () => {
    const h = makeHarness();
    await renderWithApp(<Shell start="guide" />, h);
    await act(async () => {
      jest.advanceTimersByTime(5_000);
    });
    expect(mockRouter.replace).toHaveBeenCalledWith('/play');
    expect(playing()).toBe('true');
    // 遊び中は、30 秒ごとの送り直しを止めている（enterPlay の約束。Q-F の案 A）
    expect(h.records.activeAutoRetries()).toBe(0);
  });
});

describe('UT-24: (b) 遊び中に account が gone になっても、遊びと結果の画面のまま。「ホームへ」で S0 と M26', () => {
  it('UT-24: 結果の画面で gone → 画面は結果のまま、route は home のまま。α で S0 に移り、M26 が出る', async () => {
    const h = makeHarness();
    setLatestResult({ recorded: false });
    await renderWithApp(<Shell start="guide" />, h);
    await fireEvent.press(screen.getByTestId('guide-start-button'));
    await flush();
    // 遊びの画面（play）→ 結果の画面（result）。画面の移りは入れものが受け持つ
    await act(async () => mockRouter.replace('/result'));
    await flush();
    expect(screen.getByTestId('result-screen')).toBeTruthy();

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
    expect(mockRouter.replace).toHaveBeenLastCalledWith('/');
  });

  it('UT-24: gone でないふつうの終わりは、α で playing が false になり、route は home のまま', async () => {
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
});

describe('UT-24: (c) 結果の保存が U6 の saveRecord に着き、その記録が S6 に出る（NFR10.4 の (2)）', () => {
  it('UT-24: saveRecord が 1 回。渡った記録に、遊んだ結果（時間・タップ数・当たった数）が入っている', async () => {
    const h = makeHarness();
    setLatestResult({ recorded: true, record: RECORD });
    await renderWithApp(<Shell start="result" />, h);
    await flush();
    expect(h.records.counts.saveRecord).toBe(1);
    expect(h.records.saved).toEqual([RECORD]);
    expect(h.records.saved[0]).toMatchObject({ durationMs: 750_000, tapCount: 4, hitCounts: { mouse: 2 } });
  });

  it('UT-24: 保存した記録が、S6 の一覧に出る（端末に置いた印つき）', async () => {
    const h = makeHarness();
    setLatestResult({ recorded: true, record: RECORD });
    const first = await renderWithApp(<Shell start="result" />, h);
    await flush();
    await first.unmount();

    // U6 の一覧（偽物）：保存された記録を、端末に置いた記録として返す
    const listed = (): ListedRecord[] =>
      h.records.saved.map((r): ListedRecord => {
        const record: PlayRecord = {
          id: `local-${r.clientId}`,
          clientId: r.clientId,
          playedAt: r.playedAt,
          durationMs: r.durationMs,
          elapsedMs: r.elapsedMs ?? null,
          cameraUsed: r.cameraUsed ?? null,
          catDurationMs: r.catDurationMs ?? 0,
          humanDurationMs: r.humanDurationMs ?? 0,
          isLegacyRecord: false,
          tapCount: r.tapCount ?? 0,
          hitCounts: r.hitCounts ?? {},
          cappedAtMinutes: r.cappedAtMinutes ?? null,
          memo: null,
        };
        return { record, pendingOnDevice: true };
      });
    h.records.setList(async () => ({ ok: true, records: listed() }));
    await renderWithApp(<Records />, h);
    await flush();
    expect(screen.getByTestId('records-item-local-session-1')).toBeTruthy();
    expect(screen.getByTestId('records-item-local-session-1')).toHaveTextContent(/12分30秒/);
  });
});
