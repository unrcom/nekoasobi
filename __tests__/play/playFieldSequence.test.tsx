/**
 * U2 Step 10・12：遊び場（PlayField）の新しい入口 `sequence`（BR4.1〜BR4.4）と、測りの画面の匹数の表示（NFR3.1）。
 * 世界は UI スレッドの SharedValue の中にある。U9 の偽物（`helpers/u9/previewRig`）で、SharedValue の入れ物を読み、
 * 毎コマの関数（useFrameCallback）を、テストから送る。時刻は fake timers（`Date.now`）、乱数は `Math.random` を固定して決める。
 * `playFieldRenders.test.tsx`（U8-PT-02。PlayField を包んで描き直しを数える）とは、reanimated の置き換えが違うので、別のファイルにした。
 */
import { act, render, screen } from '@testing-library/react-native';
import { createAudioPlayer } from 'expo-audio';
import React from 'react';

import type { PlayStep } from '../../src/settings/types';
import { PlayField } from '../../src/ui/PlayField';
import type { PreySpawnSpec, World } from '../../src/prey/types';
import { rig, resetRig } from '../helpers/u9/previewRig';
import { step, stepsOf } from '../helpers/sequenceSteps';

jest.mock('react-native-reanimated', () => require('../helpers/u9/previewRig').reanimatedMock());
// scheduleOnRN の呼びは、引数が数 1 つのもの（匹数を JS へ知らせる呼び。音の合図は配列）を数える
const mockRnCalls: unknown[][] = [];
jest.mock('react-native-worklets', () => {
  const base = require('../helpers/u9/previewRig').workletsMock();
  return {
    ...base,
    scheduleOnRN: (fn: (...a: unknown[]) => void, ...args: unknown[]) => {
      if (fn.name !== 'prepareSoundsAt') mockRnCalls.push(args); // 音の用意の知らせ（位置 1 つ）は、匹数の知らせと同じ形なので、数えない
      base.scheduleOnRN(fn, ...args);
    },
  };
});

const noop = () => undefined;
const BASE = { background: 'light' as const, soundOn: false, onStrokeEnd: noop };
/** 間 0・ばらつき 0（段を始めたコマで出る）の段 */
const quick = (position: number, kindId: string, count: number, displaySeconds: number): PlayStep => step(position, kindId, { count, displaySeconds, intervalSec: 0, spreadSec: 0 });

let nowMs = 1_000_000;
let randomSpy: jest.SpyInstance;
beforeEach(() => {
  resetRig();
  mockRnCalls.length = 0;
  jest.useFakeTimers({ now: nowMs });
  randomSpy = jest.spyOn(Math, 'random').mockReturnValue(0);
});
afterEach(() => {
  randomSpy.mockRestore();
  jest.useRealTimers();
});

/** 世界の入れ物（SharedValue）。作られたあとの値を読む */
function worldValue(): { value: World | null } {
  const found = rig.sharedValues.find((v) => typeof v.value === 'object' && v.value !== null && 'agents' in (v.value as object)) ?? rig.sharedValues.find((v) => v.value === null);
  return found as { value: World | null };
}
const worldOf = (): World => {
  const w = worldValue().value;
  if (w === null) throw new Error('世界がまだない');
  return w;
};

/** PlayField のコマの関数（最初に登録されたもの。描き直さない間は、同じもので動く） */
let playFrame: () => void;
function grabPlayFrame() {
  const first = rig.frameCalls[0];
  playFrame = () => first.cb({ timestamp: 0, timeSincePreviousFrame: 16 });
}
/** 1 コマ進める：時刻を dtMs 進めて、PlayField のコマの関数を 1 回呼ぶ */
function frame(dtMs = 16) {
  nowMs += dtMs;
  jest.setSystemTime(nowMs);
  playFrame();
}
const frames = (n: number, dtMs = 16) => {
  for (let i = 0; i < n; i += 1) frame(dtMs);
};
const outOf = (w: World) => w.agents.filter((a) => a.phase === 'out');

describe('V4-BR4.1: sequence を渡すと、順番で動く', () => {
  it('V4-BR4.1: 順番の世界ができる（入れ物は最大の匹数ぶん）。毎コマ進めると、idle → starting → counting と進み、段の匹数が出る', async () => {
    await render(<PlayField {...BASE} sequence={{ steps: [quick(0, 'ball', 3, 30), quick(1, 'mouse', 2, 30)] }} />);
    grabPlayFrame();
    const w = worldOf();
    expect(w.sequenceCursor).toEqual({ position: 0, phase: 'idle', deadlineAt: null });
    expect(w.agents.map((a) => a.kind)).toEqual(['mouse', 'mouse', 'ball', 'ball', 'ball']); // 種類の一覧の順（mouse が ball より前）
    frames(3);
    expect(w.sequenceCursor?.phase).toBe('counting');
    expect(w.sequenceCursor?.position).toBe(0);
    expect(outOf(w).map((a) => a.kind)).toEqual(['ball']); // 同じコマには 1 匹だけ。2 匹目からは、200 ミリ秒ずつあとに出る
    frames(40); // 約 640 ミリ秒
    expect(outOf(w).map((a) => a.kind)).toEqual(['ball', 'ball', 'ball']);
  });

  it('V4-BR4.1: 見せる時間が過ぎると、去らせて、次の段が始まる（最後のあとは最初へ戻る）', async () => {
    await render(<PlayField {...BASE} sequence={{ steps: [quick(0, 'ball', 2, 1), quick(1, 'mouse', 1, 1)] }} />);
    grabPlayFrame();
    const w = worldOf();
    const seen: number[] = [];
    for (let i = 0; i < 6000 && seen.length < 3; i += 1) {
      frame();
      const cursor = w.sequenceCursor!;
      if (cursor.phase === 'counting' && seen[seen.length - 1] !== cursor.position) seen.push(cursor.position);
    }
    expect(seen).toEqual([0, 1, 0]); // 1 つめ → 2 つめ → 最初へ
  });

  it('V4-BR4.3: 毎コマ、世界を進める（世界の時刻がそのコマの時刻になる）。コマの間が長く空いても 1 コマで落ちない', async () => {
    await render(<PlayField {...BASE} sequence={{ steps: [quick(0, 'ball', 1, 30)] }} />);
    grabPlayFrame();
    frame();
    expect(worldOf().lastNow).toBe(nowMs);
    expect(() => frame(10 * 60_000)).not.toThrow(); // 10 分のとび
    expect(worldOf().lastNow).toBe(nowMs);
  });
});

describe('V4-BR4.1: sequence で順番の世界。渡さなくても落ちない（古い入口 preyItems は U4 が消した）', () => {
  it('V4-BR4.1: sequence → 順番の世界（順番の状態を持つ）。最初の段の獲物が出る', async () => {
    await render(<PlayField {...BASE} sequence={{ steps: [quick(0, 'ball', 2, 30)] }} />);
    grabPlayFrame();
    const w = worldOf();
    expect(w.sequenceCursor).toBeDefined();
    expect(w.agents.map((a) => a.kind)).toEqual(['ball', 'ball']);
  });

  it('V4U4-BR9.1: 古い入口（preyItems）の props を、PlayField は持たない（渡しても、世界は作られず、獲物のいない世界）', async () => {
    const stale = { preyItems: [{ kindId: 'string', count: 3, intervalSec: 0, spreadSec: 0, sizeScale: 1, speedScale: 1 }] } as unknown as Record<string, never>;
    await render(<PlayField {...BASE} {...stale} />);
    grabPlayFrame();
    expect(worldOf().agents).toHaveLength(0);
  });

  it('V4-BR4.1: sequence を渡さない → 獲物のいない世界。毎コマ進めても落ちない', async () => {
    await render(<PlayField {...BASE} />);
    grabPlayFrame();
    expect(worldOf().agents).toHaveLength(0);
    expect(() => frames(5)).not.toThrow();
  });

  it('V4-BR1.11: sequence の段が 0 → 獲物のいない世界。毎コマ進めても落ちず、順番は idle のまま', async () => {
    await render(<PlayField {...BASE} sequence={{ steps: [] }} />);
    grabPlayFrame();
    const w = worldOf();
    expect(w.agents).toHaveLength(0);
    expect(() => frames(5)).not.toThrow();
    expect(w.sequenceCursor?.phase).toBe('idle');
  });

  it('V4-BR4.1: 入れ物のない種類だけの順番（知らない種類）でも落ちない', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    await render(<PlayField {...BASE} sequence={{ steps: stepsOf(['snake']) }} />);
    grabPlayFrame();
    expect(() => frames(5)).not.toThrow();
    expect(worldOf().agents).toHaveLength(0);
    warn.mockRestore();
  });
});

describe('V4-BR4.2: 世界は 1 回だけ作る', () => {
  it('V4-BR4.2: 描き直しで別の sequence が渡されても、世界は作り直さず、順番の位置も戻らない', async () => {
    const view = await render(<PlayField {...BASE} sequence={{ steps: [quick(0, 'ball', 2, 30)] }} />);
    grabPlayFrame();
    const before = worldOf();
    frames(3);
    expect(before.sequenceCursor?.phase).toBe('counting');
    const cursor = before.sequenceCursor;
    await view.rerender(<PlayField {...BASE} sequence={{ steps: [quick(0, 'mouse', 4, 5)] }} />);
    expect(worldOf()).toBe(before);
    expect(worldOf().agents.map((a) => a.kind)).toEqual(['ball', 'ball']);
    expect(worldOf().sequenceCursor).toBe(cursor);
  });

  it('V4-BR4.2: 渡した sequence を、あとから書き換えても、世界の段は変わらない（作るときに写しを取る）', async () => {
    const steps = [quick(0, 'ball', 2, 30)];
    await render(<PlayField {...BASE} sequence={{ steps }} />);
    grabPlayFrame();
    steps[0].count = 5;
    steps[0].kindId = 'mouse';
    expect(worldOf().sequenceSteps?.[0]).toMatchObject({ kindId: 'ball', count: 2 });
    frames(40); // 2 匹目は、1 匹目の 200 ミリ秒あとに出る
    expect(outOf(worldOf()).map((a) => a.kind)).toEqual(['ball', 'ball']);
  });
});

describe('V4-NFR3.1: 測りの画面の匹数は、順番のときは、いまの段の匹数。段が変わったときだけ JS へ知らせる', () => {
  /** 匹数を知らせる呼び（引数が数 1 つ）の値の並び */
  const sentCounts = () => mockRnCalls.filter((a) => a.length === 1 && typeof a[0] === 'number').map((a) => a[0] as number);

  it('V4-NFR3.1: 段が変わると 3 → 2 と 1 回ずつ知らせる。同じ段のあいだは、何コマ進めても知らせない', async () => {
    await render(<PlayField {...BASE} sequence={{ steps: [quick(0, 'ball', 3, 1), quick(1, 'mouse', 2, 1)] }} />);
    grabPlayFrame();
    frames(200); // まだ最初の段（見せる 1 秒のうち、約 3 秒ぶんのコマ）
    expect(sentCounts()[0]).toBe(3);
    for (let i = 0; i < 6000 && !sentCounts().includes(2); i += 1) frame();
    const sent = sentCounts();
    expect(sent.slice(0, 2)).toEqual([3, 2]);
    // 続けて同じ値を送らない（変わったときだけ）
    sent.forEach((n, i) => {
      if (i > 0) expect(n).not.toBe(sent[i - 1]);
    });
  });

  it('V4-NFR3.1: sequence を渡さない世界（獲物のいない世界）では、匹数を知らせる呼びは出ない', async () => {
    await render(<PlayField {...BASE} />);
    grabPlayFrame();
    frames(50);
    expect(sentCounts()).toEqual([]);
  });

  it('V4-NFR3.1: 測りの表示（showDebug）の「○匹」は、順番のときは、いまの段の匹数に変わる。古い入口は、世界を作ったときの合計のまま', async () => {
    await render(<PlayField {...BASE} showDebug sequence={{ steps: [quick(0, 'ball', 3, 1), quick(1, 'mouse', 2, 1)] }} />);
    grabPlayFrame();
    const meterFrame = () => rig.frameCalls[rig.frameCalls.length - 1];
    let t = 0;
    const tick = async (n: number) => {
      for (let i = 0; i < n; i += 1) {
        frame();
        t += 16;
        await act(async () => meterFrame().cb({ timestamp: t }));
      }
    };
    await tick(200);
    expect(screen.getByTestId('fps-meter')).toHaveTextContent('（3匹）', { exact: false });
    for (let i = 0; i < 400 && !sentCountsHas2(); i += 1) await tick(20);
    await tick(80); // 段が変わったあと、次の 1 秒の文に出る
    expect(screen.getByTestId('fps-meter')).toHaveTextContent('（2匹）', { exact: false });

    function sentCountsHas2() {
      return mockRnCalls.some((a) => a.length === 1 && a[0] === 2);
    }
  });
});

describe('音の用意：順番の位置が変わると、今の種類と次の種類の再生器だけを持つ（0.4.0 の REDMI の実機：全部を同時に持つと AudioTrack が上限に達した）', () => {
  const audio = createAudioPlayer as jest.Mock;
  const players = () => audio.mock.results.filter((r) => r.type === 'return').map((r) => r.value as { release: jest.Mock });
  const released = () => players().filter((p) => p.release.mock.calls.length > 0).length;
  // 主な音の再生器の数：ボール 5・ネズミ 10（「テ」「ケ」× 5）・小鳥 5 + 羽ばたき 1。「捕まえた」1 個
  const STARTLE = 1;
  const BALL = 5;
  const MOUSE = 10;
  const BIRD = 6;

  it('始めに、初めの段と次の段の分だけ作る（3 つ目の段の小鳥は、まだ）。次の段へ進むと、終わった段を放し、その次の段を作る', async () => {
    audio.mockClear();
    await render(<PlayField {...BASE} soundOn sequence={{ steps: [quick(0, 'ball', 1, 1), quick(1, 'mouse', 1, 1), quick(2, 'bird', 1, 1)] }} />);
    grabPlayFrame();
    // 今の段（ボール）の分は、その場で作る。次の段（ネズミ）の分は、少しずつ作る（切り替えの一度の重さを避ける）
    expect(players()).toHaveLength(STARTLE + BALL);
    jest.advanceTimersByTime(60_000);
    expect(players()).toHaveLength(STARTLE + BALL + MOUSE);
    expect(released()).toBe(0);
    frames(3); // 位置 0 を始めた。用意は同じ（作り直さない）
    jest.advanceTimersByTime(60_000);
    expect(players()).toHaveLength(STARTLE + BALL + MOUSE);
    const w = worldOf();
    for (let i = 0; i < 6000 && !(w.sequenceCursor?.position === 1 && w.sequenceCursor.phase !== 'starting'); i += 1) frame();
    expect(w.sequenceCursor?.position).toBe(1);
    // ボールの段が終わった → ボールを放し、小鳥（次の段）を作る。どちらも少しずつ（その場では、まだ）。ネズミは、そのまま
    expect(released()).toBe(0);
    jest.advanceTimersByTime(60_000);
    expect(released()).toBe(BALL);
    expect(players()).toHaveLength(STARTLE + BALL + MOUSE + BIRD);
  });

  it('段が 1 つだけのときは、その種類の分だけ。何周しても、作り直さない', async () => {
    audio.mockClear();
    await render(<PlayField {...BASE} soundOn sequence={{ steps: [quick(0, 'ball', 2, 1)] }} />);
    grabPlayFrame();
    frames(600);
    expect(players()).toHaveLength(STARTLE + BALL);
    expect(released()).toBe(0);
  });
});
