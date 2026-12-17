/**
 * `__tests__/stories/` のテストの助け：S2（ホーム）・S6（記録）の画面を、本物の provider・controller（偽物の U6・U3・通信）の下に出す。
 * 使うファイルの頭に、`jest.mock('expo-router', () => require('../helpers/routerMock'));` を置く。
 */
import { act, render } from '@testing-library/react-native';
import React from 'react';

import type { ListRecordsResult, PendingStatus } from '../../src/account/recordSyncTypes';
import type { PlayRecord } from '../../src/domain/records';
import { HomeScreen } from '../../src/screens/HomeScreen';
import { RecordsScreen } from '../../src/screens/RecordsScreen';
import { SettingsScreen } from '../../src/screens/SettingsScreen';
import { WelcomeScreen } from '../../src/screens/WelcomeScreen';
import { defaults } from '../../src/settings';
import type { DeviceSettings } from '../../src/settings';
import { AppStateProvider, useScreen } from '../../src/state/AppStateProvider';
import { TEST_CATALOG } from './settingsHarness';
import { createRig, flush, type TestRig } from './u7/services';

export const VERSION_LABEL = 'v1.0.0 (49)';

/** 「✓」の獲物の id を決めた設定（それ以外は ✓ なし） */
export function withSelected(ids: readonly string[]): DeviceSettings {
  const base = defaults(TEST_CATALOG);
  return { ...base, preySetups: base.preySetups.map((s) => ({ ...s, selected: ids.includes(s.kindId) })) };
}

/** 獲物の順番（段の種類の id を、並びの順に）を決めた設定。各段は 1 匹・30 秒（v0.4.0 U3。ホームの要約・「遊ばせる」の押せるかを決める） */
export function withOrder(ids: readonly string[]): DeviceSettings {
  return { ...defaults(TEST_CATALOG), preyOrder: ids.map((kindId) => ({ kindId, count: 1, displaySeconds: 30 })) };
}

function provider(rig: TestRig, child: React.ReactElement) {
  return (
    <AppStateProvider
      services={rig.services}
      speak={(t) => void rig.spoken.push(t)}
      appState={{ currentState: 'active', addEventListener: (_t, l) => rig.appState.addEventListener('change', l as never) }}
    >
      {child}
    </AppStateProvider>
  );
}

export async function mountHome(rig: TestRig, options: { settings?: DeviceSettings; pending?: PendingStatus } = {}) {
  if (options.settings) rig.settings.setRead({ status: 'ok', notice: false, settings: options.settings });
  if (options.pending) rig.records.setStatus(options.pending);
  const rendered = await render(provider(rig, <HomeScreen focusHandleOf={() => 3} versionLabel={VERSION_LABEL} />));
  await act(async () => undefined);
  await act(async () => rig.account.setView({ readStatus: 'ok', phase: 'anonymous' }));
  await flush();
  return rendered;
}

export async function mountRecords(rig: TestRig, list: ListRecordsResult) {
  rig.records.setList(list);
  const rendered = await render(provider(rig, <RecordsScreen focusHandleOf={() => 3} />));
  await act(async () => undefined);
  await act(async () => rig.account.setView({ readStatus: 'ok', phase: 'anonymous' }));
  await flush();
  return rendered;
}

/**
 * S9（設定）を出す（アカウントのまとまりを見る・押す。0.3.1 Step 16）。使うファイルの頭で `expo-apple-authentication` の偽物を `jest.mock` する
 * （押すと onPress を呼ぶ `Pressable`。`apple-native-<種類>` の testID）。
 */
export async function mountSettings(
  rig: TestRig,
  options: { view?: Parameters<TestRig['account']['setView']>[0]; providers?: ('apple' | 'google')[] } = {},
) {
  rig.account.setProviders(options.providers ?? ['apple', 'google']);
  const rendered = await render(provider(rig, <SettingsScreen focusHandleOf={() => 3} />));
  await act(async () => undefined);
  await act(async () => rig.account.setView({ readStatus: 'ok', phase: 'anonymous', ...(options.view ?? {}) }));
  await flush();
  return rendered;
}

/** route が welcome のときだけ S0 を出す（本物の `RootNavigator` と同じ向き） */
function WelcomeGate() {
  const { route } = useScreen();
  return route === 'welcome' ? <WelcomeScreen focusHandleOf={() => 3} /> : null;
}

/** S0（はじめに）を出す。`expo-apple-authentication` の偽物は、`mountSettings` と同じ */
export async function mountWelcome(
  rig: TestRig,
  options: { view?: Parameters<TestRig['account']['setView']>[0]; providers?: ('apple' | 'google')[] } = {},
) {
  rig.account.setProviders(options.providers ?? ['apple', 'google']);
  const rendered = await render(provider(rig, <WelcomeGate />));
  await act(async () => undefined);
  await act(async () => rig.account.setView({ readStatus: 'ok', phase: 'not_started', ...(options.view ?? {}) }));
  await flush();
  return rendered;
}

/** 記録 1 件（カメラあり。ネコの時間 = durationMs）。day は 1〜28 */
export function playRecord(id: string, day: number, durationMs: number, over: Partial<PlayRecord> = {}): PlayRecord {
  return {
    id,
    playedAt: new Date(2026, 10, day, 20, 15).toISOString(),
    durationMs,
    elapsedMs: durationMs,
    cameraUsed: true,
    catDurationMs: durationMs,
    humanDurationMs: 0,
    isLegacyRecord: false,
    tapCount: 0,
    hitCounts: {},
    cappedAtMinutes: null,
    memo: null,
    clientId: `c-${id}`,
    ...over,
  };
}

export { createRig, flush };
