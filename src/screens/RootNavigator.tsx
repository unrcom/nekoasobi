/**
 * 画面の振り分け（Navigation。SD1・NFR3.3）。ScreenContext の `route` だけを見て、画面を並べる。
 *   loading     読み込み中の部品（`Stack` を置かない）
 *   unreadable  読めなかった画面（`Stack` を置かない）。この 2 つの間は、どの住所を開いても、S0 にも S2 以降にも着かない
 *   welcome     S0 の道だけ（`Stack.Protected` の `guard`）
 *   home        S2 以降の道（案内・遊び・結果・記録・設定）。カメラ部品の確かめは、確かめ用の表示がオンのときだけ
 * 遊びの画面（`play`・`result`）は、スワイプでは戻れない。住所や道の値で、つなぐ・戻す・消すを始めない（操作は、画面のボタンだけから呼ばれる）。
 * 道のファイル（`app/welcome.tsx`・`app/settings.tsx` など）は、画面を作る Step 19 以降。名前は、ここで決めた形（`ROUTE_NAMES`）。
 * S7・S8（獲物。U9）の住所は `/prey`（S7）と `/prey/[kind]`（S8）。道のファイル（`app/prey/index.tsx`・`app/prey/[kind].tsx`）と、
 * `ROUTE_NAMES.home` への `'prey/index'`・`'prey/[kind]'` の足しと、下の `Stack.Protected`（home）への `Stack.Screen` の足しは、U9 が、道のファイルを置くのと同じときに行った
 * （道のファイルがない名前を `Stack` に置くと、開発の警告が出るため。`code-summary.md` の 3.20・6.7）。S7・S8 は、S0 を終えた人だけの組（`route === 'home'`）の中にある。
 */
import { Stack } from 'expo-router';
import React from 'react';

import { LoadingView } from '../ui/LoadingView';
import { useScreen } from '../state/AppStateProvider';
import { UnreadableScreen } from './UnreadableScreen';

export const ROUTE_NAMES = {
  welcome: ['welcome'],
  home: ['index', 'guide', 'play', 'result', 'records', 'settings', 'logout', 'license', 'prey/index', 'prey/[kind]'],
  probe: ['camera-probe', 'temp-check'],
} as const;

export function RootNavigator() {
  const { route, cameraProbeOn } = useScreen();
  if (route === 'loading') return <LoadingView />;
  if (route === 'unreadable') return <UnreadableScreen />;
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Protected guard={route === 'welcome'}>
        <Stack.Screen name="welcome" />
      </Stack.Protected>
      <Stack.Protected guard={route === 'home'}>
        <Stack.Screen name="index" />
        <Stack.Screen name="guide" />
        <Stack.Screen name="play" options={{ gestureEnabled: false, animation: 'fade' }} />
        <Stack.Screen name="result" options={{ gestureEnabled: false, animation: 'fade' }} />
        <Stack.Screen name="records" />
        <Stack.Screen name="settings" />
        {/* S9b ログアウトの確認（U5。BR4.2）：S0 を終えた人だけの組の中。走っている間のスワイプの止めは、画面が `gestureEnabled` を切る */}
        <Stack.Screen name="logout" />
        {/* ライセンスの画面（1.0.0 の U1。FR3.1）：S9 の「このアプリについて」から開く。S0 を終えた人だけの組の中 */}
        <Stack.Screen name="license" />
        <Stack.Screen name="prey/index" />
        {/* S8：つまみを右へ引いて右の縁まで動かしても、前の画面へ戻らない（AC2.4.1・戻り 3）。戻るのは、画面の中の戻るボタン（AC2.4.2） */}
        <Stack.Screen name="prey/[kind]" options={{ gestureEnabled: false }} />
      </Stack.Protected>
      <Stack.Protected guard={route === 'home' && cameraProbeOn}>
        {/* 実機でのカメラ部品の確かめ専用。確かめ用の表示（版を 7 回たたく）がオンのときだけ開く */}
        <Stack.Screen name="camera-probe" />
        {/* TEMP-U3-CHECK・TEMP-U6-CHECK：Build and Test の実機の確かめ専用。確かめが終わったら消す */}
        <Stack.Screen name="temp-check" />
      </Stack.Protected>
    </Stack>
  );
}
