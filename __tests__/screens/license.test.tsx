/**
 * ライセンスの画面（`src/screens/LicenseScreen.tsx`。1.0.0 の U1。FR3.1〜FR3.3・BR2.2・BR2.4・NFR3.1・NFR7.1・NFR7.2・NFR9.1）。
 * 状態を持たない画面なので、provider なしで描く。一覧は、アプリに置いた本物の 2 つの JSON（行の数の確かめ）と、小さな見本（並び・読み上げの確かめ）の両方で見る。
 * 設定の「ライセンス」の行は `settings.test.tsx`。`FlatList` は、初めの数行だけ描くので、全行の数は `data` の長さで数える。
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { AccessibilityInfo } from 'react-native';

import nativeFile from '../../src/data/licenses.native.json';
import npmFile from '../../src/data/licenses.npm.json';
import { buildLicenseItems, LicenseScreen, type LicenseFile } from '../../src/screens/LicenseScreen';
import { LICENSE_TEXT, licenseRowLabel } from '../../src/shell/licenseTexts';
import { mockRouter, resetRouter } from '../helpers/routerMock';

jest.mock('expo-router', () => require('../helpers/routerMock'));

beforeEach(() => resetRouter());

const file = (list: 'npm' | 'native', rows: Array<[string, string, string | null]>): LicenseFile => ({
  list,
  source: list === 'npm' ? 'package-lock.json' : 'ios/Podfile.lock',
  sourceSha256: '0'.repeat(64),
  count: rows.length,
  entries: rows.map(([name, version, license]) => ({ name, version, license, list })),
});

const SAMPLE = {
  npm: file('npm', [
    ['alpha', '1.0.0', 'MIT'],
    ['beta', '2.1.0', 'Apache-2.0'],
    ['shared', '3.0.0', 'ISC'],
  ]),
  native: file('native', [
    ['Gamma', '0.5.0', 'MIT'],
    ['shared', '3.0.0', 'ISC'],
    ['Mystery', '0.1.0', null],
  ]),
};

async function mountSample() {
  const view = await render(<LicenseScreen focusHandleOf={() => 3} lists={SAMPLE} />);
  await act(async () => undefined);
  return view;
}

describe('1.0.0 U1 ライセンスの画面：表示と読み上げ（BR2.2・BR2.4）', () => {
  it('見出し「ライセンス」（header の役）・自作の 1 行・「ライブラリ」と「ネイティブの部品（iOS）」の見出し（header の役）が、この順で出る', async () => {
    await mountSample();
    expect(screen.getByRole('header', { name: LICENSE_TEXT.heading })).toBeTruthy();
    expect(screen.getByTestId('license-own-work')).toHaveTextContent('音・アイコン・絵・動きは自作です。');
    expect(screen.getByRole('header', { name: LICENSE_TEXT.npmHeading })).toBeTruthy();
    expect(screen.getByRole('header', { name: LICENSE_TEXT.nativeHeading })).toBeTruthy();
    const order = screen.getAllByTestId(/^license-(heading|own-work)/).map((node) => node.props.testID as string);
    expect(order).toEqual(['license-heading', 'license-own-work', 'license-heading-npm', 'license-heading-native']);
  });

  it('戻る：button の役・名前は「設定」。押すと 1 回だけ前の画面へ戻る。開いたとき、戻るの部品へフォーカスが移る（既存の画面と同じ）', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus').mockImplementation(() => undefined);
    await mountSample();
    const back = screen.getByRole('button', { name: LICENSE_TEXT.back });
    expect(back).toBeTruthy();
    expect(focus).toHaveBeenCalledWith(3);
    await fireEvent.press(back);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.push).not.toHaveBeenCalled();
    focus.mockRestore();
  });

  it('1 行が 1 つの読み上げのまとまり：名前 → 版 → ライセンス名の順。ライセンス名が null の行は、「不明」と言わず、名前と版だけ', async () => {
    await mountSample();
    const alpha = screen.getByTestId('license-row-npm-alpha-1.0.0');
    expect(alpha.props.accessible).toBe(true);
    expect(alpha.props.accessibilityLabel).toBe('alpha、版 1.0.0、MIT');
    expect(alpha.props.accessibilityLabel).toBe(licenseRowLabel('alpha', '1.0.0', 'MIT'));
    expect(screen.getByTestId('license-row-native-Mystery-0.1.0').props.accessibilityLabel).toBe('Mystery、版 0.1.0');
    expect(screen.queryByText(/不明/)).toBeNull();
  });

  it('同じ名前・版が、npm とネイティブの両方にあっても、まとめない（それぞれの一覧に 1 行ずつ）。見出しの順に並ぶ', async () => {
    await mountSample();
    expect(screen.getByTestId('license-row-npm-shared-3.0.0')).toBeTruthy();
    expect(screen.getByTestId('license-row-native-shared-3.0.0')).toBeTruthy();
    const keys = buildLicenseItems(SAMPLE.npm, SAMPLE.native).map((i) => i.key);
    expect(keys).toEqual([
      'heading:npm',
      'npm:alpha@1.0.0',
      'npm:beta@2.1.0',
      'npm:shared@3.0.0',
      'heading:native',
      'native:Gamma@0.5.0',
      'native:shared@3.0.0',
      'native:Mystery@0.1.0',
    ]);
  });

  it('長い名前・ライセンス名は、折り返して読める（行数で切らない）。縦スクロールのバーは出さない', async () => {
    const long = 'a-very-long-package-name-that-goes-on-and-on-without-breaking-in-any-way';
    const view = await render(<LicenseScreen focusHandleOf={() => 3} lists={{ npm: file('npm', [[long, '1.0.0', '(MIT OR Apache-2.0 OR BSD-3-Clause OR ISC)']]), native: file('native', []) }} />);
    expect(screen.getByText(long).props.numberOfLines).toBeUndefined();
    expect(screen.getByText(/MIT OR Apache-2\.0/).props.numberOfLines).toBeUndefined();
    expect(screen.getByTestId('license-list').props.showsVerticalScrollIndicator).toBe(false);
    view.unmount();
  });

  it('行が 0 件の一覧は、見出しも出さない（空の見出しだけが読み上げに残らない）', async () => {
    await render(<LicenseScreen focusHandleOf={() => 3} lists={{ npm: file('npm', [['only', '1.0.0', 'MIT']]), native: file('native', []) }} />);
    expect(screen.queryByTestId('license-heading-native')).toBeNull();
    expect(screen.getByTestId('license-heading-npm')).toBeTruthy();
  });
});

describe('1.0.0 U1 ライセンスの画面：アプリに置いた一覧（BR2.2・NFR3.1）', () => {
  it('一覧の行の数が、2 つの JSON の行の数の合計と合う（見出し 2 つを除く）。先頭の行が出る', async () => {
    await render(<LicenseScreen focusHandleOf={() => 3} />);
    const data = screen.getByTestId('license-list').props.data as Array<{ kind: string }>;
    const rows = data.filter((item) => item.kind === 'row').length;
    expect(rows).toBe((npmFile as { entries: unknown[] }).entries.length + (nativeFile as { entries: unknown[] }).entries.length);
    expect(rows).toBeGreaterThan(0);
    expect(data.filter((item) => item.kind === 'heading')).toHaveLength(2);
    const first = (npmFile as unknown as LicenseFile).entries[0];
    expect(screen.getByTestId(`license-row-npm-${first.name}-${first.version}`)).toBeTruthy();
  });

  it('外へ通信しない（fetch を呼ばない）。描いて、戻るを押しても', async () => {
    const original = (globalThis as { fetch?: unknown }).fetch;
    const spy = jest.fn();
    (globalThis as { fetch?: unknown }).fetch = spy;
    try {
      await render(<LicenseScreen focusHandleOf={() => 3} />);
      await fireEvent.press(screen.getByTestId('license-back'));
      expect(spy).not.toHaveBeenCalled();
    } finally {
      (globalThis as { fetch?: unknown }).fetch = original;
    }
  });
});
