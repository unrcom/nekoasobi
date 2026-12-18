/**
 * S0 はじめに（`src/screens/WelcomeScreen.tsx`。Step 19）：UT-10（結果の文の S0 の側）・UT-21（S0 のボタン）・UT-22（S0 のリンク）・
 * PT-10（押した直後に押せない）・PT-12（S0 の側：待つ間の文・後ろに回す）・UT-09（S0 の側：待つ間は戻れない）。
 * 偽物の U6・U3・通信・ページだけで、本物の provider・controller を動かす。
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { readFileSync } from 'fs';
import { join } from 'path';
import React from 'react';
import { BackHandler } from 'react-native';

import type { AccountOperation, AccountOperationKind } from '../../src/account/types';
import { INVITE_FROM_PLAY_COUNT } from '../../src/play/cameraInvitation';
import { MESSAGES } from '../../src/shell/operationMessages';
import { WELCOME_TEXT } from '../../src/shell/screenTexts';
import { WelcomeScreen } from '../../src/screens/WelcomeScreen';
import { AppStateProvider, useScreen } from '../../src/state/AppStateProvider';
import { ACCOUNT_TEXT } from '../../src/ui/AccountSection';
import { PAGE_URLS } from '../../src/ui/pageUrls';
import { createRig, flush, type TestRig } from '../helpers/u7/services';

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

const failed = (kind: AccountOperationKind, errorKind: string): AccountOperation =>
  ({ kind, status: 'failed', error: { kind: errorKind } }) as unknown as AccountOperation;

/** route が welcome のときだけ S0 を出す（本物の `RootNavigator` と同じ向き。離れると外れる） */
function Gate() {
  const { route } = useScreen();
  return route === 'welcome' ? <WelcomeScreen focusHandleOf={() => 3} /> : null;
}

async function mount(rig: TestRig, view: Parameters<TestRig['account']['setView']>[0] = {}, providers: ('apple' | 'google')[] = ['apple', 'google']) {
  rig.account.setProviders(providers);
  const rendered = await render(
    <AppStateProvider
      services={rig.services}
      speak={(t) => void rig.spoken.push(t)}
      appState={{ currentState: 'active', addEventListener: (_t, l) => rig.appState.addEventListener('change', l as never) }}
    >
      <Gate />
    </AppStateProvider>,
  );
  await act(async () => undefined);
  await act(async () => rig.account.setView({ readStatus: 'ok', phase: 'not_started', ...view }));
  await flush();
  return rendered;
}

const label = (id: string) => screen.getByTestId(id).props.accessibilityLabel as string;
const disabled = (id: string) => Boolean(screen.getByTestId(id).props.accessibilityState?.disabled) || Boolean(screen.getByTestId(id).props['aria-disabled']);

describe('S0 の表示（FR7.6・FR8.2）', () => {
  it('見出し「ネコあそび」・説明・カメラの説明（本人の言葉のまま）・プライバシーポリシー・「はじめる」・前に使っていたアカウントで入る', async () => {
    const rig = createRig({ platform: 'ios' });
    await mount(rig);
    expect(screen.getByRole('header', { name: 'ネコあそび' })).toBeTruthy();
    expect(screen.getByText('ネコが画面の獲物を追って遊ぶアプリです。')).toBeTruthy();
    expect(screen.getByText('・登録はいりません')).toBeTruthy();
    // U4（0.4.0）：FR7.6 の本人の言葉を、新しい流れ（はじめの 10 回はカメラなし・11 回目から案内・設定で変えられる）に合わせて直した（案）。映像の文は、そのまま
    expect(screen.getByText('カメラを使わないときは、決めた時間遊んで終わります。')).toBeTruthy();
    expect(screen.getByText('はじめの 10 回の遊びでは、カメラを使いません。11 回目から、使うかどうかをたずねます。設定でも、いつでも変えられます。')).toBeTruthy();
    expect(screen.queryByText(/許可しない場合/)).toBeNull();
    expect(screen.getByText('カメラの映像は保存せず、外にも送りません。')).toBeTruthy();
    for (const item of WELCOME_TEXT.cameraItems) expect(screen.getByText(item)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'プライバシーポリシー' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'はじめる' })).toBeTruthy();
    // 0.3.1（OQ6）：S0 の前の 1 行・見出しの言い方を変えた（変えた理由：「前の記録を戻す」をやめるため）
    expect(screen.getByText('前に Apple・Google でサインインしていた方（新しい端末や、入れ直したあと）：')).toBeTruthy();
    expect(screen.getByText('前に使っていたアカウントで入る')).toBeTruthy();
    // 見出しにフォーカス（初めのフォーカス）
    expect(screen.getByTestId('welcome-heading')).toBeTruthy();
  });

  it('U8-UT-22: Android のカメラの説明（H9）：「ネコが映っているか」「ネコも人もいないか（…）」。「見ているか」「目をそらしているか」は出ない。iOS は今のまま', async () => {
    const android = createRig({ platform: 'android' });
    const first = await mount(android, {}, ['google']);
    expect(screen.getByText('カメラは、使うかどうかを選べます。使うと、次のことを見分けます。')).toBeTruthy();
    expect(screen.getByText('・ネコが映っているか')).toBeTruthy();
    expect(screen.getByText('・ネコも人もいないか（いない時間が続くと、遊びを終えます）')).toBeTruthy();
    expect(screen.queryByText('・ネコが画面を見ているか')).toBeNull();
    expect(screen.queryByText('・ネコが目をそらしているか（飽きてきたか）')).toBeNull();
    expect(screen.queryByText(WELCOME_TEXT.cameraLead)).toBeNull();
    // Android でも、カメラを使わないときの文・新しい流れの文・プライバシーの文は同じ
    expect(screen.getByText('カメラを使わないときは、決めた時間遊んで終わります。')).toBeTruthy();
    expect(screen.getByText(WELCOME_TEXT.cameraWhen)).toBeTruthy();
    expect(screen.getByText('カメラの映像は保存せず、外にも送りません。')).toBeTruthy();
    await first.unmount();

    const ios = createRig({ platform: 'ios' });
    await mount(ios);
    expect(screen.getByText(WELCOME_TEXT.cameraLead)).toBeTruthy();
    expect(screen.getByText('・ネコが画面を見ているか')).toBeTruthy();
    expect(screen.getByText('・ネコが目をそらしているか（飽きてきたか）')).toBeTruthy();
    expect(screen.getByText('・ネコがいないか')).toBeTruthy();
    expect(screen.queryByText('・ネコが映っているか')).toBeNull();
  });

  it('V4U4-BR10.1: S0 のカメラの文は新しい流れ：「許可すると」の前提の言い方をやめ、はじめの 10 回はカメラなし・11 回目から案内・設定でいつでも変えられる・映像は保存せず外に送らない', () => {
    const all = [
      WELCOME_TEXT.cameraLead,
      WELCOME_TEXT.cameraLeadAndroid,
      WELCOME_TEXT.cameraWhen,
      WELCOME_TEXT.cameraDenied,
      WELCOME_TEXT.cameraPrivacy,
    ].join('\n');
    expect(all).not.toMatch(/許可/);
    expect(WELCOME_TEXT.cameraWhen).toContain(`はじめの ${INVITE_FROM_PLAY_COUNT} 回の遊びでは、カメラを使いません`);
    expect(WELCOME_TEXT.cameraWhen).toContain(`${INVITE_FROM_PLAY_COUNT + 1} 回目から`);
    expect(WELCOME_TEXT.cameraWhen).toContain('設定でも、いつでも変えられます');
    expect(WELCOME_TEXT.cameraPrivacy).toBe('カメラの映像は保存せず、外にも送りません。');
  });

  it('V4U4-BR10.1: プライバシーポリシーの「3. カメラ」の章に、新しい流れの段落がある（いまの文と Android の部品の説明は残る）', () => {
    const html = readFileSync(join(__dirname, '../../../../docs/release/privacy-policy.html'), 'utf8');
    const start = html.indexOf('<h2>3. カメラ</h2>');
    const end = html.indexOf('<h2>4.');
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const chapter = html.slice(start, end);
    expect(chapter).toContain('カメラを使うかどうかは、あなたが決められます。');
    expect(chapter).toContain(`アプリを入れてから ${INVITE_FROM_PLAY_COUNT} 回目までの遊びでは、カメラを使わず、カメラの許可も聞きません。`);
    expect(chapter).toContain(`${INVITE_FROM_PLAY_COUNT + 1} 回目から、遊ぶ前の画面に、カメラを使うかどうかの案内が出ます。`);
    expect(chapter).toContain('設定の「カメラ」を ON にすると');
    expect(chapter).toContain('設定は、いつでも変えられます。');
    // 以前の版の利用者はいない（本人の報告。2026-12-18）ので、公開のページと同じく、この文は 3 章に置かない
    expect(chapter).not.toContain('以前の版でカメラを使っていた人は');
    // いまの文は残す
    expect(chapter).toContain('カメラの映像は端末の中だけで見分け、保存せず、外に送りません。');
    expect(chapter).toContain('Android だけ：');
    expect(chapter).toContain('Google ML Kit と MediaPipe');
  });

  it('U8-UT-23: M54 の文は、本人の決めたとおり（「つないでも進まないときは、アプリを終了して、開き直してください。」を含む）', () => {
    expect(WELCOME_TEXT.M54).toBe(
      '前に使っていたアカウントの処理が、途中で止まっています。終わるまで、新しくはじめることも、前に使っていたアカウントで入ることもできません。インターネットにつなぐと、自動で進みます。つないでも進まないときは、アプリを終了して、開き直してください。ふだんの遊びには、インターネットは要りません。',
    );
  });

  it('わけの 1 行：other_device→M26・inactive→M27・merged→M35・session_lost→M36。なし・知らない値は 1 つも出ない', async () => {
    const cases: [string, string][] = [
      ['other_device', WELCOME_TEXT.M26],
      ['inactive', WELCOME_TEXT.M27],
      ['merged', WELCOME_TEXT.M35],
      ['session_lost', WELCOME_TEXT.M36],
    ];
    for (const [reason, text] of cases) {
      const rig = createRig();
      const phase = reason === 'merged' || reason === 'session_lost' ? 'not_started' : 'gone';
      const { unmount } = await mount(rig, { phase, goneReason: reason as never });
      expect(screen.getByTestId('welcome-reason')).toHaveTextContent(text);
      await unmount();
    }
    for (const extra of [{}, { goneReason: 'unknown_thing' as never }]) {
      const rig = createRig();
      await mount(rig, { phase: 'gone', ...extra });
      expect(screen.queryByTestId('welcome-reason')).toBeNull();
    }
  });

  it('U5 BR4.4: ログアウトした（not_started・logged_out）：見出しの下に M64 の 1 行。ほかのわけの 1 行は出ない。「はじめる」「前に使っていたアカウントで入る」は、いつもどおりある', async () => {
    const rig = createRig();
    await mount(rig, { phase: 'not_started', goneReason: 'logged_out' as never });
    expect(screen.getByTestId('welcome-reason')).toHaveTextContent(WELCOME_TEXT.M64);
    expect(WELCOME_TEXT.M64).toContain('ログアウトしました');
    expect(WELCOME_TEXT.M64).toContain('記録は、この端末に残っています');
    for (const other of [WELCOME_TEXT.M26, WELCOME_TEXT.M27, WELCOME_TEXT.M35, WELCOME_TEXT.M36]) expect(screen.queryByText(other)).toBeNull();
    expect(screen.getByTestId('welcome-start')).toBeTruthy();
    expect(screen.getByTestId('welcome-account')).toBeTruthy();
    // 見出しの下・説明の前（わけの 1 行の置き場。ほかのわけと同じ）
    const tree = JSON.stringify(screen.toJSON());
    expect(tree.indexOf('"testID":"welcome-heading"')).toBeLessThan(tree.indexOf('"testID":"welcome-reason"'));
  });

  it('U5 BR5.1: 設定・回数・印に触れない：ログアウトのあとの S0 でも、設定の保存の数は、ほかのわけの S0 と同じ（1 行は、読むだけ）。設定を初めの値に戻さない', async () => {
    const saves = async (goneReason: string) => {
      const rig = createRig();
      const { unmount } = await mount(rig, { phase: 'not_started', goneReason: goneReason as never });
      const counts = { save: rig.settings.counts.save, reset: rig.settings.counts.reset };
      await unmount();
      return counts;
    };
    expect(await saves('logged_out')).toEqual(await saves('session_lost'));
    expect((await saves('logged_out')).reset).toBe(0);
  });

  it('M12 は showLegacyNotice のときだけ。わけの 1 行と両方あれば、両方出る。M54 は片付け中（cleanupPending）だけ', async () => {
    const rig = createRig();
    rig.legacy.setResult({ showLegacyNotice: true });
    await rig.bootReady({ phase: 'gone', goneReason: 'inactive', cleanupPending: true });
    const view = await render(
      <AppStateProvider
        services={rig.services}
        speak={() => undefined}
        appState={{ currentState: 'active', addEventListener: (_t, l) => rig.appState.addEventListener('change', l as never) }}
      >
        <Gate />
      </AppStateProvider>,
    );
    await act(async () => rig.account.setView({ readStatus: 'ok', phase: 'gone', goneReason: 'inactive', cleanupPending: true }));
    await flush();
    expect(screen.getByTestId('welcome-reason')).toHaveTextContent(WELCOME_TEXT.M27);
    expect(screen.getByTestId('welcome-M54')).toHaveTextContent(WELCOME_TEXT.M54);
    await view.unmount();

    const plain = createRig();
    await mount(plain);
    expect(screen.queryByTestId('welcome-M12')).toBeNull();
    expect(screen.queryByTestId('welcome-M54')).toBeNull();
  });
});

describe('UT-21: S0 の Apple・Google のボタン', () => {
  it('iOS：Apple（公式。SIGN_IN）と Google の 2 つで、M30 はない。前の行は「Apple・Google」', async () => {
    const rig = createRig({ platform: 'ios' });
    await mount(rig, {}, ['apple', 'google']);
    expect(screen.getByTestId('apple-native-0')).toBeTruthy();
    expect(screen.getByTestId('welcome-account-restore-google')).toBeTruthy();
    expect(screen.queryByText(ACCOUNT_TEXT.M30)).toBeNull();
  });

  it('Android：Google だけ。Apple のボタンも文もなく、M30。前の行は「Google」だけ', async () => {
    const rig = createRig({ platform: 'android' });
    await mount(rig, {}, ['google']);
    expect(screen.queryByTestId('apple-native-0')).toBeNull();
    expect(screen.queryByTestId('welcome-account-restore-apple')).toBeNull();
    expect(screen.getByTestId('welcome-account-restore-google')).toBeTruthy();
    expect(screen.getByText(ACCOUNT_TEXT.M30)).toBeTruthy();
    expect(screen.getByText('前に Google でサインインしていた方（新しい端末や、入れ直したあと）：')).toBeTruthy();
    expect(screen.queryByText(/Apple/, { exact: false })).toBe(screen.queryByText(ACCOUNT_TEXT.M30)); // Apple の文は M30 だけ
  });
});

describe('UT-22: S0 のプライバシーポリシー', () => {
  it('押すと、決めた住所（https）を開く関数が 1 回呼ばれる。通信がなければ開かず M23', async () => {
    const rig = createRig();
    await mount(rig);
    await fireEvent.press(screen.getByTestId('welcome-privacy'));
    await flush();
    expect(rig.page.opened).toEqual([PAGE_URLS.privacy]);

    const offline = createRig();
    offline.net.setOnline(false);
    const view = await mount(offline);
    await fireEvent.press(screen.getAllByTestId('welcome-privacy')[screen.getAllByTestId('welcome-privacy').length - 1]);
    await flush();
    expect(offline.page.opened).toEqual([]);
    expect(screen.getAllByText('通信がつながっていないので、ページを開けません').length).toBeGreaterThan(0);
    await view.unmount();
  });
});

describe('PT-10: 「はじめる」を押した直後（結果の前）', () => {
  it('押した直後に、ボタンは M1 で押せず、3 つとも押せない。続けて押しても U6 の頼みは 1 回。結果が返ると、また押せる', async () => {
    const rig = createRig();
    const hold = rig.account.holdNextOperation('start');
    await mount(rig);
    expect(disabled('welcome-start')).toBe(false);
    await fireEvent.press(screen.getByTestId('welcome-start'));
    // 結果の前
    expect(label('welcome-start')).toBe(WELCOME_TEXT.M1);
    expect(disabled('welcome-start')).toBe(true);
    expect(disabled('welcome-account-restore-google')).toBe(true);
    expect(screen.getByTestId('apple-native-0').parent?.props.pointerEvents ?? 'none').toBe('none');
    await fireEvent.press(screen.getByTestId('welcome-start'));
    await fireEvent.press(screen.getByTestId('welcome-account-restore-google'));
    await flush();
    expect(rig.account.counts.start).toBe(1);
    expect(rig.account.counts.restoreFromWelcome).toBeUndefined();
    // 待つ間の文 M1 は、1 回だけ読み上げ
    expect(rig.spoken.filter((t) => t === WELCOME_TEXT.M1)).toHaveLength(1);
    await act(async () => hold.finish({ kind: 'start', status: 'succeeded', notice: 'none' } as AccountOperation));
    await flush();
    expect(disabled('welcome-start')).toBe(false);
    expect(label('welcome-start')).toBe('はじめる');
    await fireEvent.press(screen.getByTestId('welcome-start'));
    await flush();
    expect(rig.account.counts.start).toBe(2);
  });

  it('サインインしている間：M3（「サインインして、記録をまとめています」）を「はじめる」の上に出して 1 回読み上げ、3 つとも押せない。「はじめる」は押しても U6 を呼ばない', async () => {
    const rig = createRig();
    const hold = rig.account.holdNextOperation('restore_welcome');
    await mount(rig);
    await fireEvent.press(screen.getByTestId('welcome-account-restore-google'));
    expect(screen.getByTestId('welcome-status')).toHaveTextContent(ACCOUNT_TEXT.M3);
    expect(disabled('welcome-start')).toBe(true);
    expect(disabled('welcome-account-restore-google')).toBe(true);
    await fireEvent.press(screen.getByTestId('welcome-start'));
    await flush();
    expect(rig.account.counts.start).toBeUndefined();
    expect(rig.account.counts.restoreFromWelcome).toBe(1);
    expect(rig.spoken.filter((t) => t === ACCOUNT_TEXT.M3)).toHaveLength(1);
    expect(screen.queryAllByText(ACCOUNT_TEXT.M3)).toHaveLength(1); // まとまりの中と二重に出さない
    await act(async () => hold.finish());
    await flush();
    expect(disabled('welcome-start')).toBe(false);
  });
});

describe('U7-R07・R-06: 片付けを止めている間（M54）は、S0 のボタンをずっと押せなくする（文と見た目をそろえる。本人の決め：メッセージ 06def406）', () => {
  it('止めの間は、読み直しが走っていない合間も、「はじめる」・サインイン 2 つが押せず、押しても U6 を呼ばない。M8 も出ない。読み直しが走っている間も同じ。止めが外れると、また押せる', async () => {
    const rig = createRig();
    await mount(rig, { phase: 'gone', cleanupPending: true });
    expect(screen.getByTestId('welcome-M54')).toBeTruthy(); // 止めの帯（M54）が出ている
    // 読み直しの合間（読み直しが走っていない）も、押せない
    for (const id of ['welcome-start', 'welcome-account-restore-google']) expect(disabled(id)).toBe(true);
    expect(screen.getByTestId('apple-native-0').parent?.props.pointerEvents ?? 'none').toBe('none');
    await fireEvent.press(screen.getByTestId('welcome-start'));
    await fireEvent.press(screen.getByTestId('welcome-account-restore-google'));
    await flush();
    expect(rig.account.counts.start).toBeUndefined();
    expect(rig.account.counts.restoreFromWelcome).toBeUndefined();
    expect(screen.queryByTestId('welcome-result')).toBeNull(); // M8 などの結果の文は出ない

    // 読み直しが走っている間も、押せない
    const hold = rig.account.holdNextReread();
    rig.net.setOnline(false);
    rig.net.setOnline(true); // 止めの間に通信が戻る：reread が 1 回始まり、止まったまま
    await flush();
    expect(rig.account.counts.reread).toBe(1); // 読み直しの待ちに着いた
    expect(disabled('welcome-start')).toBe(true);
    expect(disabled('welcome-account-restore-google')).toBe(true);
    await act(async () => hold.finish());
    await flush();
    expect(disabled('welcome-start')).toBe(true); // 読み直しが終わっても、止めが続くなら、押せないまま
    await fireEvent.press(screen.getByTestId('welcome-start'));
    await flush();
    expect(rig.account.counts.start).toBeUndefined();

    // 止めが外れる（M54 が消える）と、また押せる
    await act(async () => rig.account.setView({ cleanupPending: false }));
    await flush();
    expect(screen.queryByTestId('welcome-M54')).toBeNull();
    expect(disabled('welcome-start')).toBe(false);
    expect(disabled('welcome-account-restore-google')).toBe(false);
    await fireEvent.press(screen.getByTestId('welcome-start'));
    await flush();
    expect(rig.account.counts.start).toBe(1);
  });

  it('止めの間でも、Android の戻るボタンは止めない（操作が走っているのではないので）', async () => {
    const rig = createRig();
    await mount(rig, { phase: 'gone', cleanupPending: true });
    const handlers: Array<() => boolean> = [];
    const spy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation(((_event: string, handler: () => boolean) => {
      handlers.push(handler);
      return { remove: () => undefined };
    }) as never);
    try {
      await mount(createRig(), { phase: 'gone', cleanupPending: true });
      // 戻るを止める受け手は、登録されていない（登録されていても、false を返して止めない）
      expect(handlers.every((h) => h() === false)).toBe(true);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('UT-09: （S0 の側）待つ間は、Android の戻るボタンが効かない', () => {
  it('待つ間は hardwareBackPress を止め（true を返す）、終わると外す', async () => {
    const handlers: (() => boolean)[] = [];
    const removed: number[] = [];
    const spy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation(((_t: string, h: () => boolean) => {
      handlers.push(h);
      const index = handlers.length - 1;
      return { remove: () => void removed.push(index) };
    }) as never);
    const rig = createRig();
    const hold = rig.account.holdNextOperation('start');
    await mount(rig);
    expect(handlers).toHaveLength(0);
    await fireEvent.press(screen.getByTestId('welcome-start'));
    expect(handlers).toHaveLength(1);
    expect(handlers[0]()).toBe(true);
    await act(async () => hold.finish());
    await flush();
    expect(removed).toEqual([0]);
    spy.mockRestore();
  });
});

describe('UT-10: （S0 の側）結果の文', () => {
  const cases: { name: string; press: string; kind: AccountOperationKind; result: AccountOperation; text: string }[] = [
    { name: 'start の rate_limited', press: 'welcome-start', kind: 'start', result: failed('start', 'rate_limited'), text: MESSAGES.M2 },
    { name: 'restore の rate_limited', press: 'welcome-account-restore-google', kind: 'restore_welcome', result: failed('restore_welcome', 'rate_limited'), text: MESSAGES.M42 },
    { name: 'restore の not_linked', press: 'welcome-account-restore-google', kind: 'restore_welcome', result: failed('restore_welcome', 'not_linked'), text: MESSAGES.M5 },
    { name: 'restore の network', press: 'welcome-account-restore-google', kind: 'restore_welcome', result: failed('restore_welcome', 'network'), text: MESSAGES.M8 },
    { name: 'restore のそのほか', press: 'welcome-account-restore-google', kind: 'restore_welcome', result: failed('restore_welcome', 'server_error'), text: MESSAGES.M9 },
  ];

  it.each(cases)('$name：文が出て（赤い印つき）、1 回読み上げ、ボタンはまた押せる。S0 に残る', async ({ press, kind, result, text }) => {
    const rig = createRig();
    rig.account.nextResult(kind, result);
    await mount(rig);
    await fireEvent.press(screen.getByTestId(press));
    await flush();
    expect(screen.getByTestId('welcome-result')).toHaveTextContent(text, { exact: false }); // 先頭の「!」の印は文の外
    expect(screen.getByTestId('welcome-result').props.accessibilityRole).toBe('alert'); // まちがいの文（赤。印つき）
    expect(rig.spoken.filter((t) => t === text)).toHaveLength(1);
    expect(disabled('welcome-start')).toBe(false);
    expect(disabled('welcome-account-restore-google')).toBe(false);
    expect(screen.getByTestId('welcome')).toBeTruthy();
    // M2・M42・M5 は、文が違う（同じ文にならない）
    expect(new Set([MESSAGES.M2, MESSAGES.M42, MESSAGES.M5, MESSAGES.M8, MESSAGES.M9]).size).toBe(5);
  });

  it('やめた（cancelled）ときは、何も出さず、何も変えない。次の操作を始めると前の文は消える', async () => {
    const rig = createRig();
    rig.account.nextResult('restore_welcome', failed('restore_welcome', 'network'));
    rig.account.nextResult('restore_welcome', failed('restore_welcome', 'cancelled'));
    await mount(rig);
    await fireEvent.press(screen.getByTestId('welcome-account-restore-google'));
    await flush();
    expect(screen.getByTestId('welcome-result')).toHaveTextContent(MESSAGES.M8, { exact: false });
    const hold = rig.account.holdNextOperation('restore_welcome');
    await fireEvent.press(screen.getByTestId('welcome-account-restore-google'));
    expect(screen.queryByTestId('welcome-result')).toBeNull(); // 次の操作の間、前の文は出さない
    await act(async () => hold.finish(failed('restore_welcome', 'cancelled')));
    await flush();
    expect(screen.queryByTestId('welcome-result')).toBeNull(); // cancelled は、文を出さない
    expect(rig.spoken.filter((t) => t === MESSAGES.M8)).toHaveLength(1);
  });

  it('時計を 2 時間進めても、U6 の頼みは増えない（自動で頼み直さない）', async () => {
    jest.useFakeTimers();
    try {
      const rig = createRig();
      rig.account.nextResult('start', failed('start', 'rate_limited'));
      await mount(rig);
      await fireEvent.press(screen.getByTestId('welcome-start'));
      await flush();
      await act(async () => jest.advanceTimersByTime(2 * 60 * 60 * 1000));
      expect(rig.account.counts.start).toBe(1);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe('PT-12: （S0 の側）29 秒・後ろに回す', () => {
  it('29 秒たっても、待つ間の文のまま。network が返ると M8 が出て、ボタンはまた押せる', async () => {
    jest.useFakeTimers();
    try {
      const rig = createRig();
      const hold = rig.account.holdNextOperation('restore_welcome');
      await mount(rig);
      await fireEvent.press(screen.getByTestId('welcome-account-restore-google'));
      await act(async () => jest.advanceTimersByTime(29_000));
      expect(screen.getByTestId('welcome-status')).toHaveTextContent(ACCOUNT_TEXT.M3);
      expect(disabled('welcome-start')).toBe(true);
      await act(async () => hold.finish(failed('restore_welcome', 'network')));
      await flush();
      expect(screen.getByTestId('welcome-result')).toHaveTextContent(MESSAGES.M8, { exact: false });
      expect(disabled('welcome-start')).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });

  it('後ろに回している間に結果が返っても、読み上げは 0 回。前面に戻ると 1 回。さらに 2 回切りかえても 1 回のまま', async () => {
    const rig = createRig();
    const hold = rig.account.holdNextOperation('restore_welcome');
    await mount(rig);
    await fireEvent.press(screen.getByTestId('welcome-account-restore-google'));
    const before = rig.spoken.length;
    await act(async () => rig.appState.emit('background'));
    await act(async () => hold.finish(failed('restore_welcome', 'network')));
    await flush();
    expect(rig.spoken.slice(before)).toEqual([]);
    expect(screen.getByTestId('welcome-result')).toHaveTextContent(MESSAGES.M8, { exact: false }); // 画面の状態は変わっている
    await act(async () => rig.appState.emit('active'));
    expect(rig.spoken.filter((t) => t === MESSAGES.M8)).toHaveLength(1);
    await act(async () => rig.appState.emit('background'));
    await act(async () => rig.appState.emit('active'));
    expect(rig.spoken.filter((t) => t === MESSAGES.M8)).toHaveLength(1);
  });
});

describe('S0 を離れる：M12 を次から出さない', () => {
  it('home に移って S0 が外れると、leaveWelcome が 1 回。S0 に残っている間・読めなくなったときは呼ばない', async () => {
    const rig = createRig();
    rig.legacy.setResult({ showLegacyNotice: true });
    const view = await render(
      <AppStateProvider
        services={rig.services}
        speak={() => undefined}
        appState={{ currentState: 'active', addEventListener: (_t, l) => rig.appState.addEventListener('change', l as never) }}
      >
        <Gate />
      </AppStateProvider>,
    );
    await act(async () => rig.controller.boot());
    await act(async () => rig.account.setView({ readStatus: 'ok', phase: 'not_started' }));
    await flush();
    expect(rig.legacy.counts.dismiss).toBe(0);
    await act(async () => rig.account.setView({ phase: 'anonymous' }));
    await flush();
    expect(rig.legacy.counts.dismiss).toBe(1);
    await view.unmount();
  });
});
