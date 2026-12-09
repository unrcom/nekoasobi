/**
 * U9 のテストの助け（LC13）：見本のテストの偽物。
 * 使い方（ファイルの頭）：
 *   jest.mock('react-native-reanimated', () => require('../helpers/u9/previewRig').reanimatedMock());
 *   jest.mock('react-native-worklets', () => require('../helpers/u9/previewRig').workletsMock());
 *   jest.mock('../../src/prey/engine/world', () => require('../helpers/u9/previewRig').worldModuleMock());
 *   jest.mock('../../src/prey/engine/drawWorld', () => require('../helpers/u9/previewRig').drawWorldModuleMock());
 *   jest.mock('../../src/prey/engine/drawStill', () => require('../helpers/u9/previewRig').drawStillModuleMock());
 * 偽の PreyEngine：描かない。呼ばれた操作・値・回数・順を `calls` に記録する。投げる・まちがいの値を返すようにできる。
 * 偽の `useFrameCallback`：渡された関数と `setActive` の呼び出しを記録する（reanimated の置き換えは `useFrameCallback` を動かさない）。
 */
/* eslint-disable @typescript-eslint/no-require-imports */

export type FrameCall = { cb: (frame: { timestamp?: number; timeSincePreviousFrame?: number | null }) => void; autostart: boolean | undefined };

export const rig = {
  /** 呼ばれた操作の順（`createWorld`・`setPreviewScales`・`stepWorld`・`drawWorld`・`drawStill`） */
  calls: [] as string[],
  createWorldArgs: [] as unknown[],
  /** 遊びの画面が、順番の入口（`createSequenceWorld`）で世界を作ったときの引数（U4。古い入口 `createWorld` は、見本だけが使う） */
  createSequenceWorldArgs: [] as unknown[],
  scaleArgs: [] as Array<[string, number, number]>,
  stillArgs: [] as unknown[],
  frameCalls: [] as FrameCall[],
  /** `setActive` の呼び出し（引数の順）。コマの関数ごとではなく、全部 */
  setActiveCalls: [] as boolean[],
  throwOn: {} as { createWorld?: boolean; drawWorld?: boolean; drawStill?: boolean; stepWorld?: boolean },
  stillReturnsNull: false,
  /** 真のあいだ、UI スレッドから JS への知らせ（scheduleOnRN）をためる（古い世代の知らせが、あとから届く場面のため） */
  deferRN: false,
  rnQueue: [] as Array<() => void>,
  /** 作られた SharedValue の入れ物（作られた順。中身を、テストが読む） */
  sharedValues: [] as Array<{ value: unknown }>,
};

export function resetRig(): void {
  rig.calls.length = 0;
  rig.createWorldArgs.length = 0;
  rig.createSequenceWorldArgs.length = 0;
  rig.scaleArgs.length = 0;
  rig.stillArgs.length = 0;
  rig.frameCalls.length = 0;
  rig.setActiveCalls.length = 0;
  rig.throwOn = {};
  rig.stillReturnsNull = false;
  rig.deferRN = false;
  rig.rnQueue.length = 0;
  rig.sharedValues.length = 0;
}

/** ためた知らせを、ためた順に届ける */
export function flushRN(): void {
  const queued = rig.rnQueue.splice(0);
  for (const fn of queued) fn();
}

export function reanimatedMock() {
  const React = require('react');
  return {
    ...require('react-native-reanimated/mock'),
    // 置き換えの `useSharedValue` は描画のたびに作り直すので、同じ入れ物を返すものに差しかえる（本物は変わらない入れ物）
    useSharedValue: (init: unknown) => {
      const ref = React.useRef(null) as { current: { value: unknown } | null };
      if (ref.current === null) {
        ref.current = { value: init };
        rig.sharedValues.push(ref.current);
      }
      return ref.current;
    },
    useFrameCallback: (cb: FrameCall['cb'], autostart?: boolean) => {
      rig.frameCalls.push({ cb, autostart });
      return { callbackId: rig.frameCalls.length, isActive: false, setActive: (on: boolean) => void rig.setActiveCalls.push(on) };
    },
  };
}

export function workletsMock() {
  return {
    ...require('react-native-worklets/lib/module/mock'),
    scheduleOnRN: (fn: (...a: unknown[]) => void, ...args: unknown[]) => {
      if (rig.deferRN) rig.rnQueue.push(() => fn(...args));
      else fn(...args);
    },
    scheduleOnUI: (fn: (...a: unknown[]) => void, ...args: unknown[]) => fn(...args),
  };
}

export function worldModuleMock() {
  return {
    PREVIEW_SHORT_SIDE: 320,
    createWorld: (opts: unknown) => {
      rig.calls.push('createWorld');
      rig.createWorldArgs.push(opts);
      if (rig.throwOn.createWorld) throw new Error('createWorld failed');
      return { fakeWorld: true };
    },
    createSequenceWorld: (opts: unknown) => {
      rig.calls.push('createSequenceWorld');
      rig.createSequenceWorldArgs.push(opts);
      return { fakeWorld: true };
    },
    stepWorld: () => {
      rig.calls.push('stepWorld');
      if (rig.throwOn.stepWorld) throw new Error('stepWorld failed');
      return [];
    },
    setPreviewScales: (_world: unknown, kindId: string, size: number, speed: number) => {
      rig.calls.push('setPreviewScales');
      rig.scaleArgs.push([kindId, size, speed]);
    },
  };
}

export function drawWorldModuleMock() {
  return {
    drawWorld: () => {
      rig.calls.push('drawWorld');
      if (rig.throwOn.drawWorld) throw new Error('drawWorld failed');
      return { __picture: 'world' };
    },
  };
}

export function drawStillModuleMock() {
  return {
    drawStill: (args: unknown) => {
      rig.calls.push('drawStill');
      rig.stillArgs.push(args);
      if (rig.throwOn.drawStill) throw new Error('drawStill failed');
      return rig.stillReturnsNull ? null : { __picture: 'still' };
    },
  };
}

/** 登録された、いちばん新しいコマの関数を、`timeSincePreviousFrame` ミリ秒の 1 コマで呼ぶ */
export function sendFrame(dtMs = 16): void {
  const latest = rig.frameCalls[rig.frameCalls.length - 1];
  latest.cb({ timestamp: 0, timeSincePreviousFrame: dtMs });
}

/** `calls` の中で、name が何回あるか */
export function countOf(name: string): number {
  return rig.calls.filter((c) => c === name).length;
}
