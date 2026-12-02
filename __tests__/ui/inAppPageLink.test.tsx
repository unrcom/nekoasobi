/**
 * W1 アプリの中のページへのリンク：UT-19（ページの住所の表）・UT-22（リンクで決めた住所を開く）・PT-17（通信の有無を押したときに 1 回・3 秒で打ち切る）。
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import { InAppPageLink, ONLINE_CHECK_TIMEOUT_MS, PAGE_UNAVAILABLE_TEXT, type PagePorts } from '../../src/ui/InAppPageLink';
import { PAGE_URLS, pageUrl } from '../../src/ui/pageUrls';
import { MIN_TOUCH } from '../../src/ui/theme';
import { createFakePageOpener, createRecordingLogSink } from '../helpers/u7/fakePorts';

const tick = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

function setup(online: boolean | 'never' | 'throws' = true, table?: Record<string, string>) {
  const opener = createFakePageOpener();
  const log = createRecordingLogSink();
  let onlineCalls = 0;
  const ports: PagePorts = {
    openPage: opener.open,
    isOnline: () => {
      onlineCalls += 1;
      if (online === 'never') return new Promise<boolean>(() => undefined);
      if (online === 'throws') return Promise.reject(new Error('netinfo down'));
      return Promise.resolve(online);
    },
  };
  const tree = (
    <InAppPageLink label="プライバシーポリシー" page="privacy" ports={ports} log={log} table={table} testID="link-privacy" />
  );
  return { opener, log, tree, onlineCalls: () => onlineCalls };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('UT-19: ページの住所の表', () => {
  it('表のどの住所も https:// で始まり、値（? や #）が付いていない', () => {
    for (const [name, url] of Object.entries(PAGE_URLS)) {
      expect({ name, https: url.startsWith('https://'), query: /[?#]/.test(url) }).toEqual({ name, https: true, query: false });
    }
    expect(Object.keys(PAGE_URLS).sort()).toEqual(['privacy', 'support']);
  });

  it('pageUrl は、表にある名前だけ受ける。入力・外から来た文字・原型の名前（toString など）では住所を作らない', () => {
    expect(pageUrl('privacy')).toBe(PAGE_URLS.privacy);
    for (const bad of ['', 'terms', 'https://example.com', '../privacy', 'toString', '__proto__', undefined, null, 5, {}]) {
      expect(pageUrl(bad)).toBeUndefined();
    }
  });

  it('http:// の住所・値の付いた住所は、返さない', () => {
    expect(pageUrl('privacy', { privacy: 'http://example.test/p' })).toBeUndefined();
    expect(pageUrl('privacy', { privacy: 'https://example.test/p?user=1' })).toBeUndefined();
    expect(pageUrl('privacy', { privacy: 'https://example.test/p#x' })).toBeUndefined();
  });
});

describe('UT-22: ・PT-17: InAppPageLink', () => {
  it('役割は link。名前は文。押せる範囲は 44 pt 以上', async () => {
    const { tree } = setup();
    await render(tree);
    const link = screen.getByTestId('link-privacy');
    expect(link.props.accessibilityRole).toBe('link');
    expect(link.props.accessibilityLabel).toBe('プライバシーポリシー');
    expect(link).toHaveStyle({ minHeight: MIN_TOUCH });
  });

  it('UT-22: つながっているとき、決めた住所を開く関数が 1 回呼ばれる。M23 は出ない。通信の有無は 1 回だけ確かめる', async () => {
    const { tree, opener, onlineCalls } = setup(true);
    await render(tree);
    await fireEvent.press(screen.getByTestId('link-privacy'));
    await tick(0);
    expect(opener.opened).toEqual([PAGE_URLS.privacy]);
    expect(onlineCalls()).toBe(1);
    expect(screen.queryByText(PAGE_UNAVAILABLE_TEXT)).toBeNull();
  });

  it('押したらすぐ押せなくなる。開いている間の 2 度目は何もしない。終わると、また押せる', async () => {
    const { tree, opener } = setup(true);
    await render(tree);
    const hold = opener.holdNext();
    await fireEvent.press(screen.getByTestId('link-privacy'));
    await tick(0);
    expect(screen.getByTestId('link-privacy').props.accessibilityState).toMatchObject({ disabled: true, busy: true });
    await fireEvent.press(screen.getByTestId('link-privacy'));
    expect(opener.opened).toHaveLength(1);
    await act(async () => hold.finish());
    expect(screen.getByTestId('link-privacy').props.accessibilityState).toMatchObject({ disabled: false });
    await fireEvent.press(screen.getByTestId('link-privacy'));
    await tick(0);
    expect(opener.opened).toHaveLength(2);
  });

  it('UT-19: http:// の住所では、開く関数が呼ばれず、M23 と警告が 1 つ（page_open_failed）', async () => {
    const { tree, opener, log } = setup(true, { privacy: 'http://example.test/p' });
    await render(tree);
    await fireEvent.press(screen.getByTestId('link-privacy'));
    await tick(0);
    expect(opener.opened).toEqual([]);
    expect(screen.getByText(PAGE_UNAVAILABLE_TEXT)).toBeTruthy();
    expect(log.reports).toEqual([{ event: 'page_open_failed', fields: { place: 'privacy', kind: 'bad_url' } }]);
  });

  it('PT-17: つながっていない（答えが false）とき、M23 を出し、開かない', async () => {
    const { tree, opener } = setup(false);
    await render(tree);
    await fireEvent.press(screen.getByTestId('link-privacy'));
    await tick(0);
    expect(opener.opened).toEqual([]);
    expect(screen.getByText(PAGE_UNAVAILABLE_TEXT)).toBeTruthy();
  });

  it('PT-17: NetInfo が答えないとき、3 秒で打ち切って「つながっていない」とみる。2 秒 999 では待ったまま', async () => {
    const { tree, opener } = setup('never');
    await render(tree);
    await fireEvent.press(screen.getByTestId('link-privacy'));
    await tick(ONLINE_CHECK_TIMEOUT_MS - 1);
    expect(screen.queryByText(PAGE_UNAVAILABLE_TEXT)).toBeNull();
    expect(screen.getByTestId('link-privacy').props.accessibilityState).toMatchObject({ disabled: true });
    await tick(1);
    expect(screen.getByText(PAGE_UNAVAILABLE_TEXT)).toBeTruthy();
    expect(opener.opened).toEqual([]);
    expect(screen.getByTestId('link-privacy').props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('PT-17: NetInfo が投げても、M23 を出して開かない（投げない）', async () => {
    const { tree, opener } = setup('throws');
    await render(tree);
    await fireEvent.press(screen.getByTestId('link-privacy'));
    await tick(0);
    expect(opener.opened).toEqual([]);
    expect(screen.getByText(PAGE_UNAVAILABLE_TEXT)).toBeTruthy();
  });

  it('開く関数が投げたら、M23 と警告 1 つ。次に押すとまた開ける', async () => {
    const { tree, opener, log } = setup(true);
    await render(tree);
    opener.failNext();
    await fireEvent.press(screen.getByTestId('link-privacy'));
    await tick(0);
    expect(screen.getByText(PAGE_UNAVAILABLE_TEXT)).toBeTruthy();
    expect(log.reports).toEqual([{ event: 'page_open_failed', fields: { place: 'privacy', kind: 'open' } }]);
    await fireEvent.press(screen.getByTestId('link-privacy'));
    await tick(0);
    expect(opener.opened).toHaveLength(2);
    expect(screen.queryByText(PAGE_UNAVAILABLE_TEXT)).toBeNull(); // 開けたら、M23 を消す
  });

  it('答えが来たあとは、3 秒の時計が残らない', async () => {
    const { tree } = setup(true);
    await render(tree);
    const baseline = jest.getTimerCount();
    await fireEvent.press(screen.getByTestId('link-privacy'));
    await tick(0);
    await tick(ONLINE_CHECK_TIMEOUT_MS * 2);
    expect(jest.getTimerCount()).toBeLessThanOrEqual(baseline);
  });
});
