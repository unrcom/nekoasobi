/**
 * S9b ログアウトの確認の画面（`src/screens/LogoutConfirmScreen.tsx`。U5・0.4.0。BR1.5・BR4.2・BR4.3・BR4.5・NFR6.14・NFR7.1・NFR7.2）。
 * 偽物の U6・U3・通信・ページだけで、本物の provider・controller を動かす（`settings.test.tsx` と同じ作り）。
 * ログアウトが済んだあとの道の移り（S9b が外れて S0 になる）は、`rootNavigator.test.tsx`。本物の `AccountService` での動きは `logout.test.ts`。
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { AccessibilityInfo, BackHandler, StyleSheet } from 'react-native';

import type { AccountOperation, AccountOperationKind } from '../../src/account/types';
import { LogoutConfirmScreen } from '../../src/screens/LogoutConfirmScreen';
import { MESSAGES } from '../../src/shell/operationMessages';
import { LOGOUT_TEXT } from '../../src/shell/settingsTexts';
import { AppStateProvider } from '../../src/state/AppStateProvider';
import { mockNavigation, mockRouter, resetRouter } from '../helpers/routerMock';
import { createRig, flush, type TestRig } from '../helpers/u7/services';

jest.mock('expo-router', () => require('../helpers/routerMock'));

beforeEach(() => resetRouter());

const failed = (kind: AccountOperationKind, errorKind: string): AccountOperation =>
  ({ kind, status: 'failed', error: { kind: errorKind } }) as unknown as AccountOperation;
const succeeded = (kind: AccountOperationKind): AccountOperation => ({ kind, status: 'succeeded', notice: 'none' }) as unknown as AccountOperation;

function tree(rig: TestRig, host?: (children: React.ReactNode) => React.ReactNode) {
  const screenElement = <LogoutConfirmScreen focusHandleOf={() => 3} />;
  return (
    <AppStateProvider
      services={rig.services}
      speak={(t) => void rig.spoken.push(t)}
      appState={{ currentState: 'active', addEventListener: (_t, l) => rig.appState.addEventListener('change', l as never) }}
    >
      {host ? host(screenElement) : screenElement}
    </AppStateProvider>
  );
}

async function mount(rig: TestRig) {
  const rendered = await render(tree(rig));
  await act(async () => undefined);
  await act(async () => rig.account.setView({ readStatus: 'ok', phase: 'linked', linkedProvider: 'google', linkedEmail: 'a@example.com' }));
  await flush();
  return rendered;
}

const disabled = (id: string) => Boolean(screen.getByTestId(id).props.accessibilityState?.disabled);

describe('U5 S9b：表示・フォーカス・開いただけでは始めない（BR1.5・BR4.2・NFR7.1）', () => {
  it('見出し「ログアウトしますか？」（見出しの役）・本文・「ログアウト」「やめる」の 2 つのボタン。開いたとき、見出しへフォーカスが移る', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus').mockImplementation(() => undefined);
    await mount(createRig());
    expect(screen.getByRole('header', { name: LOGOUT_TEXT.title })).toBeTruthy();
    expect(screen.getByTestId('logout-body')).toHaveTextContent(LOGOUT_TEXT.body);
    expect(screen.getByRole('button', { name: LOGOUT_TEXT.confirm })).toBeTruthy();
    expect(screen.getByRole('button', { name: LOGOUT_TEXT.cancel })).toBeTruthy();
    expect(focus).toHaveBeenCalledWith(3);
    focus.mockRestore();
  });

  it('BR1.5: 開いただけでは、操作を始めない（logout を頼まない）。住所や道の値でも始めない', async () => {
    const rig = createRig();
    await mount(rig);
    await flush();
    expect(rig.account.counts.logout).toBeUndefined();
    expect(rig.controller.getSlice('account').operation.status).toBe('idle');
  });

  it('NFR7.2: 押せる範囲は 44 pt 以上。文字を切る指定（numberOfLines）がなく、本文は折り返す。中身はスクロールできる（縦のバーは出さない）', async () => {
    await mount(createRig());
    for (const id of ['logout-confirm', 'logout-cancel']) {
      const style = StyleSheet.flatten(screen.getByTestId(id).props.style) as { minHeight?: number };
      expect({ id, tall: (style.minHeight ?? 0) >= 44 }).toEqual({ id, tall: true });
    }
    expect(screen.getByTestId('logout-body').props.numberOfLines).toBeUndefined();
    expect(screen.getByTestId('logout-heading').props.numberOfLines).toBeUndefined();
    const scroll = screen.getByTestId('logout-scroll');
    expect(scroll.props.showsVerticalScrollIndicator).toBe(false);
    expect(scroll.props.scrollEnabled).not.toBe(false);
  });
});

describe('U5 S9b：「やめる」・「ログアウト」（BR1.5・BR4.2・NFR6.14）', () => {
  it('「やめる」：S9 に戻る（router.back を 1 回）。何も変えない（logout を頼まない）', async () => {
    const rig = createRig();
    await mount(rig);
    await fireEvent.press(screen.getByTestId('logout-cancel'));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(rig.account.counts.logout).toBeUndefined();
    expect(rig.controller.getSlice('account').operation.status).toBe('idle');
    expect(rig.settings.counts.save).toBe(0);
  });

  it('「ログアウト」：logout を 1 回だけ頼む（続けて押しても 1 回。描き直しても増えない）。router.back は呼ばない（道の移りは、状態から決まる）', async () => {
    const rig = createRig();
    const hold = rig.account.holdNextOperation('logout');
    const rendered = await mount(rig);
    await fireEvent.press(screen.getByTestId('logout-confirm'));
    await fireEvent.press(screen.getByTestId('logout-confirm'));
    await flush();
    await rendered.rerender(tree(rig));
    await flush();
    expect(rig.account.counts.logout).toBe(1);
    expect(mockRouter.back).not.toHaveBeenCalled();
    await act(async () => hold.finish(succeeded('logout')));
    await flush();
    expect(rig.account.counts.logout).toBe(1);
  });
});

describe('U5 S9b：走っている間（BR4.5）', () => {
  it('すぐ 2 つのボタンが押せなくなり、「ログアウトしています」（M70）。1 回読み上げる。「やめる」を押しても戻らない。Android の戻る・スワイプを止める。終わると戻す', async () => {
    const rig = createRig();
    const hold = rig.account.holdNextOperation('logout');
    await mount(rig);
    const back = jest.spyOn(BackHandler, 'addEventListener');
    await fireEvent.press(screen.getByTestId('logout-confirm'));
    await flush();
    expect(screen.getByTestId('logout-status')).toHaveTextContent(LOGOUT_TEXT.M70);
    expect(rig.spoken.filter((t) => t === LOGOUT_TEXT.M70)).toHaveLength(1);
    expect(disabled('logout-confirm')).toBe(true);
    expect(disabled('logout-cancel')).toBe(true);
    expect(back).toHaveBeenCalledWith('hardwareBackPress', expect.any(Function));
    expect(mockNavigation.setOptions).toHaveBeenCalledWith({ gestureEnabled: false });
    await fireEvent.press(screen.getByTestId('logout-cancel'));
    expect(mockRouter.back).not.toHaveBeenCalled();
    await act(async () => hold.finish(failed('logout', 'server_error')));
    await flush();
    expect(mockNavigation.setOptions).toHaveBeenLastCalledWith({ gestureEnabled: true });
    expect(screen.queryByTestId('logout-status')).toBeNull();
    back.mockRestore();
  });
});

describe('U5 S9b：結果（BR4.3）', () => {
  it.each(['server_error', 'network', 'invalid_request', 'incomplete'])(
    '失敗（%s）：M69 の赤い文（alert）を出して、この画面に残る。結果の文は 1 回読み上げる。ボタンはまた押せる。「やめる」で戻れる',
    async (errorKind) => {
      const rig = createRig();
      await mount(rig);
      rig.account.nextResult('logout', failed('logout', errorKind));
      await fireEvent.press(screen.getByTestId('logout-confirm'));
      await flush();
      const shown = screen.getByTestId('logout-result');
      expect(shown).toHaveTextContent(MESSAGES.M69, { exact: false });
      expect(shown.props.accessibilityRole).toBe('alert');
      expect(rig.spoken.filter((t) => t === MESSAGES.M69)).toHaveLength(1);
      expect(disabled('logout-confirm')).toBe(false);
      expect(disabled('logout-cancel')).toBe(false);
      await fireEvent.press(screen.getByTestId('logout-cancel'));
      expect(mockRouter.back).toHaveBeenCalledTimes(1);
    },
  );

  it('失敗のあとの 2 回目：結果の文が消えて（やり直し）、また logout を頼める（合計 2 回）。成功したら、文は出ない', async () => {
    const rig = createRig();
    await mount(rig);
    rig.account.nextResult('logout', failed('logout', 'server_error'));
    await fireEvent.press(screen.getByTestId('logout-confirm'));
    await flush();
    expect(screen.getByTestId('logout-result')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('logout-confirm')); // 2 回目は成功
    await flush();
    expect(rig.account.counts.logout).toBe(2);
    expect(screen.queryByTestId('logout-result')).toBeNull();
    expect(rig.spoken).toEqual([LOGOUT_TEXT.M70, MESSAGES.M69, LOGOUT_TEXT.M70]); // 1 回目の待ち → 失敗の文 → 2 回目の待ち（成功は読まない）
  });

  it('成功：文は出さない（道に任せる）。読み上げもない（待つ間の文だけ）', async () => {
    const rig = createRig();
    await mount(rig);
    await fireEvent.press(screen.getByTestId('logout-confirm'));
    await flush();
    expect(rig.account.counts.logout).toBe(1);
    expect(screen.queryByTestId('logout-result')).toBeNull();
    expect(rig.spoken).not.toContain(MESSAGES.M69);
  });

  it('account_gone：文を出さず、道に任せる（画面に残らない文もない）', async () => {
    const rig = createRig();
    await mount(rig);
    rig.account.nextResult('logout', failed('logout', 'account_gone'));
    await fireEvent.press(screen.getByTestId('logout-confirm'));
    await flush();
    expect(screen.queryByTestId('logout-result')).toBeNull();
    expect(rig.spoken.filter((t) => t !== LOGOUT_TEXT.M70)).toEqual([]); // 待つ間の文のほかは、何も読まない
  });

  it('この画面を開く前の操作の結果は、出さない（S9b を閉じて、また開いたとき）', async () => {
    const rig = createRig();
    let setShow: (show: boolean) => void = () => undefined;
    function Host({ children }: { children: React.ReactNode }) {
      const [show, set] = React.useState(true);
      setShow = set;
      return show ? <>{children}</> : null;
    }
    await render(tree(rig, (children) => <Host>{children}</Host>));
    await act(async () => undefined);
    await act(async () => rig.account.setView({ readStatus: 'ok', phase: 'linked', linkedProvider: 'google' }));
    await flush();
    rig.account.nextResult('logout', failed('logout', 'server_error'));
    await fireEvent.press(screen.getByTestId('logout-confirm'));
    await flush();
    expect(screen.getByTestId('logout-result')).toBeTruthy();
    await act(async () => setShow(false));
    await act(async () => setShow(true));
    await flush();
    expect(screen.queryByTestId('logout-result')).toBeNull();
  });
});

describe('U5 S9b：読めなかった間は頼まない（UT-07）', () => {
  it('状態が読めない間に押しても、U6 の logout を呼ばない（controller が警告を残して落とす）', async () => {
    const rig = createRig();
    await render(tree(rig));
    await act(async () => undefined);
    await act(async () => rig.account.setView({ readStatus: 'unreadable', phase: 'linked' }));
    await flush();
    await fireEvent.press(screen.getByTestId('logout-confirm'));
    await flush();
    expect(rig.account.counts.logout).toBeUndefined();
    expect(rig.log.count('request_dropped')).toBe(1);
  });
});
