import { act, screen } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import React from 'react';

import ResultScreen from '../../app/result';
import { endByOwner, noteCameraStatus, outcomeOf, startSession, type PlaySession } from '../../src/domain/playSession';
import { buildRecord } from '../../src/play/buildRecord';
import { SCREEN_TEXT } from '../../src/shell/screenTexts';
import { clearLatestResult, getLatestResult, setLatestResult, settleResult } from '../../src/state/resultStore';
import { drawStroke, makeHarness, renderWithApp } from '../helpers/appHarness';
import { mockRouter, resetRouter } from '../helpers/routerMock';
import { alphaStroke, lineStroke, mirroredAlphaStroke, reversedStroke, tapStroke } from '../fixtures/strokes';

jest.mock('expo-router', () => require('../helpers/routerMock'));

const record = { clientId: 'session-1', playedAt: '2026-11-03T11:15:00.000Z', durationMs: 750_000 };

beforeEach(() => {
  resetRouter();
  clearLatestResult();
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});

afterEach(() => jest.restoreAllMocks());

const nextState = (clientId: string, state: 'sent' | 'kept' | 'failed' | 'discarded' | 'unsaved') => ({
  clientId,
  state,
  status: { count: 0, hasFailed: false, blocked: false },
});

describe('S5 遊びの結果', () => {
  // 記録の保存は、PlayFlow が遊びの終わりに 1 回だけ呼ぶ（SD1）。S5 は呼ばず、結果の置き場の返事と U6 の `recordState`・`subscribe` で文を決める（SD2）
  it('shows the played time and "記録しました" once saved (FR5.2, FR5.3)', async () => {
    setLatestResult({ recorded: true, record, save: 'sent' });
    const h = makeHarness();
    await renderWithApp(<ResultScreen />, h);

    expect(screen.getByRole('header', { name: '遊びが終わりました' })).toBeOnTheScreen();
    expect(screen.getByTestId('result-time')).toHaveTextContent('12分30秒');
    expect(await screen.findByText('記録しました')).toBeOnTheScreen();
  });

  it('U8-UT-06: S5 は saveRecord を呼ばない。外して付け直しても、0 回のまま（clientId は同じ）', async () => {
    setLatestResult({ recorded: true, record, save: 'kept' });
    const h = makeHarness();
    const first = await renderWithApp(<ResultScreen />, h);
    await first.unmount();
    await renderWithApp(<ResultScreen />, h);
    expect(h.records.counts.saveRecord).toBe(0);
    expect(getLatestResult()?.recorded && getLatestResult()).toMatchObject({ record: { clientId: 'session-1' } });
  });

  it('keeps the record on the device and shows "保存待ち" when it could not be sent yet (FR7.1)', async () => {
    setLatestResult({ recorded: true, record, save: 'kept' });
    const h = makeHarness();
    await renderWithApp(<ResultScreen />, h);
    expect(await screen.findByText('保存待ち（通信が戻ったら自動で送ります）')).toBeOnTheScreen();
  });

  it('U8-UT-09: (1) kept のあと sent の知らせ → 「記録しました」。(5) ほかの clientId の知らせでは変わらない', async () => {
    setLatestResult({ recorded: true, record, save: 'kept' });
    const h = makeHarness();
    h.records.setRecordState('session-1', 'kept');
    await renderWithApp(<ResultScreen />, h);
    expect(await screen.findByText('保存待ち（通信が戻ったら自動で送ります）')).toBeOnTheScreen();

    h.records.setRecordState('other', 'failed');
    await act(async () => h.records.emit(nextState('other', 'failed')));
    expect(screen.getByText('保存待ち（通信が戻ったら自動で送ります）')).toBeOnTheScreen();
    h.records.setRecordState('session-1', 'sent');
    await act(async () => h.records.emit(nextState('session-1', 'sent')));
    expect(screen.getByText('記録しました')).toBeOnTheScreen();
  });

  it('U8-UT-09: (3) failed のあと sent の知らせ → 「記録しました」（failed の文は消える）', async () => {
    setLatestResult({ recorded: true, record, save: 'failed' });
    const h = makeHarness();
    h.records.setRecordState('session-1', 'failed');
    await renderWithApp(<ResultScreen />, h);
    expect(await screen.findByTestId('result-save-status')).toHaveTextContent(/保存できていない記録があります。ホームの『再試行』で送り直せます/);
    h.records.setRecordState('session-1', 'sent');
    await act(async () => h.records.emit(nextState('session-1', 'sent')));
    expect(screen.getByText('記録しました')).toBeOnTheScreen();
    expect(screen.queryByText(/再試行/)).toBeNull();
  });

  it.each(['kept', 'failed'] as const)('U8-UT-09: (2)(4) %s のあと discarded の知らせ → M31 だけ（再試行の案内を作らない・読まない）', async (before) => {
    setLatestResult({ recorded: true, record, save: before });
    const h = makeHarness();
    h.records.setRecordState('session-1', before);
    await renderWithApp(<ResultScreen />, h);
    h.records.setRecordState('session-1', 'discarded');
    await act(async () => h.records.emit(nextState('session-1', 'discarded')));
    const status = screen.getByTestId('result-save-status');
    expect(status).toHaveTextContent('この記録は送れませんでした。');
    expect(status.props.accessibilityLabel).toBe('この記録は送れませんでした。');
    expect(status.props.accessibilityLiveRegion).toBe('polite');
    expect(screen.queryByText(/再試行/)).toBeNull();
    expect(screen.queryByText(/保存待ち/)).toBeNull();
  });

  it('U8-UT-11: discarded のあと sent・kept の知らせが来ても、M31 のまま（戻さない）', async () => {
    setLatestResult({ recorded: true, record, save: 'kept' });
    const h = makeHarness();
    h.records.setRecordState('session-1', 'discarded');
    await renderWithApp(<ResultScreen />, h);
    expect(await screen.findByText('この記録は送れませんでした。')).toBeOnTheScreen();
    for (const state of ['sent', 'kept'] as const) {
      h.records.setRecordState('session-1', state);
      await act(async () => h.records.emit(nextState('session-1', state)));
      expect(screen.getByTestId('result-save-status')).toHaveTextContent('この記録は送れませんでした。');
    }
  });

  it('U8-UT-09: (6) S5 を離れたあとの知らせは受けない（画面を書きかえず、落ちず、警告も出さない）', async () => {
    setLatestResult({ recorded: true, record, save: 'kept' });
    const h = makeHarness();
    h.records.setRecordState('session-1', 'kept');
    const view = await renderWithApp(<ResultScreen />, h);
    await view.unmount();
    const errors = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    h.records.setRecordState('session-1', 'sent');
    await act(async () => h.records.emit(nextState('session-1', 'sent')));
    await act(async () => settleResult('session-1', 'failed'));
    expect(errors).not.toHaveBeenCalled();
  });

  it('U8-UT-09: (7) 返事と S5 の開く順が逆（開く前に recordState が sent になっていた）でも、「記録しました」', async () => {
    setLatestResult({ recorded: true, record }); // 返事は、まだ書かれていない
    const h = makeHarness();
    h.records.setRecordState('session-1', 'sent');
    await renderWithApp(<ResultScreen />, h);
    expect(await screen.findByText('記録しました')).toBeOnTheScreen();
    await act(async () => settleResult('session-1', 'kept')); // 遅れて届いた古い返事で、戻さない
    expect(screen.getByText('記録しました')).toBeOnTheScreen();
  });

  it('U8-UT-09: (8) recordState が unsaved のとき M62。返事が failed でも kept でも、「保存待ち」にも failed の文にもしない（再試行の案内なし）', async () => {
    for (const save of ['failed', 'kept'] as const) {
      setLatestResult({ recorded: true, record, save });
      const h = makeHarness();
      h.records.setRecordState('session-1', 'unsaved');
      const view = await renderWithApp(<ResultScreen />, h);
      const status = await screen.findByTestId('result-save-status');
      expect(status).toHaveTextContent(/この遊びの記録は、まだ保存できていません。アプリを閉じると、消えることがあります。/);
      expect(status.props.accessibilityLiveRegion).toBe('polite');
      expect(screen.queryByText(/保存待ち/)).toBeNull();
      expect(screen.queryByText(/再試行/)).toBeNull();
      await view.unmount();
    }
  });

  it('U8-UT-09: (9) unsaved のあと、kept・sent・discarded に変われる', async () => {
    setLatestResult({ recorded: true, record, save: 'failed' });
    const h = makeHarness();
    h.records.setRecordState('session-1', 'unsaved');
    await renderWithApp(<ResultScreen />, h);
    expect(await screen.findByText(/まだ保存できていません/)).toBeOnTheScreen();
    h.records.setRecordState('session-1', 'kept');
    await act(async () => h.records.emit(nextState('session-1', 'kept')));
    expect(screen.getByText('保存待ち（通信が戻ったら自動で送ります）')).toBeOnTheScreen();
    h.records.setRecordState('session-1', 'sent');
    await act(async () => h.records.emit(nextState('session-1', 'sent')));
    expect(screen.getByText('記録しました')).toBeOnTheScreen();
  });

  it('U8-UT-12: saveRecord が投げた（返事が threw）ときは、failed の文', async () => {
    setLatestResult({ recorded: true, record, save: 'threw' });
    await renderWithApp(<ResultScreen />, makeHarness());
    expect(await screen.findByTestId('result-save-status')).toHaveTextContent(/保存できていない記録があります。ホームの『再試行』で送り直せます/);
  });

  it('shows nothing about saving while the reply has not come yet (U8-UT-04)', async () => {
    setLatestResult({ recorded: true, record });
    await renderWithApp(<ResultScreen />, makeHarness());
    expect(screen.getByTestId('result-time')).toBeOnTheScreen();
    expect(screen.queryByTestId('result-save-status')).toBeNull();
  });

  it('follows the reply that comes while S5 is open (結果の置き場の変わり目)', async () => {
    setLatestResult({ recorded: true, record });
    await renderWithApp(<ResultScreen />, makeHarness());
    expect(screen.queryByTestId('result-save-status')).toBeNull();
    await act(async () => settleResult('session-1', 'kept'));
    expect(await screen.findByText('保存待ち（通信が戻ったら自動で送ります）')).toBeOnTheScreen();
  });

  it('says "今回は遊びませんでした" and saves nothing for an untouched session (FR4.4)', async () => {
    setLatestResult({ recorded: false });
    const h = makeHarness();
    await renderWithApp(<ResultScreen />, h);

    expect(screen.getByText('今回は遊びませんでした')).toBeOnTheScreen();
    expect(screen.queryByTestId('result-time')).toBeNull();
    expect(h.records.counts.saveRecord).toBe(0);
  });

  // 0.4.0（B-75）：触らず・見えた時間も 0 でも、10 秒以上なら記録になる。結果の画面は、記録にした遊びとして時間と内わけを出す。
  // 本物の `outcomeOf`・`buildRecord` を通した記録で確かめる（手で作った値だけにしない）
  const untouchedRecord = (modeOf: (s: PlaySession) => PlaySession = (s) => s) => {
    const ended = endByOwner(modeOf(startSession(1_000_000, { playCapMinutes: 5, absentEndSeconds: 30 })), 1_000_000 + 95_000);
    const outcome = outcomeOf(ended);
    if (!outcome.recorded) throw new Error('触らなくても 10 秒以上なら記録になるはず');
    return buildRecord(outcome, 'untouched-1', 0, {});
  };

  it('B-75: 触らなかった遊びが記録になったとき、遊んだ時間と「カメラを使わなかった」内わけを出し、「今回は遊びませんでした」は出さない', async () => {
    setLatestResult({ recorded: true, record: untouchedRecord(), save: 'sent' });
    await renderWithApp(<ResultScreen />, makeHarness());

    expect(screen.getByRole('header', { name: '遊びが終わりました' })).toBeOnTheScreen();
    expect(screen.getByTestId('result-time')).toHaveTextContent('1分35秒');
    expect(screen.getByTestId('result-no-split')).toHaveTextContent('カメラを使わなかったので、ネコと人間は分けていません');
    expect(screen.queryByText('今回は遊びませんでした')).toBeNull();
    expect(screen.queryByTestId('result-not-played')).toBeNull();
    expect(await screen.findByText('記録しました')).toBeOnTheScreen();
  });

  it('B-75: 見分けの部品がない端末（unsupported）で記録になった触らない遊びは、内わけが M28。「カメラを使わなかったので…」は出さない', async () => {
    const record = untouchedRecord((s) => noteCameraStatus(s, 'unsupported'));
    setLatestResult({ recorded: true, record, cameraMode: 'unsupported' });
    await renderWithApp(<ResultScreen />, makeHarness());

    expect(screen.getByTestId('result-time')).toHaveTextContent('1分35秒');
    expect(screen.getByTestId('result-camera-unsupported')).toHaveTextContent(SCREEN_TEXT.M28);
    expect(screen.queryByTestId('result-no-split')).toBeNull();
    expect(screen.queryByText('今回は遊びませんでした')).toBeNull();
  });

  it('B-75: 記録にしなかった遊び（10 秒より短い）・許可を断られて記録にしなかった遊びの文は、いままでのまま', async () => {
    setLatestResult({ recorded: false, cameraMode: 'not_used' });
    const first = await renderWithApp(<ResultScreen />, makeHarness());
    expect(screen.getByText('今回は遊びませんでした')).toBeOnTheScreen();
    expect(screen.queryByTestId('result-time')).toBeNull();
    expect(screen.queryByTestId('result-no-split')).toBeNull();
    await first.unmount();

    setLatestResult({ recorded: false, cameraPermissionDenied: true, cameraMode: 'denied' });
    await renderWithApp(<ResultScreen />, makeHarness());
    expect(screen.getByTestId('result-camera-denied')).toHaveTextContent(/カメラの許可がなかった/);
    expect(screen.queryByTestId('result-not-played')).toBeNull();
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

  it('U8-FT-13: used のとき内わけを出す。unsupported のとき M28 を出し、「カメラの許可がなかったので」は出さない', async () => {
    setLatestResult({ recorded: true, record: { ...record, cameraUsed: false }, cameraMode: 'unsupported' });
    await renderWithApp(<ResultScreen />, makeHarness());
    expect(screen.getByTestId('result-camera-unsupported')).toHaveTextContent('この端末では、カメラでネコと人間を見分けられないので、分けていません');
    expect(screen.queryByTestId('result-no-split')).toBeNull();
    expect(screen.queryByTestId('result-camera-denied')).toBeNull();
    expect(screen.queryByText(/カメラの許可がなかった/)).toBeNull();
  });

  it('U8-UT-21: 記録にしなかった unsupported は「今回は遊びませんでした」。許可の案内は出さない', async () => {
    setLatestResult({ recorded: false, cameraMode: 'unsupported' });
    await renderWithApp(<ResultScreen />, makeHarness());
    expect(screen.getByTestId('result-not-played')).toBeOnTheScreen();
    expect(screen.queryByTestId('result-camera-denied')).toBeNull();
    expect(screen.queryByTestId('result-camera-denied-hint')).toBeNull();
  });

  it('U8-UT-21: denied で記録にしなかった遊びは、許可の案内（cameraMode から）。used・not_used は「今回は遊びませんでした」', async () => {
    setLatestResult({ recorded: false, cameraMode: 'denied' });
    const first = await renderWithApp(<ResultScreen />, makeHarness());
    expect(screen.getByTestId('result-camera-denied')).toBeOnTheScreen();
    await first.unmount();
    for (const cameraMode of ['used', 'not_used'] as const) {
      setLatestResult({ recorded: false, cameraMode });
      const view = await renderWithApp(<ResultScreen />, makeHarness());
      expect(screen.getByTestId('result-not-played')).toBeOnTheScreen();
      await view.unmount();
    }
  });

  it('U8-FT-13: noCameraLimit：120 分ちょうどは「120 分まで遊んだ」。120 分を過ぎてから見分けなしは M21', async () => {
    setLatestResult({ recorded: true, record: { ...record, cappedAtMinutes: 120 }, endReason: 'noCameraLimit', noDetectAfterLimit: false });
    const first = await renderWithApp(<ResultScreen />, makeHarness());
    expect(screen.getByTestId('result-capped')).toHaveTextContent('120 分まで遊んだ');
    await first.unmount();
    setLatestResult({ recorded: true, record: { ...record, cappedAtMinutes: 120 }, endReason: 'noCameraLimit', noDetectAfterLimit: true });
    await renderWithApp(<ResultScreen />, makeHarness());
    expect(screen.getByTestId('result-capped')).toHaveTextContent('カメラを使わない遊びは、120 分で終わります。');
  });

  it('U8-FT-13: playCap は「上限（○分）まで遊んだ」。owner・absent・background では上限の行を出さない', async () => {
    setLatestResult({ recorded: true, record: { ...record, cappedAtMinutes: 5 }, endReason: 'playCap' });
    const first = await renderWithApp(<ResultScreen />, makeHarness());
    expect(screen.getByTestId('result-capped')).toHaveTextContent('上限（5分）まで遊んだ');
    await first.unmount();
    for (const endReason of ['owner', 'absent', 'background'] as const) {
      setLatestResult({ recorded: true, record, endReason });
      const view = await renderWithApp(<ResultScreen />, makeHarness());
      expect(screen.queryByTestId('result-capped')).toBeNull();
      await view.unmount();
    }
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

  it('U7: an α written from the top returns home, and a mirrored α does not (AC1.4.2, AC1.4.3)', async () => {
    setLatestResult({ recorded: false });
    await renderWithApp(<ResultScreen />, makeHarness());
    const surface = screen.getByTestId('result-screen');

    await drawStroke(surface, mirroredAlphaStroke(), 1);
    expect(mockRouter.replace).not.toHaveBeenCalled();

    await drawStroke(surface, reversedStroke(alphaStroke()), 2);
    expect(mockRouter.replace).toHaveBeenCalledWith('/');
  });
});

describe('S5：「α」の描き方の絵と案内', () => {
  const original = Dimensions.get('window');
  const sized = async (width: number, height: number) => {
    await act(async () => Dimensions.set({ window: { ...original, width, height } }));
  };
  afterEach(async () => {
    await act(async () => Dimensions.set({ window: original }));
  });
  const position = (id: string): number => JSON.stringify(screen.toJSON()).indexOf(`"testID":"${id}"`);
  const contentDirection = () => {
    let node = screen.getByTestId('result-alpha-animation').parent;
    while (node) {
      const style = StyleSheet.flatten(node.props.style) as { flex?: number; flexDirection?: string } | undefined;
      if (style?.flex === 1) return style.flexDirection;
      node = node.parent;
    }
    return undefined;
  };

  it.each([
    ['記録にした遊び', { recorded: true as const, record, save: 'sent' as const }],
    ['遊ばなかった回', { recorded: false as const }],
  ])('%s：絵と「画面に指で「α」を描くとホームに戻ります」を出す', async (_name, result) => {
    setLatestResult(result);
    await renderWithApp(<ResultScreen />, makeHarness());
    expect(screen.getByTestId('result-alpha-animation')).toBeTruthy();
    expect(screen.getByText('画面に指で「α」を描くとホームに戻ります')).toBeTruthy();
  });

  it('縦向きは上から積み、iPhone の横向きは絵を左・文を右に並べる', async () => {
    setLatestResult({ recorded: false });
    await sized(393, 852);
    const view = await renderWithApp(<ResultScreen />, makeHarness());
    expect(position('result-not-played')).toBeLessThan(position('result-alpha-animation'));
    expect(contentDirection()).toBeUndefined();
    await view.unmount();

    await sized(852, 393);
    await renderWithApp(<ResultScreen />, makeHarness());
    expect(position('result-alpha-animation')).toBeLessThan(position('result-not-played'));
    expect(contentDirection()).toBe('row');
  });
});
