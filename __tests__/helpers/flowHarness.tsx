/**
 * 流れ全体のテスト（Step 19。`__tests__/stories/` の US1.9・US2.9・US3.7・US4.5）の助け。
 * 画面（S0・S2・案内・遊び・結果・S6・S9・S7・S8）を、**本物の部品**の上で、順に通す。
 *  - 本物：AccountService（`createAccountHarness`）・RecordSync（同）・設定の保存（`createSettingsStore`）・AppStateProvider と controller・画面・遊びの状態
 *  - 偽物：端末の保存（iOS の写し）・サーバーの操作・Auth・Apple/Google のサインイン・記録の表・カメラ（`flowLookHost`）・expo-router（移りを覚えるだけの小さな道）
 * 使い方：ファイルの頭で `jest.mock('expo-router', ...)`（S7・S8 を通すファイルは `helpers/u9/routerU9`）と、`jest.mock('../../src/ui/LookDetection', () => require('../helpers/flowLookHost'))`。
 * 本物の OS・サーバー・カメラ・VoiceOver は、これでは確かめられない（`code-summary.md` の「自動の側だけ。実機（本物）が要る」）。
 */
import { act, render } from '@testing-library/react-native';
import React, { useSyncExternalStore } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import GuideScreen from '../../app/guide';
import PlayScreen from '../../app/play';
import ResultScreen from '../../app/result';
import type { NewRecord, PlayRecord } from '../../src/domain/records';
import { HomeScreen } from '../../src/screens/HomeScreen';
import { PreyOrderScreen } from '../../src/screens/PreyOrderScreen';
import { PreySettingsScreen } from '../../src/screens/PreySettingsScreen';
import { RecordsScreen } from '../../src/screens/RecordsScreen';
import { SettingsScreen } from '../../src/screens/SettingsScreen';
import { WelcomeScreen } from '../../src/screens/WelcomeScreen';
import { AppStateProvider, useScreen } from '../../src/state/AppStateProvider';
import type { AppServices } from '../../src/state/assemble';
import { createAccountHarness, NOW, USER_A, type AccountHarness } from './account/accountHarness';
import { defaults } from '../../src/settings';
import { createHarness as createSettingsHarness, TEST_CATALOG, type Harness as SettingsHarness } from './settingsHarness';
import { mockRouter } from './routerMock';
import { setParams } from './u9/routerU9';
import { createRig, flush, type TestRig } from './u7/services';

export { flush };

export const VERSION = 'v0.3.1 (29)';

/* ---------- 画面の移り（expo-router の代わり。移りを覚え、画面を出し分ける） ---------- */

const nav = { stack: ['/'] as string[], listeners: new Set<() => void>() };
const emit = () => nav.listeners.forEach((l) => l());

function enter(path: string) {
  const match = /^\/prey\/(.+)$/.exec(path);
  if (match) setParams({ kind: match[1] });
}

/** `mockRouter` の push・replace・back を、小さな道（`FlowApp` が読む）につなぐ。`resetRouter()` のあとに呼ぶ */
export function installFlowRouter(start = '/') {
  nav.stack = [start];
  enter(start);
  mockRouter.push.mockImplementation((path: string) => {
    enter(path);
    nav.stack = [...nav.stack, path];
    emit();
  });
  mockRouter.replace.mockImplementation((path: string) => {
    enter(path);
    nav.stack = [...nav.stack.slice(0, -1), path];
    emit();
  });
  mockRouter.back.mockImplementation(() => {
    if (nav.stack.length > 1) nav.stack = nav.stack.slice(0, -1);
    const path = nav.stack[nav.stack.length - 1];
    enter(path);
    emit();
  });
}

/** いま出ている画面の住所 */
export const currentPath = () => nav.stack[nav.stack.length - 1];

function Current({ path }: { path: string }) {
  if (path === '/guide') return <GuideScreen />;
  if (path === '/play') return <PlayScreen />;
  if (path === '/result') return <ResultScreen />;
  if (path === '/records') return <RecordsScreen focusHandleOf={() => 3} />;
  if (path === '/settings') return <SettingsScreen focusHandleOf={() => 3} />;
  if (path === '/prey') return <PreyOrderScreen focusHandleOf={() => 3} />;
  if (path.startsWith('/prey/')) return <PreySettingsScreen focusHandleOf={() => 3} />;
  return <HomeScreen focusHandleOf={() => 3} versionLabel={VERSION} />;
}

/** `RootNavigator` と同じ向き：route が welcome のときは S0 だけ、home のときは S2 以降 */
export function FlowApp() {
  const { route } = useScreen();
  const stack = useSyncExternalStore(
    (listener) => {
      nav.listeners.add(listener);
      return () => void nav.listeners.delete(listener);
    },
    () => nav.stack,
  );
  if (route === 'welcome') return <WelcomeScreen focusHandleOf={() => 3} />;
  if (route !== 'home') return null;
  const path = stack[stack.length - 1];
  return <Current key={`${stack.length}:${path}`} path={path} />;
}

/* ---------- 部品を組む ---------- */

const METRICS = { frame: { x: 0, y: 0, width: 1024, height: 768 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

export type Flow = {
  rig: TestRig;
  account: AccountHarness;
  settings: SettingsHarness;
  services: AppServices;
};

/** 本物の AccountService・RecordSync・設定の保存を `AppServices` に差す（残り：通信の有無・ページ・ログは、`createRig` の偽物） */
export function createFlow(options: { account: AccountHarness; settings?: SettingsHarness; platform?: 'ios' | 'android' }): Flow {
  const rig = createRig({ platform: options.platform });
  const settings = options.settings ?? createSettingsHarness();
  rig.account.setProviders(options.platform === 'android' ? ['google'] : ['apple', 'google']);
  const services: AppServices = {
    ...rig.services,
    account: options.account.account,
    records: options.account.records,
    settings: settings.store,
    versionLabel: VERSION,
  };
  return { rig, account: options.account, settings, services };
}

/**
 * 設定のカメラが ON の端末（保存に書いてある）。カメラを使う遊びの流れ全体のテストが、`createFlow({ settings })` に渡す。
 * U4：カメラを使うのは、設定のカメラが ON の遊びだけ（初めは OFF。1〜10 回目は、案内も許可もない）。
 */
export async function cameraOnSettings(): Promise<SettingsHarness> {
  const harness = createSettingsHarness();
  const base = defaults(TEST_CATALOG);
  await harness.store.saveSettings({ ...base, playPreferences: { ...base.playPreferences, cameraOn: true } });
  return harness;
}

/** 本物の AccountService の読みを済ませる（`us3-yoshida` の `open` と同じ） */
export async function openAccount(h: AccountHarness) {
  await h.records.init();
  await h.account.checkOnOpen();
  await h.account.settled();
}

/** 初めて入れた端末（まだ何も始めていない）：S0 が出る */
export async function firstInstall(): Promise<AccountHarness> {
  const h = createAccountHarness({ time: NOW });
  await h.putState({ phase: 'not_started' });
  await openAccount(h);
  return h;
}

/** 匿名のアカウントで開いた端末：ホームが出る */
export async function anonymousDevice(): Promise<AccountHarness> {
  const h = createAccountHarness({ time: NOW });
  await h.putSession();
  await h.putState({ phase: 'anonymous', userId: USER_A, lastServerContactAt: NOW });
  await openAccount(h);
  return h;
}

/**
 * アプリを組み立てて、起動の順が終わるまで進める。画面の移りは `installFlowRouter` の道（`start` が初めの画面）。
 * `jest.useFakeTimers()` の下でも、そうでなくても使える。
 */
export async function mountFlow(flow: Flow, options: { start?: string } = {}) {
  installFlowRouter(options.start ?? '/');
  const { rig } = flow;
  const rendered = await render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <AppStateProvider
        services={flow.services}
        speak={(text) => void rig.spoken.push(text)}
        appState={{ currentState: 'active', addEventListener: (_t, l) => rig.appState.addEventListener('change', l as never) }}
      >
        <FlowApp />
      </AppStateProvider>
    </SafeAreaProvider>,
  );
  await act(async () => flush(60));
  return rendered;
}

/* ---------- 記録の表（偽のサーバー） ---------- */

/** 送った記録の行を、サーバーの記録（新しい順の一覧に出る）として覚える。送りが通る（201）ようにもする */
export function serveInsertedRecords(h: AccountHarness) {
  h.table.onInsert = (row) => {
    const record: PlayRecord = {
      id: `srv-${row.client_id}`,
      playedAt: row.played_at,
      durationMs: row.duration_ms,
      elapsedMs: row.elapsed_ms ?? row.duration_ms,
      cameraUsed: row.camera_used === true,
      catDurationMs: row.cat_duration_ms ?? 0,
      humanDurationMs: row.human_duration_ms ?? 0,
      isLegacyRecord: false,
      tapCount: row.tap_count ?? 0,
      hitCounts: row.hit_counts ?? {},
      cappedAtMinutes: row.capped_at_minutes ?? null,
      memo: null,
      clientId: row.client_id,
    };
    h.table.server = [record, ...h.table.server];
    return { type: 'result', status: 201 };
  };
}

/** 送れていない記録を置く（送りは返事なしで止まる） */
export async function keepOnDevice(h: AccountHarness, record: NewRecord) {
  const before = h.table.onInsert;
  h.table.onInsert = () => ({ type: 'no_reply' });
  await h.records.saveRecord(record);
  h.table.onInsert = before;
}
