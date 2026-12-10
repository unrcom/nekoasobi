/**
 * AccountSection（UT-21。S0・S9 のアカウントのまとまり）・ConfirmDialog（S9a）・PendingBanner（S2 の帯。C-A6 の blocked）。
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import { AccountSection, ACCOUNT_TEXT, isAppleRelayAddress, type AccountSectionProps } from '../../src/ui/AccountSection';
import { CONFIRM_BUTTONS, ConfirmDialog } from '../../src/ui/ConfirmDialog';
import { PENDING_BLOCKED_TEXT, PendingBanner, RETRY_ERROR_TEXT, shouldShowPendingBanner } from '../../src/ui/PendingBanner';
import { colors, PROVIDER_BUTTON_HEIGHT, PROVIDER_BUTTON_RADIUS } from '../../src/ui/theme';

// Apple の公式のボタン（ネイティブの部品）の偽物。受け取った props を、そのまま持つ View
jest.mock('expo-apple-authentication', () => {
  const ReactActual = require('react');
  const { View } = require('react-native');
  return {
    AppleAuthenticationButtonType: { SIGN_IN: 0, CONTINUE: 1, SIGN_UP: 2 },
    AppleAuthenticationButtonStyle: { WHITE: 0, WHITE_OUTLINE: 1, BLACK: 2 },
    AppleAuthenticationButton: (props: { buttonType: number }) => ReactActual.createElement(View, { ...props, testID: `apple-native-${props.buttonType}` }),
  };
});

const IOS = ['apple', 'google'] as const;
const ANDROID = ['google'] as const;

function section(props: Partial<AccountSectionProps> = {}) {
  const calls = { restore: [] as string[], del: 0 };
  const element = (
    <AccountSection
      place="settings"
      providers={IOS}
      phase="anonymous"
      activity="none"
      onRestore={(p) => void calls.restore.push(p)}
      onDelete={() => void (calls.del += 1)}
      {...props}
    />
  );
  return { calls, element };
}

const flat = (node: { props: { style?: unknown } }) => StyleSheet.flatten(node.props.style as never) as Record<string, unknown>;

/** 公式のボタン（偽物。受け取った props をそのまま持つ）。種類の値：SIGN_IN = 0・CONTINUE = 1 */
const APPLE_SIGN_IN = 'apple-native-0';
const APPLE_CONTINUE = 'apple-native-1';

// 0.3.1（B-03・OQ9）：S9 の「つなぐ」2 つ＋「戻す」2 つを、「記録を守る」の 2 つ（Apple・Google。まとめる道だけ）にした。変えた理由：S9 のボタンを 1 つにするため
describe('UT-21: Apple・Google のボタン（iOS の形と Android の形）', () => {
  it('iOS：S9 は「記録を守る」の 2 つだけ（Apple・Google）。Apple は公式のボタン（SIGN_IN）、Google はふつうのボタン。つなぐ・戻すのボタンはない。M30 は出ない', async () => {
    const { element } = section();
    await render(element);
    for (const id of ['account-section-protect-apple', 'account-section-protect-google']) {
      expect(screen.getByTestId(id)).toBeTruthy();
    }
    for (const id of ['account-section-link-apple', 'account-section-link-google', 'account-section-restore-apple', 'account-section-restore-google']) {
      expect(screen.queryByTestId(id)).toBeNull();
    }
    expect(screen.getByTestId(APPLE_SIGN_IN)).toBeTruthy();
    expect(screen.queryByTestId(APPLE_CONTINUE)).toBeNull();
    expect(screen.queryByText(ACCOUNT_TEXT.M30)).toBeNull();
    expect(screen.getByText(ACCOUNT_TEXT.protectBoth)).toBeTruthy();
  });

  it('iOS：Apple のボタンの文は、自分で書かない（Apple の文字が画面の文にない）。角の丸みと大きさだけを決める', async () => {
    const { element } = section();
    await render(element);
    expect(screen.queryByText(/Apple のアカウントにつなぐ/)).toBeNull();
    expect(screen.queryByText(/Apple で前の記録を戻す/)).toBeNull();
    for (const id of [APPLE_SIGN_IN]) {
      const apple = screen.getByTestId(id);
      expect(apple.props.children).toBeUndefined(); // 文を子として渡していない
      expect(apple.props.buttonStyle).toBe(2); // BLACK（白地に合う）。色は公式の決まりから選ぶだけ
      expect(apple.props.cornerRadius).toBe(PROVIDER_BUTTON_RADIUS);
      expect(flat(apple)).toEqual({ width: '100%', height: PROVIDER_BUTTON_HEIGHT });
      expect(flat(apple)).not.toHaveProperty('backgroundColor'); // 背景色・角の丸みは style で変えない（Apple の決まり）
      expect(flat(apple)).not.toHaveProperty('borderRadius');
    }
  });

  it('UT-21: iOS：Apple と Google のボタンは、同じ高さ・同じ幅・同じ角の丸み（S9 の「記録を守る」）', async () => {
    const { element } = section();
    await render(element);
    const apple = flat(screen.getByTestId(APPLE_SIGN_IN));
    const google = flat(screen.getByTestId('account-section-protect-google'));
    expect(google.width).toBe(apple.width);
    expect(google.minHeight).toBe(apple.height);
    expect(google.borderRadius).toBe(screen.getByTestId(APPLE_SIGN_IN).props.cornerRadius);
  });

  it('iOS：S0 は「前に使っていたアカウントで入る」の 2 つ（記録を守る・消すはない）。Apple は SIGN_IN。同じ大きさ', async () => {
    const { element } = section({ place: 'welcome', phase: undefined });
    await render(element);
    expect(screen.getByTestId('account-section-restore-apple')).toBeTruthy();
    expect(screen.getByTestId('account-section-restore-google')).toBeTruthy();
    expect(screen.getByTestId(APPLE_SIGN_IN)).toBeTruthy();
    expect(screen.queryByTestId(APPLE_CONTINUE)).toBeNull();
    expect(screen.queryByTestId('account-section-link-google')).toBeNull();
    expect(screen.queryByTestId('account-section-delete')).toBeNull();
    expect(flat(screen.getByTestId('account-section-restore-google')).minHeight).toBe(flat(screen.getByTestId(APPLE_SIGN_IN)).height);
  });

  it('Android：Apple のボタンも Apple の文もなく、Google だけ。M30 は S0 にだけ出る（S9 には出ない。0.3.1）。文は定数 1 か所', async () => {
    for (const place of ['welcome', 'settings'] as const) {
      const { element } = section({ place, providers: ANDROID, phase: place === 'settings' ? 'anonymous' : undefined });
      const view = await render(element);
      expect(screen.queryByTestId('account-section-link-apple')).toBeNull();
      expect(screen.queryByTestId('account-section-restore-apple')).toBeNull();
      expect(screen.queryByTestId('account-section-protect-apple')).toBeNull();
      expect(screen.queryByTestId(APPLE_SIGN_IN)).toBeNull();
      expect(screen.queryByTestId(APPLE_CONTINUE)).toBeNull();
      expect(screen.getByTestId(place === 'settings' ? 'account-section-protect-google' : 'account-section-restore-google')).toBeTruthy();
      if (place === 'welcome') expect(screen.getByText(ACCOUNT_TEXT.M30)).toBeTruthy();
      else expect(screen.queryByText(ACCOUNT_TEXT.M30)).toBeNull();
      expect(screen.queryByText(/Apple で前の記録/)).toBeNull();
      if (place === 'settings') expect(screen.getByText(ACCOUNT_TEXT.protectGoogleOnly)).toBeTruthy();
      await view.unmount();
    }
  });

  it('providers が空なら、サインインのボタンを出さない（S9 の消すボタンは出る）', async () => {
    const { element } = section({ providers: [] });
    await render(element);
    expect(screen.queryByTestId('account-section-protect-google')).toBeNull();
    expect(screen.queryByTestId('account-section-restore-google')).toBeNull();
    expect(screen.getByTestId('account-section-delete')).toBeTruthy();
  });

  it('押すと、その相手を渡して 1 回呼ぶ（S9 のどちらのボタンも onRestore）。「記録とアカウントを消す」は赤い文字と枠', async () => {
    const { element, calls } = section();
    await render(element);
    await act(async () => screen.getByTestId(APPLE_SIGN_IN).props.onPress()); // 公式のボタンを押す
    await fireEvent.press(screen.getByTestId('account-section-protect-google'));
    await fireEvent.press(screen.getByTestId('account-section-delete'));
    expect(calls).toEqual({ restore: ['apple', 'google'], del: 1 });
    const del = screen.getByTestId('account-section-delete');
    expect(flat(del)).toMatchObject({ borderColor: colors.error });
    expect(screen.getByText(ACCOUNT_TEXT.deleteButton)).toHaveStyle({ color: colors.error });
  });
});

describe('AccountSection：状態ごとの見た目（機能の仕様の 4.4 の表）', () => {
  it('pending：ボタンをすべて押せなくし、M11 を出す', async () => {
    const { element, calls } = section({ phase: 'pending' });
    await render(element);
    expect(screen.getByText(ACCOUNT_TEXT.M11)).toBeTruthy();
    for (const id of ['protect-apple', 'protect-google', 'delete']) {
      const b = screen.getByTestId(`account-section-${id}`);
      expect(b.props.accessibilityState).toMatchObject({ disabled: true });
      await fireEvent.press(b);
    }
    // 公式のボタンは「押せない」を持たない：指を受けず（pointerEvents none）、押されても何もしない
    expect(screen.getByTestId('account-section-protect-apple').props.pointerEvents).toBe('none');
    await act(async () => screen.getByTestId(APPLE_SIGN_IN).props.onPress());
    expect(calls).toEqual({ restore: [], del: 0 });
  });

  it('つないでいる間・戻している間：すべて押せず、M4 か M3 を出す', async () => {
    for (const [activity, text] of [
      ['linking', ACCOUNT_TEXT.M4],
      ['restoring', ACCOUNT_TEXT.M3],
    ] as const) {
      const { element } = section({ activity });
      const view = await render(element);
      expect(screen.getByText(text)).toBeTruthy();
      for (const id of ['protect-apple', 'protect-google', 'delete']) {
        expect(screen.getByTestId(`account-section-${id}`).props.accessibilityState).toMatchObject({ disabled: true });
      }
      await view.unmount();
    }
  });

  it('消している間（S9a が出ている）も、まとまりのボタンは押せない', async () => {
    const { element } = section({ activity: 'deleting' });
    await render(element);
    expect(screen.getByTestId('account-section-delete').props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('anonymous で操作がないとき、すべて押せる。結果の文（まちがい）があれば出す', async () => {
    const { element } = section({ result: { text: 'つながりませんでした。通信を確かめて、もう一度お試しください', tone: 'error' } });
    await render(element);
    expect(screen.getByTestId('account-section-protect-google').props.accessibilityState).toMatchObject({ disabled: false });
    expect(screen.getByLabelText('エラー：つながりませんでした。通信を確かめて、もう一度お試しください')).toBeTruthy();
  });

  it('linked：つないだ相手の文とアドレスと「消す」だけ。つなぐ・戻すのボタンはない。Apple の転送用のアドレスには注意書きが付く', async () => {
    const { element } = section({ phase: 'linked', linkedProvider: 'apple', linkedEmail: 'abcd1234@privaterelay.appleid.com' });
    await render(element);
    expect(screen.getByText(ACCOUNT_TEXT.linkedApple)).toBeTruthy();
    expect(screen.getByText('abcd1234@privaterelay.appleid.com')).toBeTruthy();
    expect(screen.getByText(ACCOUNT_TEXT.appleRelay)).toBeTruthy();
    expect(screen.queryByTestId('account-section-link-apple')).toBeNull();
    expect(screen.queryByTestId('account-section-restore-google')).toBeNull();
    expect(screen.getByTestId('account-section-delete')).toBeTruthy();
  });

  it('linked：アドレスがないときは「○○ のアカウントにつないでいます」だけ。Google には転送用の注意書きがない', async () => {
    const { element } = section({ phase: 'linked', linkedProvider: 'google', linkedEmail: undefined });
    await render(element);
    expect(screen.getByText(ACCOUNT_TEXT.linkedGoogle)).toBeTruthy();
    expect(screen.queryByText(ACCOUNT_TEXT.appleRelay)).toBeNull();
    const withEmail = section({ phase: 'linked', linkedProvider: 'google', linkedEmail: 'x@privaterelay.appleid.com' });
    const view = await render(withEmail.element);
    expect(screen.queryByText(ACCOUNT_TEXT.appleRelay)).toBeNull();
    await view.unmount();
  });

  it('U5 linked：「アカウントを切り替える」の見出しの下に Apple・Google のボタン（Apple は公式の SIGN_IN。「記録を守る」と同じ高さ・幅）・「ログアウト」・「消す」の順。押すと、切り替え・ログアウトの口を呼ぶ（まとめる口は呼ばない）', async () => {
    const switched: string[] = [];
    let logouts = 0;
    const { element, calls } = section({
      phase: 'linked',
      linkedProvider: 'google',
      onSwitch: (p) => void switched.push(p),
      onLogout: () => void (logouts += 1),
    });
    await render(element);
    expect(screen.getByText('アカウントを切り替える')).toBeTruthy();
    expect(screen.getByTestId(APPLE_SIGN_IN)).toBeTruthy();
    expect(screen.queryByTestId(APPLE_CONTINUE)).toBeNull();
    expect(flat(screen.getByTestId(APPLE_SIGN_IN))).toEqual({ width: '100%', height: PROVIDER_BUTTON_HEIGHT });
    const google = screen.getByTestId('account-section-switch-google');
    expect(flat(google)).toMatchObject({ width: '100%', minHeight: PROVIDER_BUTTON_HEIGHT, borderRadius: PROVIDER_BUTTON_RADIUS });
    await fireEvent.press(google);
    await act(async () => screen.getByTestId(APPLE_SIGN_IN).props.onPress());
    await fireEvent.press(screen.getByTestId('account-section-logout'));
    expect(switched).toEqual(['google', 'apple']);
    expect(logouts).toBe(1);
    expect(calls).toEqual({ restore: [], del: 0 }); // 「記録を守る」の口（onRestore）は呼ばない
    const tree = JSON.stringify(screen.toJSON());
    const at = (id: string) => tree.indexOf(`"testID":"${id}"`);
    expect(at('account-section-switch')).toBeLessThan(at('account-section-switch-google'));
    expect(at('account-section-switch-google')).toBeLessThan(at('account-section-logout'));
    expect(at('account-section-logout')).toBeLessThan(at('account-section-delete'));
  });

  it('U5 linked：Android（Google だけ）は、切り替えに Google だけ。匿名・pending には、切り替えもログアウトも描かない', async () => {
    const android = section({ phase: 'linked', linkedProvider: 'google', providers: ANDROID });
    const view = await render(android.element);
    expect(screen.getByTestId('account-section-switch-google')).toBeTruthy();
    expect(screen.queryByTestId('account-section-switch-apple')).toBeNull();
    expect(screen.getByTestId('account-section-logout')).toBeTruthy();
    await view.unmount();
    for (const phase of ['anonymous', 'pending'] as const) {
      const anon = section({ phase });
      const rendered = await render(anon.element);
      expect(screen.queryByText('アカウントを切り替える')).toBeNull();
      expect(screen.queryByTestId('account-section-logout')).toBeNull();
      expect(screen.queryByTestId('account-section-switch-google')).toBeNull();
      await rendered.unmount();
    }
  });

  it('U5 linked：切り替え・ログアウトの間は、すべて押せず、「サインインしています」か「ログアウトしています」を出す。onSwitch・onLogout がなくても、押して投げない', async () => {
    for (const [activity, text] of [
      ['switching', ACCOUNT_TEXT.switching],
      ['loggingOut', 'ログアウトしています'],
    ] as const) {
      const { element } = section({ phase: 'linked', linkedProvider: 'google', activity });
      const view = await render(element);
      expect(screen.getByText(text)).toBeTruthy();
      for (const id of ['switch-google', 'logout', 'delete']) {
        expect(screen.getByTestId(`account-section-${id}`).props.accessibilityState).toMatchObject({ disabled: true });
      }
      await view.unmount();
    }
    const bare = await render(<AccountSection place="settings" providers={IOS} phase="linked" linkedProvider="google" activity="none" onRestore={() => undefined} onDelete={() => undefined} />);
    await fireEvent.press(screen.getByTestId('account-section-logout'));
    await fireEvent.press(screen.getByTestId('account-section-switch-google'));
    await bare.unmount();
  });

  it('U5 S0：切り替え・ログアウトのボタンは、S0 のまとまりには出ない（S0 は「前に使っていたアカウントで入る」だけ）', async () => {
    const { element } = section({ place: 'welcome', phase: undefined });
    await render(element);
    expect(screen.queryByText('アカウントを切り替える')).toBeNull();
    expect(screen.queryByTestId('account-section-logout')).toBeNull();
    expect(screen.getByTestId('account-section-restore-google')).toBeTruthy();
  });

  it('isAppleRelayAddress：転送用のアドレスだけ真', () => {
    expect(isAppleRelayAddress('a@privaterelay.appleid.com')).toBe(true);
    expect(isAppleRelayAddress('a@gmail.com')).toBe(false);
    expect(isAppleRelayAddress(undefined)).toBe(false);
  });
});

describe('ConfirmDialog（S9a）', () => {
  const base = { title: '記録とアカウントを消しますか', message: ['記録は元に戻せません。'], onCancel: jest.fn(), onConfirm: jest.fn() };
  beforeEach(() => {
    base.onCancel.mockReset();
    base.onConfirm.mockReset();
  });

  it('閉じているときは何も出さない。開くと、見出しと文の並びが出る。見出しは読み上げの対象（header）', async () => {
    const view = await render(<ConfirmDialog visible={false} cancelLabel="やめる" confirmLabel="消す" {...base} />);
    expect(screen.queryByText('記録とアカウントを消しますか')).toBeNull();
    await view.rerender(
      <ConfirmDialog visible cancelLabel="やめる" confirmLabel="消す" {...base} message={['送れていない記録が 2 件あります。', '消すと戻せません。']} />,
    );
    expect(screen.getByRole('header', { name: '記録とアカウントを消しますか' })).toBeTruthy();
    expect(screen.getByText('送れていない記録が 2 件あります。')).toBeTruthy();
    expect(screen.getByText('消すと戻せません。')).toBeTruthy();
  });

  it('ボタンの組 3 つ：「やめる」と「消す」・「もう一度」・「Apple でサインイン」。消す・Apple は赤い地、もう一度はふつう', async () => {
    expect(CONFIRM_BUTTONS.delete).toMatchObject({ cancel: 'やめる', confirm: '消す', variant: 'danger' });
    expect(CONFIRM_BUTTONS.retry).toMatchObject({ cancel: 'やめる', confirm: 'もう一度', variant: 'primary' });
    expect(CONFIRM_BUTTONS.reauth).toMatchObject({ cancel: 'やめる', confirm: 'Apple でサインイン', variant: 'danger' });
    const set = CONFIRM_BUTTONS.reauth;
    await render(<ConfirmDialog visible cancelLabel={set.cancel} confirmLabel={set.confirm} confirmVariant={set.variant} {...base} />);
    expect(screen.getByTestId('confirm-dialog-confirm')).toHaveStyle({ backgroundColor: colors.error });
    expect(screen.getByTestId('confirm-dialog-cancel')).toHaveStyle({ backgroundColor: colors.surface });
  });

  it('押すと「やめる」は onCancel、確認は onConfirm を 1 回。理由の文：まちがいは赤（alert）、案内（M37）はふつうの色', async () => {
    const view = await render(
      <ConfirmDialog visible cancelLabel="やめる" confirmLabel="消す" {...base} reason={{ text: '消せませんでした。もう一度お試しください', tone: 'error' }} />,
    );
    await fireEvent.press(screen.getByTestId('confirm-dialog-cancel'));
    await fireEvent.press(screen.getByTestId('confirm-dialog-confirm'));
    expect(base.onCancel).toHaveBeenCalledTimes(1);
    expect(base.onConfirm).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('confirm-dialog-reason').props.accessibilityRole).toBe('alert');
    await view.rerender(
      <ConfirmDialog visible cancelLabel="やめる" confirmLabel="Apple でサインイン" {...base} reason={{ text: 'Apple のつながりを外すために、もう一度 Apple でサインインしてください', tone: 'info' }} />,
    );
    expect(screen.getByTestId('confirm-dialog-reason').props.accessibilityRole).toBeUndefined();
  });

  it('待つ間：両方のボタンを押せない。確認の文は待つ間の文（M24）。戻るボタン（onRequestClose）でも閉じない。待たないときは「やめる」と同じ', async () => {
    const view = await render(
      <ConfirmDialog visible busy busyLabel="消しています…" cancelLabel="やめる" confirmLabel="消す" {...base} />,
    );
    expect(screen.getByTestId('confirm-dialog-cancel').props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByTestId('confirm-dialog-confirm').props.accessibilityState).toMatchObject({ disabled: true, busy: true });
    expect(screen.getByRole('button', { name: '消しています…' })).toBeTruthy();
    await fireEvent.press(screen.getByTestId('confirm-dialog-cancel'));
    await fireEvent.press(screen.getByTestId('confirm-dialog-confirm'));
    expect(base.onCancel).not.toHaveBeenCalled();
    expect(base.onConfirm).not.toHaveBeenCalled();
    await act(async () => screen.getByTestId('confirm-dialog').props.onRequestClose());
    expect(base.onCancel).not.toHaveBeenCalled();
    await view.rerender(<ConfirmDialog visible cancelLabel="やめる" confirmLabel="消す" {...base} />);
    await act(async () => screen.getByTestId('confirm-dialog').props.onRequestClose());
    expect(base.onCancel).toHaveBeenCalledTimes(1);
  });

  it('外側（scrim）を押しても閉じない。ダイアログは accessibilityViewIsModal を持つ', async () => {
    await render(<ConfirmDialog visible cancelLabel="やめる" confirmLabel="消す" {...base} />);
    expect(screen.getByTestId('confirm-dialog-box').props.accessibilityViewIsModal).toBe(true);
    expect(screen.getByTestId('confirm-dialog').props.onDismiss).toBeUndefined();
    expect(base.onCancel).not.toHaveBeenCalled();
  });
});

describe('PendingBanner（S2。C-A6 の blocked）', () => {
  const none = { count: 0, hasFailed: false, blocked: false };

  it('帯を出すのは、送れない記録がある（hasFailed）か、pending で件数が 1 以上のとき', () => {
    expect(shouldShowPendingBanner(none, 'anonymous')).toBe(false);
    expect(shouldShowPendingBanner({ ...none, count: 3 }, 'anonymous')).toBe(false);
    expect(shouldShowPendingBanner({ ...none, count: 3 }, 'pending')).toBe(true);
    expect(shouldShowPendingBanner({ ...none, count: 0 }, 'pending')).toBe(false);
    expect(shouldShowPendingBanner({ ...none, hasFailed: true }, 'linked')).toBe(true);
    expect(shouldShowPendingBanner(none, 'anonymous', 'success')).toBe(true);
  });

  it('帯がいらないときは何も描かない', async () => {
    await render(<PendingBanner status={none} phase="anonymous" retryState="idle" onRetry={() => undefined} />);
    expect(screen.queryByTestId('pending-banner')).toBeNull();
  });

  it('blocked が真のとき、M55 が足される。偽のときは出ない。S9a の件数の文には出さない（ここは S2 の帯だけ）', async () => {
    const view = await render(<PendingBanner status={{ count: 2, hasFailed: true, blocked: true }} phase="anonymous" retryState="idle" onRetry={() => undefined} />);
    expect(screen.getByText(PENDING_BLOCKED_TEXT)).toBeTruthy();
    await view.rerender(<PendingBanner status={{ count: 2, hasFailed: true, blocked: false }} phase="anonymous" retryState="idle" onRetry={() => undefined} />);
    expect(screen.queryByText(PENDING_BLOCKED_TEXT)).toBeNull();
  });

  it('CT-06: blocked だけが変わっても、帯の中身が変わる（pending の帯が出ているとき）', async () => {
    const view = await render(<PendingBanner status={{ count: 2, hasFailed: false, blocked: false }} phase="pending" retryState="idle" onRetry={() => undefined} />);
    expect(screen.queryByText(PENDING_BLOCKED_TEXT)).toBeNull();
    await view.rerender(<PendingBanner status={{ count: 2, hasFailed: false, blocked: true }} phase="pending" retryState="idle" onRetry={() => undefined} />);
    expect(screen.getByText(PENDING_BLOCKED_TEXT)).toBeTruthy();
  });

  it('再試行：1 回の押しで 1 回。待つ間は押せない。続けて押しても 1 回。終わると戻る', async () => {
    let finish: () => void = () => undefined;
    const onRetry = jest.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    await render(<PendingBanner status={{ count: 1, hasFailed: true, blocked: false }} phase="anonymous" retryState="idle" onRetry={onRetry} />);
    await fireEvent.press(screen.getByTestId('pending-banner-retry'));
    expect(screen.getByTestId('pending-banner-retry').props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(screen.getByTestId('pending-banner-retry'));
    expect(onRetry).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    expect(screen.getByTestId('pending-banner-retry').props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('再試行の状態：error はまちがいの文、success（送れた）は「記録しました」だけ', async () => {
    const view = await render(<PendingBanner status={{ count: 1, hasFailed: true, blocked: false }} phase="anonymous" retryState="error" onRetry={() => undefined} />);
    expect(screen.getByText(RETRY_ERROR_TEXT)).toBeTruthy();
    await view.rerender(<PendingBanner status={none} phase="anonymous" retryState="success" onRetry={() => undefined} />);
    expect(screen.getByText('記録しました')).toBeTruthy();
    expect(screen.queryByTestId('pending-banner-retry')).toBeNull();
  });
});
