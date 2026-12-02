/**
 * 読めなかった画面（`src/screens/UnreadableScreen.tsx`。Step 17）：UT-04・UT-05・UT-07（画面の側）・CT-02・CT-03・CT-04。
 * 文は、本人の決め（3.14）のとおり。偽物の U6・U3・保存だけで、本物の provider・controller を動かす。
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { AccessibilityInfo } from 'react-native';

import { LOSS_BUTTON_TEXT, LOSS_TEXT, SCREEN_TEXT } from '../../src/shell/screenTexts';
import { UnreadableScreen } from '../../src/screens/UnreadableScreen';
import { AppStateProvider } from '../../src/state/AppStateProvider';
import { createRig, flush, type TestRig } from '../helpers/u7/services';

async function mount(rig: TestRig, health: { kind: 'state' | 'session' | 'records' | 'upgrade'; nulls: number }[] = []) {
  rig.account.setStorageHealth({ kinds: health });
  const view = await render(
    <AppStateProvider
      services={rig.services}
      speak={(t) => void rig.spoken.push(t)}
      appState={{ currentState: 'active', addEventListener: (_t, l) => rig.appState.addEventListener('change', l as never) }}
    >
      <UnreadableScreen focusHandleOf={() => 7} />
    </AppStateProvider>,
  );
  await act(async () => undefined);
  await act(async () => rig.account.setView({ readStatus: 'unreadable', phase: 'not_started' }));
  return view;
}

describe('UT-04: 読めなかった画面（最初の知らせが unreadable・設定は読めている）', () => {
  it('見出し M44・開き直しの案内（M57・M59）・「もう一度」・種類ごとの行が出る。S0・S2 の文は出ない。見出しにフォーカスを移し、M44 は読み上げの関数で読まない', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus').mockImplementation(() => undefined);
    const rig = createRig();
    await mount(rig, [{ kind: 'state', nulls: 0 }, { kind: 'records', nulls: 0 }]);
    expect(screen.getByRole('header', { name: SCREEN_TEXT.M44 })).toBeTruthy();
    expect(screen.getByTestId('unreadable-M57')).toHaveTextContent(SCREEN_TEXT.M57);
    expect(screen.getByTestId('unreadable-M59')).toHaveTextContent(SCREEN_TEXT.M59);
    expect(screen.getByTestId('unreadable-retry')).toBeTruthy();
    expect(screen.queryByText('はじめる')).toBeNull();
    expect(screen.queryByText('ホーム')).toBeNull();
    expect(focus).toHaveBeenCalledWith(7);
    expect(focus).toHaveBeenCalledTimes(1);
    expect(rig.spoken).not.toContain(SCREEN_TEXT.M44);
    focus.mockRestore();
  });

  it('画面から S0・S2 へ進む道がない：ボタンは「もう一度」と、種類ごとの「手放して続ける」だけ（開始・つなぐ・消すはない）', async () => {
    const rig = createRig();
    await mount(rig, [{ kind: 'state', nulls: 0 }]);
    const buttons = screen.getAllByRole('button').map((b) => b.props.accessibilityLabel);
    expect(buttons.sort()).toEqual(['もう一度', LOSS_BUTTON_TEXT.M51].sort());
  });
});

describe('CT-04: 印の付いた種類がないのに読めないとき', () => {
  it('「もう一度」と、開き直しの案内（M57）だけ。手放して続ける行・M58・M59 は出ない', async () => {
    const rig = createRig();
    await mount(rig, []);
    expect(screen.getByTestId('unreadable-M57')).toBeTruthy();
    expect(screen.queryByTestId('unreadable-M58')).toBeNull();
    expect(screen.queryByTestId('unreadable-M59')).toBeNull();
    expect(screen.queryByText(LOSS_BUTTON_TEXT.M51)).toBeNull();
    expect(screen.getByTestId('unreadable-retry')).toBeTruthy();
  });
});

describe('M57・M58：null の数で分ける', () => {
  it('いずれかの種類の null の数が 1 以上なら、M58 だけ（M57・M59 は出ない）', async () => {
    const rig = createRig();
    await mount(rig, [{ kind: 'state', nulls: 1 }, { kind: 'session', nulls: 0 }]);
    expect(screen.getByTestId('unreadable-M58')).toHaveTextContent(SCREEN_TEXT.M58);
    expect(screen.queryByTestId('unreadable-M57')).toBeNull();
    expect(screen.queryByTestId('unreadable-M59')).toBeNull();
  });
});

describe('UT-05: 「もう一度」', () => {
  it('押した直後に、ボタンが押せず、文が M45。続けて押しても、読み直しは 1 回。時計で増えない', async () => {
    jest.useFakeTimers();
    const rig = createRig();
    await mount(rig, [{ kind: 'state', nulls: 0 }]);
    const hold = rig.account.holdNextReread();
    await fireEvent.press(screen.getByTestId('unreadable-retry'));
    const button = screen.getByTestId('unreadable-retry');
    expect(button.props.accessibilityLabel).toBe(SCREEN_TEXT.M45);
    expect(button.props.accessibilityState).toMatchObject({ disabled: true, busy: true });
    await fireEvent.press(button);
    expect(rig.account.counts.reread).toBe(1);
    await act(async () => void jest.advanceTimersByTime(10 * 60 * 1000));
    expect(rig.account.counts.reread).toBe(1);
    await act(async () => hold.finish());
    jest.useRealTimers();
  });

  it('まだ読めなかったとき、M46（読めませんでした＋開き直しの案内）が出て、1 回読み上げられる。ボタンはまた押せる。もう一度押すと、また 1 回読む', async () => {
    const rig = createRig();
    await mount(rig, [{ kind: 'state', nulls: 0 }]);
    await fireEvent.press(screen.getByTestId('unreadable-retry'));
    await act(async () => flush());
    expect(screen.getByTestId('unreadable-M46')).toBeTruthy();
    expect(screen.getByLabelText(`エラー：${SCREEN_TEXT.M46}`)).toBeTruthy();
    expect(rig.spoken.filter((t) => t === SCREEN_TEXT.M46)).toHaveLength(1);
    expect(screen.getByTestId('unreadable-retry').props.accessibilityState).toMatchObject({ disabled: false });
    await fireEvent.press(screen.getByTestId('unreadable-retry'));
    await act(async () => flush());
    expect(rig.spoken.filter((t) => t === SCREEN_TEXT.M46)).toHaveLength(2);
    expect(rig.account.counts.reread).toBe(2);
  });

  it('開いたときの確かめ（checkOnOpen）の間は、「もう一度」が M45 で押せない（読み直しを始めない）', async () => {
    const rig = createRig();
    rig.account.core.checkOnOpen = () => new Promise<void>(() => undefined);
    rig.account.setStorageHealth({ kinds: [] });
    const view = await render(
      <AppStateProvider
        services={rig.services}
        speak={(t) => void rig.spoken.push(t)}
        appState={{ currentState: 'active', addEventListener: (_t, l) => rig.appState.addEventListener('change', l as never) }}
      >
        <UnreadableScreen focusHandleOf={() => 7} />
      </AppStateProvider>,
    );
    await act(async () => undefined);
    await act(async () => rig.account.setView({ readStatus: 'unreadable' }));
    expect(screen.getByTestId('unreadable-retry').props.accessibilityLabel).toBe(SCREEN_TEXT.M45);
    expect(screen.getByTestId('unreadable-retry').props.accessibilityState).toMatchObject({ disabled: true });
    await view.unmount();
  });
});

describe('CT-02: ・CT-03: 手放して続ける', () => {
  it('種類ごとに、M47〜M50 の文の行とボタン M51。押すと確かめ（M53）が出る。「やめる」では U6 を呼ばない。「手放す」で U6 を 1 回（種類をそのまま渡す）', async () => {
    const rig = createRig();
    await mount(rig, [{ kind: 'state', nulls: 0 }, { kind: 'session', nulls: 0 }, { kind: 'records', nulls: 0 }, { kind: 'upgrade', nulls: 0 }]);
    for (const kind of ['state', 'session', 'records', 'upgrade'] as const) {
      expect(screen.getByTestId(`unreadable-loss-${kind}`)).toBeTruthy();
      expect(screen.getByText(LOSS_TEXT[kind].text)).toBeTruthy(); // 種類ごとの行に、その種類の文（M47〜M50）
    }
    await fireEvent.press(screen.getByTestId('unreadable-release-state'));
    expect(screen.getByTestId('unreadable-dialog-box')).toBeTruthy();
    expect(screen.getByRole('header', { name: LOSS_BUTTON_TEXT.M51 })).toBeTruthy();
    expect(screen.getAllByText(LOSS_TEXT.state.text).length).toBeGreaterThan(1); // 行とダイアログの両方
    await fireEvent.press(screen.getByTestId('unreadable-dialog-cancel'));
    expect(rig.account.counts.acknowledgeLoss).toBeUndefined();
    await fireEvent.press(screen.getByTestId('unreadable-release-state'));
    await fireEvent.press(screen.getByTestId('unreadable-dialog-confirm'));
    await act(async () => flush());
    expect(rig.account.counts.acknowledgeLoss).toBe(1);
  });

  it('手放す間は、ダイアログの両方のボタンが押せず、確認の文は M60（手放しています…）。二度押しても U6 は 1 回', async () => {
    const rig = createRig();
    await mount(rig, [{ kind: 'state', nulls: 0 }]);
    let finish: () => void = () => undefined;
    let calls = 0;
    rig.account.core.acknowledgeLoss = () => {
      calls += 1;
      return new Promise((resolve) => (finish = () => resolve({ ok: true, kind: 'state' })));
    };
    await fireEvent.press(screen.getByTestId('unreadable-release-state'));
    await fireEvent.press(screen.getByTestId('unreadable-dialog-confirm'));
    await act(async () => flush());
    const confirm = screen.getByTestId('unreadable-dialog-confirm');
    expect(confirm.props.accessibilityLabel).toBe(SCREEN_TEXT.M60);
    expect(confirm.props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('unreadable-dialog-cancel').props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(confirm);
    expect(calls).toBe(1); // 二度押しても、U6 は 1 回
    await act(async () => finish());
    await act(async () => flush());
  });

  it('records を手放す前に、読み直し（retry）が 1 回入る（画面から押しても）', async () => {
    const rig = createRig();
    await mount(rig, [{ kind: 'records', nulls: 0 }]);
    await fireEvent.press(screen.getByTestId('unreadable-release-records'));
    await fireEvent.press(screen.getByTestId('unreadable-dialog-confirm'));
    await act(async () => flush());
    expect(rig.records.counts.retry).toBe(1);
    expect(rig.account.counts.acknowledgeLoss).toBe(1);
  });

  it('CT-03: U6 が失敗を返したら、同じ画面に残り、M52 を出して読み上げる。「もう一度」と「手放して続ける」は、また押せる。S0・S2 へ進む道を作らない', async () => {
    const rig = createRig();
    await mount(rig, [{ kind: 'state', nulls: 0 }]);
    rig.account.setAcknowledge('state', { ok: false, reason: 'failed' });
    await fireEvent.press(screen.getByTestId('unreadable-release-state'));
    await fireEvent.press(screen.getByTestId('unreadable-dialog-confirm'));
    await act(async () => flush());
    expect(screen.getByTestId('unreadable-M52')).toBeTruthy();
    expect(rig.spoken).toContain(LOSS_BUTTON_TEXT.M52);
    expect(screen.queryByTestId('unreadable-dialog-box')).toBeNull(); // ダイアログは閉じる
    expect(screen.getByTestId('unreadable-retry').props.accessibilityState).toMatchObject({ disabled: false });
    expect(screen.getByTestId('unreadable-release-state').props.accessibilityState).toMatchObject({ disabled: false });
    expect(screen.getByRole('header', { name: SCREEN_TEXT.M44 })).toBeTruthy();
  });
});

describe('UT-07: （画面の側）読めなかった画面から U6 に頼めるのは、読み直しと手放しだけ', () => {
  it('どのボタンを押しても、U6 の呼び出しは reread・acknowledgeLoss（と、起動の確かめ・聞き手）だけ。start・link・restore・delete は 0 回', async () => {
    const rig = createRig();
    await mount(rig, [{ kind: 'state', nulls: 0 }]);
    await fireEvent.press(screen.getByTestId('unreadable-retry'));
    await act(async () => flush());
    await fireEvent.press(screen.getByTestId('unreadable-release-state'));
    await fireEvent.press(screen.getByTestId('unreadable-dialog-confirm'));
    await act(async () => flush());
    const called = Object.keys(rig.account.counts).sort();
    for (const forbidden of ['start', 'link', 'restoreFromWelcome', 'restoreIntoLinked', 'deleteAccount']) {
      expect(called).not.toContain(forbidden);
    }
    expect(called).toEqual(expect.arrayContaining(['reread', 'acknowledgeLoss']));
  });
});
