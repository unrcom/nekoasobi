/**
 * U7 Step 8 の確かめ（記録のためのテスト。NFR3.2）：
 *  (1) `AppState.addEventListener` の受け手を、`jest.spyOn` で取り出して、background・active を送れるか。
 *  (2) 本物の `expo-router` の `renderRouter`（`expo-router/testing-library`）で、`app/_layout.tsx` の形の画面を描けるか。
 * 結果は、`code-summary.md` の 3.4 に書いた。UT-18（本物の `app/_layout.tsx`）は Step 14 が、このやり方で書く。
 */
import { render } from '@testing-library/react-native';
import { Stack } from 'expo-router';
import { renderRouter, screen } from 'expo-router/testing-library';
import React, { useEffect } from 'react';
import { AppState, Text } from 'react-native';

import { createFakeAppState } from './fakePorts';

describe('Step 8 の確かめ：AppState の受け手の取り出し', () => {
  afterEach(() => jest.restoreAllMocks());

  it('AppState.addEventListener の受け手を取り出して、background・active を 3 回ずつ送れる。外すと届かなくなる', async () => {
    const fake = createFakeAppState();
    jest.spyOn(AppState, 'addEventListener').mockImplementation(fake.addEventListener as never);
    const seen: string[] = [];
    function Probe() {
      useEffect(() => {
        const sub = AppState.addEventListener('change', (state) => seen.push(state));
        return () => sub.remove();
      }, []);
      return <Text>probe</Text>;
    }
    const view = await render(<Probe />);
    expect(fake.listenerCount()).toBe(1);
    for (let i = 0; i < 3; i += 1) {
      fake.emit('background');
      fake.emit('active');
    }
    expect(seen).toEqual(['background', 'active', 'background', 'active', 'background', 'active']);
    await view.unmount();
    expect(fake.listenerCount()).toBe(0);
  });
});

describe('Step 8 の確かめ：本物の expo-router で、_layout の形を描ける', () => {
  it('renderRouter が、_layout（Stack）と index・guide の画面を描き、AppState の受け手が取り出せる', async () => {
    const fake = createFakeAppState();
    jest.spyOn(AppState, 'addEventListener').mockImplementation(fake.addEventListener as never);
    function Layout() {
      useEffect(() => {
        const sub = AppState.addEventListener('change', () => undefined);
        return () => sub.remove();
      }, []);
      return <Stack screenOptions={{ headerShown: false }} />;
    }
    await renderRouter({
      _layout: Layout,
      index: () => <Text>index screen</Text>,
      guide: () => <Text>guide screen</Text>,
    });
    expect(screen.getByText('index screen')).toBeTruthy();
    expect(fake.listenerCount()).toBe(1);
    jest.restoreAllMocks();
  });
});
