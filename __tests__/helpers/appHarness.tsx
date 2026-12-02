/**
 * 遊び・案内・結果の画面のテストの助け（B7 の仮のつなぎ。NFR10.4）：新しい provider（`AppStateProvider`）の下に、画面を出す。
 * 部品は偽物だけ（`createRig`。U3・U6・通信・ページ・AppState・読み上げ・ログ）。本物の保存・通信には触れない。
 * 今の（v0.2 の）`AppProvider`・`useApp`・`services.pending` は、Step 24 でなくなった。
 */
import { act, fireEvent, render } from '@testing-library/react-native';
import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import type { Point } from '../../src/domain/alphaGesture';
import { AppStateProvider, useScreen } from '../../src/state/AppStateProvider';
import { createRig, flush, type TestRig } from './u7/services';

export type Harness = TestRig;

/** 設定とアカウントを読み終えてから、画面を出す（アプリでは、振り分けが読み込み中の画面を出している間、画面は開かない） */
function ReadyGate({ children }: { children: React.ReactNode }) {
  const { ready } = useScreen();
  return ready ? <>{children}</> : null;
}

/** 偽物だけの部品を作る（`createRig` と同じ。プラットフォームの初めは iOS） */
export function makeHarness(options: Parameters<typeof createRig>[0] = {}): Harness {
  return createRig(options);
}

const METRICS = { frame: { x: 0, y: 0, width: 1024, height: 768 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };

/**
 * provider の下に画面を出し、アカウントを「読めている・anonymous」（ホームに入れる形）にして、起動が済むまで進める。
 * `view` で、アカウントの状態を変えられる。
 */
export async function renderWithApp(ui: React.ReactElement, harness: Harness, options: { view?: Parameters<TestRig['account']['setView']>[0] } = {}) {
  const rendered = await render(
    <SafeAreaProvider initialMetrics={METRICS}>
      <AppStateProvider
        services={harness.services}
        speak={(text) => void harness.spoken.push(text)}
        appState={{ currentState: 'active', addEventListener: (_type, listener) => harness.appState.addEventListener('change', listener as never) }}
      >
        <ReadyGate>{ui}</ReadyGate>
      </AppStateProvider>
    </SafeAreaProvider>,
  );
  // 起動の順が終わって、アカウントの知らせの聞き手が付くまで進める。そのあとで、最初の状態を送る
  await act(async () => flush());
  await act(async () => harness.account.setView({ readStatus: 'ok', phase: 'anonymous', ...(options.view ?? {}) }));
  await act(async () => flush());
  return rendered;
}

/** 1本の指で軌跡をなぞる（指ごとに identifier を変える）。 */
export async function drawStroke(element: Parameters<typeof fireEvent>[0], points: Point[], identifier = 1) {
  const touch = (p: Point) => ({ nativeEvent: { changedTouches: [{ identifier, pageX: p.x, pageY: p.y }] } });
  await fireEvent(element, 'touchStart', touch(points[0]));
  for (const p of points.slice(1, -1)) await fireEvent(element, 'touchMove', touch(p));
  await fireEvent(element, 'touchEnd', touch(points[points.length - 1]));
}
