/**
 * U8 Step 15（Q-A = A）：落ちこみの測りは、U1 が足した画面の表示（`FpsMeter`の「最低・30 未満の秒・計」。`FPS_FLOOR = 30`）をそのまま使う。
 * 設計の PT-06〜PT-10（`fpsSection.ts`・床 39 と 20・ログ 3 行）は作らず、今の `foldSecond`・`secondsOf` の確かめに置きかえた。
 * PT-11（ログが投げても文字の更新が変わらない）・PT-12（確かめ用の表示のオン・オフ）。`FpsMeter.tsx` は変えない。
 * 今の `fpsMeter.test.tsx`（U1）は、書きかえない。
 */
import { act, render, screen } from '@testing-library/react-native';
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';
import React from 'react';

import { FPS_FLOOR, FpsMeter, foldSecond, secondsOf } from '../../src/prey/FpsMeter';
import { PlayField } from '../../src/ui/PlayField';

// フレームの呼び戻しを、テストから送れる形に差しかえる（本物は UI スレッドで動く）
const frameCallbacks: Array<(frame: { timestamp: number }) => void> = [];
jest.mock('react-native-reanimated', () => ({
  ...require('react-native-reanimated/mock'),
  useFrameCallback: (cb: (frame: { timestamp: number }) => void) => {
    frameCallbacks.length = 0;
    frameCallbacks.push(cb);
  },
}));

// 本物は UI スレッドから JS スレッドへ渡す。ここでは、その場で呼ぶ（ログが投げたとき、例外の行き先が見えるように）
jest.mock('react-native-worklets', () => ({
  ...require('react-native-worklets/lib/module/mock'),
  scheduleOnRN: (fn: (...a: unknown[]) => void, ...args: unknown[]) => fn(...args),
}));

const SRC = join(__dirname, '../../src');
const fresh = () => ({ windowStart: 0, windowFrames: 0, secondStart: 0, secondFrames: 0, lastAverage: -1, minFps: -1, lowSeconds: 0, totalSeconds: 0 });

describe('U8-PT-06〜10：U1 の測り（`FpsMeter`）をそのまま使う', () => {
  it('U8-PT-06: 床は 30。どの端末でも同じ（プラットフォームで変わらない）', () => {
    expect(FPS_FLOOR).toBe(30);
    expect(foldSecond.length).toBe(3); // (counter, fps, elapsedMs) だけ。プラットフォームを受けない
  });

  it('U8-PT-07: 床ちょうど（30）は数えない。床の下（29.99）は 1 秒。経過 1,016・2,500・3,100 ミリ秒の秒の重み', () => {
    const c = fresh();
    foldSecond(c, 30, 1_016);
    expect(c).toMatchObject({ minFps: 30, lowSeconds: 0, totalSeconds: 1 });
    foldSecond(c, 29.99, 1_016);
    expect(c).toMatchObject({ minFps: 29.99, lowSeconds: 1, totalSeconds: 2 });
    foldSecond(c, 10, 2_500);
    expect(c).toMatchObject({ minFps: 10, lowSeconds: 3, totalSeconds: 4 });
    foldSecond(c, 4, 3_100);
    expect(c).toMatchObject({ minFps: 4, lowSeconds: 6, totalSeconds: 7 });
    expect([secondsOf(1_016), secondsOf(2_500), secondsOf(3_100)]).toEqual([1, 2, 3]);
  });

  it('U8-PT-08: 秒の合計は、数えた区切りの重みの和（空の区切り・止まりの長さも数に入る）。最低は 0 でも「ない」と間違えない', () => {
    const c = fresh();
    foldSecond(c, 0, 1_000);
    foldSecond(c, 58, 1_000);
    expect(c.minFps).toBe(0);
    expect(c.totalSeconds).toBe(2);
  });

  it('U8-PT-09: Q-A = A：PD8 の新しいファイル（fpsSection.ts）と、床 39・20 の道は作らない', () => {
    expect(existsSync(join(SRC, 'prey/fpsSection.ts'))).toBe(false);
    const source = readFileSync(join(SRC, 'prey/FpsMeter.tsx'), 'utf8');
    expect(source).not.toMatch(/fpsFloorOf|fpsLineOf|sectionLogLines|low-seconds/);
    expect(source).toMatch(/FPS_FLOOR = 30/);
  });

  it('U8-PT-10: ログは今の 1 行（30 秒の平均）だけ。console は FpsMeter.tsx の 1 か所', () => {
    const source = readFileSync(join(SRC, 'prey/FpsMeter.tsx'), 'utf8');
    const lines = source.split('\n').filter((line) => /console\./.test(line) && !line.trim().startsWith('*') && !line.trim().startsWith('//'));
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/\[fps\] UI thread 30s average/);
  });
});

/** 秒ぶんのコマを送る（60 コマ/秒）。timestamp はミリ秒。呼び戻しが投げた回数を返す（本物の UI スレッドの 1 回の呼び出しの単位で受ける） */
async function feedSeconds(seconds: number, startAt = 0, fps = 60) {
  const cb = frameCallbacks[0];
  const step = 1_000 / fps;
  let t = startAt;
  let threw = 0;
  const send = () => {
    try {
      cb({ timestamp: t });
    } catch {
      threw += 1;
    }
  };
  await act(async () => {
    send();
    for (let s = 0; s < seconds; s += 1) {
      for (let i = 0; i < fps; i += 1) {
        t += step;
        send();
      }
    }
  });
  return threw;
}

describe('U8-PT-11：ログが投げても、画面の文字の更新は変わらない', () => {
  afterEach(() => jest.restoreAllMocks());

  it('U8-PT-11: 30 秒の平均のログ（console.log）が投げても、その回の文字は更新ずみ（先に setText する）。ほかの回は投げない', async () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {
      throw new Error('log-threw');
    });
    await render(<FpsMeter preyCount={30} />);
    expect(screen.getByTestId('fps-meter')).toHaveTextContent('-- fps');
    // 30 秒より前は、ログを出さない：投げない。文字が更新される
    expect(await feedSeconds(3)).toBe(0);
    expect(log).not.toHaveBeenCalled();
    expect(screen.getByTestId('fps-meter')).toHaveTextContent(/fps \/ 30秒平均 --（30匹）/);
    // 30 秒に届いた回：console.log が投げる（1 回だけ）。その回の文字は、投げる前に更新ずみ
    expect(await feedSeconds(31, 4_000)).toBe(1);
    expect(log).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('fps-meter')).toHaveTextContent(/30秒平均 \d+\.\d（30匹）/);
    // 遊びの画面の測りの線は 45（2026-12-09。見本の測りの 30 は FPS_FLOOR のまま）。始めの 5 秒は数えない
    expect(screen.getByTestId('fps-meter')).toHaveTextContent(/最低 \d+ \/ 45 未満 0 秒 \/ 計 \d+ 秒/);
  });
});

describe('V4-NFR3.1：遊びの画面の測りの文（45 の線・始めの 5 秒は除く・匹数）', () => {
  afterEach(() => jest.restoreAllMocks());
  const meter = () => screen.getByTestId('fps-meter');

  it('V4-NFR3.1: 40 コマで 12 秒遊ぶと、始めの 5 秒を除いた 7 秒が「45 未満」「計」に出る。最低は 40。文に 45 の線と除く旨がある', async () => {
    await render(<FpsMeter preyCount={30} />);
    await feedSeconds(12, 0, 40);
    expect(meter()).toHaveTextContent('最低 40 / 45 未満 7 秒 / 計 7 秒（始めの 5 秒は除く）', { exact: false });
    expect(meter()).not.toHaveTextContent('30 未満', { exact: false });
  });

  it('V4-NFR3.1: 始めの 5 秒だけなら、遅くても数えない：最低は「--」、45 未満 0 秒・計 0 秒', async () => {
    await render(<FpsMeter preyCount={30} />);
    await feedSeconds(5, 0, 20);
    expect(meter()).toHaveTextContent('最低 -- / 45 未満 0 秒 / 計 0 秒', { exact: false });
  });

  it('V4-NFR3.1: 60 コマなら、何秒遊んでも 45 未満は 0 秒（合格の線の上）', async () => {
    await render(<FpsMeter preyCount={30} />);
    await feedSeconds(10, 0, 60);
    // 60 コマの刻みは割り切れず、1 秒の区切りが 1 コマ遅れる回がある。区切りの数は決めず、数えた秒が 1 以上であることを見る
    expect(meter()).toHaveTextContent(/最低 60 \/ 45 未満 0 秒 \/ 計 [1-9] 秒/);
  });

  it('V4-NFR3.1: 匹数の入れ物（preyCountRef）が渡されると、文を作る瞬間の値を出す。段が変わって値が変わると、次の 1 秒の文に出る', async () => {
    const ref = { current: 5 };
    await render(<FpsMeter preyCount={99} preyCountRef={ref} />);
    await feedSeconds(2);
    expect(meter()).toHaveTextContent('（5匹）', { exact: false });
    expect(meter()).not.toHaveTextContent('99匹', { exact: false });
    ref.current = 3;
    await feedSeconds(2, 3_000);
    expect(meter()).toHaveTextContent('（3匹）', { exact: false });
  });

  it('V4-NFR3.1: 入れ物がなければ（古い入口）、これまでどおり、渡された匹数を出す', async () => {
    await render(<FpsMeter preyCount={30} />);
    await feedSeconds(2);
    expect(meter()).toHaveTextContent('（30匹）', { exact: false });
  });
});

describe('U8-PT-12：確かめ用の表示がオフなら FpsMeter がない・オンならある', () => {
  const props = { background: 'light' as const, soundOn: false, preyItems: [], onStrokeEnd: () => undefined };

  it('U8-PT-12: オフ（既定）：fps-meter がない', async () => {
    await render(<PlayField {...props} />);
    expect(screen.queryByTestId('fps-meter')).toBeNull();
  });

  it('U8-PT-12: オン：fps-meter が出る', async () => {
    await render(<PlayField {...props} showDebug />);
    expect(screen.getByTestId('fps-meter')).toBeOnTheScreen();
  });
});
