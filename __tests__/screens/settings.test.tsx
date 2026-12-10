/**
 * S9 その他設定と S9a（`src/screens/SettingsScreen.tsx`。Step 22）：UT-11（設定の保存の S9 の側）・UT-12（消したあと）・UT-20（消せる道）・
 * UT-09（待つ間は戻れない。S9 の側）・UT-15（S9a の側）・PT-11（「＋」を続けて押す）・PT-12（S9 の側）・CT-14（M56）・S9a の結果の表（M24・M37〜M39・M8・M25）。
 * 偽物の U6・U3・通信・ページだけで、本物の provider・controller を動かす。
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { readFileSync } from 'fs';
import { join } from 'path';
import React from 'react';
import { AccessibilityInfo, BackHandler, StyleSheet } from 'react-native';

import type { AccountOperation, AccountOperationKind } from '../../src/account/types';
import { defaults } from '../../src/settings';
import { MESSAGES } from '../../src/shell/operationMessages';
import { SCREEN_TEXT } from '../../src/shell/screenTexts';
import { DELETE_DIALOG_TEXT, deleteDialogParagraphs, LOGOUT_TEXT, SETTINGS_TEXT } from '../../src/shell/settingsTexts';
import { LOGOUT_ROUTE, SettingsScreen } from '../../src/screens/SettingsScreen';
import { AppStateProvider, useAccount } from '../../src/state/AppStateProvider';
import { ACCOUNT_TEXT } from '../../src/ui/AccountSection';
import { CONFIRM_BUTTONS } from '../../src/ui/ConfirmDialog';
import { PAGE_UNAVAILABLE_TEXT } from '../../src/ui/InAppPageLink';
import { PAGE_URLS } from '../../src/ui/pageUrls';
import { emitFocus, mockNavigation, mockRouter, resetRouter } from '../helpers/routerMock';
import { TEST_CATALOG } from '../helpers/settingsHarness';
import { createRig, flush, type TestRig } from '../helpers/u7/services';

jest.mock('expo-router', () => require('../helpers/routerMock'));

// Apple の公式のボタン（ネイティブの部品）の偽物。押すと onPress を呼ぶ
jest.mock('expo-apple-authentication', () => {
  const ReactActual = require('react');
  const { Pressable } = require('react-native');
  return {
    AppleAuthenticationButtonType: { SIGN_IN: 0, CONTINUE: 1, SIGN_UP: 2 },
    AppleAuthenticationButtonStyle: { WHITE: 0, WHITE_OUTLINE: 1, BLACK: 2 },
    AppleAuthenticationButton: (props: { buttonType: number; onPress: () => void }) =>
      ReactActual.createElement(Pressable, { testID: `apple-native-${props.buttonType}`, onPress: props.onPress }),
  };
});

beforeEach(() => resetRouter());

const failed = (kind: AccountOperationKind, errorKind: string): AccountOperation =>
  ({ kind, status: 'failed', error: { kind: errorKind } }) as unknown as AccountOperation;
const succeeded = (kind: AccountOperationKind, notice: string = 'none'): AccountOperation =>
  ({ kind, status: 'succeeded', notice }) as unknown as AccountOperation;

type MountOptions = {
  view?: Parameters<TestRig['account']['setView']>[0];
  providers?: ('apple' | 'google')[];
  repaired?: boolean;
  pending?: { count: number; hasFailed?: boolean };
};

async function mount(rig: TestRig, options: MountOptions = {}) {
  rig.account.setProviders(options.providers ?? ['google']);
  if (options.repaired) rig.settings.setRead({ status: 'repaired', notice: true });
  if (options.pending) rig.records.setStatus({ count: options.pending.count, hasFailed: options.pending.hasFailed ?? false, blocked: false });
  const rendered = await render(
    <AppStateProvider
      services={rig.services}
      speak={(t) => void rig.spoken.push(t)}
      appState={{ currentState: 'active', addEventListener: (_t, l) => rig.appState.addEventListener('change', l as never) }}
    >
      <SettingsScreen focusHandleOf={() => 3} />
    </AppStateProvider>,
  );
  await act(async () => undefined);
  await act(async () => rig.account.setView({ readStatus: 'ok', phase: 'anonymous', ...(options.view ?? {}) }));
  await flush();
  return rendered;
}

const disabled = (id: string) => Boolean(screen.getByTestId(id).props.accessibilityState?.disabled) || Boolean(screen.getByTestId(id).props['aria-disabled']);
const label = (id: string) => screen.getByTestId(id).props.accessibilityLabel as string;
const valueOf = (id: string) => screen.getByTestId(id).props.children as string;

describe('S9 の表示（FR7.1〜FR7.3・FR11.6・FR12.3）', () => {
  it('見出し「設定」・4 つの小見出し・遊びの 3 つ・音と背景・アカウント・リンク 2 つ・版。「< ホーム」へ初めのフォーカス', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus').mockImplementation(() => undefined);
    const rig = createRig();
    await mount(rig);
    expect(screen.getByRole('header', { name: '設定' })).toBeTruthy();
    for (const name of ['遊び', '音と背景', 'アカウント', 'このアプリについて']) expect(screen.getByRole('header', { name })).toBeTruthy();
    expect(focus).toHaveBeenCalledWith(3);
    expect(screen.getByTestId('settings-cap-value')).toHaveTextContent('5 分');
    expect(screen.getByTestId('settings-absent-30').props.accessibilityState.checked).toBe(true);
    expect(screen.getByTestId('settings-bored-10').props.accessibilityState.checked).toBe(true);
    expect(screen.getAllByText(SETTINGS_TEXT.M20)).toHaveLength(2);
    expect(screen.queryByText(SETTINGS_TEXT.M21)).toBeNull();
    expect(screen.getByTestId('settings-sound').props.accessibilityState.checked).toBe(true);
    expect(screen.getByTestId('settings-background-light').props.accessibilityState.checked).toBe(true); // 初めの値は「白」（0.3.1。B-37）
    expect(screen.getByRole('link', { name: SETTINGS_TEXT.privacy })).toBeTruthy();
    expect(screen.getByRole('link', { name: SETTINGS_TEXT.support })).toBeTruthy();
    expect(screen.getByTestId('settings-version')).toHaveTextContent('版 v0.3.0 (13)');
    // 途切れを見ていた時間の項目は置かない（FR7.3）
    expect(screen.queryByText(/途切れ/)).toBeNull();
    await fireEvent.press(screen.getByRole('button', { name: 'ホーム' }));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    focus.mockRestore();
  });

  it('M32：設定を読めなかった印があるときだけ、見出しのあとに帯。M56 は、断られたときだけ（CT-14）', async () => {
    await mount(createRig(), { repaired: true });
    expect(screen.getByTestId('settings-M32')).toHaveTextContent(SCREEN_TEXT.M32);
    expect(screen.queryByTestId('settings-M56')).toBeNull();
  });

  it('M32 の印がなければ、帯は出ない', async () => {
    await mount(createRig());
    expect(screen.queryByTestId('settings-M32')).toBeNull();
  });

  it('プライバシーポリシーとサポートは、決めた住所を開く。通信がなければ開かず M23', async () => {
    const rig = createRig();
    await mount(rig);
    await fireEvent.press(screen.getByTestId('settings-privacy'));
    await flush();
    expect(rig.page.opened).toEqual([PAGE_URLS.privacy]);
    rig.net.setOnline(false);
    await fireEvent.press(screen.getByTestId('settings-support'));
    await flush();
    expect(screen.getByText(PAGE_UNAVAILABLE_TEXT)).toBeTruthy();
    expect(rig.page.opened).toEqual([PAGE_URLS.privacy]);
  });
});

describe('V4U4-BR7.1: 設定の「カメラ」の行（U4）', () => {
  const on = () => Boolean(screen.getByTestId('settings-camera').props.accessibilityState.checked);

  it('V4U4-BR7.1: 「遊び」の中、「遊びの長さの上限」の次・2 つの選ぶ行の前に、「カメラ」の切り替えの行と説明がある。初めは OFF', async () => {
    await mount(createRig());
    expect(label('settings-camera')).toBe('カメラ');
    expect(screen.getByTestId('settings-camera').props.accessibilityRole).toBe('switch');
    expect(on()).toBe(false);
    expect(screen.getByTestId('settings-camera-note')).toHaveTextContent(SETTINGS_TEXT.cameraNote);
    const tree = JSON.stringify(screen.toJSON());
    const at = (id: string) => tree.indexOf(`"testID":"${id}"`);
    expect(at('settings-cap')).toBeGreaterThan(-1);
    expect(at('settings-cap')).toBeLessThan(at('settings-camera'));
    expect(at('settings-camera')).toBeLessThan(at('settings-absent-group'));
    expect(at('settings-camera')).toBeLessThan(at('settings-sound'));
  });

  it('V4U4-BR7.1: 切り替えると、画面がすぐ変わり、保存を 1 回頼む。もう 1 度で OFF に戻る。回数と印は変わらない', async () => {
    const rig = createRig();
    await mount(rig);
    const before = rig.settings.saved.length;
    await fireEvent.press(screen.getByTestId('settings-camera'));
    expect(on()).toBe(true);
    await flush();
    expect(rig.settings.saved).toHaveLength(before + 1);
    const saved = rig.settings.saved[rig.settings.saved.length - 1];
    expect(saved.playPreferences.cameraOn).toBe(true);
    expect(saved.cameraInvitation).toEqual(defaults(TEST_CATALOG).cameraInvitation);
    await fireEvent.press(screen.getByTestId('settings-camera'));
    expect(on()).toBe(false);
    await flush();
    expect(rig.settings.saved).toHaveLength(before + 2);
    expect(rig.settings.saved[rig.settings.saved.length - 1].playPreferences.cameraOn).toBe(false);
    expect(rig.settings.saved[rig.settings.saved.length - 1].cameraInvitation).toEqual(defaults(TEST_CATALOG).cameraInvitation);
  });

  it('V4U4-BR7.2: ON にしても、設定の画面では許可を頼まない・許可の状態も読み直さない（次の遊びが始まった時に頼む）', async () => {
    const rig = createRig();
    await mount(rig);
    const reads = rig.cameraPermission.calls;
    await fireEvent.press(screen.getByTestId('settings-camera'));
    await flush();
    expect(rig.cameraPermission.calls).toBe(reads);
    const source = readFileSync(join(__dirname, '../../src/screens/SettingsScreen.tsx'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
    for (const word of ['requestCameraPermission', 'readCameraPermission', 'cameraPermission', 'vision-camera']) expect(source).not.toContain(word);
  });

  it('V4U4-BR7.1: 保存が失敗したら、その行の下に M22（ほかの行と同じ道）。値は保存できた最後の値（OFF）に戻る', async () => {
    const rig = createRig();
    await mount(rig);
    rig.settings.failNextSave();
    await fireEvent.press(screen.getByTestId('settings-camera'));
    await flush();
    expect(screen.getByTestId('settings-M22-camera')).toBeTruthy();
    expect(on()).toBe(false);
    expect(rig.spoken).toContain(SCREEN_TEXT.M22);
    // 次に通ると、M22 は消える
    await fireEvent.press(screen.getByTestId('settings-camera'));
    await flush();
    expect(screen.queryByTestId('settings-M22-camera')).toBeNull();
    expect(on()).toBe(true);
  });

  it('V4U4-BR7.3: カメラが OFF のときも ON のときも、「ネコも人もいなくなってから…」「ネコが飽きてきたと決めるまで…」の 2 つの行は出て、押せる（出し分けない）', async () => {
    const rig = createRig();
    await mount(rig);
    const check = () => {
      expect(screen.getByTestId('settings-absent-group')).toBeTruthy();
      expect(screen.getByTestId('settings-bored-group')).toBeTruthy();
      expect(disabled('settings-absent-60')).toBe(false);
      expect(disabled('settings-bored-30')).toBe(false);
      expect(screen.getAllByText(SETTINGS_TEXT.M20)).toHaveLength(2);
    };
    check(); // OFF
    await fireEvent.press(screen.getByTestId('settings-camera'));
    await flush();
    expect(on()).toBe(true);
    check(); // ON
    await fireEvent.press(screen.getByTestId('settings-absent-60'));
    await flush();
    expect(rig.settings.saved[rig.settings.saved.length - 1].playPreferences.absentEndSeconds).toBe(60);
  });

  it('V4U4-BR11.1: 読み上げの名前は「カメラ」・役は切り替え・押せる範囲は 44 pt 以上。説明の文を切る指定がない', async () => {
    await mount(createRig());
    expect(screen.getByRole('switch', { name: 'カメラ' })).toBeTruthy();
    expect(screen.getByTestId('settings-camera')).toHaveStyle({ minHeight: 44 });
    expect(screen.getByTestId('settings-camera-note').props.numberOfLines).toBeUndefined();
  });
});

describe('UT-11: （S9 の側）設定の保存', () => {
  it('遊びの上限の「＋」「−」：画面の値がすぐ変わり、U3 の保存が 1 回ずつ。120 分で「＋」は上限なし、上限なしで M21・「−」は 120 分', async () => {
    const rig = createRig();
    await mount(rig);
    await fireEvent.press(screen.getByTestId('settings-cap-inc'));
    expect(screen.getByTestId('settings-cap-value')).toHaveTextContent('6 分');
    await flush();
    expect(rig.settings.saved).toHaveLength(1);
    expect(rig.settings.saved[0].playPreferences.playCapMinutes).toBe(6);
    await fireEvent.press(screen.getByTestId('settings-cap-dec'));
    expect(screen.getByTestId('settings-cap-value')).toHaveTextContent('5 分');
  });

  it('選べる値：いなくなってから終わるまで・飽きるまで・音・背景を変えると、その値で保存を頼む', async () => {
    const rig = createRig();
    await mount(rig);
    await fireEvent.press(screen.getByTestId('settings-absent-120'));
    await fireEvent.press(screen.getByTestId('settings-bored-60'));
    await fireEvent.press(screen.getByTestId('settings-sound'));
    await fireEvent.press(screen.getByTestId('settings-background-dark')); // 初めの値が「白」になったので、変える先は「暗い」（0.3.1）
    await flush();
    const last = rig.settings.saved[rig.settings.saved.length - 1].playPreferences;
    expect(last).toMatchObject({ absentEndSeconds: 120, boredSeconds: 60, soundOn: false, background: 'dark' });
    expect(rig.settings.saved).toHaveLength(4);
    expect(screen.getByTestId('settings-absent-120').props.accessibilityState.checked).toBe(true);
  });

  it('保存できなかったら、頼んだ項目の下だけに M22。値は最後に保存できた値に戻る。次の頼みで消える', async () => {
    const rig = createRig();
    await mount(rig);
    rig.settings.failNextSave('save_failed');
    await fireEvent.press(screen.getByTestId('settings-bored-60'));
    await flush();
    expect(screen.getByTestId('settings-M22-bored')).toBeTruthy();
    expect(screen.queryByTestId('settings-M22-absent')).toBeNull();
    expect(screen.queryByTestId('settings-M56')).toBeNull();
    expect(screen.getByTestId('settings-bored-10').props.accessibilityState.checked).toBe(true);
    await fireEvent.press(screen.getByTestId('settings-absent-60'));
    await flush();
    expect(screen.queryByTestId('settings-M22-bored')).toBeNull();
  });

  it('S9 の保存が通ると、S9 の M32 だけ消える', async () => {
    const rig = createRig();
    await mount(rig, { repaired: true });
    expect(screen.getByTestId('settings-M32')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('settings-absent-60'));
    await flush();
    expect(screen.queryByTestId('settings-M32')).toBeNull();
  });
});

describe('PT-11: S9 の「＋」を続けて押す（NFR6.10）', () => {
  it('保存を止めておく：押した直後に画面の値が新しい。3 回で 3 つ進む。止めた保存を終えても画面は変わらない', async () => {
    const rig = createRig();
    await mount(rig);
    const hold = rig.settings.holdNextSave();
    await fireEvent.press(screen.getByTestId('settings-cap-inc'));
    expect(screen.getByTestId('settings-cap-value')).toHaveTextContent('6 分');
    await fireEvent.press(screen.getByTestId('settings-cap-inc'));
    await fireEvent.press(screen.getByTestId('settings-cap-inc'));
    expect(screen.getByTestId('settings-cap-value')).toHaveTextContent('8 分');
    await act(async () => hold.finish({ ok: true }));
    await flush();
    expect(screen.getByTestId('settings-cap-value')).toHaveTextContent('8 分');
  });
});

describe('S9 の上限：端と読み上げ（M40・M41・M21）', () => {
  it('上限が 1 分のとき「−」は押せず、押すと M40', async () => {
    const rig = createRig();
    await mount(rig);
    // 5 → 1 分まで 4 回
    for (let i = 0; i < 4; i += 1) await fireEvent.press(screen.getByTestId('settings-cap-dec'));
    expect(screen.getByTestId('settings-cap-value')).toHaveTextContent('1 分');
    expect(disabled('settings-cap-dec')).toBe(true);
    await fireEvent.press(screen.getByTestId('settings-cap-dec'));
    expect(rig.spoken).toContain(SETTINGS_TEXT.M40);
  });

  it('120 分で「＋」は上限なし（M21 が出る）。上限なしで「＋」は押せず、押すと M41。「−」は 120 分に戻り、M21 は消える', async () => {
    const rig = createRig();
    const base = defaults(TEST_CATALOG);
    rig.settings.setRead({ status: 'ok', notice: false, settings: { ...base, playPreferences: { ...base.playPreferences, playCapMinutes: 120 } } });
    await mount(rig);
    expect(screen.getByTestId('settings-cap-value')).toHaveTextContent('120 分');
    expect(screen.queryByText(SETTINGS_TEXT.M21)).toBeNull();
    await fireEvent.press(screen.getByTestId('settings-cap-inc'));
    expect(screen.getByTestId('settings-cap-value')).toHaveTextContent('上限なし');
    expect(screen.getByText(SETTINGS_TEXT.M21)).toBeTruthy();
    expect(disabled('settings-cap-inc')).toBe(true);
    await fireEvent.press(screen.getByTestId('settings-cap-inc'));
    expect(rig.spoken).toContain(SETTINGS_TEXT.M41);
    await fireEvent.press(screen.getByTestId('settings-cap-dec'));
    expect(screen.getByTestId('settings-cap-value')).toHaveTextContent('120 分');
    expect(screen.queryByText(SETTINGS_TEXT.M21)).toBeNull();
  });
});

describe('CT-14: （C-S5）M56', () => {
  it('印を保存できていない端末で断られたら、M56（M22 は出さない）。画面の値は戻さない。次の保存が通ると消える', async () => {
    const rig = createRig();
    await mount(rig);
    const hold = rig.settings.holdNextSave();
    await fireEvent.press(screen.getByTestId('settings-absent-60'));
    await act(async () => hold.finish({ ok: false, error: 'marks_unsaved' }));
    await flush();
    expect(screen.getByTestId('settings-M56')).toHaveTextContent(SCREEN_TEXT.M56);
    expect(screen.queryByTestId('settings-M22-absent')).toBeNull();
    expect(screen.getByTestId('settings-absent-60').props.accessibilityState.checked).toBe(true);
    await fireEvent.press(screen.getByTestId('settings-absent-120'));
    await flush();
    expect(screen.queryByTestId('settings-M56')).toBeNull();
  });
});

describe('アカウントのまとまり（FR8.9・FR9.1〜FR9.8）', () => {
  // 0.3.1（B-03・OQ9）：S9 のサインインのボタンは「記録を守る」の 1 つ。つなぐ道（`link`）は通らない。変えた理由：S9 の 2 つのボタンを 1 つにしたため
  it('pending：ボタンは全部押せず、M11。anonymous：「記録を守る」・消すが押せる', async () => {
    const rig = createRig();
    await mount(rig, { view: { phase: 'pending' } });
    expect(screen.getByText(ACCOUNT_TEXT.M11)).toBeTruthy();
    expect(disabled('settings-account-protect-google')).toBe(true);
    expect(screen.queryByTestId('settings-account-link-google')).toBeNull();
    expect(screen.queryByTestId('settings-account-restore-google')).toBeNull();
    expect(disabled('settings-account-delete')).toBe(true);
  });

  it('Android：Google だけ（Apple のボタンも文もない）。S9 に M30 は出ない（0.3.1。S0 にだけ残す）', async () => {
    const rig = createRig({ platform: 'android' });
    await mount(rig, { providers: ['google'] });
    expect(screen.queryByTestId('apple-native-0')).toBeNull();
    expect(screen.queryByTestId('apple-native-1')).toBeNull();
    expect(screen.queryByText(ACCOUNT_TEXT.M30)).toBeNull();
    expect(screen.getByText(ACCOUNT_TEXT.protectGoogleOnly)).toBeTruthy();
  });

  it('「記録を守る」：すぐ全部のボタンが押せなくなり、M3。「< ホーム」・戻るボタン・スワイプを止める。2 度目の押しは頼みにならない。つなぐ道（link）は通らない', async () => {
    const rig = createRig();
    const hold = rig.account.holdNextOperation('restore_merge');
    await mount(rig);
    const back = jest.spyOn(BackHandler, 'addEventListener');
    await fireEvent.press(screen.getByTestId('settings-account-protect-google'));
    await fireEvent.press(screen.getByTestId('settings-account-protect-google'));
    await flush();
    expect(rig.account.counts.restoreIntoLinked).toBe(1);
    expect(rig.account.counts.link).toBeUndefined();
    expect(screen.getByTestId('settings-account-status')).toHaveTextContent(ACCOUNT_TEXT.M3);
    expect(disabled('settings-account-protect-google')).toBe(true);
    expect(disabled('settings-account-delete')).toBe(true);
    expect(disabled('settings-back')).toBe(true);
    expect(back).toHaveBeenCalledWith('hardwareBackPress', expect.any(Function));
    expect(mockNavigation.setOptions).toHaveBeenCalledWith({ gestureEnabled: false });
    await act(async () => hold.finish(succeeded('restore_merge', 'restored')));
    await flush();
    expect(mockNavigation.setOptions).toHaveBeenLastCalledWith({ gestureEnabled: true });
    expect(disabled('settings-back')).toBe(false);
    back.mockRestore();
  });

  it('つないだあと：「つないでいます」の文へフォーカス。アドレス・Apple の転送用の文は、転送用のときだけ', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus').mockImplementation(() => undefined);
    const rig = createRig();
    const hold = rig.account.holdNextOperation('restore_merge');
    await mount(rig);
    await fireEvent.press(screen.getByTestId('settings-account-protect-google'));
    focus.mockClear();
    await act(async () => hold.finish(succeeded('restore_merge', 'restored')));
    await act(async () => rig.account.setView({ phase: 'linked', linkedProvider: 'google', linkedEmail: 'a@example.com' }));
    await flush();
    expect(screen.getByText(ACCOUNT_TEXT.linkedGoogle)).toBeTruthy();
    expect(screen.getByText('a@example.com')).toBeTruthy();
    expect(screen.queryByText(ACCOUNT_TEXT.appleRelay)).toBeNull();
    expect(focus).toHaveBeenCalledWith(3);
    await act(async () => rig.account.setView({ linkedProvider: 'apple', linkedEmail: 'abcd@privaterelay.appleid.com' }));
    expect(screen.getByText(ACCOUNT_TEXT.linkedApple)).toBeTruthy();
    expect(screen.getByText(ACCOUNT_TEXT.appleRelay)).toBeTruthy();
    focus.mockRestore();
  });

  // 変えた理由：S9 の「つなぐ」の失敗の表（M7）は、S9 が `link` を通らなくなったので、まとめる道（restore_merge）の失敗の表にした
  it.each([
    ['network', 'M8'],
    ['email_exists', 'M63'],
    ['incomplete', 'M9'],
    ['server_error', 'M9'],
  ] as const)('「記録を守る」の失敗 %s は %s（まとまりの下）。サインインをやめたら何も出さない', async (errorKind, id) => {
    const rig = createRig();
    await mount(rig);
    rig.account.nextResult('restore_merge', failed('restore_merge', errorKind));
    await fireEvent.press(screen.getByTestId('settings-account-protect-google'));
    await flush();
    expect(screen.getByTestId('settings-account-result')).toHaveTextContent(MESSAGES[id], { exact: false });
    rig.account.nextResult('restore_merge', failed('restore_merge', 'cancelled'));
    await fireEvent.press(screen.getByTestId('settings-account-protect-google'));
    await flush();
    expect(screen.queryByTestId('settings-account-result')).toBeNull();
  });

  it('「記録を守る」：M3。まとめられたら M29（つないだ図）。どこにもつながっていなければ M6', async () => {
    const rig = createRig();
    const hold = rig.account.holdNextOperation('restore_merge');
    await mount(rig);
    await fireEvent.press(screen.getByTestId('settings-account-protect-google'));
    await flush();
    expect(screen.getByTestId('settings-account-status')).toHaveTextContent(ACCOUNT_TEXT.M3);
    await act(async () => hold.finish(succeeded('restore_merge', 'linked_no_records')));
    await act(async () => rig.account.setView({ phase: 'linked', linkedProvider: 'google' }));
    await flush();
    expect(screen.getByTestId('settings-account-result')).toHaveTextContent(MESSAGES.M6, { exact: false });
  });

  it('この画面を開く前の操作の結果は、出さない（離れて、また開いたとき）', async () => {
    const rig = createRig();
    rig.account.setProviders(['google']);
    let setShow: (show: boolean) => void = () => undefined;
    function Host() {
      const [show, set] = React.useState(true);
      setShow = set;
      return show ? <SettingsScreen focusHandleOf={() => 3} /> : null;
    }
    await render(
      <AppStateProvider
        services={rig.services}
        speak={(t) => void rig.spoken.push(t)}
        appState={{ currentState: 'active', addEventListener: (_t, l) => rig.appState.addEventListener('change', l as never) }}
      >
        <Host />
      </AppStateProvider>,
    );
    await act(async () => undefined);
    await act(async () => rig.account.setView({ readStatus: 'ok', phase: 'anonymous' }));
    await flush();
    rig.account.nextResult('restore_merge', failed('restore_merge', 'network'));
    await fireEvent.press(screen.getByTestId('settings-account-protect-google'));
    await flush();
    expect(screen.getByTestId('settings-account-result')).toHaveTextContent(MESSAGES.M8, { exact: false });
    await act(async () => setShow(false));
    await act(async () => setShow(true));
    await flush();
    expect(screen.queryByTestId('settings-account-result')).toBeNull();
  });
});

describe('UT-09: （S9 の側）待つ間は戻れない・PT-12: （S9 の側）29 秒・後ろに回す', () => {
  it('PT-12: 29 秒たっても、待つ間の文のまま。network が返ると M8 が出て、ボタンはまた押せる', async () => {
    jest.useFakeTimers();
    try {
      const rig = createRig();
      const hold = rig.account.holdNextOperation('restore_merge');
      await mount(rig);
      await fireEvent.press(screen.getByTestId('settings-account-protect-google'));
      await act(async () => jest.advanceTimersByTime(29_000));
      expect(screen.getByTestId('settings-account-status')).toHaveTextContent(ACCOUNT_TEXT.M3);
      expect(disabled('settings-account-delete')).toBe(true);
      await act(async () => hold.finish(failed('restore_merge', 'network')));
      await flush();
      expect(screen.getByTestId('settings-account-result')).toHaveTextContent(MESSAGES.M8, { exact: false });
      expect(disabled('settings-account-protect-google')).toBe(false);
      expect(disabled('settings-back')).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  it('PT-12: 後ろに回している間に結果が返っても、読み上げは 0 回。前面に戻ると 1 回。さらに 2 回切りかえても 1 回のまま', async () => {
    const rig = createRig();
    const hold = rig.account.holdNextOperation('restore_merge');
    await mount(rig);
    await fireEvent.press(screen.getByTestId('settings-account-protect-google'));
    const before = rig.spoken.length;
    await act(async () => rig.appState.emit('background'));
    await act(async () => hold.finish(failed('restore_merge', 'network')));
    await flush();
    expect(rig.spoken.slice(before)).toEqual([]);
    expect(screen.getByTestId('settings-account-result')).toHaveTextContent(MESSAGES.M8, { exact: false });
    await act(async () => rig.appState.emit('active'));
    expect(rig.spoken.filter((t) => t === MESSAGES.M8)).toHaveLength(1);
    await act(async () => rig.appState.emit('background'));
    await act(async () => rig.appState.emit('active'));
    expect(rig.spoken.filter((t) => t === MESSAGES.M8)).toHaveLength(1);
  });
});

describe('UT-20: 消せる道', () => {
  it.each(['anonymous', 'linked'] as const)('%s：「記録とアカウントを消す」→「消す」の 2 回の押しで、deleteAccount が 1 回（Apple に入り直さない）', async (phase) => {
    const rig = createRig();
    await mount(rig, { view: { phase, linkedProvider: 'google' } });
    expect(screen.queryByTestId('s9a-box')).toBeNull();
    await fireEvent.press(screen.getByTestId('settings-account-delete'));
    expect(screen.getByTestId('s9a-box')).toBeTruthy();
    expect(rig.account.counts.deleteAccount).toBeUndefined();
    await fireEvent.press(screen.getByTestId('s9a-confirm'));
    await flush();
    expect(rig.account.counts.deleteAccount).toBe(1);
    expect(rig.account.lastDeleteReauth).toBe(false);
  });

  it('pending では、押せない（S9a は開かない）', async () => {
    const rig = createRig();
    await mount(rig, { view: { phase: 'pending' } });
    await fireEvent.press(screen.getByTestId('settings-account-delete'));
    expect(screen.queryByTestId('s9a-box')).toBeNull();
    expect(rig.account.counts.deleteAccount).toBeUndefined();
  });
});

describe('S9a: 記録とアカウントを消す（WF7）と UT-15: （S9a の側）', () => {
  it('文：基本の 2 文・まだ送っていない記録の件数（1 件以上のときだけ）・つないでいるときだけ「ほかの端末からも」。「やめる」で閉じる', async () => {
    const rig = createRig();
    await mount(rig, { view: { phase: 'linked', linkedProvider: 'google' }, pending: { count: 2 } });
    await fireEvent.press(screen.getByTestId('settings-account-delete'));
    expect(screen.getByText(DELETE_DIALOG_TEXT.title)).toBeTruthy();
    expect(screen.getByText(DELETE_DIALOG_TEXT.base)).toBeTruthy();
    expect(screen.getByText(DELETE_DIALOG_TEXT.M61)).toBeTruthy();
    expect(screen.getByText('まだ送っていない記録 2 件も消えます。')).toBeTruthy();
    expect(screen.getByText(DELETE_DIALOG_TEXT.linked)).toBeTruthy();
    expect(screen.getByText(DELETE_DIALOG_TEXT.reset)).toBeTruthy();
    expect(screen.getByText(DELETE_DIALOG_TEXT.irreversible)).toBeTruthy();
    expect(screen.getByTestId('s9a-cancel')).toHaveTextContent(CONFIRM_BUTTONS.delete.cancel);
    expect(screen.getByTestId('s9a-confirm')).toHaveTextContent(CONFIRM_BUTTONS.delete.confirm);
  });

  it('記録が 0 件でつないでいないときは、件数の文も「ほかの端末」の文も出ない', async () => {
    const rig = createRig();
    await mount(rig, { pending: { count: 0 } });
    await fireEvent.press(screen.getByTestId('settings-account-delete'));
    expect(screen.queryByText(/まだ送っていない記録/)).toBeNull();
    expect(screen.queryByText(DELETE_DIALOG_TEXT.linked)).toBeNull();
  });

  it('「やめる」：閉じて、フォーカスを「記録とアカウントを消す」に戻す。頼みは出さない', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus').mockImplementation(() => undefined);
    const rig = createRig();
    await mount(rig);
    await fireEvent.press(screen.getByTestId('settings-account-delete'));
    focus.mockClear();
    await fireEvent.press(screen.getByTestId('s9a-cancel'));
    expect(screen.queryByTestId('s9a-box')).toBeNull();
    expect(focus).toHaveBeenCalledWith(3);
    expect(rig.account.counts.deleteAccount).toBeUndefined();
    focus.mockRestore();
  });

  it('消している間：「消す」は「消しています…」で、2 つとも押せない。「< ホーム」も押せない。続けて押しても頼みは 1 回', async () => {
    const rig = createRig();
    const hold = rig.account.holdNextOperation('delete');
    await mount(rig);
    await fireEvent.press(screen.getByTestId('settings-account-delete'));
    await fireEvent.press(screen.getByTestId('s9a-confirm'));
    await fireEvent.press(screen.getByTestId('s9a-confirm'));
    await flush();
    expect(rig.account.counts.deleteAccount).toBe(1);
    expect(screen.getByTestId('s9a-confirm')).toHaveTextContent(DELETE_DIALOG_TEXT.M24);
    expect(disabled('s9a-cancel')).toBe(true);
    expect(disabled('s9a-confirm')).toBe(true);
    expect(disabled('settings-back')).toBe(true);
    await act(async () => hold.finish(failed('delete', 'network')));
    await flush();
    expect(disabled('s9a-cancel')).toBe(false);
  });

  it.each([
    ['network', 'M8', 'retry'],
    ['server_error', 'M25', 'retry'],
    ['apple_revoke_failed', 'M25', 'retry'],
    ['incomplete', 'M38', 'retry'],
    ['apple_reauth_required', 'M37', 'reauth'],
  ] as const)('消せなかった（%s）：理由 %s。ボタンは「やめる」と %s の組', async (errorKind, id, pair) => {
    const rig = createRig();
    await mount(rig);
    rig.account.nextResult('delete', failed('delete', errorKind));
    await fireEvent.press(screen.getByTestId('settings-account-delete'));
    await fireEvent.press(screen.getByTestId('s9a-confirm'));
    await flush();
    expect(screen.getByTestId('s9a-reason')).toHaveTextContent(MESSAGES[id], { exact: false });
    expect(screen.getByTestId('s9a-confirm')).toHaveTextContent(CONFIRM_BUTTONS[pair].confirm);
    expect(screen.getByTestId('s9a-cancel')).toHaveTextContent('やめる');
  });

  it('M37 のあと「Apple でサインイン」：Apple にサインインし直して頼む（deleteAccount(true)）。違うアカウントなら M39 のまま同じボタン。やめたら M37 のまま', async () => {
    const rig = createRig();
    await mount(rig);
    rig.account.nextResult('delete', failed('delete', 'apple_reauth_required'));
    await fireEvent.press(screen.getByTestId('settings-account-delete'));
    await fireEvent.press(screen.getByTestId('s9a-confirm'));
    await flush();
    expect(screen.getByTestId('s9a-confirm')).toHaveTextContent('Apple でサインイン');

    rig.account.nextResult('delete', failed('delete', 'not_authenticated'));
    await fireEvent.press(screen.getByTestId('s9a-confirm'));
    await flush();
    expect(rig.account.lastDeleteReauth).toBe(true);
    expect(screen.getByTestId('s9a-reason')).toHaveTextContent(MESSAGES.M39, { exact: false });
    expect(screen.getByTestId('s9a-confirm')).toHaveTextContent('Apple でサインイン');

    rig.account.nextResult('delete', failed('delete', 'cancelled'));
    await fireEvent.press(screen.getByTestId('s9a-confirm'));
    await flush();
    expect(screen.getByTestId('s9a-reason')).toHaveTextContent(MESSAGES.M39, { exact: false });
    expect(screen.getByTestId('s9a-confirm')).toHaveTextContent('Apple でサインイン');
  });

  it('「もう一度」は、Apple の印を付けずに頼む（deleteAccount(false)）', async () => {
    const rig = createRig();
    await mount(rig);
    rig.account.nextResult('delete', failed('delete', 'incomplete'));
    await fireEvent.press(screen.getByTestId('settings-account-delete'));
    await fireEvent.press(screen.getByTestId('s9a-confirm'));
    await flush();
    await fireEvent.press(screen.getByTestId('s9a-confirm'));
    await flush();
    expect(rig.account.counts.deleteAccount).toBe(2);
    expect(rig.account.lastDeleteReauth).toBe(false);
  });

  it('UT-15: S9a の件数には、一覧（S6）に出ない記録も入る（件数 PendingStatus そのまま）', async () => {
    const rig = createRig();
    await mount(rig, { pending: { count: 3 } });
    await fireEvent.press(screen.getByTestId('settings-account-delete'));
    expect(screen.getByText('まだ送っていない記録 3 件も消えます。')).toBeTruthy();
  });
});

describe('UT-12: （S9 の側）消したあと', () => {
  it('「この端末で消した」が届くと、S9 の値は初めの値に戻る。消す前の値にはならない', async () => {
    const rig = createRig();
    await mount(rig);
    await fireEvent.press(screen.getByTestId('settings-absent-120'));
    await fireEvent.press(screen.getByTestId('settings-background-dark')); // 初めの値（白）と違う値にしてから消す（0.3.1）
    await flush();
    expect(screen.getByTestId('settings-absent-120').props.accessibilityState.checked).toBe(true);
    expect(screen.getByTestId('settings-background-dark').props.accessibilityState.checked).toBe(true);
    await act(async () => rig.account.deviceDeleted());
    await flush();
    expect(screen.getByTestId('settings-absent-30').props.accessibilityState.checked).toBe(true);
    expect(screen.getByTestId('settings-background-light').props.accessibilityState.checked).toBe(true);
  });
});

describe('U5（0.4.0）: S9 の「アカウントを切り替える」と「ログアウト」（BR1.1・BR1.5・BR2.1・BR4.1・BR4.3・BR4.5・NFR7.1・NFR7.2）', () => {
  const LINKED = { phase: 'linked', linkedProvider: 'google', linkedEmail: 'tanaka@example.com' } as const;
  const SWITCH_TEXT = LOGOUT_TEXT.switchButton;
  const LOGOUT_BUTTON = LOGOUT_TEXT.logoutButton;
  const treeText = () => JSON.stringify(screen.toJSON());

  it('U5-BR4.1: linked：「○○ のアカウントにつないでいます」・アドレス・「アカウントを切り替える」（見出しの下に Apple・Google）・「ログアウト」・「記録とアカウントを消す」の順', async () => {
    await mount(createRig(), { view: LINKED, providers: ['apple', 'google'] });
    expect(screen.getByText(ACCOUNT_TEXT.linkedGoogle)).toBeTruthy();
    expect(screen.getByText(SWITCH_TEXT)).toBeTruthy();
    expect(screen.getByTestId('apple-native-0')).toBeTruthy(); // 切り替えの Apple（公式のボタン。SIGN_IN）
    expect(screen.getByTestId('settings-account-switch-apple')).toBeTruthy();
    expect(screen.getByTestId('settings-account-switch-google')).toBeTruthy();
    expect(screen.getByRole('button', { name: LOGOUT_BUTTON })).toBeTruthy();
    expect(screen.getByTestId('settings-account-delete')).toBeTruthy();
    const tree = treeText();
    const at = (id: string) => tree.indexOf(`"testID":"${id}"`);
    for (const id of ['settings-account-switch', 'settings-account-switch-apple', 'settings-account-switch-google', 'settings-account-logout', 'settings-account-delete']) {
      expect({ id, found: at(id) > -1 }).toEqual({ id, found: true });
    }
    expect(at('settings-account-switch')).toBeLessThan(at('settings-account-switch-google'));
    expect(at('settings-account-switch-google')).toBeLessThan(at('settings-account-logout'));
    expect(at('settings-account-logout')).toBeLessThan(at('settings-account-delete'));
    expect(screen.queryByTestId('settings-account-protect-google')).toBeNull(); // 「記録を守る」ではない
  });

  it.each(['anonymous', 'pending'] as const)('U5-BR4.1: %s（匿名の人）には、切り替えもログアウトも出さない。読み上げの対象にも入らない（画面の木に、文字も名前もない）', async (phase) => {
    await mount(createRig(), { view: { phase } });
    for (const id of ['settings-account-switch', 'settings-account-switch-google', 'settings-account-switch-apple', 'settings-account-logout']) {
      expect(screen.queryByTestId(id)).toBeNull();
    }
    expect(screen.queryByText(SWITCH_TEXT)).toBeNull();
    expect(screen.queryByRole('button', { name: LOGOUT_BUTTON })).toBeNull();
    expect(treeText()).not.toContain(SWITCH_TEXT);
    expect(treeText()).not.toContain(`"accessibilityLabel":"${LOGOUT_BUTTON}"`);
  });

  it('U5-BR4.1: Android の linked：切り替えは Google だけ（Apple のボタンはない）。ログアウトはある', async () => {
    await mount(createRig({ platform: 'android' }), { view: LINKED, providers: ['google'] });
    expect(screen.getByTestId('settings-account-switch-google')).toBeTruthy();
    expect(screen.queryByTestId('settings-account-switch-apple')).toBeNull();
    expect(screen.queryByTestId('apple-native-0')).toBeNull();
    expect(screen.getByTestId('settings-account-logout')).toBeTruthy();
  });

  it('U5-BR2.1: 切り替えの Google を押すと、確認なしで switchAccount(google) を 1 回頼む。Apple を押すと apple を渡す', async () => {
    const rig = createRig();
    await mount(rig, { view: LINKED, providers: ['apple', 'google'] });
    await fireEvent.press(screen.getByTestId('settings-account-switch-google'));
    await flush();
    expect(rig.account.counts.switchAccount).toBe(1);
    expect(rig.account.lastSwitchProvider).toBe('google');
    expect(mockRouter.push).not.toHaveBeenCalled(); // 確認の画面は挟まない
    await fireEvent.press(screen.getByTestId('apple-native-0'));
    await flush();
    expect(rig.account.counts.switchAccount).toBe(2);
    expect(rig.account.lastSwitchProvider).toBe('apple');
  });

  it('U5-BR4.5: 切り替えの間：すぐ全部のボタンが押せなくなり、「サインインしています」。「< ホーム」・戻る・スワイプを止める。2 度目の押しは頼みにならない。終わると戻る', async () => {
    const rig = createRig();
    const hold = rig.account.holdNextOperation('switch');
    await mount(rig, { view: LINKED, providers: ['apple', 'google'] });
    const back = jest.spyOn(BackHandler, 'addEventListener');
    await fireEvent.press(screen.getByTestId('settings-account-switch-google'));
    await fireEvent.press(screen.getByTestId('settings-account-switch-google'));
    await flush();
    expect(rig.account.counts.switchAccount).toBe(1);
    expect(screen.getByTestId('settings-account-status')).toHaveTextContent(ACCOUNT_TEXT.switching);
    expect(disabled('settings-account-switch-google')).toBe(true);
    expect(disabled('settings-account-logout')).toBe(true);
    expect(disabled('settings-account-delete')).toBe(true);
    expect(disabled('settings-back')).toBe(true);
    expect(back).toHaveBeenCalledWith('hardwareBackPress', expect.any(Function));
    expect(mockNavigation.setOptions).toHaveBeenCalledWith({ gestureEnabled: false });
    await fireEvent.press(screen.getByTestId('settings-account-logout')); // 押せない
    expect(mockRouter.push).not.toHaveBeenCalled();
    await act(async () => hold.finish(succeeded('switch')));
    await flush();
    expect(mockNavigation.setOptions).toHaveBeenLastCalledWith({ gestureEnabled: true });
    expect(disabled('settings-back')).toBe(false);
    expect(disabled('settings-account-switch-google')).toBe(false);
    back.mockRestore();
  });

  it.each([
    ['成功', 'M65', 'info', succeeded('switch')],
    ['同じアカウント', 'M66', 'info', succeeded('switch', 'same_account')],
    ['つながっていない ID', 'M67', 'error', failed('switch', 'not_linked')],
    ['通信がない', 'M8', 'error', failed('switch', 'network')],
    ['数の上限', 'M42', 'error', failed('switch', 'rate_limited')],
    ['同じメールのアカウント', 'M63', 'error', failed('switch', 'email_exists')],
    ['そのほか', 'M68', 'error', failed('switch', 'server_error')],
  ] as const)('U5-BR4.3: 切り替えの結果（%s）：表の文 %s を、まとまりに出して、S9 に残る。1 回読み上げる', async (_name, id, tone, result) => {
    const rig = createRig();
    await mount(rig, { view: LINKED });
    rig.account.nextResult('switch', result);
    await fireEvent.press(screen.getByTestId('settings-account-switch-google'));
    await flush();
    const shown = screen.getByTestId('settings-account-result');
    expect(shown).toHaveTextContent(MESSAGES[id], { exact: false });
    expect(rig.spoken).toEqual([MESSAGES[id]]);
    expect(shown.props.accessibilityRole === 'alert').toBe(tone === 'error'); // まちがいは赤い文（alert）。ふつうの文は違う
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(screen.getByTestId('settings-account-delete')).toBeTruthy(); // 同じ画面のまま
  });

  it('U5-BR2.4: 切り替えのサインインをやめたら、文を出さない（出している文も変えない）。ボタンはまた押せる', async () => {
    const rig = createRig();
    await mount(rig, { view: LINKED });
    rig.account.nextResult('switch', failed('switch', 'cancelled'));
    await fireEvent.press(screen.getByTestId('settings-account-switch-google'));
    await flush();
    expect(screen.queryByTestId('settings-account-result')).toBeNull();
    expect(rig.spoken).toEqual([]);
    expect(disabled('settings-account-switch-google')).toBe(false);
  });

  it('U5-BR1.5: 「ログアウト」は、S9b を開くだけ（router.push(/logout)）。操作は始めない。続けて押しても、S9 に戻る（focus）まで 1 回だけ開く', async () => {
    const rig = createRig();
    await mount(rig, { view: LINKED });
    await fireEvent.press(screen.getByTestId('settings-account-logout'));
    await fireEvent.press(screen.getByTestId('settings-account-logout'));
    await flush();
    expect(mockRouter.push).toHaveBeenCalledTimes(1);
    expect(mockRouter.push).toHaveBeenCalledWith('/logout');
    expect(LOGOUT_ROUTE).toBe('/logout');
    expect(rig.account.counts.logout).toBeUndefined();
    expect(rig.account.counts.switchAccount).toBeUndefined();
    await act(async () => emitFocus()); // S9b を閉じて、S9 が前に出た
    await fireEvent.press(screen.getByTestId('settings-account-logout'));
    expect(mockRouter.push).toHaveBeenCalledTimes(2);
  });

  it('U5-BR4.5: ログアウトが走っている間（S9b から頼んだ操作）は、S9 のボタンも全部押せない。「< ホーム」も押せない', async () => {
    const rig = createRig();
    const hold = rig.account.holdNextOperation('logout');
    rig.account.setProviders(['google']);
    let logout: () => Promise<void> = async () => undefined;
    function Trigger() {
      logout = useAccount().logout; // S9b が呼ぶ関数と同じもの（画面の controller を通す）
      return null;
    }
    await render(
      <AppStateProvider
        services={rig.services}
        speak={(t) => void rig.spoken.push(t)}
        appState={{ currentState: 'active', addEventListener: (_t, l) => rig.appState.addEventListener('change', l as never) }}
      >
        <Trigger />
        <SettingsScreen focusHandleOf={() => 3} />
      </AppStateProvider>,
    );
    await act(async () => undefined);
    await act(async () => rig.account.setView({ readStatus: 'ok', ...LINKED }));
    await flush();
    await act(async () => void logout());
    await flush();
    expect(disabled('settings-account-switch-google')).toBe(true);
    expect(disabled('settings-account-logout')).toBe(true);
    expect(disabled('settings-account-delete')).toBe(true);
    expect(disabled('settings-back')).toBe(true);
    await act(async () => hold.finish(failed('logout', 'server_error')));
    await flush();
    expect(disabled('settings-account-logout')).toBe(false);
    expect(screen.queryByText(MESSAGES.M69)).toBeNull(); // ログアウトの結果は、S9b の側（S9 には出さない）
  });

  it('U5-NFR7.2: 押せる範囲は 44 pt 以上。ボタンの名前は文字のとおり。「ログアウト」は押せる役（button）', async () => {
    await mount(createRig(), { view: LINKED });
    for (const id of ['settings-account-logout', 'settings-account-switch-google']) {
      const style = StyleSheet.flatten(screen.getByTestId(id).props.style) as { minHeight?: number };
      expect({ id, tall: (style.minHeight ?? 0) >= 44 }).toEqual({ id, tall: true });
    }
    expect(screen.getByTestId('settings-account-logout').props.accessibilityRole).toBe('button');
    expect(label('settings-account-logout')).toBe(LOGOUT_BUTTON);
    expect(label('settings-account-switch-google')).toBe(ACCOUNT_TEXT.signIn.google);
  });
});

describe('M61: S9a の「アプリを消すだけでは、サーバーの記録とアカウントは消えません。」', () => {
  it('M61: 文は決めたとおり。数字を含まない', () => {
    expect(DELETE_DIALOG_TEXT.M61).toBe('アプリを消すだけでは、サーバーの記録とアカウントは消えません。');
    expect(DELETE_DIALOG_TEXT.M61).not.toMatch(/[0-9０-９]/);
  });

  it.each([
    [0, false],
    [0, true],
    [3, false],
    [3, true],
  ])('M61: 文の並びでは、記録 %i 件・つないでいる=%s のどれでも、基本の文のすぐあとに 1 回だけ出る。「元に戻せません。」が最後', (count, linked) => {
    const lines = deleteDialogParagraphs(count, linked);
    expect(lines[0]).toBe(DELETE_DIALOG_TEXT.base);
    expect(lines[1]).toBe(DELETE_DIALOG_TEXT.M61);
    expect(lines.filter((l) => l === DELETE_DIALOG_TEXT.M61)).toHaveLength(1);
    expect(lines[lines.length - 1]).toBe(DELETE_DIALOG_TEXT.irreversible);
  });

  it.each(['anonymous', 'linked'] as const)('M61: %s で S9a を開くと、画面に出る（記録の件数がなくても出る）', async (phase) => {
    const rig = createRig();
    await mount(rig, { view: { phase, linkedProvider: 'google' }, pending: { count: 0 } });
    await fireEvent.press(screen.getByTestId('settings-account-delete'));
    expect(screen.getByText(DELETE_DIALOG_TEXT.M61)).toBeTruthy();
  });
});
