/**
 * 画面の振り分け（`src/screens/RootNavigator.tsx`。Step 17）：UT-02（外から開いた住所）・route ごとの出る画面・PT-04（遊び中の route）。
 * 本物の `expo-router`（`renderRouter`）に、偽物の U6・U3 と、本物の provider・controller をつなぐ。
 * 道（`app/welcome.tsx` など）は、まだないので、ここでは、名前だけの画面で置く。
 */
import { act } from '@testing-library/react-native';
import { renderRouter, screen, waitFor } from 'expo-router/testing-library';
import React from 'react';
import { Text } from 'react-native';

import { ROUTE_NAMES, RootNavigator } from '../../src/screens/RootNavigator';
import { AppStateProvider } from '../../src/state/AppStateProvider';
import { SCREEN_TEXT } from '../../src/shell/screenTexts';
import { createRig, type TestRig } from '../helpers/u7/services';

const NAMES = [...ROUTE_NAMES.welcome, ...ROUTE_NAMES.home, ...ROUTE_NAMES.probe];
const screens = Object.fromEntries(NAMES.map((name) => [name, () => <Text>{`screen:${name}`}</Text>]));

function layoutFor(rig: TestRig) {
  return function Layout() {
    return (
      <AppStateProvider
        services={rig.services}
        speak={(t) => void rig.spoken.push(t)}
        appState={{ currentState: 'active', addEventListener: (_t, l) => rig.appState.addEventListener('change', l as never) }}
      >
        <RootNavigator />
      </AppStateProvider>
    );
  };
}

async function start(rig: TestRig, initialUrl: string) {
  await renderRouter({ _layout: layoutFor(rig), ...screens }, { initialUrl });
}

describe('route ごとに出る画面（振り分けは route だけで決まる）', () => {
  it('route が loading の間（最初の知らせが来るまで）は、読み込み中だけ。どの画面も出ない。時計で打ち切らない', async () => {
    const rig = createRig();
    await start(rig, '/');
    expect(screen.getByTestId('loading')).toBeTruthy();
    expect(screen.queryByText(/^screen:/)).toBeNull();
    expect(screen.queryByTestId('unreadable')).toBeNull();
  });

  it('最初の知らせが not_started（読めている）→ S0（welcome）の道だけ。anonymous → S2（index）', async () => {
    const welcome = createRig();
    await start(welcome, '/welcome');
    await act(async () => welcome.account.setView({ readStatus: 'ok', phase: 'not_started' }));
    await waitFor(() => expect(screen.getByText('screen:welcome')).toBeTruthy());

    const home = createRig();
    await start(home, '/');
    await act(async () => home.account.setView({ readStatus: 'ok', phase: 'anonymous' }));
    await waitFor(() => expect(screen.getByText('screen:index')).toBeTruthy());
  });

  it('最初の知らせが unreadable → 読めなかった画面（Stack なし）。S0 にも S2 にも進まない', async () => {
    const rig = createRig();
    await start(rig, '/');
    await act(async () => rig.account.setView({ readStatus: 'unreadable', phase: 'not_started' }));
    await waitFor(() => expect(screen.getByRole('header', { name: SCREEN_TEXT.M44 })).toBeTruthy());
    expect(screen.queryByText(/^screen:/)).toBeNull();
  });
});

describe('UT-02: 外から開いた住所（loading・unreadable の間は、どの住所でも S0・S2 以降に着かない）', () => {
  // U5：'/logout'（S9b）も、外から開いた住所として見る。開いただけで、ログアウトを始めない（BR1.5）
  const urls = ['/', '/welcome', '/settings', '/logout', '/records', '/guide', '/play', '/result', '/camera-probe'];

  it.each(urls)('読めなかった画面の間、住所 %s を開いても、読めなかった画面。U6 の操作は 0 回', async (url) => {
    const rig = createRig();
    await start(rig, url);
    await act(async () => rig.account.setView({ readStatus: 'unreadable', phase: 'anonymous' }));
    await waitFor(() => expect(screen.getByRole('header', { name: SCREEN_TEXT.M44 })).toBeTruthy());
    expect(screen.queryByText(/^screen:/)).toBeNull();
    for (const op of ['start', 'link', 'restoreFromWelcome', 'restoreIntoLinked', 'deleteAccount', 'logout', 'switchAccount']) expect(rig.account.counts[op]).toBeUndefined();
  });

  it.each(urls)('読み込み中の間、住所 %s を開いても、読み込み中。道の画面は出ない', async (url) => {
    const rig = createRig();
    await start(rig, url);
    expect(screen.getByTestId('loading')).toBeTruthy();
    expect(screen.queryByText(/^screen:/)).toBeNull();
  });

  const phases: { phase: string; extra?: Record<string, unknown>; route: 'welcome' | 'home' }[] = [
    { phase: 'not_started', route: 'welcome' },
    { phase: 'gone', extra: { goneReason: 'other_device' }, route: 'welcome' },
    { phase: 'pending', route: 'home' },
    { phase: 'anonymous', route: 'home' },
    { phase: 'linked', route: 'home' },
  ];
  const everyUrl = [...urls, '/settings?tab=account', '/records?id=1', '/result?x=%E3%81%82', '/welcome?from=link'];
  const homeNames: readonly string[] = ROUTE_NAMES.home;
  /** home の道で、その住所が着く画面。home にない住所（welcome・確かめ用の表示がオフの camera-probe）は、index へ */
  const homeTarget = (url: string) => {
    const name = url.split('?')[0].replace(/^\//, '') || 'index';
    return homeNames.includes(name) ? name : 'index';
  };

  it.each(phases)('phase が $phase（読めている）のとき、どの住所（値つきも）を開いても、$route の道の画面だけ。もう一方の道は出ない', async ({ phase, extra, route }) => {
    for (const url of everyUrl) {
      const rig = createRig();
      await start(rig, url);
      await act(async () => rig.account.setView({ readStatus: 'ok', phase, ...extra } as never));
      const shows = route === 'welcome' ? 'welcome' : homeTarget(url);
      await waitFor(() => expect({ url, found: screen.queryByText(`screen:${shows}`) !== null }).toMatchObject({ found: true }));
      const outside = (route === 'welcome' ? ROUTE_NAMES.home : ROUTE_NAMES.welcome) as readonly string[];
      for (const name of [...outside, 'camera-probe']) expect({ url, name, hit: screen.queryByText(`screen:${name}`) !== null }).toMatchObject({ hit: false });
      for (const op of ['start', 'link', 'restoreFromWelcome', 'restoreIntoLinked', 'deleteAccount', 'logout', 'switchAccount']) expect(rig.account.counts[op]).toBeUndefined();
    }
  });

  it('確かめ用の表示がオフのとき、カメラ部品の確かめ（/camera-probe）は、home でも開かない。オンのときだけ開く', async () => {
    const off = createRig();
    await start(off, '/camera-probe');
    await act(async () => off.account.setView({ readStatus: 'ok', phase: 'anonymous' }));
    await waitFor(() => expect(screen.getByText('screen:index')).toBeTruthy());
    expect(screen.queryByText('screen:camera-probe')).toBeNull();

    const on = createRig();
    on.flags.loaded = { cameraDebugOn: true };
    await start(on, '/camera-probe');
    await act(async () => on.account.setView({ readStatus: 'ok', phase: 'anonymous' }));
    await waitFor(() => expect(screen.getByText('screen:camera-probe')).toBeTruthy());
  });
});

describe('route の変わり：遊び中・gone', () => {
  it('home にいるとき gone になる（遊び中でない）と、すぐ S0 の道へ。home の道は出ない', async () => {
    const rig = createRig();
    await start(rig, '/');
    await act(async () => rig.account.setView({ readStatus: 'ok', phase: 'anonymous' }));
    await waitFor(() => expect(screen.getByText('screen:index')).toBeTruthy());
    await act(async () => rig.account.setView({ phase: 'gone', goneReason: 'other_device' }));
    await waitFor(() => expect(screen.getByText('screen:welcome')).toBeTruthy());
  });

  it('遊び中（enterPlay のあと）に gone になっても、home のまま。leavePlay で S0 の道へ', async () => {
    const rig = createRig();
    let controls: ReturnType<typeof import('../../src/state/AppStateProvider').usePlay> | undefined;
    const { usePlay } = require('../../src/state/AppStateProvider') as typeof import('../../src/state/AppStateProvider');
    function Capture() {
      controls = usePlay();
      return null;
    }
    const Layout = () => (
      <AppStateProvider
        services={rig.services}
        speak={() => undefined}
        appState={{ currentState: 'active', addEventListener: (_t, l) => rig.appState.addEventListener('change', l as never) }}
      >
        <Capture />
        <RootNavigator />
      </AppStateProvider>
    );
    await renderRouter({ _layout: Layout, ...screens }, { initialUrl: '/' });
    await act(async () => rig.account.setView({ readStatus: 'ok', phase: 'anonymous' }));
    await waitFor(() => expect(screen.getByText('screen:index')).toBeTruthy());
    await act(async () => controls!.enterPlay());
    await act(async () => rig.account.setView({ phase: 'gone', goneReason: 'other_device' }));
    expect(screen.getByText('screen:index')).toBeTruthy(); // 遊びの間は、振り分けを変えない
    await act(async () => controls!.leavePlay());
    await waitFor(() => expect(screen.getByText('screen:welcome')).toBeTruthy());
  });
});

describe('U5 UT-02: S9b（logout）の道（S0 を終えた人だけの組の中。BR4.2・NFR6.14）', () => {
  it('S0 を終えたあと（linked）は、/logout が S9b の道の画面。ログアウトが済んで not_started になると、S9b は外れて S0 の道だけになる', async () => {
    const rig = createRig();
    await start(rig, '/logout');
    await act(async () => rig.account.setView({ readStatus: 'ok', phase: 'linked', linkedProvider: 'google' }));
    await waitFor(() => expect(screen.getByText('screen:logout')).toBeTruthy());
    await act(async () => rig.account.setView({ phase: 'not_started', goneReason: 'logged_out', linkedProvider: undefined }));
    await waitFor(() => expect(screen.getByText('screen:welcome')).toBeTruthy());
    expect(screen.queryByText('screen:logout')).toBeNull();
  });

  it('S9b を開いたまま、ほかの端末で消されて gone になっても、S9b は外れて S0（ほかの端末で消された文は S0 の側）', async () => {
    const rig = createRig();
    await start(rig, '/logout');
    await act(async () => rig.account.setView({ readStatus: 'ok', phase: 'linked', linkedProvider: 'google' }));
    await waitFor(() => expect(screen.getByText('screen:logout')).toBeTruthy());
    await act(async () => rig.account.setView({ phase: 'gone', goneReason: 'other_device', linkedProvider: undefined }));
    await waitFor(() => expect(screen.getByText('screen:welcome')).toBeTruthy());
    expect(screen.queryByText('screen:logout')).toBeNull();
  });

  it('S0 を終える前（not_started・gone）に /logout を開くと、S0 になる。S9b は出ない。道の名前は home の組にだけある', () => {
    const source = require('fs').readFileSync(require('path').join(__dirname, '../../src/screens/RootNavigator.tsx'), 'utf8') as string;
    const block = (guard: string) => new RegExp(`<Stack\\.Protected guard=\\{${guard}\\}>([\\s\\S]*?)</Stack\\.Protected>`).exec(source)?.[1] ?? '';
    expect(block("route === 'home'")).toContain('name="logout"');
    expect(block("route === 'welcome'")).not.toContain('logout');
    expect(ROUTE_NAMES.home).toContain('logout');
    expect(ROUTE_NAMES.welcome).not.toContain('logout');
  });
});

describe('U9 UT-02: S7・S8 の道（S0 を終えた人だけの組の中。外から開いた住所）', () => {
  const urls = ['/prey', '/prey/mouse', '/prey/mouse?x=1'];

  it.each(urls)('U9 UT-02: 読めなかった画面・読み込み中の間は、住所 %s を開いても、S7・S8 は出ない', async (url) => {
    const loading = createRig();
    await start(loading, url);
    expect(screen.getByTestId('loading')).toBeTruthy();
    expect(screen.queryByText(/^screen:prey/)).toBeNull();
    const unreadable = createRig();
    await start(unreadable, url);
    await act(async () => unreadable.account.setView({ readStatus: 'unreadable', phase: 'anonymous' }));
    await waitFor(() => expect(screen.getByRole('header', { name: SCREEN_TEXT.M44 })).toBeTruthy());
    expect(screen.queryByText(/^screen:prey/)).toBeNull();
  });

  it.each(urls)('U9 UT-02: S0 を終える前（not_started・gone）に住所 %s を開くと、S0 になる。S7・S8 は出ない', async (url) => {
    for (const extra of [{ phase: 'not_started' }, { phase: 'gone', goneReason: 'other_device' }]) {
      const rig = createRig();
      await start(rig, url);
      await act(async () => rig.account.setView({ readStatus: 'ok', ...extra } as never));
      await waitFor(() => expect(screen.getByText('screen:welcome')).toBeTruthy());
      expect(screen.queryByText(/^screen:prey/)).toBeNull();
    }
  });

  it('U9 UT-02: S0 を終えたあと（anonymous）は、/prey が S7 の道、/prey/mouse が S8 の道の画面', async () => {
    const a = createRig();
    await start(a, '/prey');
    await act(async () => a.account.setView({ readStatus: 'ok', phase: 'anonymous' }));
    await waitFor(() => expect(screen.getByText('screen:prey/index')).toBeTruthy());
    const b = createRig();
    await start(b, '/prey/mouse');
    await act(async () => b.account.setView({ readStatus: 'ok', phase: 'anonymous' }));
    await waitFor(() => expect(screen.getByText('screen:prey/[kind]')).toBeTruthy());
  });

  it('Step 28（戻り 3）：S8（prey/[kind]）だけ、払って戻る動きを切る（AC2.4.1）。S7・記録・設定・ホームは、払って戻れるまま。play・result は今までどおり', () => {
    const source = require('fs').readFileSync(require('path').join(__dirname, '../../src/screens/RootNavigator.tsx'), 'utf8') as string;
    const screenTag = (name: string) => new RegExp(`<Stack\\.Screen name="${name.replace(/[[\]/]/g, '\\$&')}"([^>]*?)/>`).exec(source)?.[1] ?? null;
    expect(screenTag('prey/[kind]')).toContain('gestureEnabled: false');
    for (const name of ['index', 'guide', 'records', 'settings', 'prey/index', 'welcome']) {
      expect(screenTag(name)).not.toBeNull();
      expect(screenTag(name)).not.toContain('gestureEnabled');
    }
    expect(screenTag('play')).toContain('gestureEnabled: false');
    expect(screenTag('result')).toContain('gestureEnabled: false');
  });

  it('U9 UT-02: S7・S8 の道の名前は、home の組（S0 を終えた人だけの Stack.Protected）の中にだけある。welcome の組にはない', () => {
    const source = require('fs').readFileSync(require('path').join(__dirname, '../../src/screens/RootNavigator.tsx'), 'utf8') as string;
    const block = (guard: string) => new RegExp(`<Stack\\.Protected guard=\\{${guard}\\}>([\\s\\S]*?)</Stack\\.Protected>`).exec(source)?.[1] ?? '';
    const home = block("route === 'home'");
    const welcome = block("route === 'welcome'");
    expect(home).toContain('name="prey/index"');
    expect(home).toContain('name="prey/[kind]"');
    expect(welcome).not.toContain('prey');
    expect(ROUTE_NAMES.home).toEqual(expect.arrayContaining(['prey/index', 'prey/[kind]']));
    expect(ROUTE_NAMES.welcome).not.toEqual(expect.arrayContaining(['prey/index']));
  });
});
