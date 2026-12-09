/**
 * 吉田さん（複数の端末・新しい端末で、同じ記録を使う）の流れから導いた受入基準のテスト（0.3.1 Step 16。AC3.1〜AC3.6。B-02・B-03・B-04）。
 * テストの名前に受入基準の番号を入れて、基準とテストを結ぶ。
 *
 * 2 つの置き方：
 *  - 本物の AccountService（`accountHarness`）に、偽物の窓口（Auth・サーバーの操作・Apple/Google のサインイン・記録の表）をつなぐ。
 *    「まとめる」の流れ・メモ・記録が失われないことは、これで見る。画面も、本物の AccountService の上に出して、ボタンから通す。
 *  - 偽物の AccountService（`createRig`）の上に、S0・S9・S6 の画面を出す。出る文・押したときの呼び出しを見る。
 *
 * 偽物が見せられるのは、値・呼び出し・文だけ。次は「自動の側だけ。実機（本物）が要る」（`code-summary.md` の Step 16 に一覧）：
 * 本物の Apple・Google のサインインの画面／本物のサーバー（`merge_into_linked`・`check_linked`）と Auth の本物の `email_exists` の返事の形／VoiceOver・TalkBack。
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import { mapAuth } from '../../src/account/replyMapper';
import type { AccountOperation } from '../../src/account/types';
import { readOperation } from '../../src/shell/boundary';
import { MESSAGES, messageFor } from '../../src/shell/operationMessages';
import { RECORDS_TEXT } from '../../src/shell/recordsTexts';
import { goneReasonLine, WELCOME_TEXT } from '../../src/shell/screenTexts';
import { SettingsScreen } from '../../src/screens/SettingsScreen';
import { AppStateProvider } from '../../src/state/AppStateProvider';
import { ACCOUNT_TEXT } from '../../src/ui/AccountSection';
import { createAccountHarness, NOW, reopen, SECRET_ID_TOKEN, USER_A, USER_B } from '../helpers/account/accountHarness';
import type { AccountHarness } from '../helpers/account/accountHarness';
import { record } from '../helpers/account/recordHarness';
import { findInAppTexts } from '../helpers/screenTextScan';
import { resetRouter } from '../helpers/routerMock';
import { createRig, flush, mountRecords, mountSettings, mountWelcome, playRecord } from '../helpers/storyMounts';
import { drawStroke } from '../helpers/appHarness';
import { cameraOnSettings, createFlow, currentPath, firstInstall, mountFlow, serveInsertedRecords } from '../helpers/flowHarness';
import { flowLook } from '../helpers/flowLookHost';
import { running } from '../helpers/u8/fakeLookFeed';
import { lookHost } from '../helpers/u8/fakeLookHost';
import { alphaStroke, lineStroke } from '../fixtures/strokes';
import { cropRisks, isTouchButton, roleOf, spokenFor, spokenText, squash, visibleText } from '../helpers/textChecks';
import { clearLatestResult, getLatestResult } from '../../src/state/resultStore';
import { APP_NAME } from '../../src/ui/theme';

jest.mock('expo-router', () => require('../helpers/routerMock'));
// カメラの部品は、`flowLook.engage()` を呼んだ流れ全体のテスト（Step 19）だけ偽物。ほかのテストは、本物のまま
jest.mock('../../src/ui/LookDetection', () => require('../helpers/flowLookHost'));

// Apple の公式のボタン（ネイティブの部品）の偽物。押すと onPress を呼ぶ（`apple-native-<種類>`。SIGN_IN = 0・CONTINUE = 1）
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

/** 画面に出ると困る言い方（要件 AC1.4.3・AC3.6.2）：「前の記録を戻す」と、そのなかま */
const OLD_PHRASE = /記録を戻/;

/* ---------- 本物の AccountService ＋ 偽物の窓口 ---------- */

const okReply = (data: unknown = {}) => ({ type: 'json' as const, status: 200, body: { ok: true, data } });
const errReply = (kind: string, status = 200) => ({ type: 'json' as const, status, body: { ok: false, error: { kind } } });
const SENT = { type: 'result' as const, status: 201 };
const NO_REPLY = { type: 'no_reply' as const };

async function open(h: AccountHarness) {
  await h.records.init();
  await h.account.checkOnOpen();
  await h.account.settled();
}

/** 匿名（セッションあり）で開いた端末 */
async function anonymous(): Promise<AccountHarness> {
  const h = createAccountHarness({ time: NOW });
  await h.putSession();
  await h.putState({ phase: 'anonymous', userId: USER_A, lastServerContactAt: NOW });
  await open(h);
  return h;
}

/** S0 の端末（初めて、または `session_lost`） */
async function welcomeDevice(phase: 'not_started' | 'session_lost' = 'not_started'): Promise<AccountHarness> {
  const h = createAccountHarness({ time: NOW });
  await h.putState(phase === 'session_lost' ? { phase: 'not_started', goneReason: 'session_lost' } : { phase: 'not_started' });
  await open(h);
  return h;
}

/** 送れていない記録を置く（送りは返事なしで止まる）。そのあと、送れる形に戻す */
async function keep(h: AccountHarness, ...ids: string[]): Promise<void> {
  h.table.onInsert = () => NO_REPLY;
  for (const id of ids) await h.records.saveRecord(record(id));
  h.table.onInsert = () => SENT;
}

const decide = (out: AccountOperation) => messageFor(readOperation(out).value);

/** 本物の AccountService の上に、S9 を出す（ボタンから、まとめる道の本物を通す） */
async function mountSettingsOnReal(h: AccountHarness) {
  const rig = createRig();
  const rendered = await render(
    <AppStateProvider
      services={{ ...rig.services, account: h.account }}
      speak={(t) => void rig.spoken.push(t)}
      appState={{ currentState: 'active', addEventListener: (_t, l) => rig.appState.addEventListener('change', l as never) }}
    >
      <SettingsScreen focusHandleOf={() => 3} />
    </AppStateProvider>,
  );
  await act(async () => undefined);
  await flush();
  return rendered;
}

describe('吉田さん：つなぎ先がすでに別の記録につながっているとき、記録がまとまる（B-03。US3.1）', () => {
  test('AC3.1.1 記録がある端末で、別の端末の記録につながった Google を選ぶと、この端末の記録が失われずにまとまる。終わりの文は新しい M29（「記録を戻しました」ではない）（自動の側だけ。実機（本物）が要る）', async () => {
    const h = await anonymous();
    await keep(h, 'r1', 'r2');
    const before = h.table.inserts.length; // 置いたときの、送れなかった試しは数えない
    let sentBeforeMerge: string[] = [];
    h.ops.reply = (op) => {
      if (op === 'merge_into_linked') sentBeforeMerge = h.table.inserts.slice(before).map((row) => row.client_id);
      return okReply({ target_user_id: USER_B, moved_count: 2, skipped_count: 0 });
    };
    h.auth.linkedProvider = 'google';
    const out = await h.account.restoreIntoLinked('google');
    expect(out).toEqual({ kind: 'restore_merge', status: 'succeeded', notice: 'restored' });
    // この端末の記録は、まとめる頼みの前に、2 件とも 1 回ずつ送り終えている（失われない・重ならない）
    expect([...sentBeforeMerge].sort()).toEqual(['r1', 'r2']);
    expect(h.table.inserts.slice(before).map((row) => row.client_id).sort()).toEqual(['r1', 'r2']);
    expect(h.records.pendingRecords()).toHaveLength(0);
    // まとめた先のアカウントになる。サインインを求めたのは 1 回だけ（OQ9）
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_B, linkedProvider: 'google', operationNote: undefined });
    expect(h.providers.calls).toEqual(['google']);
    // 出る文は、新しい M29
    expect(decide(out)).toEqual({ message: 'M29', tone: 'info', effect: 'show_linked' });
    expect(MESSAGES.M29).toBe('サインインして、記録をまとめました');
    expect(MESSAGES.M29).not.toMatch(OLD_PHRASE);
  });

  test('AC3.1.1 画面（S9）から：「記録を守る」を押すだけで、確認なしにまとめが進み、終わると新しい M29 が出てつないだ図になる', async () => {
    const h = await anonymous();
    await keep(h, 'r1');
    await mountSettingsOnReal(h);
    h.auth.linkedProvider = 'google'; // まとめたあとの Auth のつながり（開く前に置くと、開いたときの確かめで、もうつながっていると読まれる）
    expect(screen.getByText(ACCOUNT_TEXT.protectBoth)).toBeTruthy();
    // 知らせる文（OQ7）：この端末の記録もまとめることが、押す前の説明に書いてある
    expect(ACCOUNT_TEXT.protectBoth).toContain('この端末の記録も、そのアカウントにまとめます');
    await fireEvent.press(screen.getByTestId('settings-account-protect-google'));
    await flush(60);
    expect(screen.queryByTestId('s9a-box')).toBeNull(); // 確認は出さない
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_B });
    expect(screen.getByTestId('settings-account-result')).toHaveTextContent(MESSAGES.M29);
    expect(screen.getByText(ACCOUNT_TEXT.linkedGoogle)).toBeTruthy();
    expect(h.records.pendingRecords()).toHaveLength(0);
  });

  test('AC3.1.2 まとめの前に記録を送れない（つながらない）：まとめる頼みを送らず、記録は端末に残る。出る文は M8（通信の確かめ）', async () => {
    const h = await anonymous();
    await keep(h, 'r1');
    h.table.onInsert = () => NO_REPLY; // 送りが通らない
    const out = await h.account.restoreIntoLinked('google');
    expect(out).toEqual({ kind: 'restore_merge', status: 'failed', error: { kind: 'network' } });
    expect(h.ops.calls.map((c) => c.op)).not.toContain('merge_into_linked');
    expect(h.records.pendingRecords()).toHaveLength(1); // この端末の記録は残る
    expect(h.account.state()).toMatchObject({ phase: 'anonymous', userId: USER_A });
    expect(decide(out)).toEqual({ message: 'M8', tone: 'error', effect: 'stay' });
  });

  test('AC3.1.2 まとめの途中で返事がない（通信がなくなる）：状態は匿名のまま・メモは「決まらない」で残る（今までどおり）。出る文は M8', async () => {
    const h = await anonymous();
    await keep(h, 'r1');
    h.ops.reply = (op) => (op === 'merge_into_linked' ? NO_REPLY : okReply());
    const out = await h.account.restoreIntoLinked('google');
    expect(out).toEqual({ kind: 'restore_merge', status: 'failed', error: { kind: 'network' } });
    expect(h.account.state()).toMatchObject({ phase: 'anonymous', userId: USER_A, operationNote: { kind: 'merge', state: 'unsettled' } });
    expect(h.table.inserts.map((row) => row.client_id)).toContain('r1'); // 記録は、頼みの前に送り終えている
    expect(decide(out).message).toBe('M8');
  });

  test('AC3.1.2 サーバーの失敗・続きが要る（incomplete）：失敗の種類は今までどおりで、出る文は新しい M9（「記録を戻せませんでした」ではない）', async () => {
    const h = await anonymous();
    h.ops.reply = (op) => (op === 'merge_into_linked' ? errReply('server_error', 500) : okReply());
    const serverFail = await h.account.restoreIntoLinked('google');
    expect(serverFail).toEqual({ kind: 'restore_merge', status: 'failed', error: { kind: 'server_error' } });
    expect(decide(serverFail)).toEqual({ message: 'M9', tone: 'error', effect: 'stay' });
    expect(h.account.state()).toMatchObject({ phase: 'anonymous', operationNote: { kind: 'merge', state: 'unsettled' } });

    const again = await anonymous();
    again.ops.reply = (op) => (op === 'merge_into_linked' ? errReply('incomplete') : okReply());
    const incomplete = await again.account.restoreIntoLinked('google');
    expect(incomplete).toEqual({ kind: 'restore_merge', status: 'failed', error: { kind: 'incomplete' } });
    expect(again.account.state().operationNote).toMatchObject({ kind: 'merge', state: 'unsettled', needsContinue: true });
    expect(decide(incomplete).message).toBe('M9');

    expect(MESSAGES.M9).toBe('サインインして記録をまとめられませんでした。もう一度お試しください');
    expect(MESSAGES.M9).not.toMatch(OLD_PHRASE);
  });

  test('AC3.1.3 どの記録にもつながっていない Google：まとめずに、この端末のアカウントにつながる。サインインは 1 回。出る文は新しい M6', async () => {
    const h = await anonymous();
    await keep(h, 'r1');
    h.ops.reply = (op) => (op === 'merge_into_linked' ? errReply('not_linked') : okReply());
    h.auth.linkedProvider = 'google';
    const out = await h.account.restoreIntoLinked('google');
    expect(out).toEqual({ kind: 'restore_merge', status: 'succeeded', notice: 'linked_no_records' });
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_A, linkedProvider: 'google', operationNote: undefined }); // この端末のアカウントのまま
    expect(h.auth.idTokenCalls.map((c) => c.op)).toEqual(['link']); // まとめ先へのサインインはしない
    expect(h.providers.calls).toEqual(['google']); // サインインの画面は 1 回
    expect(decide(out)).toEqual({ message: 'M6', tone: 'info', effect: 'show_linked' });
    expect(MESSAGES.M6).toBe('サインインして、この端末の記録をこのアカウントにつなぎました');
    expect(MESSAGES.M6).not.toMatch(OLD_PHRASE);
  });
});

describe('吉田さん：続きが要るまとめが、行き止まりにならない（B-03。US3.2）', () => {
  test('AC3.2.1 続きが要るメモが残った端末：「記録を守る」を押すと、そのまとめの続きが進む（M10 が出続けない）。つなぐ道（link）は incomplete で行き止まりだが、S9 は通らない', async () => {
    const first = await anonymous();
    first.ops.reply = (op) => (op === 'merge_into_linked' ? errReply('incomplete') : okReply());
    expect(await first.account.restoreIntoLinked('google')).toEqual({ kind: 'restore_merge', status: 'failed', error: { kind: 'incomplete' } });
    const next = reopen(first);
    await open(next);
    expect(next.account.state()).toMatchObject({ phase: 'anonymous', userId: USER_A, operationNote: { kind: 'merge', needsContinue: true } });
    // 昔の S9 のつなぐ道（link）は、続きが要るメモがあると断る（M10 が出続ける行き止まり）。S9 のボタンは、これを通らない
    const deadEnd = await next.account.link('google');
    expect(deadEnd).toEqual({ kind: 'link', status: 'failed', error: { kind: 'incomplete' } });
    expect(decide(deadEnd).message).toBe('M10');
    // 同じ「記録を守る」の道（restoreIntoLinked）は、メモがあっても進む
    next.auth.linkedProvider = 'google';
    const out = await next.account.restoreIntoLinked('google');
    expect(out).toEqual({ kind: 'restore_merge', status: 'succeeded', notice: 'restored' });
    expect(next.account.state()).toMatchObject({ phase: 'linked', userId: USER_B, operationNote: undefined });
    expect(decide(out).message).toBe('M29');
  });

  test('AC3.2.1 画面（S9）から：続きが要るメモが残った端末で「記録を守る」を押すと、本物のまとめる道を通って、まとめが済む（自動の側だけ。実機（本物）が要る）', async () => {
    const first = await anonymous();
    first.ops.reply = (op) => (op === 'merge_into_linked' ? errReply('incomplete') : okReply());
    await first.account.restoreIntoLinked('google');
    const next = reopen(first);
    await open(next);
    await mountSettingsOnReal(next);
    next.auth.linkedProvider = 'google'; // まとめたあとの Auth のつながり（開いたあとに置く）
    expect(next.account.state().operationNote).toMatchObject({ needsContinue: true });
    await fireEvent.press(screen.getByTestId('settings-account-protect-google'));
    await flush(60);
    expect(next.ops.calls.map((c) => c.op)).toContain('merge_into_linked');
    expect(next.account.state()).toMatchObject({ phase: 'linked', userId: USER_B, operationNote: undefined });
    expect(screen.getByTestId('settings-account-result')).toHaveTextContent(MESSAGES.M29);
    expect(screen.queryByText(MESSAGES.M10)).toBeNull(); // 「つなげませんでした」は出ない
    expect(next.providers.calls).toEqual(['google']); // サインインの画面は 1 回
  });
});

describe('吉田さん：同じメールが別のプロバイダにあって、まとめられないとき、どうすればよいか分かる（B-02。US3.3）', () => {
  const emailExists = { type: 'error' as const, status: 422, code: 'email_exists' };

  test('AC3.3.1 Auth の email_exists は、サインインする 2 つの道（つなぐ・サインイン）で、専用の種類になる。ほかの道では専用にしない', () => {
    expect(mapAuth('link_identity', emailExists)).toEqual({ type: 'kind', kind: 'email_exists' });
    expect(mapAuth('id_token_sign_in', emailExists)).toEqual({ type: 'kind', kind: 'email_exists' });
    expect(mapAuth('refresh', emailExists)).not.toEqual({ type: 'kind', kind: 'email_exists' });
    expect(mapAuth('anonymous_sign_in', emailExists)).not.toEqual({ type: 'kind', kind: 'email_exists' });
  });

  test('AC3.3.1 S9（まとめ先がなく、つなぐ段で email_exists）：失敗の種類は email_exists。出る文は M63（もう一度お試しください、ではない）。記録は動かない', async () => {
    const h = await anonymous();
    await keep(h, 'r1');
    h.ops.reply = (op) => (op === 'merge_into_linked' ? errReply('not_linked') : okReply());
    h.auth.linkResult = () => ({ reply: emailExists });
    const out = await h.account.restoreIntoLinked('google');
    expect(out).toEqual({ kind: 'restore_merge', status: 'failed', error: { kind: 'email_exists' } });
    expect(h.account.state()).toMatchObject({ phase: 'anonymous', userId: USER_A });
    expect(decide(out)).toEqual({ message: 'M63', tone: 'error', effect: 'stay' });
  });

  test('AC3.3.1 S0（サインインで email_exists）と、つなぐ（link）も、同じ M63', async () => {
    const welcome = await welcomeDevice();
    welcome.ops.reply = (op) => (op === 'check_linked' ? okReply({ linked: true }) : okReply());
    welcome.auth.idTokenSignInResult = () => ({ reply: emailExists });
    const s0 = await welcome.account.restoreFromWelcome('google');
    expect(s0).toEqual({ kind: 'restore_welcome', status: 'failed', error: { kind: 'email_exists' } });
    expect(decide(s0)).toEqual({ message: 'M63', tone: 'error', effect: 'stay' });
    expect(welcome.account.state().phase).toBe('not_started');

    const device = await anonymous();
    device.auth.linkResult = () => ({ reply: emailExists });
    const link = await device.account.link('google');
    expect(link).toEqual({ kind: 'link', status: 'failed', error: { kind: 'email_exists' } });
    expect(decide(link).message).toBe('M63');
  });

  test('AC3.3.1 M63 の文：そうなったこと（同じメールのアカウントが別のサインインにある）と、どうすればよいか（最初に使ったサインインで）が書いてあり、押し直しても直らないと分かる。M8・M9・M10 とは別の文', () => {
    expect(MESSAGES.M63).toContain('同じメールのアカウントが');
    expect(MESSAGES.M63).toContain('もうあります');
    expect(MESSAGES.M63).toContain('押し直しても');
    expect(MESSAGES.M63).toContain('最初に使ったサインインで、サインインしてください');
    expect(new Set([MESSAGES.M63, MESSAGES.M8, MESSAGES.M9, MESSAGES.M10]).size).toBe(4);
    expect(MESSAGES.M63).not.toMatch(/もう一度お試しください/);
  });

  test('AC3.3.1 画面：S9 の「記録を守る」・S0 のサインインで email_exists が返ると、M63 が出る（自動の側だけ。本物の Auth の返事の形は実機（本物）が要る）', async () => {
    const rig = createRig();
    await mountSettings(rig);
    rig.account.nextResult('restore_merge', { kind: 'restore_merge', status: 'failed', error: { kind: 'email_exists' } } as unknown as AccountOperation);
    await fireEvent.press(screen.getByTestId('settings-account-protect-google'));
    await flush();
    expect(screen.getByTestId('settings-account-result')).toHaveTextContent(MESSAGES.M63, { exact: false }); // 赤い文には、頭に印が付く
  });

  test('AC3.3.1 画面（S0）：サインインで email_exists が返ると、M63 が出る', async () => {
    const rig = createRig();
    await mountWelcome(rig);
    rig.account.nextResult('restore_welcome', { kind: 'restore_welcome', status: 'failed', error: { kind: 'email_exists' } } as unknown as AccountOperation);
    await fireEvent.press(screen.getByTestId('welcome-account-restore-google'));
    await flush();
    expect(screen.getByTestId('welcome-result')).toHaveTextContent(MESSAGES.M63, { exact: false });
  });

  test('AC3.3.2 email_exists ではない失敗（通信がない・サーバーの失敗・別のしるし）：今までの文のまま（M8・M9・M10）で、M63 には変わらない', async () => {
    // 通信がない
    const net = await anonymous();
    net.ops.reply = (op) => (op === 'merge_into_linked' ? errReply('not_linked') : okReply());
    net.auth.linkResult = () => ({ reply: { type: 'no_reply' } });
    const netOut = await net.account.restoreIntoLinked('google');
    expect(netOut).toEqual({ kind: 'restore_merge', status: 'failed', error: { kind: 'network' } });
    expect(decide(netOut).message).toBe('M8');

    // サーバーの失敗（つなぐの段）
    const server = await anonymous();
    server.ops.reply = (op) => (op === 'merge_into_linked' ? errReply('not_linked') : okReply());
    server.auth.linkResult = () => ({ reply: { type: 'error', status: 500, code: 'unexpected_failure' } });
    const serverOut = await server.account.restoreIntoLinked('google');
    expect(serverOut).toEqual({ kind: 'restore_merge', status: 'failed', error: { kind: 'server_error' } });
    expect(decide(serverOut).message).toBe('M9');

    // つなぐ（link）のそのほか・すでにつながっているしるし：M10
    const link = await anonymous();
    link.auth.linkResult = () => ({ reply: { type: 'error', status: 500, code: 'unexpected_failure' } });
    expect(decide(await link.account.link('google')).message).toBe('M10');
    const already = await anonymous();
    already.auth.linkResult = () => ({ reply: { type: 'error', status: 422, code: 'identity_already_exists' } });
    expect(decide(await already.account.link('google')).message).toBe('M10');

    // S0
    const welcome = await welcomeDevice();
    welcome.ops.reply = (op) => (op === 'check_linked' ? okReply({ linked: true }) : okReply());
    welcome.auth.idTokenSignInResult = () => ({ reply: { type: 'error', status: 500, code: 'unexpected_failure' } });
    expect(decide(await welcome.account.restoreFromWelcome('google')).message).toBe('M9');
  });
});

describe('吉田さん：消された記録の知らせが、戻ると約束しない（B-04。US3.4）', () => {
  test('AC3.4.1 M36：「記録に入れる」と約束せず、サインインして記録がなければ M5 になることと食い違わない言い方（「記録がある場合は、続きから使えます」）', async () => {
    const m36 = WELCOME_TEXT.M36;
    expect(m36).toBe('もう一度サインインしてください。記録がある場合は、続きから使えます');
    expect(m36).not.toMatch(/入れます|戻せ|戻し|前の記録/);
    expect(m36).toContain('記録がある場合は'); // 「ある場合」だけ。ない場合は M5
    expect(goneReasonLine('session_lost')).toBe(m36);
    // M5 との食い違い：サインインして記録がなければ、M5（記録がない）が出る（今までどおり）
    const h = await welcomeDevice('session_lost');
    h.ops.reply = (op) => (op === 'check_linked' ? okReply({ linked: false }) : okReply());
    const out = await h.account.restoreFromWelcome('google');
    expect(decide(out)).toEqual({ message: 'M5', tone: 'error', effect: 'stay' });
    expect(MESSAGES.M5).toContain('記録がありません');
  });

  test('AC3.4.1 画面（S0）：ログインの期限が切れたあとの S0 に、M36 が出る。M35（まとめ済み）も、ボタンの名前を指さない', async () => {
    const rig = createRig();
    await mountWelcome(rig, { view: { goneReason: 'session_lost' } });
    expect(screen.getByTestId('welcome-reason')).toHaveTextContent(WELCOME_TEXT.M36);
    expect(WELCOME_TEXT.M35).toBe('記録はまとめてあります。もう一度サインインしてください');
    expect(WELCOME_TEXT.M35).not.toMatch(/『|』|前の記録/);
  });
});

describe('吉田さん：新しい端末の最初の画面で、前に使っていたアカウントで入れる（B-03。US3.5）', () => {
  test('AC3.5.1 S0 の見出し・前の 1 行・ボタンの文：「前の記録を戻す」を含まず、記録があるように約束しない（「Google でサインイン」）。Apple の公式のボタンは SIGN_IN（自動の側だけ。実機（本物）が要る）', async () => {
    const rig = createRig();
    await mountWelcome(rig);
    expect(screen.getByText('前に使っていたアカウントで入る')).toBeTruthy();
    expect(screen.getByText('前に Apple・Google でサインインしていた方（新しい端末や、入れ直したあと）：')).toBeTruthy();
    expect(screen.getByText('Google でサインイン')).toBeTruthy();
    expect(screen.getByTestId('apple-native-0')).toBeTruthy(); // SIGN_IN
    expect(screen.queryByTestId('apple-native-1')).toBeNull();
    expect(JSON.stringify(screen.toJSON())).not.toMatch(OLD_PHRASE);
    expect(ACCOUNT_TEXT.signIn.google).not.toMatch(/記録/); // 押す前に、記録の有無を約束しない
  });

  test('AC3.5.1 Android の S0：Google だけ。前の 1 行も「Google」だけ。M30 は新しい言い方（S0 にだけ残る）', async () => {
    const rig = createRig({ platform: 'android' });
    await mountWelcome(rig, { providers: ['google'] });
    expect(screen.getByText('前に Google でサインインしていた方（新しい端末や、入れ直したあと）：')).toBeTruthy();
    expect(screen.getByText(ACCOUNT_TEXT.M30)).toBeTruthy();
    expect(ACCOUNT_TEXT.M30).toBe('Apple でサインインした記録は、Android では使えません。');
    expect(JSON.stringify(screen.toJSON())).not.toMatch(OLD_PHRASE);
  });

  test('AC3.5.2 S0 で記録がないアカウントでサインインした：今までどおり M5（記録がありません）。状態は前のまま（サービスの流れは変えない）', async () => {
    const h = await welcomeDevice();
    h.ops.reply = (op) => (op === 'check_linked' ? okReply({ linked: false }) : okReply());
    const out = await h.account.restoreFromWelcome('google');
    expect(out).toEqual({ kind: 'restore_welcome', status: 'failed', error: { kind: 'not_linked' } });
    expect(h.auth.idTokenCalls).toEqual([]); // Auth にはサインインしない
    expect(h.account.state().phase).toBe('not_started');
    expect(decide(out)).toEqual({ message: 'M5', tone: 'error', effect: 'stay' });
  });

  test('AC3.5.2 画面（S0）：サインインが not_linked で終わると、M5 が出る', async () => {
    const rig = createRig();
    await mountWelcome(rig);
    rig.account.nextResult('restore_welcome', { kind: 'restore_welcome', status: 'failed', error: { kind: 'not_linked' } } as unknown as AccountOperation);
    await fireEvent.press(screen.getByTestId('welcome-account-restore-google'));
    await flush();
    expect(screen.getByTestId('welcome-result')).toHaveTextContent(MESSAGES.M5, { exact: false });
  });

  test('AC3.5.3 S0 で記録があるアカウントでサインインした：今までどおり、そのアカウントに入る（linked・文なしで S2 へ）。置いていた記録は、そのアカウントのものとして送られる（自動の側だけ。実機（本物）が要る）', async () => {
    const h = await welcomeDevice('session_lost');
    await keep(h, 'old1');
    h.ops.reply = (op) => (op === 'check_linked' ? okReply({ linked: true }) : okReply());
    h.auth.linkedProvider = 'google';
    const out = await h.account.restoreFromWelcome('google');
    expect(out).toEqual({ kind: 'restore_welcome', status: 'succeeded' });
    await h.account.settled();
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_B, linkedProvider: 'google', goneReason: undefined });
    expect(h.table.inserts.map((row) => row.client_id)).toContain('old1');
    expect(decide(out)).toEqual({ tone: 'none', effect: 'to_home' });
    // 送ったしるしは、ふつうのサインインのしるし（この端末の記録の有無を、しるしに載せない）
    expect(h.ops.calls[0]).toMatchObject({ op: 'check_linked', body: { provider: 'google', id_token: SECRET_ID_TOKEN } });
  });
});

describe('吉田さん：案内の言い方が、端末が壊れた場合にも、複数の端末で使う場合にも通じる（B-03。US3.6）', () => {
  /** 0.3.1 で言い方を変えた文の一覧（要件 FR1.4。M63 を含む）。画面に出る名前を指す文だけを、名前の確かめに使う */
  const CHANGED = {
    M3: ACCOUNT_TEXT.M3,
    M6: MESSAGES.M6,
    M9: MESSAGES.M9,
    M13: RECORDS_TEXT.M13,
    M29: MESSAGES.M29,
    M30: ACCOUNT_TEXT.M30,
    M35: WELCOME_TEXT.M35,
    M36: WELCOME_TEXT.M36,
    M42: MESSAGES.M42,
    M54: WELCOME_TEXT.M54,
    M63: MESSAGES.M63,
    protectBoth: ACCOUNT_TEXT.protectBoth,
    protectGoogleOnly: ACCOUNT_TEXT.protectGoogleOnly,
    restoreHeading: ACCOUNT_TEXT.restoreHeading,
    restoreLeadBoth: WELCOME_TEXT.restoreLead.both,
    restoreLeadGoogleOnly: WELCOME_TEXT.restoreLead.googleOnly,
  } as const;

  /** 文が「」で指している名前（画面の見出し・ボタンの名前） */
  const quoted = (text: string) => [...text.matchAll(/「([^」]+)」/g)].map((m) => m[1]);

  test('AC3.6.1 文が指している名前は、S0・S9 に実際に出る名前と同じ（M13 は S9 の見出し「アカウント」を指す。画面にない名前を案内する文がない）', async () => {
    // S0・S9 に実際に出る名前
    const rig = createRig();
    const settings = await mountSettings(rig);
    const s9Names = [ACCOUNT_TEXT.protectHeading, 'アカウント', ACCOUNT_TEXT.deleteButton];
    for (const name of s9Names) expect(screen.getAllByText(name).length).toBeGreaterThan(0);
    await settings.unmount();
    const welcome = await mountWelcome(createRig());
    const s0Names = [WELCOME_TEXT.start, ACCOUNT_TEXT.restoreHeading];
    for (const name of s0Names) expect(screen.getAllByText(name).length).toBeGreaterThan(0);
    await welcome.unmount();
    const shown = new Set([...s9Names, ...s0Names]);

    for (const [id, text] of Object.entries(CHANGED)) {
      for (const name of quoted(text)) expect({ id, name, shown: shown.has(name) }).toEqual({ id, name, shown: true });
    }
    // M13 は、S9 の見出しを指している
    expect(quoted(RECORDS_TEXT.M13)).toEqual(['アカウント']);
  });

  test('AC3.6.1 S6 が空のときの M13：新しい文が出る（S9 にない名前「前の記録を戻す」を案内しない）', async () => {
    await mountRecords(createRig(), { ok: true, records: [] });
    expect(screen.getByTestId('records-M13')).toHaveTextContent('アプリを入れ直した方は、設定の「アカウント」で、前に使っていた Apple・Google のアカウントでサインインできます。');
  });

  test('AC3.6.1 M54（片付け中の帯）：新しい言い方（「前に使っていたアカウントで入ることもできません」）で画面に出る', async () => {
    const rig = createRig();
    await mountWelcome(rig, { view: { cleanupPending: true } });
    expect(screen.getByTestId('welcome-M54')).toHaveTextContent(
      '前に使っていたアカウントの処理が、途中で止まっています。終わるまで、新しくはじめることも、前に使っていたアカウントで入ることもできません。インターネットにつなぐと、自動で進みます。つないでも進まないときは、アプリを終了して、開き直してください。ふだんの遊びには、インターネットは要りません。',
    );
  });

  test('AC3.6.1 新しい文の正確な言い方（計画の「画面の文の案」のとおり）', () => {
    expect(MESSAGES.M42).toBe('いまはサインインできません。1 時間ほどたってから、もう一度お試しください');
    expect(ACCOUNT_TEXT.M3).toBe('サインインして、記録をまとめています');
    expect(ACCOUNT_TEXT.protectBoth).toBe(
      'アプリを消したときや端末を替えたときに、同じ記録を使うには、Apple か Google のアカウントでサインインしておいてください。ほかの端末ですでにサインインしているアカウントなら、この端末の記録も、そのアカウントにまとめます。',
    );
    expect(ACCOUNT_TEXT.protectGoogleOnly).toBe(
      'アプリを消したときや端末を替えたときに、同じ記録を使うには、Google のアカウントでサインインしておいてください。ほかの端末ですでにサインインしているアカウントなら、この端末の記録も、そのアカウントにまとめます。',
    );
    expect(ACCOUNT_TEXT.signIn.google).toBe('Google でサインイン');
    expect(ACCOUNT_TEXT.restoreHeading).toBe('前に使っていたアカウントで入る');
    expect(WELCOME_TEXT.restoreLead.both).toBe('前に Apple・Google でサインインしていた方（新しい端末や、入れ直したあと）：');
    expect(RECORDS_TEXT.M13).toBe('アプリを入れ直した方は、設定の「アカウント」で、前に使っていた Apple・Google のアカウントでサインインできます。');
  });

  test('AC3.6.1 M7（つなぎ先がすでに別の記録につながっている）は出さない：link の already_linked は、そのほかの M10。表に M7 がない', () => {
    expect(Object.keys(MESSAGES)).not.toContain('M7');
    const decision = messageFor({ kind: 'link', status: 'failed', errorKind: 'already_linked', notice: 'none' });
    expect(decision).toEqual({ message: 'M10', tone: 'error', effect: 'stay' });
  });

  test('AC3.6.2 一覧の全部の文に、「前の記録を戻す」（端末が壊れた場合にしか通じない言い方）がない。画面の文字の全部を走査しても、見つからない（自動の側。言い方は、人間の確認が要る）', () => {
    for (const [id, text] of Object.entries(CHANGED)) {
      expect({ id, bad: OLD_PHRASE.test(text) || /前の記録/.test(text) }).toEqual({ id, bad: false });
    }
    expect(findInAppTexts(/前の記録を戻|記録を戻しました|記録を戻せません/)).toEqual([]);
  });
});

// ======================================================================
// Step 19：流れ全体（US3.7。AC3.7.1・AC3.7.2）。本物の AccountService・RecordSync（偽のサーバー）・設定の保存・画面・遊びの状態を通す
// ======================================================================

describe('吉田さん：新しい端末で、前のアカウントに入り、遊んで、前の記録と今の記録が続けて並ぶ（US3.7）', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    clearLatestResult();
    flowLook.engage();
  });
  afterEach(() => {
    flowLook.reset();
    jest.useRealTimers();
  });

  const advance = async (ms: number) =>
    act(async () => {
      jest.advanceTimersByTime(ms);
    });
  const press = async (id: string) => {
    await fireEvent.press(screen.getByTestId(id));
    await act(async () => flush(60));
  };
  const SEC = 1000;

  /** 新しい端末（S0）。サーバー側：Google につながったアカウントに、前の端末の記録が 5 回分ある */
  async function newDeviceWithFiveRecords() {
    const h = await firstInstall();
    h.ops.reply = (op) => (op === 'check_linked' ? okReply({ linked: true }) : okReply());
    h.auth.linkedProvider = 'google';
    h.table.server = [5, 4, 3, 2, 1].map((day) => playRecord(`old${day}`, day, day * 60 * SEC)); // 新しい順
    serveInsertedRecords(h);
    return h;
  }

  test('AC3.7.1 S0 で記録が 5 回分あるアカウントでサインイン → ホーム → 遊ぶ（ネコの写真を 3 枚、順に映す）→ 飼い主メニューで終える → 結果 → 記録の画面：前の 5 回分と、今の 1 回分が、続けて並ぶ（自動の側だけ。実機（本物）が要る）', async () => {
    const h = await newDeviceWithFiveRecords();
    // U4：カメラを使う遊び（ネコの写真を映す）。設定のカメラが ON の端末（初めは OFF で、1〜10 回目はカメラを使わない）
    await mountFlow(createFlow({ account: h, settings: await cameraOnSettings() }));

    // S0：前に使っていたアカウントで入る（Google）→ ホームへ。文は出さない（今までどおり）
    expect(screen.getByTestId('welcome-start')).toBeTruthy();
    await press('welcome-account-restore-google');
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_B, linkedProvider: 'google' });
    expect(screen.queryByTestId('welcome-start')).toBeNull();
    expect(screen.getByTestId('home-play')).toBeTruthy();
    expect(h.providers.calls).toEqual(['google']); // サインインは 1 回だけ

    // ホーム → 遊ぶ前に → 遊び
    await press('home-play');
    await press('guide-start-button');
    expect(currentPath()).toBe('/play');
    await drawStroke(screen.getByTestId('play-field'), lineStroke(), 1);
    // ネコの写真を 3 枚、順に映す（3 秒ずつ見て、写真を入れかえる間は 1 秒、見えない）
    for (let cat = 1; cat <= 3; cat += 1) {
      for (let i = 0; i < 3; i += 1) {
        await act(async () => lookHost.set(running('looking', 'absent', Date.now())));
        await advance(SEC);
      }
      if (cat < 3) {
        await act(async () => lookHost.set(running('absent', 'absent', Date.now())));
        await advance(SEC);
      }
    }
    await drawStroke(screen.getByTestId('play-field'), alphaStroke(), 2);
    await press('owner-menu-end-button');
    expect(currentPath()).toBe('/result');
    const result = getLatestResult();
    const clientId = result?.recorded ? result.record.clientId : '';
    expect(result).toMatchObject({ recorded: true, endReason: 'owner', record: { cameraUsed: true } });
    expect(result?.recorded && result.record.catDurationMs).toBeGreaterThan(0);

    // 結果の「α」でホームへ → 記録の画面
    await drawStroke(screen.getByTestId('result-screen'), alphaStroke(), 3);
    await act(async () => flush(60));
    await press('home-records');
    await act(async () => flush(60));
    const rows = screen.getAllByTestId(/^records-item-/).map((row) => row.props.testID as string);
    // 新しい順：今の 1 回分が先頭、そのあとに前の端末の 5 回分が続く。前の記録は、失われず・重ならない
    expect(rows).toEqual([`records-item-srv-${clientId}`, 'records-item-old5', 'records-item-old4', 'records-item-old3', 'records-item-old2', 'records-item-old1']);
    expect(screen.queryByTestId('records-error')).toBeNull();
    expect(h.table.inserts.map((row) => row.client_id)).toEqual([clientId]); // 送ったのは、今の 1 回分だけ（前の記録は送り直さない）
    expect(h.records.pendingRecords()).toHaveLength(0);
  });

  test('AC3.7.2 S0 のサインインで通信がない：「つながりませんでした…」（M8）が出て、S0 のまま（状態は前のまま・Auth には進まない）。通信が戻っても、自動では進まない。もう一度押すと、前の記録に入れる（自動の側だけ。実機（本物）が要る）', async () => {
    const h = await newDeviceWithFiveRecords();
    h.ops.reply = () => NO_REPLY; // 通信がない
    const flow = createFlow({ account: h });
    await mountFlow(flow);

    await press('welcome-account-restore-google');
    expect(screen.getByTestId('welcome-result')).toHaveTextContent(MESSAGES.M8, { exact: false });
    expect(MESSAGES.M8).toBe('つながりませんでした。通信を確かめて、もう一度お試しください');
    expect(screen.getByTestId('welcome-start')).toBeTruthy(); // S0 のまま
    expect(screen.queryByTestId('home-play')).toBeNull();
    expect(h.account.state().phase).toBe('not_started'); // 状態は前のまま
    expect(h.auth.idTokenCalls).toEqual([]); // Auth にはサインインしていない

    // 通信が戻っても、自動では進まない（S0 のまま）
    h.ops.reply = (op) => (op === 'check_linked' ? okReply({ linked: true }) : okReply());
    await act(async () => flow.rig.net.setOnline(false));
    await act(async () => flow.rig.net.setOnline(true));
    await act(async () => flush(80));
    await advance(60 * SEC);
    expect(h.account.state().phase).toBe('not_started');
    expect(screen.getByTestId('welcome-start')).toBeTruthy();

    // もう一度押すと、前の記録に入れる（ホームの側。前の記録の画面に 5 回分）
    await press('welcome-account-restore-google');
    expect(h.account.state()).toMatchObject({ phase: 'linked', userId: USER_B });
    expect(screen.getByTestId('home-play')).toBeTruthy();
    await press('home-records');
    await act(async () => flush(60));
    expect(screen.getAllByTestId(/^records-item-/)).toHaveLength(5);
  });
});

// ======================================================================
// Step 20：読み上げ（AC3.6.3）。新しい文・名前を変えたボタン・見出し（B-02 の新しい文・S0・S9）を、本物の画面の部品に出して、
// 読み上げに渡る文字（accessibilityLabel があればそれ。なければ中の文字）が、見える文字と同じこと、ボタンが「ボタン」の役割と 44 pt 以上の押せる範囲を持つことを見る。
// 本物の VoiceOver・TalkBack の読み方は、偽物では確かめられない（自動の側だけ。実機（本物）が要る）。Apple の公式のボタンは、文をシステムが出すので、種類（SIGN_IN）だけ見る
// ======================================================================

describe('吉田さん：新しい文・名前を変えたボタン・見出しが、読み上げに画面と同じ文字で渡り、ボタンはボタンとして読まれる（B-02・B-03。AC3.6.3）', () => {
  /** 文（`Text`）：読み上げに渡る文字が見える文字と同じ（まちがいの文は、`ErrorMessage` の「エラー：」だけが頭に付く）。切れる持ち物がない */
  function sameAsOnScreen(sentence: string, options: { error?: boolean } = {}) {
    const found = screen.getAllByText(sentence);
    for (const el of found) {
      expect({ sentence, spoken: squash(spokenFor(el)) }).toEqual({ sentence, spoken: squash(options.error ? `エラー：${sentence}` : sentence) });
      expect({ sentence, risks: cropRisks(el) }).toEqual({ sentence, risks: [] });
    }
    return found[0];
  }
  function asHeading(text: string) {
    const el = sameAsOnScreen(text);
    expect({ text, role: roleOf(el) }).toEqual({ text, role: 'header' });
  }
  function asButton(id: string, label: string) {
    const el = screen.getByTestId(id);
    expect({ id, spoken: squash(spokenText(el)), visible: squash(visibleText(el)) }).toEqual({ id, spoken: label, visible: label });
    expect({ id, ...isTouchButton(el) }).toEqual({ id, button: true, tall: true, wide: true });
  }

  test('AC3.6.3 S0（iPhone・iPad）：見出し（アプリ名・「前に使っていたアカウントで入る」）は見出しとして読まれ、「はじめる」と「Google でサインイン」はボタン。Apple の公式のボタンは SIGN_IN（自動の側だけ。実機（本物）が要る）', async () => {
    await mountWelcome(createRig());
    asHeading(APP_NAME);
    asHeading(ACCOUNT_TEXT.restoreHeading);
    sameAsOnScreen(WELCOME_TEXT.restoreLead.both);
    asButton('welcome-start', WELCOME_TEXT.start);
    asButton('welcome-account-restore-google', ACCOUNT_TEXT.signIn.google);
    expect(screen.getByTestId('apple-native-0')).toBeTruthy(); // SIGN_IN（文はシステムが出す）
    expect(screen.queryByTestId('apple-native-1')).toBeNull(); // CONTINUE は出さない
  });

  test('AC3.6.3 S0（Android）：前の 1 行・M30 が、見える文字と同じ読み上げで渡る。ボタンは Google だけ', async () => {
    await mountWelcome(createRig({ platform: 'android' }), { providers: ['google'] });
    sameAsOnScreen(WELCOME_TEXT.restoreLead.googleOnly);
    sameAsOnScreen(ACCOUNT_TEXT.M30);
    asButton('welcome-account-restore-google', ACCOUNT_TEXT.signIn.google);
    expect(screen.queryByTestId('welcome-account-restore-apple')).toBeNull();
  });

  test('AC3.6.3 S9（匿名）：「記録を守る」は見出し、説明（protectBoth）・ボタン（Google でサインイン・記録とアカウントを消す）が、見える文字と同じ読み上げで渡り、ボタンはボタン', async () => {
    await mountSettings(createRig());
    asHeading('アカウント'); // S9 のまとまりの小見出し（見出し）。M13 が指す名前
    sameAsOnScreen(ACCOUNT_TEXT.protectHeading); // 「記録を守る」は、見出しの下の 1 行（今の作りでは見出しの役割は持たない。code-summary.md の気づいたこと。ここでは役割を決めない）
    sameAsOnScreen(ACCOUNT_TEXT.protectBoth);
    asButton('settings-account-protect-google', ACCOUNT_TEXT.signIn.google);
    asButton('settings-account-delete', ACCOUNT_TEXT.deleteButton);
    expect(screen.getByTestId('apple-native-0')).toBeTruthy();
  });

  test('AC3.6.3 S9（Android）：説明（protectGoogleOnly）が、見える文字と同じ読み上げで渡る。M30 は出ない', async () => {
    await mountSettings(createRig({ platform: 'android' }), { providers: ['google'] });
    sameAsOnScreen(ACCOUNT_TEXT.protectGoogleOnly);
    expect(screen.queryByText(ACCOUNT_TEXT.M30)).toBeNull();
  });

  test('AC3.6.3 B-02 の新しい文（M63）：S9・S0 のどちらでも、見える文字と同じ文が「エラー：」つきで読まれる。「!」の印は読み上げから外れ、役割は alert', async () => {
    const rigS9 = createRig();
    const s9 = await mountSettings(rigS9);
    rigS9.account.nextResult('restore_merge', { kind: 'restore_merge', status: 'failed', error: { kind: 'email_exists' } } as unknown as AccountOperation);
    await fireEvent.press(screen.getByTestId('settings-account-protect-google'));
    await flush();
    const onS9 = sameAsOnScreen(MESSAGES.M63, { error: true });
    expect(roleOf(onS9)).toBe('alert');
    await s9.unmount();

    const rigS0 = createRig();
    await mountWelcome(rigS0);
    rigS0.account.nextResult('restore_welcome', { kind: 'restore_welcome', status: 'failed', error: { kind: 'email_exists' } } as unknown as AccountOperation);
    await fireEvent.press(screen.getByTestId('welcome-account-restore-google'));
    await flush();
    const onS0 = sameAsOnScreen(MESSAGES.M63, { error: true });
    expect(roleOf(onS0)).toBe('alert');
    // 「!」の印は、読み上げの対象から外れている（「エラー：」の言葉が、その役を受け持つ）
    const markEl = screen.getByText('!', { includeHiddenElements: true });
    expect(markEl.props.accessibilityElementsHidden).toBe(true);
    expect(markEl.props.importantForAccessibility).toBe('no');
  });
});
