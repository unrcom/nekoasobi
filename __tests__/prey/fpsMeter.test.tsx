import { render, screen } from '@testing-library/react-native';
import React from 'react';

import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import {
  FPS_FLOOR,
  FPS_METER_MARGIN,
  FpsMeter,
  foldPlaySecond,
  foldSecond,
  framesPerSecond,
  PLAY_FPS_FLOOR,
  PLAY_FPS_WARMUP_SEC,
  secondsOf,
} from '../../src/prey/FpsMeter';
import { asUiRuntime } from '../helpers/asUiRuntime';

describe('FpsMeter (NFR1 の計測表示)', () => {
  it('turns counted frames into frames per second', () => {
    expect(framesPerSecond(60, 1_000)).toBe(60);
    expect(framesPerSecond(1_740, 30_000)).toBe(58);
  });

  it('gives 0 instead of dividing by no time', () => {
    expect(framesPerSecond(10, 0)).toBe(0);
  });

  it('shows a placeholder in a corner until the first second is counted', async () => {
    await render(<FpsMeter preyCount={30} />);
    expect(screen.getByTestId('fps-meter')).toHaveTextContent('-- fps');
  });

  it('stays inside the safe area so the notch and rounded corners do not cut it off', async () => {
    // 右上に置く（play.tsx の左上の CameraDebugOverlay と重ならないように。v0.2 ループバック1）
    const insets = { top: 0, left: 59, right: 59, bottom: 21 };
    await render(
      <SafeAreaInsetsContext.Provider value={insets}>
        <FpsMeter preyCount={50} />
      </SafeAreaInsetsContext.Provider>,
    );
    expect(screen.getByTestId('fps-meter')).toHaveStyle({ top: FPS_METER_MARGIN, right: 59 + FPS_METER_MARGIN });
  });

  it('keeps a small margin from the screen edge when there is no safe area value', async () => {
    await render(<FpsMeter preyCount={30} />);
    expect(screen.getByTestId('fps-meter')).toHaveStyle({ top: FPS_METER_MARGIN, right: FPS_METER_MARGIN });
  });

  describe('落ちこみ（遊び始めからの最低と、床を下回った秒の合計）', () => {
    const fresh = () => ({ windowStart: 0, windowFrames: 0, secondStart: 0, secondFrames: 0, lastAverage: -1, minFps: -1, lowSeconds: 0, totalSeconds: 0 });

    it('the floor is 30 frames, the same for every device', () => {
      expect(FPS_FLOOR).toBe(30);
    });

    it('counts the seconds of a long pause as that many seconds, and at least one second for a normal second', () => {
      expect(secondsOf(1_016)).toBe(1);
      expect(secondsOf(1_000)).toBe(1);
      expect(secondsOf(2_500)).toBe(2);
      expect(secondsOf(3_100)).toBe(3);
      expect(secondsOf(0)).toBe(1);
    });

    it('keeps the lowest value and the number of seconds below the floor (a value equal to the floor is not counted)', () => {
      const c = fresh();
      foldSecond(c, 60, 1_000);
      expect(c).toMatchObject({ minFps: 60, lowSeconds: 0, totalSeconds: 1 });
      foldSecond(c, 30, 1_000); // 床ちょうど：数えない
      expect(c).toMatchObject({ minFps: 30, lowSeconds: 0, totalSeconds: 2 });
      foldSecond(c, 29.9, 1_000); // 床の下：1 秒
      expect(c).toMatchObject({ minFps: 29.9, lowSeconds: 1, totalSeconds: 3 });
      foldSecond(c, 58, 1_000); // 最低は下がったまま
      expect(c).toMatchObject({ minFps: 29.9, lowSeconds: 1, totalSeconds: 4 });
    });

    it('counts a long pause below the floor as the seconds it lasted', () => {
      const c = fresh();
      foldSecond(c, 4, 3_100);
      expect(c).toMatchObject({ minFps: 4, lowSeconds: 3, totalSeconds: 3 });
    });

    it('a first value of 0 is kept as the lowest (not mistaken for "no value yet")', () => {
      const c = fresh();
      foldSecond(c, 0, 1_000);
      foldSecond(c, 60, 1_000);
      expect(c.minFps).toBe(0);
    });

    it('works in the form of the UI thread (reads the floor from the closure, not from a default value)', () => {
      const c = fresh();
      asUiRuntime(foldSecond)(c, 12, 2_400);
      expect(c).toMatchObject({ minFps: 12, lowSeconds: 2, totalSeconds: 2 });
      expect(asUiRuntime(secondsOf)(1_500)).toBe(1);
    });
  });

  describe('V4-NFR3.1: 遊びの画面の測り（床は 45。始めた直後の秒は数えない）', () => {
    const fresh = () => ({ windowStart: 0, windowFrames: 0, secondStart: 0, secondFrames: 0, lastAverage: -1, minFps: -1, lowSeconds: 0, totalSeconds: 0 });
    /** 数えない秒（始めの PLAY_FPS_WARMUP_SEC 秒）を、1 秒ずつ、遅い値で流す */
    const warmUp = (c: ReturnType<typeof fresh>, fps = 5) => {
      for (let i = 0; i < PLAY_FPS_WARMUP_SEC; i += 1) foldPlaySecond(c, fps, 1_000);
    };

    it('V4-NFR3.1: 遊びの画面の床は 45。見本の測りの床 30（FPS_FLOOR）は変わらない。始めの数えない長さは 5 秒（仮の値）', () => {
      expect(PLAY_FPS_FLOOR).toBe(45);
      expect(FPS_FLOOR).toBe(30);
      expect(PLAY_FPS_WARMUP_SEC).toBe(5);
    });

    it('V4-NFR3.1: 始めの 5 秒は、どんなに遅くても、最低にも、床を下回った秒にも、秒の合計にも数えない', () => {
      const c = fresh();
      warmUp(c, 3);
      expect(c).toMatchObject({ minFps: -1, lowSeconds: 0, totalSeconds: 0 });
    });

    it('V4-NFR3.1: 6 秒め以降は数える。床ちょうど（45）は数えず、44.9 は 1 秒。最低は下がったまま', () => {
      const c = fresh();
      warmUp(c);
      foldPlaySecond(c, 60, 1_000);
      expect(c).toMatchObject({ minFps: 60, lowSeconds: 0, totalSeconds: 1 });
      foldPlaySecond(c, 45, 1_000); // 床ちょうど：数えない
      expect(c).toMatchObject({ minFps: 45, lowSeconds: 0, totalSeconds: 2 });
      foldPlaySecond(c, 44.9, 1_000); // 床の下：1 秒
      expect(c).toMatchObject({ minFps: 44.9, lowSeconds: 1, totalSeconds: 3 });
      foldPlaySecond(c, 58, 1_000);
      expect(c).toMatchObject({ minFps: 44.9, lowSeconds: 1, totalSeconds: 4 });
    });

    it('V4-NFR3.1: 30 と 45 の間（40 コマ）は、遊びの画面の測りでは下回り、見本の測り（foldSecond）では下回らない', () => {
      const play = fresh();
      warmUp(play);
      foldPlaySecond(play, 40, 1_000);
      expect(play.lowSeconds).toBe(1);
      const preview = fresh();
      foldSecond(preview, 40, 1_000);
      expect(preview.lowSeconds).toBe(0);
    });

    it('V4-NFR3.1: 5 秒の内側で始まった長い間（3 秒）は、まとめて数えない。5 秒の外で始まった間は、重みの秒ぶん数える', () => {
      const c = fresh();
      foldPlaySecond(c, 4, 1_000);
      foldPlaySecond(c, 4, 1_000);
      foldPlaySecond(c, 4, 3_100); // 2 秒めの終わりで始まり、5 秒めの終わりまで。5 秒の内側で始まったので数えない
      expect(c).toMatchObject({ minFps: -1, lowSeconds: 0, totalSeconds: 0 });
      foldPlaySecond(c, 4, 3_100); // 5 秒の外で始まった：重み 3 秒
      expect(c).toMatchObject({ minFps: 4, lowSeconds: 3, totalSeconds: 3 });
    });

    it('V4-NFR3.1: 最低が 0 でも「まだない」と間違えない（数えない間は -1 のまま）', () => {
      const c = fresh();
      warmUp(c);
      expect(c.minFps).toBe(-1);
      foldPlaySecond(c, 0, 1_000);
      foldPlaySecond(c, 60, 1_000);
      expect(c.minFps).toBe(0);
    });

    it('V4-NFR3.1: UI スレッドの形でも動く（床と長さを閉じ込みから読む）', () => {
      const c = fresh();
      const fold = asUiRuntime(foldPlaySecond);
      for (let i = 0; i < PLAY_FPS_WARMUP_SEC; i += 1) fold(c, 1, 1_000);
      fold(c, 12, 2_400);
      expect(c).toMatchObject({ minFps: 12, lowSeconds: 2, totalSeconds: 2 });
    });
  });
});
