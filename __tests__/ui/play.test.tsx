import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { createAudioPlayer } from 'expo-audio';
import { useKeepAwake } from 'expo-keep-awake';
import * as ScreenOrientation from 'expo-screen-orientation';
import React from 'react';

import PlayScreen from '../../app/play';
import * as preyWorld from '../../src/prey/engine/world';
import { defaults, soundChoicesOf, toPlaySequence } from '../../src/settings';
import { clearLatestResult, getLatestResult } from '../../src/state/resultStore';
import { PlayField } from '../../src/ui/PlayField';
import { drawStroke, makeHarness, renderWithApp } from '../helpers/appHarness';
import { mockRouter, resetRouter } from '../helpers/routerMock';
import { TEST_CATALOG } from '../helpers/settingsHarness';
import { alphaStroke, lineStroke, mirroredAlphaStroke, reversedStroke } from '../fixtures/strokes';

jest.mock('expo-router', () => require('../helpers/routerMock'));

async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

beforeEach(() => {
  resetRouter();
  clearLatestResult();
});

afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('S3 遊び画面', () => {
  it('has no pressable element and no visible text, only a screen-reader heading (FR2.5)', async () => {
    await renderWithApp(<PlayScreen />, makeHarness());
    expect(screen.queryAllByRole('button')).toHaveLength(0);
    expect(screen.queryAllByRole('link')).toHaveLength(0);
    expect(screen.getByRole('header', { name: '遊び中' })).toHaveStyle({ opacity: 0 });
    // 見出し以外の文字はない
    expect(screen.queryAllByText(/.+/).map((el) => el.props.testID)).toEqual(['play-sr-heading']);
  });

  it('U8-FT-12: puts out the prey of the order, as many of each step as the settings say, in the order of toPlaySequence (FR10.9, AC1.5.7)', async () => {
    // U4：獲物は、設定の順番の写し（`toPlaySequence`）で渡す。古い入口（`createWorld`・`preyItems`）は使わない
    const base = defaults(TEST_CATALOG);
    const harness = makeHarness();
    const settings = {
      ...base,
      preyOrder: [
        { kindId: 'string', count: 1, displaySeconds: 30 },
        { kindId: 'mouse', count: 2, displaySeconds: 20 },
        { kindId: 'tail', count: 3, displaySeconds: 10 },
      ],
    };
    harness.settings.setRead({ status: 'ok', settings });
    const createSequenceWorld = jest.spyOn(preyWorld, 'createSequenceWorld');
    const createWorld = jest.spyOn(preyWorld, 'createWorld');
    await renderWithApp(<PlayScreen />, harness);
    expect(createWorld).not.toHaveBeenCalled();
    expect(createSequenceWorld).toHaveBeenCalledTimes(1);
    expect(createSequenceWorld).toHaveBeenLastCalledWith(expect.objectContaining({ steps: toPlaySequence(settings).steps, isTablet: true }));
    const steps = createSequenceWorld.mock.calls[0][0].steps;
    expect(steps.map((s) => [s.kindId, s.count, s.displaySeconds])).toEqual([
      ['string', 1, 30],
      ['mouse', 2, 20],
      ['tail', 3, 10],
    ]);
  });

  it('keeps the screen awake and locks the current orientation (NFR2)', async () => {
    await renderWithApp(<PlayScreen />, makeHarness());
    expect(useKeepAwake).toHaveBeenCalled();
    expect(ScreenOrientation.lockAsync).toHaveBeenCalled();
  });

  it('does nothing for a stroke that is not α (FR3.4)', async () => {
    await renderWithApp(<PlayScreen />, makeHarness());
    await drawStroke(screen.getByTestId('play-field'), lineStroke());
    expect(screen.queryByTestId('owner-menu')).toBeNull();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('opens the owner menu with α and closes it after 10 seconds (FR3.1, FR3.2)', async () => {
    jest.useFakeTimers();
    await renderWithApp(<PlayScreen />, makeHarness());

    await drawStroke(screen.getByTestId('play-field'), alphaStroke());
    expect(screen.getByRole('header', { name: '飼い主メニュー' })).toBeOnTheScreen();
    expect(screen.getByTestId('owner-menu-countdown')).toHaveTextContent('10秒で遊びに戻ります');

    await advance(5_000);
    expect(screen.getByTestId('owner-menu-countdown')).toHaveTextContent('5秒で遊びに戻ります');

    await advance(5_250);
    expect(screen.queryByTestId('owner-menu')).toBeNull();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('U7: opens the owner menu with an α written from the top, and does not open it for a mirrored α (AC1.4.2, AC1.4.3)', async () => {
    jest.useFakeTimers();
    await renderWithApp(<PlayScreen />, makeHarness());

    await drawStroke(screen.getByTestId('play-field'), mirroredAlphaStroke(), 1);
    expect(screen.queryByTestId('owner-menu')).toBeNull();

    await drawStroke(screen.getByTestId('play-field'), reversedStroke(alphaStroke()), 2);
    expect(screen.getByRole('header', { name: '飼い主メニュー' })).toBeOnTheScreen();
    expect(screen.getByTestId('owner-menu-countdown')).toHaveTextContent('10秒で遊びに戻ります');
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it('U8-FT-01: 触らなくても、30 秒・1 分では終わらない（画面に触らない時間では終わらない。FR7.5）。上限（5 分）で終わり、触っていなくても 10 秒以上なので記録にする（B-75）', async () => {
    jest.useFakeTimers();
    const harness = makeHarness();
    const save = jest.spyOn(harness.records.service, 'saveRecord');
    await renderWithApp(<PlayScreen />, harness);

    await advance(30_250);
    expect(mockRouter.replace).not.toHaveBeenCalled();
    await advance(30_000);
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    await advance(240_000);
    expect(mockRouter.replace).toHaveBeenCalledWith('/result');
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0][0]).toMatchObject({ tapCount: 0, hitCounts: {}, cappedAtMinutes: 5, cameraUsed: false });
    expect(getLatestResult()).toMatchObject({ recorded: true, endReason: 'playCap', record: { tapCount: 0, hitCounts: {}, durationMs: 300_000 } });
  });

  it('B-75: 触らず 10 秒より短く終えた遊びは、保存の頼みが 0 回・結果は「記録にしない」。結果の画面へは移る', async () => {
    jest.useFakeTimers();
    const harness = makeHarness();
    const save = jest.spyOn(harness.records.service, 'saveRecord');
    await renderWithApp(<PlayScreen />, harness);

    await advance(5_000);
    await drawStroke(screen.getByTestId('play-field'), alphaStroke(), 1);
    await fireEvent.press(screen.getByTestId('owner-menu-end-button'));
    expect(save).not.toHaveBeenCalled();
    expect(mockRouter.replace).toHaveBeenCalledWith('/result');
    expect(getLatestResult()).toMatchObject({ recorded: false });
  });

  it('B-75: 触らず 10 秒以上で飼い主が終えた遊びは、保存の頼みが 1 回・結果は「記録にした」。保存が失敗する偽の口でも結果の画面へ移る（NFR6.1）', async () => {
    jest.useFakeTimers();
    const harness = makeHarness();
    const save = jest.spyOn(harness.records.service, 'saveRecord').mockRejectedValue(new Error('save-failed'));
    await renderWithApp(<PlayScreen />, harness);

    await advance(15_000);
    await drawStroke(screen.getByTestId('play-field'), alphaStroke(), 1);
    await fireEvent.press(screen.getByTestId('owner-menu-end-button'));
    await advance(0);
    expect(save).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).toHaveBeenCalledWith('/result');
    expect(getLatestResult()).toMatchObject({ recorded: true, record: { tapCount: 0, hitCounts: {} } });
  });

  it('records the start-to-end elapsed time when the owner ends the play (FR4.1, FR3.2 ループバック2)', async () => {
    jest.useFakeTimers();
    await renderWithApp(<PlayScreen />, makeHarness());
    const field = screen.getByTestId('play-field');

    await advance(10_000);
    await drawStroke(field, lineStroke(), 1); // 最初のタッチ
    await advance(20_000);
    await drawStroke(field, lineStroke(), 2); // 最後のタッチ（20秒後）
    await advance(5_000);
    await drawStroke(field, alphaStroke(), 3); // 飼い主の「α」は数えない
    await fireEvent.press(screen.getByTestId('owner-menu-end-button'));

    expect(mockRouter.replace).toHaveBeenCalledWith('/result');
    const result = getLatestResult();
    // ループバック2：大きい数字は始めてから終わるまでの実時間（開始から 35 秒後に終えた）。
    // カメラの見分けは一度も来ていないので cameraUsed は false
    expect(result).toMatchObject({ recorded: true, record: { durationMs: 35_000, cameraUsed: false } });
  });
});

// ---------------------------------------------------------------------------------------------------------------
// 0.4.0 U10：種類ごとの音の選びの写しが、遊び画面を通って、鳴らす部品に届く（BR4.1・BR2.3 の 5）。
// 偽の再生器の「作った数」で見る（jest では、音のファイルはどれも同じ数になる）：ネズミの初めの音「テケテケ」はファイル 2 つ（声 5 つで 10 個）、
// ほかの音（ボヨーン・ポワン・シュッ）はファイル 1 つ（声 5 つで 5 個）、「捕まえた」は 1 個、「音なし」は 0 個。本物の再生器・聞こえ方は見えない。
// ---------------------------------------------------------------------------------------------------------------
describe('U10 遊び画面と音の選び', () => {
  const audio = createAudioPlayer as jest.Mock;
  beforeEach(() => audio.mockClear());
  /** 次の種類の分は、少しずつ作る（1 回に声 1 つ・間は 100 ミリ秒）。本物のタイマーで待つ */
  const SLOW_BUILD = { timeout: 5000 };

  /** 順番に [string, mouse] を入れ、ネズミの音だけ選んだ設定 */
  const settingsWith = (mouseSound?: string) => {
    const base = defaults(TEST_CATALOG);
    return {
      ...base,
      preySetups: base.preySetups.map((s) => (s.kindId === 'mouse' && mouseSound !== undefined ? { ...s, soundId: mouseSound } : s)),
      preyOrder: [
        { kindId: 'string', count: 1, displaySeconds: 30 },
        { kindId: 'mouse', count: 1, displaySeconds: 30 },
      ],
    };
  };

  it('BR2.3 の 5：遊びの順番に入っている種類（紐・ネズミ）の声だけを作る。紐 5 ＋ ネズミ 5 × 2 ＋「捕まえた」 1 ＝ 16 個（入っていない 5 種類の再生器は作らない）', async () => {
    const harness = makeHarness();
    harness.settings.setRead({ status: 'ok', settings: settingsWith() });
    await renderWithApp(<PlayScreen />, harness);
    await waitFor(() => expect(audio).toHaveBeenCalledTimes(5 + 10 + 1), SLOW_BUILD); // 次の種類（ネズミ）の分は、少しずつ作る
  });

  it('BR4.1：設定で選んだ音が、遊びを始める時の写しとして、鳴らす部品に届く（ネズミに「ポワン」＝ファイル 1 つを選ぶと、ネズミの声は 5 個）', async () => {
    const harness = makeHarness();
    harness.settings.setRead({ status: 'ok', settings: settingsWith('tail') });
    await renderWithApp(<PlayScreen />, harness);
    await waitFor(() => expect(audio).toHaveBeenCalledTimes(5 + 5 + 1), SLOW_BUILD);
  });

  it('BR1.4・BR4.1：「音なし」を選んだ種類は、主な音の再生器を作らない（紐 5 ＋「捕まえた」 1）', async () => {
    const harness = makeHarness();
    harness.settings.setRead({ status: 'ok', settings: settingsWith('none') });
    await renderWithApp(<PlayScreen />, harness);
    expect(audio).toHaveBeenCalledTimes(5 + 1);
  });

  it('BR4.1：遊びの間に、渡される選びの写し・順番の写しが替わっても、再生器は作り直さない（鳴る音は、遊びを始めた時のまま）。写しがない・段がないときは、「捕まえた」の 1 個だけ', async () => {
    const base = defaults(TEST_CATALOG);
    const sequence = toPlaySequence(settingsWith());
    const first = soundChoicesOf(settingsWith('teaser'));
    const view = await render(<PlayField background="light" soundOn sequence={sequence} soundChoices={first} onStrokeEnd={() => undefined} />);
    await waitFor(() => expect(audio.mock.calls.length).toBe(5 + 5 + 1), SLOW_BUILD); // 紐 5 ＋ ネズミ（「ボヨーン」＝ファイル 1 つ）5 ＋「捕まえた」
    const created = audio.mock.calls.length;
    await view.rerender(
      <PlayField background="light" soundOn sequence={toPlaySequence({ ...base, preyOrder: [] })} soundChoices={soundChoicesOf(settingsWith('none'))} onStrokeEnd={() => undefined} />,
    );
    expect(audio.mock.calls.length).toBe(created);
    await view.unmount();

    audio.mockClear();
    await render(<PlayField background="light" soundOn onStrokeEnd={() => undefined} />);
    expect(audio).toHaveBeenCalledTimes(1);
  });
});
