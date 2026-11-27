import { render, screen } from '@testing-library/react-native';
import React from 'react';

import { SafeAreaInsetsContext } from 'react-native-safe-area-context';

import { FPS_FLOOR, FPS_METER_MARGIN, FpsMeter, foldSecond, framesPerSecond, secondsOf } from '../../src/prey/FpsMeter';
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
});
