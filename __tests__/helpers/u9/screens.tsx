/**
 * U9 のテストの助け：S7・S8 の画面を、本物の provider・controller（偽物の U6・U3・通信）の下に出す。
 * 使い方（ファイルの頭）：
 *   jest.mock('expo-router', () => require('../helpers/u9/routerU9'));
 *   jest.mock('react-native-reanimated', () => require('../helpers/u9/previewRig').reanimatedMock());
 *   jest.mock('react-native-worklets', () => require('../helpers/u9/previewRig').workletsMock());
 *   jest.mock('../../src/prey/engine/world', () => require('../helpers/u9/previewRig').worldModuleMock());
 *   jest.mock('../../src/prey/engine/drawWorld', () => require('../helpers/u9/previewRig').drawWorldModuleMock());
 *   jest.mock('../../src/prey/engine/drawStill', () => require('../helpers/u9/previewRig').drawStillModuleMock());
 *   jest.mock('../../src/preySetup/useScreenFocus', () => require('../helpers/u9/fakeFocus'));
 */
import { act, render } from '@testing-library/react-native';
import React from 'react';
import { AccessibilityInfo, AppState } from 'react-native';

import { defaults } from '../../../src/settings';
import type { DeviceSettings, PreySetup } from '../../../src/settings/types';
import { AppStateProvider } from '../../../src/state/AppStateProvider';
import { TEST_CATALOG } from '../settingsHarness';
import { createRig, flush, type TestRig } from '../u7/services';

/** PanResponder が読む形の入力（1 本の指。locationX はトラックの左端から） */
export function touch(x: number, t = 1) {
  return {
    nativeEvent: { locationX: x, locationY: 5, pageX: x, pageY: 5, identifier: 1, touches: [], changedTouches: [], timestamp: t },
    touchHistory: {
      indexOfSingleActiveTouch: 0,
      mostRecentTimeStamp: t,
      numberActiveTouches: 1,
      touchBank: [
        { touchActive: true, startPageX: x, startPageY: 5, startTimeStamp: t, currentPageX: x, currentPageY: 5, currentTimeStamp: t, previousPageX: x, previousPageY: 5, previousTimeStamp: t },
      ],
    },
  };
}

/** 0.5〜2 を 0.1 刻み（index 0〜15）・幅 150 pt のスライダーの、index の位置 */
export const X = (index: number) => index * 10;

/** 種類ごとに、設定の一部を書きかえた設定（書かない種類は、初めの値のまま） */
export function settingsWith(patch: Record<string, Partial<PreySetup>>): DeviceSettings {
  const base = defaults(TEST_CATALOG);
  return { ...base, preySetups: base.preySetups.map((s) => ({ ...s, ...(patch[s.kindId] ?? {}) })) };
}

/** 7 種類を全部「選ばない」にして、patch の分だけ変える */
export function noneSelected(patch: Record<string, Partial<PreySetup>> = {}): DeviceSettings {
  const base = defaults(TEST_CATALOG);
  return { ...base, preySetups: base.preySetups.map((s) => ({ ...s, selected: false, ...(patch[s.kindId] ?? {}) })) };
}

export async function mountScreen(ui: React.ReactElement, rig: TestRig, options: { ready?: boolean } = {}) {
  const rendered = await render(
    <AppStateProvider
      services={rig.services}
      speak={(t) => void rig.spoken.push(t)}
      appState={{ currentState: 'active', addEventListener: (_t, l) => rig.appState.addEventListener('change', l as never) }}
    >
      {ui}
    </AppStateProvider>,
  );
  await act(async () => undefined);
  if (options.ready !== false) {
    await act(async () => rig.account.setView({ readStatus: 'ok', phase: 'anonymous' }));
    await flush();
  }
  return rendered;
}

export { createRig, flush };

/** アプリは前面・動きを減らす設定はオフ、の端末にする（テストの初めに呼ぶ。終わりに `jest.restoreAllMocks()`） */
export function prepareEnv(options: { reduceMotion?: boolean } = {}): void {
  Object.defineProperty(AppState, 'currentState', { value: 'active', configurable: true });
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockImplementation(() => Promise.resolve(options.reduceMotion === true));
}
