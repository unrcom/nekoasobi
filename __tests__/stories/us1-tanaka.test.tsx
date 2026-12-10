/**
 * 田中さん（初めて入れる）の流れから導いた受入基準のテスト（0.3.1。AC1.x）。
 * テストの名前に受入基準の番号を入れて、基準とテストを結ぶ。
 * 偽物が見せられるのは、値・呼び出し・文だけ。実機でしか分からない基準は、ここでは確かめない
 * （`code-summary.md` に「自動の側だけ。実機が要る」と書く）。
 */
import { act, fireEvent, renderHook, screen, within } from '@testing-library/react-native';
import { createAudioPlayer } from 'expo-audio';
import * as ScreenOrientation from 'expo-screen-orientation';
import { readFileSync } from 'fs';
import { join } from 'path';
import { AppState, Dimensions, StyleSheet } from 'react-native';

import GuideScreen from '../../app/guide';
import PlayScreen from '../../app/play';
import type { ListedRecord, ListRecordsResult } from '../../src/account/recordSyncTypes';
import {
  catTouch,
  elapsedAtMenuMs,
  elapsedMs,
  endByOwner,
  MENU_AUTO_CLOSE_MS,
  openMenu,
  outcomeOf,
  shiftAfterPause,
  startSession,
  tick,
} from '../../src/domain/playSession';
import * as domain from '../../src/domain/records';
import { PREY_KINDS } from '../../src/prey/kinds';
import { toyPalette } from '../../src/prey/kinds/palette';
import { orderStepNames, orderSummaryLine } from '../../src/shell/homeTexts';
import { RECORDS_TEXT, recordRowLabel } from '../../src/shell/recordsTexts';
import { PENDING_BLOCKED_TEXT } from '../../src/ui/PendingBanner';
import { formatAppVersion } from '../../src/ui/appVersion';
import { decideLayout, guideArrangement } from '../../src/ui/layout';
import { fontSize, MIN_TOUCH, spacing } from '../../src/ui/theme';
import { SAVE_STATUS_TEXT } from '../../src/ui/SaveStatus';
import { RETENTION_NOTICE_TEXT } from '../../src/ui/retentionNotice';
import { clearLatestResult, getLatestResult } from '../../src/state/resultStore';
import { drawStroke, makeHarness, renderWithApp } from '../helpers/appHarness';
import { mockRouter, resetRouter } from '../helpers/routerMock';
import { createHarness } from '../helpers/settingsHarness';
import { createRig, flush, mountHome, mountRecords, mountSettings, playRecord, VERSION_LABEL, withOrder } from '../helpers/storyMounts';
import { findInAppTexts, literalsOf, stringsIn } from '../helpers/screenTextScan';
import { alphaStroke, lineStroke } from '../fixtures/strokes';
import { flowLook } from '../helpers/flowLookHost';
import { cameraOnSettings, createFlow, currentPath, firstInstall, mountFlow } from '../helpers/flowHarness';
import { feed, running } from '../helpers/u8/fakeLookFeed';
import { lookHost } from '../helpers/u8/fakeLookHost';
import * as homeTexts from '../../src/shell/homeTexts';
import * as operationMessages from '../../src/shell/operationMessages';
import * as recordsTexts from '../../src/shell/recordsTexts';
import * as screenTexts from '../../src/shell/screenTexts';
import * as settingsTexts from '../../src/shell/settingsTexts';
import * as accountSection from '../../src/ui/AccountSection';
import { ACCOUNT_TEXT } from '../../src/ui/AccountSection';
import { MESSAGES } from '../../src/shell/operationMessages';
import { FREQUENT_GAP_LIMIT_MS, SOUND_BUDGET_PER_SEC, SOUND_WINDOW_MS, useToySounds } from '../../src/ui/useToySounds';
import { BACKGROUND_RESUME_WINDOW_MS } from '../../src/play/askingNow';
import { PENDING_KEY_V2 } from '../../src/account/policy';
import { defaults as settingsDefaults } from '../../src/settings';
import { createHarness as createRecordHarness } from '../helpers/account/recordHarness';
import { createU8AppState } from '../helpers/u8/fakeAppState';
import { TEST_CATALOG } from '../helpers/settingsHarness';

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

describe('田中さん：初めて入れた端末の背景は「白」（B-37。US1.6）', () => {
  test('AC1.6.1 設定の保存がない端末で読むと、背景は「白」（light）。遊びの色の組も、白い背景の組になる', async () => {
    const h = createHarness();
    const result = await h.store.loadSettings();
    expect(result.status).toBe('fresh');
    expect(result.notice).toBe(false);
    const { background } = result.settings.playPreferences;
    expect(background).toBe('light');
    // 遊びの画面は、この値で色の組を選ぶ。暗い組とは違う背景の色になる
    expect(toyPalette(background).background).not.toBe(toyPalette('dark').background);
    expect(toyPalette(background)).toEqual(toyPalette('light'));
  });

  test('AC1.6.1 初めの値のとき、背景以外の遊びの設定（上限 5 分・30 秒・10 秒・音オン）は、今までと同じ', async () => {
    const result = await createHarness().store.loadSettings();
    expect(result.settings.playPreferences).toEqual({
      playCapMinutes: 5,
      absentEndSeconds: 30,
      boredSeconds: 10,
      soundOn: true,
      background: 'light',
      cameraOn: false, // v0.4.0 U1：新しい項目（初め OFF）を見込みに足した（BR8.2）。今の 5 つの値は同じ
    });
  });
});

// ======================================================================
// Step 13：ホームの獲物の要約（B-06）と、記録の画面（B-05・B-08）
// ======================================================================

// v0.4.0 U3：要約は「獲物の順番：A → B → C」（最初の 3 段・4 段から「ほか ○ 段」）に変わった（BR3.2）。
// B-06 の性質（名前を並べ、数を二重に言わない）は、新しい要約でも守る。
describe('田中さん：ホームの獲物の要約（B-06。US1.6。v0.4.0 で「獲物の順番」の要約に変わった）', () => {
  test.each([
    [['mouse']],
    [['mouse', 'bird']],
    [['mouse', 'bird', 'kedama']],
  ])('AC1.6.2 獲物を %j（1・2・3 段）入れていると、ホームは全部の名前を「 → 」でつなぐ（「ほか」は付かない）', async (ids) => {
    await mountHome(createRig(), { settings: withOrder(ids) });
    const names = ids.map((id) => PREY_KINDS.find((k) => k.id === id)!.name); // 段の並びのまま
    expect(names).toHaveLength(ids.length);
    const expected = `獲物の順番：${names.join(' → ')}`;
    expect(screen.getByTestId('home-prey-summary').props.children).toBe(expected);
  });

  test('AC1.6.2 3 段のとき、たとえば「ネズミ → 小鳥 → けだま」の形になる（ほかの言い方が混ざらない）', async () => {
    await mountHome(createRig(), { settings: withOrder(['mouse', 'bird', 'kedama']) });
    expect(screen.getByTestId('home-prey-summary').props.children).toMatch(/^獲物の順番：[^→]+ → [^→]+ → [^→ ]+$/);
    expect(screen.getByTestId('home-prey-summary').props.children).not.toMatch(/ほか|種類/);
  });

  test('AC1.6.2 3 段までの文の作り方：名前の数 = 段の数（「ほか」なし）。0 段は文を出さない。名前は段ごとに出る（同じ種類が続いても）', () => {
    expect(orderSummaryLine(['紐', 'ネズミ'])).toBe('獲物の順番：紐 → ネズミ');
    expect(orderSummaryLine(['紐', '紐'])).toBe('獲物の順番：紐 → 紐');
    expect(orderSummaryLine([])).toBeUndefined();
    expect(orderStepNames(withOrder(['kedama', 'string', 'kedama']), PREY_KINDS)).toEqual(['けだま', '紐', 'けだま']);
  });
});

describe('田中さん：記録の画面から「まだ送っていません」と平均を外した（B-05・B-08。US1.7）', () => {
  const waiting: ListedRecord = { record: playRecord('w1', 5, 600_000), pendingOnDevice: true };
  const sentRow = (id: string, day: number, ms: number, memo: string | null = null): ListedRecord => ({
    record: playRecord(id, day, ms, { memo }),
    pendingOnDevice: false,
  });
  const ok = (records: ListedRecord[]): ListRecordsResult => ({ ok: true, records });

  test('AC1.7.1 送っていない記録がある記録の画面：「まだ送っていません」が、見える文字にも、読み上げにも出ない', async () => {
    await mountRecords(createRig(), ok([waiting, sentRow('r2', 2, 365_000)]));
    expect(screen.getByTestId('records-item-w1')).toBeTruthy();
    expect(screen.queryByText(/まだ送っていません/)).toBeNull();
    expect(screen.queryByTestId('records-pending-w1')).toBeNull();
    // 読み上げの文（行ごとのラベル）にも入らない。「日時、時間」だけを読む
    expect(screen.queryByLabelText(/まだ送っていません/)).toBeNull();
    const label = recordRowLabel(waiting.record, true);
    expect(label).not.toMatch(/送っていません/);
    expect(label).toMatch(/、10分00秒|、10分/);
    // 画面の行の読み上げ要素も、その文字
    expect(screen.getByLabelText(label)).toBeTruthy();
    expect('M14' in RECORDS_TEXT).toBe(false);
  });

  test('AC1.7.1 送れた行の読み上げは、今までどおり（内わけも読む）', () => {
    const row = sentRow('r2', 2, 365_000);
    const label = recordRowLabel(row.record, false);
    expect(label).toMatch(/ネコ 6分05秒・人間 0秒/);
    expect(label).not.toMatch(/送っていません/);
  });

  test.each([
    ['0 回', [] as ListedRecord[]],
    ['1 回', [sentRow('r1', 1, 445_000)]],
    ['2 回', [sentRow('r2', 2, 365_000), sentRow('r1', 1, 445_000)]],
    ['3 回', [sentRow('r3', 3, 750_000), sentRow('r2', 2, 365_000), sentRow('r1', 1, 445_000)]],
    ['5 回（古い記録を含む）', [1, 2, 3, 4, 5].map((n) => sentRow(`r${n}`, n, n * 60_000 + 1_000))],
  ])('AC1.7.2 記録が %s のとき、平均の行も「3回遊ぶと…」の文も出ない', async (_label, list) => {
    await mountRecords(createRig(), ok(list));
    expect(screen.queryByText(/3回遊ぶと|直近3回|平均/)).toBeNull();
    expect(screen.queryByTestId('records-average')).toBeNull();
    expect(screen.queryByLabelText(/平均/)).toBeNull();
    expect('averageNone' in RECORDS_TEXT).toBe(false);
    expect('averageLead' in RECORDS_TEXT).toBe(false);
  });

  test('AC1.7.2 ネコの時間が 0 の遊び（カメラなし・前の版の記録）を含んでも、平均は出ない。その行は一覧に残る', async () => {
    const noCamera: ListedRecord = {
      record: playRecord('nocam', 4, 180_000, { cameraUsed: false, catDurationMs: 0, humanDurationMs: 0 }),
      pendingOnDevice: false,
    };
    const legacy: ListedRecord = {
      record: playRecord('legacy', 3, 300_000, { isLegacyRecord: true, elapsedMs: null, cameraUsed: null, catDurationMs: 0, humanDurationMs: 0 }),
      pendingOnDevice: false,
    };
    await mountRecords(createRig(), ok([noCamera, legacy, sentRow('r2', 2, 365_000), sentRow('r1', 1, 445_000)]));
    expect(screen.queryByText(/平均/)).toBeNull();
    expect(screen.getByTestId('records-no-split-nocam')).toBeTruthy();
    expect(screen.getByTestId('records-legacy-legacy')).toBeTruthy();
  });

  test('AC1.7.2 平均を計算する関数そのものが、もうない（記録の画面は、記録の一覧のほかに何も計算しない）', async () => {
    expect('recentAverageMs' in domain).toBe(false);
    expect('RECENT_AVERAGE_COUNT' in domain).toBe(false);
  });

  test('AC1.7.3 平均以外の表示は今までどおり：一覧の並び・遊んだ時間・メモ・内わけ・上限の行・M43 の説明の文', async () => {
    const capped: ListedRecord = { record: playRecord('capped', 4, 300_000, { cappedAtMinutes: 5, catDurationMs: 200_000, humanDurationMs: 100_000 }), pendingOnDevice: false };
    await mountRecords(createRig(), ok([capped, sentRow('r3', 3, 750_000, 'ミケとトラ'), sentRow('r2', 2, 365_000)]));
    expect(screen.queryAllByTestId(/^records-item-/).map((r) => r.props.testID)).toEqual(['records-item-capped', 'records-item-r3', 'records-item-r2']);
    expect(screen.getByText('12分30秒')).toBeTruthy();
    expect(screen.getByText('メモ：ミケとトラ')).toBeTruthy();
    expect(screen.getByTestId('records-split-r3')).toHaveTextContent(/ネコ.*12分30秒.*人間.*0秒/);
    expect(screen.getByTestId('records-capped-capped')).toHaveTextContent('上限（5分）まで遊んだ');
    expect(screen.getByTestId('records-M43')).toHaveTextContent(RETENTION_NOTICE_TEXT);
    expect(screen.getByTestId('records-edit-r2')).toBeTruthy();
  });

  test('AC1.7.3 端末に置いている記録は、今までどおり、編集の頼みがない（サーバーの番号がない）。送れた行の「編集」でメモを直せる', async () => {
    const rig = createRig();
    await mountRecords(rig, ok([waiting, sentRow('r2', 2, 365_000)]));
    expect(screen.queryByTestId('records-edit-w1')).toBeNull();
    await fireEvent.press(screen.getByTestId('records-edit-r2'));
    await fireEvent.changeText(screen.getByTestId('memo-input'), 'ミケ');
    await fireEvent.press(screen.getByTestId('memo-save-button'));
    await act(async () => flush());
    expect(rig.records.reads.updateMemo).toEqual([{ id: 'c-r2', memo: 'ミケ' }]);
  });

  test('AC1.7.3 記録がないとき：「まだ記録がありません」とボタンは今までどおり。読み込めなかったときの「再試行」も同じ', async () => {
    await mountRecords(createRig(), ok([]));
    expect(screen.getByText(RECORDS_TEXT.empty)).toBeTruthy();
    expect(screen.getByTestId('records-play-button')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('records-play-button'));
    expect(mockRouter.push).toHaveBeenCalledWith('/guide');
    const failing = createRig();
    await mountRecords(failing, { ok: false } as ListRecordsResult);
    expect(screen.getByTestId('records-error')).toBeTruthy();
    expect(screen.getByText(RECORDS_TEXT.retry)).toBeTruthy();
  });

  test('AC1.7.3 保存の送り直しと保存の知らせは、今までどおり（ホームの帯：送れていない記録の「再試行」・M55）', async () => {
    const rig = createRig();
    await mountHome(rig, { pending: { count: 1, hasFailed: true, blocked: true } });
    await act(async () => rig.records.emit({ status: { count: 1, hasFailed: true, blocked: true } }));
    expect(screen.getByTestId('home-pending-status').props.accessibilityLabel).toBe(SAVE_STATUS_TEXT.failed);
    expect(screen.getByTestId('home-pending-blocked')).toHaveTextContent(PENDING_BLOCKED_TEXT);
    const before = rig.records.counts.retry;
    await fireEvent.press(screen.getByTestId('home-pending-retry'));
    await act(async () => flush());
    expect(rig.records.counts.retry - before).toBe(1);
  });
});

describe('田中さん：スクロールのバーを出さない（B-35。US2.5。S2・S6 の分）', () => {
  test('AC2.5.1 ホーム（S2）の縦スクロールの部品は、バーを出さない設定', async () => {
    await mountHome(createRig());
    expect(screen.getByTestId('home-scroll').props.showsVerticalScrollIndicator).toBe(false);
  });

  test('AC2.5.1 記録（S6）の一覧は、バーを出さない設定。スクロール自体はできる', async () => {
    await mountRecords(createRig(), { ok: true, records: [{ record: playRecord('r1', 1, 445_000), pendingOnDevice: false }] });
    const list = screen.getByTestId('records-list');
    expect(list.props.showsVerticalScrollIndicator).toBe(false);
    expect(list.props.scrollEnabled).not.toBe(false);
  });
});

// ======================================================================
// Step 18：ホームの隅の版の文字（FR6.1。US5.2 の画面の側。数の側は us5-ops.test.ts）
// ======================================================================

describe('田中さん：ホームの隅に版とビルド番号が出る（FR6.1。US5.2）', () => {
  test('AC5.2.1 ホームの版の文字は、本物の app.json から作った文字（v0.4.0 (30)）と同じ', async () => {
    const appJson = JSON.parse(readFileSync(join(__dirname, '..', '..', 'app.json'), 'utf8')) as { expo: Parameters<typeof formatAppVersion>[0] };
    const fromConfig = formatAppVersion(appJson.expo, 'ios');
    expect(fromConfig).toBe('v0.4.0 (30)');
    expect(VERSION_LABEL).toBe(fromConfig); // これまでの story の試しが使う文字が、本物の設定とずれていない
    await mountHome(createRig());
    expect(screen.getByTestId('home-version')).toHaveTextContent('v0.4.0 (30)');
  });
});

// ======================================================================
// Step 14：飼い主メニューの「遊んだ時間」（B-14。US1.5）
// ======================================================================

const SEC = 1000;
const T_START = 5_000_000;
const PREFS = { playCapMinutes: 5, absentEndSeconds: 30 } as const;

describe('田中さん：飼い主メニューの「遊んだ時間」の数（B-14。US1.5。数の決め）', () => {
  test('AC1.5.1 始めて 23 秒後にメニューを開くと、遊んだ時間は 23 秒（触られていなくても 0 ではない）', () => {
    const s = openMenu(startSession(T_START, PREFS), T_START + 23 * SEC);
    expect(s.firstTouchAt).toBeNull();
    expect(elapsedAtMenuMs(s, T_START + 23 * SEC)).toBe(23 * SEC);
    expect(elapsedAtMenuMs(s, T_START + 23 * SEC)).toBeGreaterThan(0);
  });

  test('AC1.5.1 触った時刻は関係しない：5 秒と 8 秒に触り、23 秒後に開いても 23 秒（以前の作りは 3 秒）', () => {
    let s = catTouch(startSession(T_START, PREFS), T_START + 5 * SEC);
    s = catTouch(s, T_START + 8 * SEC);
    s = openMenu(s, T_START + 23 * SEC);
    expect(s.lastTouchAt! - s.firstTouchAt!).toBe(3 * SEC);
    expect(elapsedAtMenuMs(s, T_START + 23 * SEC)).toBe(23 * SEC);
  });

  test('AC1.5.1 メニューを開いている間は、開いた時刻で止まる（now が進んでも、メニューを開いたあとに触っても変わらない）', () => {
    let s = openMenu(startSession(T_START, PREFS), T_START + 23 * SEC);
    expect(elapsedAtMenuMs(s, T_START + 27 * SEC)).toBe(23 * SEC);
    s = catTouch(s, T_START + 28 * SEC);
    expect(elapsedAtMenuMs(s, T_START + 29 * SEC)).toBe(23 * SEC);
  });

  test('AC1.5.1 後ろに回った時間（shiftAfterPause）は入らない：始めの時刻とメニューの時刻が同じだけずれる', () => {
    let s = openMenu(startSession(T_START, PREFS), T_START + 23 * SEC);
    s = shiftAfterPause(s, 40 * SEC);
    expect(elapsedAtMenuMs(s, T_START + 63 * SEC)).toBe(23 * SEC);
  });

  test.each([0, 1, 2.5, 5, 9.75, 10])('AC1.5.2 メニューを開いて %s 秒後に「遊びを終える」と、メニューの値 ≤ 結果の値で、差は 10 秒（自動で閉じる時間）以内', (afterSec) => {
    let s = catTouch(startSession(T_START, PREFS), T_START + 2 * SEC);
    const openedAt = T_START + 23 * SEC;
    s = openMenu(s, openedAt);
    const menuValue = elapsedAtMenuMs(s, openedAt);
    // 10 秒のちょうどは、tick が先にメニューを閉じる。ここでは、閉じる前の最後の時刻まで
    const endAt = openedAt + Math.min(afterSec * SEC, MENU_AUTO_CLOSE_MS);
    const ended = endByOwner(s, endAt);
    const resultValue = elapsedMs(ended);
    expect(menuValue).toBeLessThanOrEqual(resultValue);
    expect(resultValue - menuValue).toBeLessThanOrEqual(MENU_AUTO_CLOSE_MS);
    expect(resultValue - menuValue).toBe(endAt - openedAt);
    const outcome = outcomeOf(ended);
    expect(outcome.recorded && outcome.durationMs).toBe(resultValue); // 記録の大きい数字も同じ数え方
  });

  test('AC1.5.2 メニューの 10 秒を過ぎると、自動で閉じて遊びに戻る（終わらないので、結果の値は出ない）', () => {
    const s = openMenu(catTouch(startSession(T_START, PREFS), T_START + 2 * SEC), T_START + 23 * SEC);
    const closed = tick(s, T_START + 23 * SEC + MENU_AUTO_CLOSE_MS);
    expect(closed.phase).toBe('playing');
    expect(elapsedMs(closed)).toBe(0);
  });

  test('AC1.5.3 見られず触られない遊びでも、遊んだ時間は 0 以上の有限の数（開いた瞬間は 0）', () => {
    const s = startSession(T_START, PREFS);
    expect(s.firstTouchAt).toBeNull();
    expect(s.cameraMode).toBe('not_used');
    const opened = openMenu(s, T_START);
    expect(elapsedAtMenuMs(opened, T_START)).toBe(0);
    const later = openMenu(s, T_START + 1);
    expect(elapsedAtMenuMs(later, T_START + 1)).toBe(1);
  });

  test('AC1.5.3 時計が戻った・数でない値でも、負の数・NaN・Infinity は出ない（0 にする）', () => {
    const open = openMenu(startSession(T_START, PREFS), T_START + 5 * SEC);
    const backwards = { ...open, menuOpenedAt: T_START - 10 * SEC };
    expect(elapsedAtMenuMs(backwards, T_START)).toBe(0);
    const closed = startSession(T_START, PREFS); // メニューが開いていない：now までを数える
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, T_START - 1]) {
      const value = elapsedAtMenuMs(closed, bad);
      expect(Number.isFinite(value)).toBe(true);
      expect(value).toBeGreaterThanOrEqual(0);
    }
    expect(elapsedAtMenuMs(closed, T_START + 7 * SEC)).toBe(7 * SEC);
  });
});

describe('田中さん：飼い主メニューの「遊んだ時間」の画面（B-14。US1.5。本物の遊びの画面・偽の時計）', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    clearLatestResult();
  });
  afterEach(() => jest.useRealTimers());

  const advance = async (ms: number) =>
    act(async () => {
      jest.advanceTimersByTime(ms);
    });
  const menuTime = () => screen.getByTestId('owner-menu-played-time');

  test('AC1.5.1 触らず・見られずに 23 秒たって「α」を描くと、メニューは「遊んだ時間　23秒」（0 秒ではない）。読み上げも同じ', async () => {
    await renderWithApp(<PlayScreen />, makeHarness());
    await advance(23 * SEC);
    await drawStroke(screen.getByTestId('play-field'), alphaStroke());
    expect(menuTime()).toHaveTextContent('遊んだ時間　23秒');
    expect(menuTime().props.accessibilityLabel).toBe('遊んだ時間 23秒');
  });

  test('AC1.5.1 遊びながら 2 回触り、23 秒後に開くと 23 秒。メニューが開いている間、数は止まったまま（3 秒たっても 23 秒）', async () => {
    await renderWithApp(<PlayScreen />, makeHarness());
    const field = screen.getByTestId('play-field');
    await advance(5 * SEC);
    await drawStroke(field, lineStroke(), 1);
    await advance(3 * SEC);
    await drawStroke(field, lineStroke(), 2);
    await advance(15 * SEC);
    await drawStroke(field, alphaStroke(), 3);
    expect(menuTime()).toHaveTextContent('遊んだ時間　23秒');
    await advance(3 * SEC);
    expect(menuTime()).toHaveTextContent('遊んだ時間　23秒');
    expect(screen.getByTestId('owner-menu-countdown')).toHaveTextContent('7秒で遊びに戻ります');
  });

  test('AC1.5.2 メニューを開いて 4 秒後に「遊びを終える」と、結果の値は 27 秒で、メニューの 23 秒との差は 4 秒（10 秒以内）', async () => {
    await renderWithApp(<PlayScreen />, makeHarness());
    const field = screen.getByTestId('play-field');
    await advance(2 * SEC);
    await drawStroke(field, lineStroke(), 1);
    await advance(21 * SEC);
    await drawStroke(field, alphaStroke(), 2);
    expect(menuTime()).toHaveTextContent('遊んだ時間　23秒');
    await advance(4 * SEC);
    await fireEvent.press(screen.getByTestId('owner-menu-end-button'));
    expect(mockRouter.replace).toHaveBeenCalledWith('/result');
    const result = getLatestResult();
    expect(result).toMatchObject({ recorded: true, record: { durationMs: 27 * SEC } });
    const diff = 27 * SEC - 23 * SEC;
    expect(diff).toBeLessThanOrEqual(MENU_AUTO_CLOSE_MS);
  });

  test('AC1.5.3 始めてすぐ（触らない・見られない）に開いても、メニューは「0秒」。NaN・マイナスは出ない', async () => {
    await renderWithApp(<PlayScreen />, makeHarness());
    await drawStroke(screen.getByTestId('play-field'), alphaStroke());
    const text = JSON.stringify(menuTime().props.children);
    expect(text).not.toMatch(/NaN|-|Infinity/);
    // 全角の空白は、文字の比べで半角の空白にそろえられる
    expect(menuTime()).toHaveTextContent(/^遊んだ時間 \d+秒$/);
    expect(menuTime().props.accessibilityLabel).toMatch(/^遊んだ時間 \d+秒$/);
  });
});

// ======================================================================
// Step 15：iPhone 横の「遊ぶ前に」（B-13。US1.1）
// ======================================================================

describe('田中さん：iPhone を横にした「遊ぶ前に」は、ずらさずに 1 画面に入る（B-13。US1.1）', () => {
  const original = Dimensions.get('window');
  const sized = async (width: number, height: number) => {
    await act(async () => Dimensions.set({ window: { ...original, width, height } }));
  };
  afterEach(async () => {
    await act(async () => Dimensions.set({ window: original }));
    jest.useRealTimers();
  });

  /** iPhone 15 の横向き：852 × 393 pt。左右の安全な余白 59 pt・下 21 pt（ホームの線）・上 0 pt */
  const IPHONE_LANDSCAPE = { width: 852, height: 393, insetSide: 59, insetBottom: 21 } as const;

  /** 文字の高さの見積もり：全角 1 字 = 文字の大きさ・1 行の高さ = 文字の大きさ × 1.3（実機の値ではない。下の注を見る） */
  const textHeight = (chars: number, size: number, width: number) => Math.ceil((chars * size) / width) * Math.round(size * 1.3);

  test('AC1.1.1 並べ方：横向きの電話（852×393・932×430・667×375）は「左に絵・右に文」。縦向き・タブレット（横も）は上から積む', () => {
    for (const [w, h] of [
      [852, 393],
      [932, 430],
      [667, 375],
    ]) {
      expect(guideArrangement(decideLayout(w, h))).toBe('side');
    }
    for (const [w, h] of [
      [393, 852],
      [375, 667],
      [1024, 768], // iPad の横：高さが足りるので積む
      [768, 1024],
      [744, 1133],
      [0, 0],
    ]) {
      expect(guideArrangement(decideLayout(w, h))).toBe('stack');
    }
    expect(guideArrangement(decideLayout(Number.NaN, 393))).toBe('stack'); // 壊れた入力でも投げない
  });

  test('AC1.1.1 iPhone 15 の横：文・「すぐ始める」・カウントが右の列に入り、絵が左。上の戻る・スクロールの部品はそのまま', async () => {
    await sized(IPHONE_LANDSCAPE.width, IPHONE_LANDSCAPE.height);
    await renderWithApp(<GuideScreen />, makeHarness());
    const column = screen.getByTestId('guide-side-text');
    for (const id of ['guide-heading', 'guide-alpha-text', 'guide-placement', 'guide-countdown', 'guide-start-button']) {
      expect(within(column).getByTestId(id)).toBeTruthy();
    }
    expect(within(column).queryByTestId('guide-alpha-animation')).toBeNull(); // 絵は列の外（左）
    expect(screen.getByTestId('guide-alpha-animation')).toBeTruthy();
    expect(screen.getByTestId('guide-back-button')).toBeTruthy();
    const content = StyleSheet.flatten(screen.getByTestId('guide-scroll').props.contentContainerStyle);
    expect(content.flexDirection).toBe('row');
    expect(content.padding).toBe(spacing.md);
    expect(content.gap).toBe(spacing.lg); // 絵と右の列の間（下の高さの見積もりが使う数と同じ）
    expect(StyleSheet.flatten(column.props.style).gap).toBe(spacing.md); // 右の列の部品の間（同上）
  });

  test('AC1.1.1 高さの見積もり（実機の値ではない）：積む並べ方は 852×393 に入らず、左右に分けた並べ方は入る', () => {
    const viewport = IPHONE_LANDSCAPE.height - IPHONE_LANDSCAPE.insetBottom; // 372
    const topBar = spacing.sm + MIN_TOUCH; // 戻るのボタンの行
    const width = IPHONE_LANDSCAPE.width - 2 * IPHONE_LANDSCAPE.insetSide; // 734
    const headingH = Math.round(fontSize.title * 1.3) + spacing.md; // 見出し（下の余白つき）
    const BODY = 28; // 「遊び中に終えるときは、画面に指で「α」を描いてください」
    const PLACE = 41; // 「端末は、床に置いても、…カメラでネコを見分けます。」
    const DRAWING = 160;
    const row = MIN_TOUCH; // カウントとボタンは 1 行に入る前提（ボタンの高さ）

    // 積む（今まで）：上下の余白 24×2・5 つの部品の間 24×4
    const stackW = width - 2 * spacing.lg;
    const stack = topBar + 2 * spacing.lg + headingH + textHeight(BODY, fontSize.body, stackW) + DRAWING + textHeight(PLACE, fontSize.body, stackW) + row + 4 * spacing.lg;
    // 分ける（B-13）：上下の余白 16×2・右の列の部品の間 16×3。右の列の幅 = 全体 − 余白 16×2 − 絵 170 − 間 24
    const sideW = width - 2 * spacing.md - 170 - spacing.lg;
    const side = topBar + 2 * spacing.md + headingH + textHeight(BODY, fontSize.body, sideW) + textHeight(PLACE, fontSize.body, sideW) + row + 3 * spacing.md;

    expect(stack).toBeGreaterThan(viewport); // 今までの形は、入りきらずにずらすことになった（B-13）
    expect(side).toBeLessThanOrEqual(viewport);
    expect(DRAWING + spacing.md * 2 + topBar).toBeLessThanOrEqual(viewport); // 左の絵も、高さに入る
  });

  test('AC1.1.1 縦向き（393×852）は、今までどおり上から積む（右の列を作らない）。見出し → 絵 → 置き方 → ボタンの順', async () => {
    await sized(393, 852);
    await renderWithApp(<GuideScreen />, makeHarness());
    expect(screen.queryByTestId('guide-side-text')).toBeNull();
    const ids = ['guide-heading', 'guide-alpha-animation', 'guide-placement', 'guide-start-button'];
    const all = screen.getByTestId('guide-scroll');
    for (const id of ids) expect(within(all).getByTestId(id)).toBeTruthy();
    const content = StyleSheet.flatten(all.props.contentContainerStyle);
    expect(content.flexDirection).toBeUndefined();
    expect(content.padding).toBe(spacing.lg);
  });

  test.each([
    ['横（852×393）', 852, 393],
    ['縦（393×852）', 393, 852],
  ])('AC1.1.2（自動の側。実機が要る）%s：文字を大きくして高さが足りなくても切れない形：ずらせる・文字数や高さを切らない', async (_name, w, h) => {
    await sized(w, h);
    await renderWithApp(<GuideScreen />, makeHarness());
    const scroll = screen.getByTestId('guide-scroll');
    expect(scroll.props.scrollEnabled).not.toBe(false);
    const content = StyleSheet.flatten(scroll.props.contentContainerStyle);
    expect(content.flexGrow).toBe(1); // 中身が高いときは、中身の分まで伸びてずらせる（高さを決めない）
    expect(content.height).toBeUndefined();
    expect(content.maxHeight).toBeUndefined();
    for (const id of ['guide-heading', 'guide-alpha-text', 'guide-placement', 'guide-countdown']) {
      expect(screen.getByTestId(id).props.numberOfLines).toBeUndefined();
    }
  });

  describe.each([
    ['横（852×393）', 852, 393],
    ['縦（393×852）', 393, 852],
  ])('AC1.1.3 5 秒で自動で遊びに入る：%s', (_name, w, h) => {
    beforeEach(async () => {
      jest.useFakeTimers();
      resetRouter();
      await sized(w, h);
    });
    const advance = async (ms: number) =>
      act(async () => {
        jest.advanceTimersByTime(ms);
      });

    test('「5 秒後に始まります」から数え、4 秒では入らず、5 秒で /play へ 1 回だけ移る', async () => {
      await renderWithApp(<GuideScreen />, makeHarness());
      expect(screen.getByTestId('guide-countdown')).toHaveTextContent('5 秒後に始まります');
      await advance(4_000);
      expect(screen.getByTestId('guide-countdown')).toHaveTextContent('1 秒後に始まります');
      expect(mockRouter.replace).not.toHaveBeenCalled();
      await advance(1_000);
      expect(mockRouter.replace).toHaveBeenCalledTimes(1);
      expect(mockRouter.replace).toHaveBeenCalledWith('/play');
      await advance(10_000);
      expect(mockRouter.replace).toHaveBeenCalledTimes(1);
    });

    test('「すぐ始める」で待たずに /play へ移り、5 秒たっても 2 回目は移らない', async () => {
      await renderWithApp(<GuideScreen />, makeHarness());
      await advance(1_000);
      await fireEvent.press(screen.getByTestId('guide-start-button'));
      expect(mockRouter.replace).toHaveBeenCalledTimes(1);
      expect(mockRouter.replace).toHaveBeenCalledWith('/play');
      await advance(10_000);
      expect(mockRouter.replace).toHaveBeenCalledTimes(1);
    });
  });
});

// ======================================================================
// Step 16：設定（S9）の「記録を守る」（B-03。US1.8）と、画面の文に「前の記録を戻す」が残らないこと
// 偽物が見せられるのは、値・呼び出し・文だけ。本物の Apple・Google の画面・本物のサーバー・VoiceOver は、`code-summary.md` に
// 「自動の側だけ。実機（本物）が要る」と書いた。
// ======================================================================

/** 画面に出ると困る言い方：「前の記録を戻す」と、そのなかま（「記録を戻しました」「記録を戻せません」「記録を戻しています」など） */
const OLD_PHRASE = /記録を戻/;

describe('田中さん：設定（S9）は「記録を守る」のサインインだけ（B-03。US1.8）', () => {
  test('AC1.8.1 つないでいない（匿名の）S9：「記録を守る」の見出し・説明・サインインのボタンだけ。「前の記録を戻す」のボタンも見出しもない（自動の側だけ。実機（本物）が要る）', async () => {
    const rig = createRig();
    await mountSettings(rig);
    // 「記録を守る」は 1 つ。説明は新しい文（まとめることを知らせる。OQ7）
    expect(screen.getAllByText(ACCOUNT_TEXT.protectHeading)).toHaveLength(1);
    expect(screen.getByText(ACCOUNT_TEXT.protectBoth)).toBeTruthy();
    // 「前の記録を戻す」の見出し・ボタン・言い方は、どこにもない。S0 の見出しも、S9 には出ない
    expect(screen.queryByText('前の記録を戻す')).toBeNull();
    expect(screen.queryByText(ACCOUNT_TEXT.restoreHeading)).toBeNull();
    expect(screen.queryByText('Google で前の記録を戻す')).toBeNull();
    expect(JSON.stringify(screen.toJSON())).not.toMatch(OLD_PHRASE);
    // サインインのボタンは、相手ごとに 1 つ（Apple は公式のボタン 1 つ・Google は 1 つ）。つなぐ・戻すのボタンの番号は、もうない
    expect(screen.getAllByText('Google でサインイン')).toHaveLength(1);
    expect(screen.getAllByTestId('apple-native-0')).toHaveLength(1);
    expect(screen.queryByTestId('apple-native-1')).toBeNull();
    expect(screen.getByTestId('settings-account-protect-google')).toBeTruthy();
    expect(screen.getByTestId('settings-account-protect-apple')).toBeTruthy();
    for (const id of ['link-google', 'link-apple', 'restore-google', 'restore-apple']) {
      expect(screen.queryByTestId(`settings-account-${id}`)).toBeNull();
    }
    expect(screen.getByTestId('settings-account-delete')).toBeTruthy();
  });

  test('AC1.8.1 Android の S9：Google のボタン 1 つだけ（M30 は出ない）', async () => {
    const rig = createRig({ platform: 'android' });
    await mountSettings(rig, { providers: ['google'] });
    expect(screen.getAllByText('Google でサインイン')).toHaveLength(1);
    expect(screen.getByText(ACCOUNT_TEXT.protectGoogleOnly)).toBeTruthy();
    expect(screen.queryByText(ACCOUNT_TEXT.M30)).toBeNull();
    expect(screen.queryByTestId('settings-account-restore-google')).toBeNull();
    expect(JSON.stringify(screen.toJSON())).not.toMatch(OLD_PHRASE);
  });

  test('AC1.8.1 「記録を守る」を押すと、まとめる道（restoreIntoLinked）が 1 回だけ。つなぐ道（link）は通らず、確認は出さずに進む（OQ7・OQ9）。待つ間の文は M3', async () => {
    const rig = createRig();
    const hold = rig.account.holdNextOperation('restore_merge');
    await mountSettings(rig);
    await fireEvent.press(screen.getByTestId('settings-account-protect-google'));
    await flush();
    expect(rig.account.counts.restoreIntoLinked).toBe(1);
    expect(rig.account.counts.link).toBeUndefined();
    expect(screen.queryByTestId('s9a-box')).toBeNull(); // 確認の画面はない（知らせて、そのまま進める）
    expect(screen.getByTestId('settings-account-status')).toHaveTextContent(ACCOUNT_TEXT.M3);
    await act(async () => hold.finish());
    await flush();
    // Apple のボタンも、同じ道（まとめる道）
    await fireEvent.press(screen.getByTestId('apple-native-0'));
    await flush();
    expect(rig.account.counts.restoreIntoLinked).toBe(2);
    expect(rig.account.counts.link).toBeUndefined();
  });

  test('AC1.8.2 つないだあとの S9：今までどおり（つなぎ先の表示・アドレス・消すボタン）。「記録を守る」のボタンはない', async () => {
    const rig = createRig();
    await mountSettings(rig, { view: { phase: 'linked', linkedProvider: 'google', linkedEmail: 'tanaka@example.com' } });
    expect(screen.getByText(ACCOUNT_TEXT.linkedGoogle)).toBeTruthy();
    expect(screen.getByText('tanaka@example.com')).toBeTruthy();
    expect(screen.getByTestId('settings-account-delete')).toBeTruthy();
    expect(screen.queryByText(ACCOUNT_TEXT.protectHeading)).toBeNull();
    expect(screen.queryByTestId('settings-account-protect-google')).toBeNull();
    expect(screen.queryByTestId('settings-account-protect-apple')).toBeNull();
    // 0.4.0（U5）：つないだ人には、「アカウントを切り替える」の見出しの下に Apple・Google のボタンがある（公式の Apple のボタンは、そこにだけ）。「記録を守る」のボタンではない
    expect(screen.getByTestId('settings-account-switch-google')).toBeTruthy();
    expect(screen.getAllByTestId('apple-native-0')).toHaveLength(1);
    expect(screen.getByTestId('settings-account-switch-apple')).toBeTruthy();
    expect(JSON.stringify(screen.toJSON())).not.toMatch(OLD_PHRASE);
  });
});

describe('田中さん：画面に出る文に「前の記録を戻す」が残らない（AC1.8.3・要件の AC1.4.3）', () => {
  test('AC1.8.3 src/ と app/ の、文字になるもの（文字列・テンプレート・JSX の文）の全部に、「記録を戻」を含むものがない', () => {
    const hits = findInAppTexts(OLD_PHRASE);
    expect(hits).toEqual([]);
  });

  test('AC1.8.3 画面の文の表の実行時の値（src/shell の *Texts.ts・operationMessages.ts・AccountSection の定数）の全部に、「記録を戻」を含むものがない。表が空でない', () => {
    const tables = { homeTexts, operationMessages, recordsTexts, screenTexts, settingsTexts, accountSection };
    for (const [name, table] of Object.entries(tables)) {
      const strings = stringsIn(table);
      expect({ name, count: strings.length > 0 }).toEqual({ name, count: true });
      expect({ name, bad: strings.filter((s) => OLD_PHRASE.test(s)) }).toEqual({ name, bad: [] });
    }
    expect(Object.keys(MESSAGES)).toContain('M63'); // 新しい文（B-02）も、この表の中にある
  });

  test('AC1.8.3 走査の確かめ：文字列・テンプレート・JSX の文にある言葉は見つかり、コメントにだけある言葉は見つけない（見落とさず、コメントでも落ちない）', () => {
    const phrase = '前の記録を戻す';
    const source = [
      `// ${phrase}（コメント）`,
      `/* ${phrase} */`,
      `const a = '${phrase}';`,
      'const b = `これは${x}' + phrase + '`;',
      `const c = <Text>${phrase}</Text>;`,
    ].join('\n');
    const found = literalsOf(source, 'sample.tsx').filter((l) => OLD_PHRASE.test(l.text));
    expect(found.map((l) => l.line)).toEqual([3, 4, 5]);
    // コメントだけに言葉がある源は、1 つも見つけない
    expect(literalsOf(`// ${phrase}\n/* ${phrase} */\nconst z = 1;`, 'only-comment.ts').filter((l) => OLD_PHRASE.test(l.text))).toEqual([]);
  });
});

// ======================================================================
// Step 19：流れ全体（US1.9。AC1.9.1・AC1.9.2）。本物の AccountService・RecordSync・設定の保存・画面を、偽の通信・偽のカメラの上で通す
// ======================================================================

describe('田中さん：初めて入れた端末で、通信がなくても、はじめる → 遊ぶ前に → 遊ぶ → 結果 → 記録が、止まらずに通る（US1.9）', () => {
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

  /** 通信がまったくない、初めて入れた端末：Auth・サーバーの操作・記録の送りが、どれも返事なし */
  async function offlineFirstInstall() {
    const h = await firstInstall();
    h.auth.signInResult = () => ({ reply: { type: 'no_reply' } });
    h.ops.reply = () => ({ type: 'no_reply' });
    h.table.onInsert = () => ({ type: 'no_reply' });
    return h;
  }

  /** S0 → はじめる → ホーム → 遊ぶ前に → 遊び（ネコの写真を見せるか、許可を断る）→ 「α」でメニュー → 終える → 結果 → ホームへ → 記録 */
  async function walk(camera: 'cat' | 'denied') {
    const h = await offlineFirstInstall();
    // U4：カメラを使う遊びの流れ。設定のカメラが ON の端末（初めは OFF で、1〜10 回目はカメラを使わない）
    const flow = createFlow({ account: h, settings: await cameraOnSettings() });
    await mountFlow(flow);

    // S0：はじめる（通信がない：エラーを出さず、ホームの側（pending）へ）
    expect(screen.getByTestId('welcome-start')).toBeTruthy();
    await press('welcome-start');
    expect(h.account.state().phase).toBe('pending');
    expect(screen.queryByTestId('welcome-result')).toBeNull();
    expect(flow.rig.spoken.some((line) => line.includes(MESSAGES.M8))).toBe(false); // 「つながりませんでした」を読み上げない（エラーにしない）
    expect(flow.account.account.state().phase).toBe('pending');
    expect(screen.getByTestId('home-play')).toBeTruthy();

    // ホーム → 遊ぶ前に
    await press('home-play');
    expect(currentPath()).toBe('/guide');
    expect(screen.getByTestId('guide-heading')).toBeTruthy();

    // 遊ぶ前に → 遊び
    await press('guide-start-button');
    expect(currentPath()).toBe('/play');
    expect(screen.getByTestId('play-field')).toBeTruthy();
    if (camera === 'denied') await act(async () => lookHost.set(feed('denied')));
    else await act(async () => lookHost.set(running('visible', 'absent', Date.now())));

    // 遊ぶ：指で 1 回触り、3 秒（ネコが見ている間）たつ
    await drawStroke(screen.getByTestId('play-field'), lineStroke(), 1);
    for (let i = 0; i < 3; i += 1) {
      await advance(1_000);
      if (camera === 'cat') await act(async () => lookHost.set(running('visible', 'absent', Date.now())));
    }

    // 飼い主メニュー（「α」）→ 遊びを終える → 結果
    await drawStroke(screen.getByTestId('play-field'), alphaStroke(), 2);
    expect(screen.getByTestId('owner-menu')).toBeTruthy();
    await press('owner-menu-end-button');
    expect(currentPath()).toBe('/result');
    expect(screen.getByTestId('result-time')).toBeTruthy();
    return { h, flow };
  }

  /** 結果の「α」でホームへ → 記録の画面 */
  async function toRecords() {
    await drawStroke(screen.getByTestId('result-screen'), alphaStroke(), 3);
    await act(async () => flush(60));
    expect(currentPath()).toBe('/');
    await press('home-records');
    expect(currentPath()).toBe('/records');
    await act(async () => flush(60));
  }

  test('AC1.9.1 通信がない初めての端末で、はじめる → 遊ぶ前に → 遊び → 飼い主メニューで終える → 結果 → 記録が、どこでも止まらずに通り、記録が出る（自動の側だけ。実機（本物）が要る）', async () => {
    const { h } = await walk('cat');

    // 結果：大きい数字は始めてから終わるまで（3 秒）。ネコが見ていた時間の内わけが出る
    expect(screen.getByTestId('result-time')).toHaveTextContent('3秒');
    expect(screen.getByTestId('result-cat-duration')).toBeTruthy();
    expect(screen.queryByTestId('result-camera-denied')).toBeNull();
    const result = getLatestResult();
    expect(result).toMatchObject({ recorded: true, endReason: 'owner', record: { tapCount: 1, cameraUsed: true } });
    // 通信がないので、記録は端末に置いたまま（送れていない）。アカウントは pending のまま
    expect(h.records.pendingRecords()).toHaveLength(1);
    expect(h.account.state().phase).toBe('pending');

    await toRecords();
    // 記録の画面：今の 1 回が 1 行出る（端末に置いた記録）。「まだ送っていません」は出ない（B-05）
    const rows = screen.getAllByTestId(/^records-item-/);
    expect(rows).toHaveLength(1);
    expect(screen.queryByText(/まだ送っていません/)).toBeNull();
    expect(screen.queryByTestId('records-error')).toBeNull();
    // 遊びの画面・結果の画面・案内を通った移りの順（どこでも止まらず、戻らず、先へ）
    expect(mockRouter.push.mock.calls.map((c) => c[0])).toEqual(['/guide', '/records']);
    expect(mockRouter.replace.mock.calls.map((c) => c[0])).toEqual(['/play', '/result', '/']);
  });

  test('AC1.9.2 同じ流れの途中で、カメラの許可を断った：カメラなしで遊べて、止まらない。結果は「ネコと人間は分けていません」で、記録も出る（自動の側だけ。本物の許可の画面は実機が要る）', async () => {
    const { h } = await walk('denied');
    expect(getLatestResult()).toMatchObject({ recorded: true, endReason: 'owner', cameraMode: 'denied', record: { cameraUsed: false } });
    // 断ったので、ネコと人間は分けない（今までどおり）
    expect(screen.getByTestId('result-no-split')).toBeTruthy();
    expect(screen.queryByTestId('result-cat-duration')).toBeNull();
    expect(h.records.pendingRecords()).toHaveLength(1);

    await toRecords();
    expect(screen.getAllByTestId(/^records-item-/)).toHaveLength(1);
    expect(mockRouter.replace.mock.calls.map((c) => c[0])).toEqual(['/play', '/result', '/']);
  });

  test('AC1.9.2 許可を断っても、遊びの途中のカメラの状態が「断られた」のまま、遊びは自分から終わらない（上限の 5 分より前に）', async () => {
    const h = await offlineFirstInstall();
    await mountFlow(createFlow({ account: h }));
    await press('welcome-start');
    await press('home-play');
    await press('guide-start-button');
    await act(async () => lookHost.set(feed('denied')));
    await advance(60_000);
    expect(currentPath()).toBe('/play'); // 1 分たっても、断られたことでは終わらない
    expect(mockRouter.replace).not.toHaveBeenCalledWith('/result');
    expect(screen.getByTestId('play-field')).toBeTruthy();
  });
});

// ---------------------------------------------------------------------------------------------------------------
// B-18（遊びの音が鳴らない。US1.3）：獲物を多く出したとき、音が抜け、ネズミの足音が止まる。直し：鳴らす量の全体の上限・分け前。
// 自動の側だけ。偽の再生器と偽の時計で、「呼び出しの数」を見る。本物の再生器・音の仕組みの動きは見えない（実機が要る）。
// ---------------------------------------------------------------------------------------------------------------
type FakeSoundPlayer = {
  play: jest.Mock;
  pause: jest.Mock;
  seekTo: jest.Mock;
  remove: jest.Mock;
  addListener: jest.Mock;
  currentTime: number;
};
const soundPlayers = () => (createAudioPlayer as jest.Mock).mock.results.map((r) => r.value as FakeSoundPlayer);
const totalPlays = () => soundPlayers().reduce((n, p) => n + p.play.mock.calls.length, 0);

/** 間隔の短い音（minGapMs < 500）の名前（種類:音の名前）。獲物の定義から読む */
const FREQUENT_KEYS = PREY_KINDS.flatMap((k) =>
  Object.entries(k.sounds)
    .filter(([, s]) => s.minGapMs < FREQUENT_GAP_LIMIT_MS)
    .map(([cue]) => `${k.id}:${cue}`),
).sort();

type Demand = { kind: string; cue: string; everyMs: number };
type SoundRun = { requests: Record<string, number>; grants: Record<string, number[]>; startleRequests: number; startleGrants: number };

const T0_SOUND = 1_700_000_000_000;

/**
 * 偽の時計で、フレーム（約 16 ms）ごとに、鳴らしたい音の呼び出しを送る（本物の遊びの画面と同じ形：合図ごとに `play` を呼ぶ）。
 * 呼ぶたびに、再生器の `play` の回数の増えを見て、鳴ったかどうかを数える。
 */
async function runSounds(
  sounds: { play: (kind: string, cue: string) => void; playStartle: () => void },
  demands: Demand[],
  durationMs: number,
  opts: { startleEveryMs?: number; startAt?: number; frameMs?: number } = {},
): Promise<SoundRun> {
  const frame = opts.frameMs ?? 16;
  const start = opts.startAt ?? T0_SOUND;
  const run: SoundRun = { requests: {}, grants: {}, startleRequests: 0, startleGrants: 0 };
  const next = demands.map(() => start);
  let nextStartle = start + (opts.startleEveryMs ?? Number.POSITIVE_INFINITY);
  const nowSpy = jest.spyOn(Date, 'now');
  try {
    for (let t = start; t < start + durationMs; t += frame) {
      nowSpy.mockReturnValue(t);
      demands.forEach((d, i) => {
        while (next[i] <= t) {
          next[i] += d.everyMs;
          const key = `${d.kind}:${d.cue}`;
          const before = totalPlays();
          sounds.play(d.kind, d.cue);
          run.requests[key] = (run.requests[key] ?? 0) + 1;
          if (totalPlays() > before) (run.grants[key] ??= []).push(t);
        }
      });
      if (nextStartle <= t) {
        nextStartle += opts.startleEveryMs ?? Number.POSITIVE_INFINITY;
        const before = totalPlays();
        sounds.playStartle();
        run.startleRequests += 1;
        if (totalPlays() > before) run.startleGrants += 1;
      }
    }
  } finally {
    nowSpy.mockRestore();
  }
  return run;
}

/** 古い規則（見送りの間隔だけ。全体の上限なし）で、同じ呼び出しの列を流したときに鳴る回数の見積り */
function oldRuleGrants(everyMs: number, minGapMs: number, durationMs: number, frameMs = 16): number {
  let last = Number.NEGATIVE_INFINITY;
  let next = 0;
  let grants = 0;
  for (let t = 0; t < durationMs; t += frameMs) {
    while (next <= t) {
      next += everyMs;
      if (t - last >= minGapMs) {
        last = t;
        grants += 1;
      }
    }
  }
  return grants;
}

/** 獲物を多く出した遊び：しっぽ・ひも・じゃらし・ネズミ（6 匹ぶん）・けだま・小鳥 6 匹・ボール 6 匹。合図の出る頻度は、動きの定義から見積もったもの */
const BIG_MIX: Demand[] = [
  { kind: 'mouse', cue: 'step', everyMs: 20 }, // 6 匹 × 毎秒約 9 回 ≈ 毎秒 50 回
  { kind: 'bird', cue: 'hop', everyMs: 64 }, // 6 匹で毎秒約 15 回
  { kind: 'bird', cue: 'flap', everyMs: 700 },
  { kind: 'ball', cue: 'bounce', everyMs: 80 }, // 6 匹で毎秒約 12 回
  { kind: 'tail', cue: 'move', everyMs: 700 },
  { kind: 'string', cue: 'move', everyMs: 700 },
  { kind: 'teaser', cue: 'move', everyMs: 700 },
  { kind: 'kedama', cue: 'move', everyMs: 700 },
];

function slidingMax(times: number[], widthMs: number): number {
  let max = 0;
  let lo = 0;
  for (let hi = 0; hi < times.length; hi += 1) {
    while (times[hi] - times[lo] >= widthMs) lo += 1;
    max = Math.max(max, hi - lo + 1);
  }
  return max;
}

describe('田中さん：獲物を多く出しても、音が抜けず、ネズミの足音が止まらない（B-18。US1.3。自動の側だけ。実機（本物）が要る）', () => {
  beforeEach(() => (createAudioPlayer as jest.Mock).mockClear());
  afterEach(() => jest.restoreAllMocks());

  test('AC1.3.1 獲物の定義から読んだ「間隔の短い音」は、ネズミの足音・小鳥の跳ね・小鳥の羽ばたき・ボールのはずみ（上限の対象）', () => {
    expect(FREQUENT_KEYS).toEqual(['ball:bounce', 'bird:flap', 'bird:hop', 'mouse:step']);
  });

  test('AC1.3.1 出だしから：4 種類（ネズミ・小鳥・ボール・けだま）の最初の合図は、どれも鳴る（上限にも見送りにも止められない）', async () => {
    const { result } = await renderHook(() => useToySounds(true));
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(T0_SOUND);
    for (const [kind, cue] of [['mouse', 'step'], ['bird', 'hop'], ['ball', 'bounce'], ['kedama', 'move']]) {
      const before = totalPlays();
      result.current.play(kind, cue);
      expect(totalPlays()).toBe(before + 1);
    }
    nowSpy.mockRestore();
  });

  test('AC1.3.4 獲物を多く出して 60 秒：間隔の短い音の合計は、どの 1 秒の間も、上限（毎秒 16 回）に、音の名前の数（4）を足した数を超えない', async () => {
    const { result } = await renderHook(() => useToySounds(true));
    const run = await runSounds(result.current, BIG_MIX, 60_000);
    const frequentTimes = FREQUENT_KEYS.flatMap((k) => run.grants[k] ?? []).sort((a, b) => a - b);
    expect(frequentTimes.length).toBeGreaterThan(0);
    expect(slidingMax(frequentTimes, SOUND_WINDOW_MS)).toBeLessThanOrEqual(SOUND_BUDGET_PER_SEC + FREQUENT_KEYS.length);
    // 全体の平均も、上限を超えない（60 秒で 16 × 60 回まで）
    expect(frequentTimes.length).toBeLessThanOrEqual(SOUND_BUDGET_PER_SEC * 60);
  });

  test('AC1.3.4 古い規則（全体の上限なし）では、同じ呼び出しの列が上限を大きく超える（上限が効いている証拠。直す前の様子）', () => {
    const old =
      oldRuleGrants(20, 60, 60_000) + oldRuleGrants(64, 90, 60_000) + oldRuleGrants(700, 150, 60_000) + oldRuleGrants(80, 120, 60_000);
    expect(old).toBeGreaterThan(SOUND_BUDGET_PER_SEC * 60 * 1.5);
  });

  test('AC1.3.1 AC1.3.4 どの音の名前も、60 秒の間、鳴らす機会が全くなくなることがない：間隔の短い 4 つは、どの 2 秒の間にも 1 回以上。毎秒の分け前（4 つで割った 4 回）に近い数が鳴る', async () => {
    const { result } = await renderHook(() => useToySounds(true));
    const run = await runSounds(result.current, BIG_MIX, 60_000);
    for (const key of ['mouse:step', 'bird:hop', 'ball:bounce', 'bird:flap']) {
      const times = run.grants[key] ?? [];
      expect(times.length).toBeGreaterThan(0);
      for (let i = 1; i < times.length; i += 1) expect(times[i] - times[i - 1]).toBeLessThanOrEqual(2_000);
    }
    // 呼び出しの多い 3 つ（ネズミ・小鳥の跳ね・ボール）は、毎秒の分け前の 8 割以上（4 × 0.8 = 3.2 回 × 60 秒）鳴る
    for (const key of ['mouse:step', 'bird:hop', 'ball:bounce']) expect((run.grants[key] ?? []).length).toBeGreaterThanOrEqual(3.2 * 60);
    // 間隔の長い音（けだま・ひも・しっぽ・じゃらし）は、上限で止めない：呼び出しのうち、自分の見送り（1 秒）を通ったものは全部鳴る
    for (const key of ['kedama:move', 'string:move', 'tail:move', 'teaser:move']) expect((run.grants[key] ?? []).length).toBeGreaterThanOrEqual(25);
  });

  test('AC1.3.4 「捕まえた」は、いつも鳴る：上限に達している間も、見送り（120 ms）を通った触りは全部鳴る', async () => {
    const { result } = await renderHook(() => useToySounds(true));
    const run = await runSounds(result.current, BIG_MIX, 60_000, { startleEveryMs: 130 });
    expect(run.startleRequests).toBeGreaterThan(400);
    expect(run.startleGrants).toBe(run.startleRequests);
  });

  test('AC1.3.1 AC1.3.4 獲物が少ない設定（ネズミ・小鳥・ボール 各 1 匹）では、今までと同じ回数が鳴る（上限に届かない。古い規則と同じ）', async () => {
    const { result } = await renderHook(() => useToySounds(true));
    const few: Demand[] = [
      { kind: 'mouse', cue: 'step', everyMs: 111 }, // 1 匹：毎秒約 9 回
      { kind: 'bird', cue: 'hop', everyMs: 350 },
      { kind: 'ball', cue: 'bounce', everyMs: 500 },
    ];
    const run = await runSounds(result.current, few, 60_000);
    expect((run.grants['mouse:step'] ?? []).length).toBe(oldRuleGrants(111, 60, 60_000));
    expect((run.grants['bird:hop'] ?? []).length).toBe(oldRuleGrants(350, 90, 60_000));
    expect((run.grants['ball:bounce'] ?? []).length).toBe(oldRuleGrants(500, 120, 60_000));
  });

  test('AC1.3.4 ネズミだけ 6 匹（毎秒 50 回の呼び出し）：古い規則の毎秒約 15 回に近く、上限（16）を超えない。足音が止まらない', async () => {
    const { result } = await renderHook(() => useToySounds(true));
    const run = await runSounds(result.current, [{ kind: 'mouse', cue: 'step', everyMs: 20 }], 60_000);
    const grants = run.grants['mouse:step'] ?? [];
    // 古い規則（見送り 60 ms だけ）の回数（フレームの刻みで丸まる）と、ほぼ同じ回数が鳴る（全体の上限 16 回/秒には、ほとんど届かない）
    const old = oldRuleGrants(20, 60, 60_000);
    expect(grants.length).toBeGreaterThanOrEqual(Math.min(old, SOUND_BUDGET_PER_SEC * 60) * 0.95);
    expect(slidingMax(grants, SOUND_WINDOW_MS)).toBeLessThanOrEqual(SOUND_BUDGET_PER_SEC + 1);
  });

  test('AC1.3.4 時計：上限の数え方は、長い遊び（30 分）でも、ずれて戻らなくならない（1 分目と 30 分目で、鳴る数が同じ）', async () => {
    const { result } = await renderHook(() => useToySounds(true));
    const frame = 50;
    const first = await runSounds(result.current, BIG_MIX, 60_000, { frameMs: frame });
    const lateStart = T0_SOUND + 29 * 60_000;
    const late = await runSounds(result.current, BIG_MIX, 60_000, { frameMs: frame, startAt: lateStart });
    for (const key of ['mouse:step', 'bird:hop', 'ball:bounce']) {
      const a = (first.grants[key] ?? []).length;
      const b = (late.grants[key] ?? []).length;
      expect(a).toBeGreaterThan(0);
      expect(Math.abs(a - b)).toBeLessThanOrEqual(a * 0.1);
    }
  });

  test('AC1.3.4 時計が 1 時間戻っても（端末の時刻の変更）、すぐ鳴る：見送り・上限が、戻った時計で詰まらない', async () => {
    const { result } = await renderHook(() => useToySounds(true));
    await runSounds(result.current, BIG_MIX, 10_000);
    const backStart = T0_SOUND - 3_600_000;
    const after = await runSounds(result.current, BIG_MIX, 10_000, { startAt: backStart });
    for (const key of ['mouse:step', 'bird:hop', 'ball:bounce']) {
      expect((after.grants[key] ?? []).length).toBeGreaterThanOrEqual(3 * 10);
      expect((after.grants[key] ?? [])[0]).toBe(backStart); // 戻った最初の合図から、もう鳴る
    }
  });

  test('AC1.3.4 鳴り終わりの頭に戻す呼び出しは、`seekTo(0)` だけ（`pause()` を出さない。iOS の音の仕組みを閉じる頼みを、鳴らすたびに出さない）', async () => {
    await renderHook(() => useToySounds(true));
    const player = soundPlayers()[0];
    const listener = player.addListener.mock.calls[0][1] as (status: { didJustFinish: boolean }) => void;
    listener({ didJustFinish: false });
    expect(player.seekTo).not.toHaveBeenCalled();
    listener({ didJustFinish: true });
    expect(player.seekTo).toHaveBeenCalledWith(0);
    expect(soundPlayers().every((p) => p.pause.mock.calls.length === 0)).toBe(true);
  });

  test('AC1.3.4 iOS：再生器は、音の仕組みを開けたまま（keepAudioSessionActive）で作る（鳴らすたびに、閉じる・開けるをしない）', async () => {
    await renderHook(() => useToySounds(true));
    const calls = (createAudioPlayer as jest.Mock).mock.calls;
    expect(calls.length).toBeGreaterThan(0);
    calls.forEach((c) => expect(c[1]).toEqual({ keepAudioSessionActive: true }));
  });

  // 0.4.0 U10 で書き直した：ボールの主な音の再生器（声）が 1 つから 5 つになり、呼び出しは、間隔が過ぎた声を順に選ぶ（BR2.3）。
  // 前は、2 回目の呼び出しが同じ再生器に来たが、いまは別の声に来る。そこで、「戻している最中の同じ再生器への呼び出しは重ねない」を、
  // 5 つの声を 1 回ずつ使い切って、6 回目が同じ（まだ戻している最中の）声に戻ってきたときに見る。見ること（待たずに鳴らさない・重ねない・戻し終えたら鳴る）は同じ
  test('AC1.3.4 頭に戻していない再生器は、戻し終えてから鳴らす（待たずに鳴らさない）。戻している最中の同じ再生器への呼び出しは重ねない', async () => {
    const { result } = await renderHook(() => useToySounds(true));
    const finishers: (() => void)[] = [];
    soundPlayers().forEach((p) => {
      p.currentTime = 0.04; // 前に鳴らし終えた位置（頭に戻っていない）
      p.seekTo.mockImplementation(() => new Promise<void>((resolve) => finishers.push(resolve)));
    });
    const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(T0_SOUND);
    result.current.play('ball', 'bounce');
    expect(totalPlays()).toBe(0); // まだ戻している最中：鳴らさない
    for (let i = 1; i < 5; i += 1) {
      nowSpy.mockReturnValue(T0_SOUND + i * 1_000); // 声ごとの間隔は過ぎている。次の声を使う（別の再生器）
      result.current.play('ball', 'bounce');
    }
    expect(soundPlayers().reduce((n, p) => n + p.seekTo.mock.calls.length, 0)).toBe(5); // 5 つの声が、それぞれ 1 回ずつ戻している
    nowSpy.mockReturnValue(T0_SOUND + 5_000);
    result.current.play('ball', 'bounce'); // 6 回目：最初の声に戻る。まだ戻している最中：重ねない
    expect(soundPlayers().reduce((n, p) => n + p.seekTo.mock.calls.length, 0)).toBe(5);
    await act(async () => finishers.forEach((finish) => finish()));
    expect(totalPlays()).toBe(5); // 戻し終えて、5 つの声が 1 回ずつ鳴った（6 回目は重ねなかった）
    nowSpy.mockRestore();
  });
});

// ---------------------------------------------------------------------------------------------------------------
// B-10（通知センターを開くと遊びが終わる。US1.4）：iPad・iPhone で後ろに回ったとき、終えずに止めて、仮の記録を端末に置く。
// 180 秒以内に戻れば続け、超えたら後ろに回った時刻で終える。自動の側だけ。偽の AppState（実機の順）と偽の時計で、順と回数を見る。
// 本物の iPadOS が、通知センターの開閉・ホームへ出る・電話・ロックで、どの順・時刻で AppState を送るかは見えない（実機が要る）。
// ---------------------------------------------------------------------------------------------------------------
describe('田中さん：通知を下ろしても遊びが続く。本当に後ろに回っても、記録を失わない（B-10。US1.4。自動の側だけ。実機（本物）が要る）', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    clearLatestResult();
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const advance = (ms: number) =>
    act(async () => {
      jest.advanceTimersByTime(ms);
    });

  type Real = ReturnType<typeof createRecordHarness>;

  /** 遊びの画面を出す。AppState は偽物（実機の順）。`real` を渡すと、記録の置き場は本物の RecordSync（保存は iOS の写し・通信は偽物） */
  async function startPlay(options: { prefs?: Record<string, unknown>; platform?: 'ios' | 'android'; real?: Real } = {}) {
    const h = makeHarness({ platform: options.platform });
    if (options.real) (h.services as { records: unknown }).records = options.real.sync;
    const base = settingsDefaults(TEST_CATALOG);
    h.settings.setRead({ status: 'ok', settings: { ...base, playPreferences: { ...base.playPreferences, ...(options.prefs ?? {}) } } });
    const os = createU8AppState();
    jest.spyOn(AppState, 'addEventListener').mockImplementation(os.addEventListener as never);
    await renderWithApp(<PlayScreen />, h);
    const service = options.real ? options.real.sync : h.records.service;
    const saveDraft = jest.spyOn(service, 'saveDraft');
    const saveRecord = jest.spyOn(service, 'saveRecord');
    const field = () => screen.getByTestId('play-field');
    return {
      h,
      os,
      saveDraft,
      saveRecord,
      touch: async (id = 1) => drawStroke(field(), lineStroke(), id),
      openMenu: async (id = 9) => drawStroke(field(), alphaStroke(), id),
      endByMenu: async () => fireEvent.press(screen.getByTestId('owner-menu-end-button')),
    };
  }

  const clientIdOf = (spy: jest.SpyInstance) => (spy.mock.calls[0][0] as { clientId: string }).clientId;
  const orderOf = (spy: jest.SpyInstance | jest.Mock) => spy.mock.invocationCallOrder[0];

  test('AC1.4.3 待つ長さは 180 秒（3 分。人間の決め）。1 つの定数で、テストが読める', () => {
    expect(BACKGROUND_RESUME_WINDOW_MS).toBe(180_000);
  });

  test('AC1.4.1 通知を下ろして閉じる（inactive → active）：遊びが続く。結果の画面へ移らず、記録も置かない', async () => {
    const t = await startPlay();
    await advance(2 * SEC);
    await t.touch();
    await advance(3 * SEC);
    await act(async () => t.os.emit('inactive'));
    await advance(60 * SEC); // 開いたまま
    await act(async () => t.os.emit('active'));
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(t.saveDraft).not.toHaveBeenCalled();
    expect(t.saveRecord).not.toHaveBeenCalled();
    expect(screen.getByTestId('play-field')).toBeTruthy();
  });

  test('AC1.4.1 AC1.4.2 後ろに回り（inactive → background）、180 秒以内に戻る：結果の画面へ移らず、仮が置かれ、遊びが続く。終えると、同じ clientId の本物 1 回で、後ろにいた間は入らない', async () => {
    const t = await startPlay();
    await advance(2 * SEC);
    await t.touch();
    await advance(18 * SEC); // 始めて 20 秒
    await act(async () => t.os.goBackground('ios'));
    expect(mockRouter.replace).not.toHaveBeenCalled(); // 通知センターを開いた瞬間に、結果の画面へ移らない
    expect(t.saveRecord).not.toHaveBeenCalled();
    expect(t.saveDraft).toHaveBeenCalledTimes(1);
    expect(t.saveDraft.mock.calls[0][0]).toMatchObject({ durationMs: 20 * SEC, elapsedMs: 20 * SEC });
    const draftId = clientIdOf(t.saveDraft);

    await advance(100 * SEC); // 後ろにいる間（遊びの時計は止まっている）
    expect(mockRouter.replace).not.toHaveBeenCalled();
    await act(async () => t.os.comeBack('ios'));
    expect(mockRouter.replace).not.toHaveBeenCalled(); // 続く
    expect(screen.getByTestId('play-field')).toBeTruthy();

    await advance(10 * SEC);
    await t.openMenu();
    expect(screen.getByTestId('owner-menu-played-time')).toHaveTextContent('遊んだ時間　30秒'); // 20 秒＋10 秒。後ろにいた 100 秒は入らない
    await t.endByMenu();
    expect(mockRouter.replace).toHaveBeenCalledWith('/result');
    expect(t.saveRecord).toHaveBeenCalledTimes(1);
    expect(clientIdOf(t.saveRecord)).toBe(draftId); // 同じ clientId：仮が本物に置き換わる（二重にしない）
    expect(t.saveRecord.mock.calls[0][0]).toMatchObject({ durationMs: 30 * SEC });
    expect(orderOf(t.saveDraft)).toBeLessThan(orderOf(t.saveRecord));
    expect(orderOf(t.saveRecord)).toBeLessThan(orderOf(mockRouter.replace));
    const result = getLatestResult();
    expect(result).toMatchObject({ recorded: true, endReason: 'owner', record: { clientId: draftId, durationMs: 30 * SEC } });
  });

  test('AC1.4.2 後ろに回って 180 秒を超えて戻る：後ろに回った時刻（20 秒）で終わり、同じ clientId の本物を 1 回置いて、結果の画面へ。ちょうど 180 秒なら続く', async () => {
    const edge = await startPlay();
    await advance(2 * SEC);
    await edge.touch();
    await advance(18 * SEC);
    await act(async () => edge.os.goBackground('ios'));
    await advance(BACKGROUND_RESUME_WINDOW_MS);
    await act(async () => edge.os.comeBack('ios'));
    expect(mockRouter.replace).not.toHaveBeenCalled(); // ちょうど 180 秒は、「以内」

    const t = await startPlay();
    await advance(2 * SEC);
    await t.touch();
    await advance(18 * SEC);
    await act(async () => t.os.goBackground('ios'));
    const draftId = clientIdOf(t.saveDraft);
    mockRouter.replace.mockClear();
    await advance(BACKGROUND_RESUME_WINDOW_MS + 1);
    await act(async () => t.os.comeBack('ios'));
    expect(mockRouter.replace).toHaveBeenCalledWith('/result');
    expect(t.saveRecord).toHaveBeenCalledTimes(1);
    expect(clientIdOf(t.saveRecord)).toBe(draftId);
    expect(t.saveRecord.mock.calls[0][0]).toMatchObject({ durationMs: 20 * SEC }); // 後ろに回った時刻まで（戻った時刻ではない）
    expect(orderOf(t.saveRecord)).toBeLessThan(orderOf(mockRouter.replace));
    expect(getLatestResult()).toMatchObject({ recorded: true, endReason: 'background', record: { clientId: draftId } });
  });

  test('AC1.4.2 後ろに回ったまま（active が来ない）：結果の画面へ移らず、仮が 1 回だけ置かれたまま。遊びは、自分から終わらない', async () => {
    const t = await startPlay();
    await advance(2 * SEC);
    await t.touch();
    await advance(8 * SEC);
    await act(async () => t.os.goBackground('ios'));
    await advance(30 * 60 * SEC);
    expect(t.saveDraft).toHaveBeenCalledTimes(1);
    expect(t.saveRecord).not.toHaveBeenCalled();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  test('AC1.4.2 background が続けて来る・active と background を短い間隔で繰り返す：仮の clientId は変わらず、終えると本物は 1 回（同じ clientId）', async () => {
    const t = await startPlay();
    await advance(2 * SEC);
    await t.touch();
    await advance(3 * SEC);
    await act(async () => {
      t.os.emit('inactive');
      t.os.emit('background');
      t.os.emit('background');
    });
    expect(t.saveDraft).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 3; i += 1) {
      await advance(2 * SEC);
      await act(async () => t.os.comeBack('ios'));
      await advance(1 * SEC);
      await act(async () => t.os.goBackground('ios'));
    }
    expect(t.saveDraft).toHaveBeenCalledTimes(4);
    const ids = new Set(t.saveDraft.mock.calls.map((c) => (c[0] as { clientId: string }).clientId));
    expect(ids.size).toBe(1);
    expect(mockRouter.replace).not.toHaveBeenCalled();
    await act(async () => t.os.comeBack('ios'));
    await advance(1 * SEC);
    await t.openMenu();
    await t.endByMenu();
    expect(t.saveRecord).toHaveBeenCalledTimes(1);
    expect(clientIdOf(t.saveRecord)).toBe([...ids][0]);
  });

  test('AC1.4.2 後ろに回る前に、遊びの上限をもう過ぎていた：仮にせず、その場で上限のわけで終える（今までどおり）', async () => {
    const t = await startPlay({ prefs: { playCapMinutes: 1 } });
    await advance(2 * SEC);
    await t.touch();
    jest.setSystemTime(Date.now() + 120 * SEC); // タイマーが来ないまま、上限（1 分）を過ぎた
    await act(async () => t.os.goBackground('ios'));
    expect(t.saveDraft).not.toHaveBeenCalled();
    expect(t.saveRecord).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).toHaveBeenCalledWith('/result');
    expect(getLatestResult()).toMatchObject({ recorded: true, endReason: 'playCap' });
  });

  test('AC1.4.1 飼い主メニューを開いたまま後ろに回って、戻る：メニューは出たまま。残りの秒数は、後ろにいた間に減らない', async () => {
    const t = await startPlay();
    await advance(2 * SEC);
    await t.touch();
    await t.openMenu();
    await advance(3 * SEC);
    expect(screen.getByTestId('owner-menu-countdown')).toHaveTextContent('7秒で遊びに戻ります');
    await act(async () => t.os.goBackground('ios'));
    expect(t.saveDraft).toHaveBeenCalledTimes(1);
    await advance(60 * SEC);
    await act(async () => t.os.comeBack('ios'));
    await advance(300);
    expect(screen.getByTestId('owner-menu')).toBeTruthy();
    expect(screen.getByTestId('owner-menu-countdown')).toHaveTextContent('7秒で遊びに戻ります');
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  test('AC1.4.1 触っていない・見られていなくて 10 秒より短い遊び（記録にならない）：仮は置かない。180 秒以内なら続き、超えて戻ると結果の画面（記録しない）', async () => {
    const t = await startPlay();
    await advance(5 * SEC);
    await act(async () => t.os.goBackground('ios'));
    expect(t.saveDraft).not.toHaveBeenCalled();
    expect(mockRouter.replace).not.toHaveBeenCalled();
    await advance(BACKGROUND_RESUME_WINDOW_MS + 1);
    await act(async () => t.os.comeBack('ios'));
    expect(mockRouter.replace).toHaveBeenCalledWith('/result');
    expect(t.saveRecord).not.toHaveBeenCalled();
    expect(getLatestResult()).toMatchObject({ recorded: false });
  });

  test('B-75 AC1.3.3 触っていなくても 10 秒以上の遊び（記録になる）：後ろに回ると仮が 1 回置かれ（触った回数 0）、180 秒を超えて戻ると、同じ clientId の本物が 1 回だけ。仮の決めと本物の決めは同じ', async () => {
    const t = await startPlay();
    await advance(20 * SEC);
    await act(async () => t.os.goBackground('ios'));
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(t.saveRecord).not.toHaveBeenCalled();
    expect(t.saveDraft).toHaveBeenCalledTimes(1);
    expect(t.saveDraft.mock.calls[0][0]).toMatchObject({ durationMs: 20 * SEC, elapsedMs: 20 * SEC, tapCount: 0, hitCounts: {} });
    const draftId = clientIdOf(t.saveDraft);
    await advance(BACKGROUND_RESUME_WINDOW_MS + 1);
    await act(async () => t.os.comeBack('ios'));
    expect(mockRouter.replace).toHaveBeenCalledWith('/result');
    expect(t.saveRecord).toHaveBeenCalledTimes(1);
    expect(clientIdOf(t.saveRecord)).toBe(draftId);
    expect(t.saveRecord.mock.calls[0][0]).toMatchObject({ durationMs: 20 * SEC, tapCount: 0, hitCounts: {} });
    expect(orderOf(t.saveDraft)).toBeLessThan(orderOf(t.saveRecord));
    expect(getLatestResult()).toMatchObject({ recorded: true, endReason: 'background', record: { clientId: draftId } });
  });

  test('B-75 AC1.3.3 触っていなくて 9 秒の遊び：後ろに回っても仮は置かない（10 秒より短い）。11 秒の遊びは仮を置く（仮の境目も、本物と同じ 10 秒）', async () => {
    const short = await startPlay();
    await advance(9 * SEC);
    await act(async () => short.os.goBackground('ios'));
    expect(short.saveDraft).not.toHaveBeenCalled();

    const long = await startPlay();
    await advance(11 * SEC);
    await act(async () => long.os.goBackground('ios'));
    expect(long.saveDraft).toHaveBeenCalledTimes(1);
  });

  test('AC1.4.2 仮が置けなくても（投げる・失敗する）、遊びは止めて待ち、結果の画面へ移らない。ログは save_threw（place: draft）', async () => {
    const rejecting = await startPlay();
    rejecting.saveDraft.mockImplementation(() => Promise.reject(new Error('disk full')));
    await advance(2 * SEC);
    await rejecting.touch();
    await act(async () => rejecting.os.goBackground('ios'));
    await act(async () => advance(10));
    expect(rejecting.h.log.count('save_threw')).toBe(1);
    expect(mockRouter.replace).not.toHaveBeenCalled();

    const throwing = await startPlay();
    throwing.saveDraft.mockImplementation(() => {
      throw new Error('sync boom');
    });
    await advance(2 * SEC);
    await throwing.touch();
    await act(async () => throwing.os.goBackground('ios'));
    expect(throwing.h.log.count('save_threw')).toBe(1);
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  test('AC1.4.2 Android は今のまま：通常の後ろ（許可を聞いていない）は、仮を置かず、その場で終える', async () => {
    const t = await startPlay({ platform: 'android' });
    await advance(2 * SEC);
    await t.touch();
    await advance(10 * SEC); // 許可を頼んだ直後の 3 秒を過ぎる
    await act(async () => t.os.goBackground('android'));
    expect(t.saveDraft).not.toHaveBeenCalled();
    expect(t.saveRecord).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).toHaveBeenCalledWith('/result');
  });

  test('AC1.4.2 本物の RecordSync：後ろに回ると、仮が端末に（draft の印つきで）置かれ、送られない。戻って終えると、同じ clientId の 1 件が送られ、端末の列は空', async () => {
    const real = createRecordHarness();
    const t = await startPlay({ real });
    await advance(2 * SEC);
    await t.touch();
    await advance(18 * SEC);
    await act(async () => t.os.goBackground('ios'));
    await act(async () => flush(40));
    const onDisk = JSON.parse(real.storage.disk.file(PENDING_KEY_V2) as string) as Array<{ clientId: string; draft?: boolean; durationMs: number }>;
    expect(onDisk).toHaveLength(1);
    expect(onDisk[0]).toMatchObject({ draft: true, durationMs: 20 * SEC });
    expect(real.table.inserts).toHaveLength(0); // 仮は送らない
    expect(real.sync.status().count).toBe(0); // 件数にも出さない

    await advance(100 * SEC);
    await act(async () => t.os.comeBack('ios'));
    await advance(10 * SEC);
    await t.openMenu();
    await t.endByMenu();
    await act(async () => flush(60));
    expect(real.table.inserts).toHaveLength(1);
    expect(real.table.inserts[0]).toMatchObject({ client_id: onDisk[0].clientId, duration_ms: 30 * SEC });
    expect(real.sync.pendingRecords()).toHaveLength(0); // 二重もない。仮も残らない
  });

  test('AC1.4.2 本物の RecordSync：後ろに回ったまま殺されても、次の起動で仮が本物になり、送られる（記録を失わない）', async () => {
    const real = createRecordHarness();
    const t = await startPlay({ real });
    await advance(2 * SEC);
    await t.touch();
    await advance(18 * SEC);
    await act(async () => t.os.goBackground('ios'));
    await act(async () => flush(40));
    expect(real.table.inserts).toHaveLength(0);

    const next = createRecordHarness({ storage: real.storage.restart() }); // アプリが殺されて、開き直された
    await next.sync.init();
    const kept = next.sync.pendingRecords();
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ durationMs: 20 * SEC });
    expect('draft' in kept[0]).toBe(false); // 本物になった
    expect(next.sync.status().count).toBe(1);
    await next.sync.retry();
    expect(next.table.inserts).toHaveLength(1);
    expect(next.table.inserts[0]).toMatchObject({ client_id: kept[0].clientId, duration_ms: 20 * SEC });
    expect(next.sync.status().count).toBe(0);
  });

  // 確認の指摘 R-01：遊びの画面が finish を通らずに外れたとき、仮のままだと、この起動の間は送られず、まとめが止まる
  test('AC1.4.2 本物の RecordSync：後ろに回ったまま、遊びの画面が外れたら（finish を通らない）、仮は同じ clientId の本物になり、まとめの前提の送り直しで送られる', async () => {
    const real = createRecordHarness();
    const t = await startPlay({ real });
    await advance(2 * SEC);
    await t.touch();
    await advance(18 * SEC);
    await act(async () => t.os.goBackground('ios'));
    await act(async () => flush(40));
    const draftId = clientIdOf(t.saveDraft);
    expect(real.sync.pendingRecords()[0]).toMatchObject({ clientId: draftId, draft: true });
    expect(t.saveRecord).not.toHaveBeenCalled();

    await act(async () => screen.unmount());
    await act(async () => flush(60));
    expect(t.saveRecord).toHaveBeenCalledTimes(1);
    expect(clientIdOf(t.saveRecord)).toBe(draftId); // 同じ clientId：仮を置き換える。二重にならない
    // 本物になって、その場で送られる（通信は偽物）。この起動の間も、まとめを止める「送れていない記録」は残らない
    expect(real.table.inserts).toHaveLength(1);
    expect(real.table.inserts[0]).toMatchObject({ client_id: draftId, duration_ms: 20 * SEC });
    expect(real.sync.pendingRecords()).toHaveLength(0);
    expect(real.sync.status().count).toBe(0);
  });

  test('AC1.4.2 画面が外れても、仮を置いていない遊び・終えた遊びは、保存を余計に頼まない', async () => {
    const a = await startPlay();
    await advance(2 * SEC);
    await a.touch();
    await act(async () => screen.unmount());
    expect(a.saveRecord).not.toHaveBeenCalled(); // 後ろに回っていない（仮なし）

    const b = await startPlay();
    await advance(2 * SEC);
    await b.touch();
    await advance(18 * SEC);
    await act(async () => b.os.goBackground('ios')); // 仮が置かれる
    await advance(10 * SEC);
    await act(async () => b.os.comeBack('ios'));
    await b.openMenu();
    await b.endByMenu();
    expect(b.saveDraft).toHaveBeenCalledTimes(1);
    expect(b.saveRecord).toHaveBeenCalledTimes(1);
    await act(async () => screen.unmount());
    expect(b.saveRecord).toHaveBeenCalledTimes(1); // 終えたあとの外れでは、増えない
  });

  test('AC1.4.2 画面が外れるときの保存の頼みが投げても、外れは止まらない（記録は仮のまま残る）', async () => {
    const t = await startPlay();
    await advance(2 * SEC);
    await t.touch();
    await advance(18 * SEC);
    await act(async () => t.os.goBackground('ios'));
    expect(t.saveDraft).toHaveBeenCalledTimes(1);
    t.saveRecord.mockImplementation(() => {
      throw new Error('boom');
    });
    await act(async () => screen.unmount()); // 投げたら、ここで落ちる
    expect(t.saveRecord).toHaveBeenCalledTimes(1);
    expect(t.h.log.count('save_threw')).toBe(1);
  });
});

// ======================================================================
// Step 8（Step 26 で書き直し）：遊びの間の向きの固定（B-12・B-11。US1.2。自動の側だけ。実機（本物）が要る）
// 固定は、窓の形（縦か横か）だけで決める。部品が答える向きは、固定に使わない（Build and Test の戻り 2。
// 起動直後、部品の「いまの向き」は当て推量のことがあり、片側だけの固定は、反対側に持った iPad で 180 度回った）。
// 人間の決め（2026-12-08）：「向きが変わらない」は、縦と横が入れかわらないこと。遊びの間の 180 度の入れかえは受け入れる。
// 偽物が見せられるのは、「どの固定を頼んだか」「いつ解いたか」だけ。本物の端末が、頼みを受けて向きを保つかは、見えない
// ======================================================================
describe('田中さん：遊びの間は、始めた形（縦か横か）で固定し、終わったら向きに従う（B-12・B-11。US1.2。自動の側だけ。実機（本物）が要る）', () => {
  const lock = ScreenOrientation.lockAsync as jest.Mock;
  const unlock = ScreenOrientation.unlockAsync as jest.Mock;
  const read = ScreenOrientation.getOrientationAsync as jest.Mock;
  const { Orientation, OrientationLock } = ScreenOrientation;

  const PHONE_PORTRAIT = { width: 390, height: 844 };
  const PHONE_LANDSCAPE = { width: 844, height: 390 };
  const IPAD_PORTRAIT = { width: 820, height: 1180 };
  const IPAD_LANDSCAPE = { width: 1180, height: 820 };
  /** 片側だけの固定（反対側に持った端末が、始めに 180 度回る）。遊びの間は、1 度も頼まない */
  const ONE_SIDED = [OrientationLock.PORTRAIT_UP, OrientationLock.PORTRAIT_DOWN, OrientationLock.LANDSCAPE_LEFT, OrientationLock.LANDSCAPE_RIGHT];

  beforeEach(() => {
    jest.useFakeTimers();
    clearLatestResult();
    resetRouter();
    lock.mockClear();
    unlock.mockClear();
    read.mockClear();
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  /** 画面の大きさを決めて、遊びの画面を出す。部品が答える向き（`answer`）は、固定に使われないことを見せるために、変えられる */
  async function startAt(size: { width: number; height: number }, answer: ScreenOrientation.Orientation = Orientation.PORTRAIT_UP) {
    read.mockImplementation(() => Promise.resolve(answer));
    const original = Dimensions.get.bind(Dimensions);
    jest.spyOn(Dimensions, 'get').mockImplementation(((which: 'window' | 'screen') =>
      which === 'window' ? { ...size, scale: 2, fontScale: 1 } : original(which)) as typeof Dimensions.get);
    const view = await renderWithApp(<PlayScreen />, makeHarness());
    await act(async () => undefined);
    return view;
  }
  const lockedTo = () => lock.mock.calls.map((c) => c[0]);

  test.each([
    ['iPhone・縦', PHONE_PORTRAIT, OrientationLock.PORTRAIT],
    ['iPhone・横', PHONE_LANDSCAPE, OrientationLock.LANDSCAPE],
    ['iPad・縦', IPAD_PORTRAIT, OrientationLock.PORTRAIT],
    ['iPad・横', IPAD_LANDSCAPE, OrientationLock.LANDSCAPE],
  ])('AC1.2.1・AC1.2.2・AC2.8.1 %s で始めたら、縦（上下どちらも可）／横（左右どちらも可）で固定を頼む（縦と横が入れかわらないための頼み）', async (_name, size, expected) => {
    await startAt(size);
    expect(lockedTo()).toEqual([expected]);
  });

  test.each([
    ['不明', Orientation.UNKNOWN],
    ['縦（上）', Orientation.PORTRAIT_UP],
    ['縦（逆さ）', Orientation.PORTRAIT_DOWN],
    ['横（左）', Orientation.LANDSCAPE_LEFT],
    ['横（右）', Orientation.LANDSCAPE_RIGHT],
  ])('AC2.8.1（R-10）部品が向きを「%s」と答えても（当て推量でも）、固定は窓の形だけで決まる。縦の窓なら縦、横の窓なら横', async (_name, answer) => {
    await startAt(IPAD_PORTRAIT, answer);
    expect(lockedTo()).toEqual([OrientationLock.PORTRAIT]);
    lock.mockClear();
    jest.restoreAllMocks();
    await startAt(IPAD_LANDSCAPE, answer);
    expect(lockedTo()).toEqual([OrientationLock.LANDSCAPE]);
  });

  test('AC1.2.1・AC2.8.1（R-10）片側だけの固定（縦の上・縦の逆さ・横の左・横の右）は、どの始め方でも、1 度も頼まない', async () => {
    for (const size of [PHONE_PORTRAIT, PHONE_LANDSCAPE, IPAD_PORTRAIT, IPAD_LANDSCAPE]) {
      for (const answer of [Orientation.UNKNOWN, Orientation.PORTRAIT_UP, Orientation.LANDSCAPE_LEFT, Orientation.LANDSCAPE_RIGHT]) {
        lock.mockClear();
        jest.restoreAllMocks();
        const view = await startAt(size, answer);
        expect(lock).toHaveBeenCalledTimes(1);
        for (const requested of lockedTo()) expect(ONE_SIDED).not.toContain(requested);
        await view.unmount();
      }
    }
  });

  test.each([
    ['iPhone・縦', PHONE_PORTRAIT],
    ['iPad・縦（ホームボタンなし）', IPAD_PORTRAIT],
  ])('AC1.2.1・AC2.8.1（R-17）%s：縦（上下どちらも可）を端末が断っても、縦（上）で頼み直して固定が付く。遊びは続き、断られたことが記録に残る', async (_name, size) => {
    lock.mockImplementation((requested: number) => (requested === OrientationLock.PORTRAIT ? Promise.reject(new Error('refused')) : Promise.resolve()));
    const h = makeHarness();
    const original = Dimensions.get.bind(Dimensions);
    jest.spyOn(Dimensions, 'get').mockImplementation(((which: 'window' | 'screen') =>
      which === 'window' ? { ...size, scale: 2, fontScale: 1 } : original(which)) as typeof Dimensions.get);
    await renderWithApp(<PlayScreen />, h);
    await act(async () => undefined);
    expect(lockedTo()).toEqual([OrientationLock.PORTRAIT, OrientationLock.PORTRAIT_UP]);
    expect(h.log.reports).toContainEqual({ event: 'orientation_lock_failed', fields: { place: 'play', kind: 'portrait_refused' } });
    expect(h.log.reports).not.toContainEqual({ event: 'orientation_lock_failed', fields: { place: 'play', kind: 'lock' } });
    expect(screen.getByTestId('play-field')).toBeOnTheScreen();
    lock.mockReset().mockImplementation(() => Promise.resolve());
  });

  test('AC1.2.1（R-17）横は、断られても頼み直さない。失敗として記録に残り、遊びは続く', async () => {
    lock.mockImplementation(() => Promise.reject(new Error('refused')));
    const h = makeHarness();
    const original = Dimensions.get.bind(Dimensions);
    jest.spyOn(Dimensions, 'get').mockImplementation(((which: 'window' | 'screen') =>
      which === 'window' ? { ...PHONE_LANDSCAPE, scale: 2, fontScale: 1 } : original(which)) as typeof Dimensions.get);
    await renderWithApp(<PlayScreen />, h);
    await act(async () => undefined);
    expect(lockedTo()).toEqual([OrientationLock.LANDSCAPE]);
    expect(h.log.count('orientation_lock_failed')).toBe(1);
    expect(screen.getByTestId('play-field')).toBeOnTheScreen();
    lock.mockReset().mockImplementation(() => Promise.resolve());
  });

  test('AC1.2.1 診断がオフ（既定）のとき、遊びの始めに、部品の向きを読む呼び出しをしない（読んだ値を、固定に使わないため）', async () => {
    await startAt(PHONE_PORTRAIT);
    expect(read).not.toHaveBeenCalled();
  });

  test('AC1.2.1 固定の頼みが失敗しても、遊びは続く。失敗は記録に残る', async () => {
    lock.mockImplementationOnce(() => Promise.reject(new Error('lock')));
    const h = makeHarness();
    await renderWithApp(<PlayScreen />, h);
    await act(async () => undefined);
    expect(h.log.count('orientation_lock_failed')).toBe(1);
    expect(screen.getByTestId('play-field')).toBeOnTheScreen();
  });

  test('AC1.2.3 遊びを終えたら固定を解く（結果の画面・ホームは、向きに従って回る）。遊んでいる間は解かない', async () => {
    await startAt(PHONE_PORTRAIT);
    expect(unlock).not.toHaveBeenCalled();
    await drawStroke(screen.getByTestId('play-field'), alphaStroke());
    await fireEvent.press(screen.getByTestId('owner-menu-end-button'));
    expect(mockRouter.replace).toHaveBeenCalledWith('/result');
    expect(unlock).toHaveBeenCalledTimes(1);
    expect(lock.mock.invocationCallOrder[0]).toBeLessThan(unlock.mock.invocationCallOrder[0]);
  });

  test('AC1.2.4 前回の形を残さない：横で遊んで終えたあと、縦で始めると、前回の横ではなく、今の縦で固定を頼む（逆も）', async () => {
    const first = await startAt(PHONE_LANDSCAPE);
    await drawStroke(screen.getByTestId('play-field'), alphaStroke());
    await fireEvent.press(screen.getByTestId('owner-menu-end-button'));
    expect(unlock).toHaveBeenCalledTimes(1);
    await first.unmount();
    jest.restoreAllMocks();
    lock.mockClear();
    await startAt(PHONE_PORTRAIT);
    expect(lockedTo()).toEqual([OrientationLock.PORTRAIT]);
  });
});

// ======================================================================
// Step 25（Build and Test の戻り 1）：向きの診断は、診断が入っているビルドでだけ出る（確かめ用。配る版には出ない）
// 偽物が見せられるのは、「診断を呼ぶか・画面に出るか」だけ。診断が見せる値が本物の端末で何かは、実機で見る
// ======================================================================
describe('Step 25：向きの診断は、環境変数 EXPO_PUBLIC_ORIENTATION_PROBE=1 のビルドでだけ出る', () => {
  const lock = ScreenOrientation.lockAsync as jest.Mock;
  const read = ScreenOrientation.getOrientationAsync as jest.Mock;
  const readLock = ScreenOrientation.getOrientationLockAsync as jest.Mock;
  const { Orientation } = ScreenOrientation;
  const saved = process.env.EXPO_PUBLIC_ORIENTATION_PROBE;

  beforeEach(() => {
    jest.useFakeTimers();
    clearLatestResult();
    resetRouter();
    lock.mockClear();
    read.mockReset().mockImplementation(() => Promise.resolve(Orientation.UNKNOWN));
    readLock.mockClear();
    jest.spyOn(Dimensions, 'get').mockImplementation((() => ({ width: 820, height: 1180, scale: 2, fontScale: 1 })) as typeof Dimensions.get);
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    if (saved === undefined) delete process.env.EXPO_PUBLIC_ORIENTATION_PROBE;
    else process.env.EXPO_PUBLIC_ORIENTATION_PROBE = saved;
    read.mockReset().mockImplementation(() => Promise.resolve(Orientation.PORTRAIT_UP));
  });

  test('診断なし（既定）：画面に診断が出ず、診断のための向きの呼び出し（部品の向き・頼んだあとの読み）も、1 つもない。固定は窓の形で頼む', async () => {
    delete process.env.EXPO_PUBLIC_ORIENTATION_PROBE;
    await renderWithApp(<PlayScreen />, makeHarness());
    await act(async () => undefined);
    await act(async () => {
      jest.advanceTimersByTime(1500);
    });
    expect(screen.queryByTestId('orientation-probe', { hidden: true })).toBeNull();
    expect(readLock).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled(); // 診断の「部品の向き」を読む分が、足されていない（固定にも使わない）
    expect(lock.mock.calls).toEqual([[ScreenOrientation.OrientationLock.PORTRAIT]]);
  });

  test('診断あり：6 つの値が画面に出る（部品は「不明」と答え、窓の形から縦で頼み、1 秒後に部品の向きが入る）', async () => {
    process.env.EXPO_PUBLIC_ORIENTATION_PROBE = '1';
    await renderWithApp(<PlayScreen />, makeHarness());
    await act(async () => undefined);
    expect(screen.getByTestId('orientation-probe', { hidden: true })).toBeTruthy();
    const text = () => within(screen.getByTestId('orientation-probe', { hidden: true })).queryAllByText(/./, { hidden: true }).map((n) => n.props.children as string);
    expect(text()).toEqual(expect.arrayContaining(['部品の向き（始め）UNKNOWN', '頼んだ固定 PORTRAIT', '失敗 なし']));
    read.mockImplementation(() => Promise.resolve(Orientation.PORTRAIT_UP));
    await act(async () => {
      jest.advanceTimersByTime(1500);
    });
    expect(text()).toEqual(expect.arrayContaining(['1 秒後の部品の向き PORTRAIT_UP', '頼んだあとの部品の固定 PORTRAIT_UP']));
    expect(text()).toHaveLength(6);
  });

  test('診断あり：部品が「横（左）」と答えても、固定は窓の形（縦）で頼む。診断の読みは、固定に使われない', async () => {
    process.env.EXPO_PUBLIC_ORIENTATION_PROBE = '1';
    read.mockImplementation(() => Promise.resolve(Orientation.LANDSCAPE_LEFT));
    await renderWithApp(<PlayScreen />, makeHarness());
    await act(async () => undefined);
    expect(lock.mock.calls).toEqual([[ScreenOrientation.OrientationLock.PORTRAIT]]);
    const text = within(screen.getByTestId('orientation-probe', { hidden: true })).queryAllByText(/./, { hidden: true }).map((n) => n.props.children as string);
    expect(text).toContain('部品の向き（始め）LANDSCAPE_LEFT');
  });

  test('診断あり：縦を断られて頼み直したら、頼んだ固定が「PORTRAIT→PORTRAIT_UP」になり、失敗の行に頼み直した旨が出る', async () => {
    process.env.EXPO_PUBLIC_ORIENTATION_PROBE = '1';
    lock.mockImplementation((requested: number) => (requested === ScreenOrientation.OrientationLock.PORTRAIT ? Promise.reject(new Error('refused')) : Promise.resolve()));
    await renderWithApp(<PlayScreen />, makeHarness());
    await act(async () => undefined);
    await act(async () => {
      jest.advanceTimersByTime(1500);
    });
    const text = within(screen.getByTestId('orientation-probe', { hidden: true })).queryAllByText(/./, { hidden: true }).map((n) => n.props.children as string);
    expect(text).toEqual(expect.arrayContaining(['頼んだ固定 PORTRAIT→PORTRAIT_UP', '失敗 断られ、頼み直した（縦（上））']));
    lock.mockReset().mockImplementation(() => Promise.resolve());
  });

  test('診断あり：診断は、指も読み上げも受けない（遊びの邪魔にならない）', async () => {
    process.env.EXPO_PUBLIC_ORIENTATION_PROBE = '1';
    await renderWithApp(<PlayScreen />, makeHarness());
    await act(async () => undefined);
    const box = screen.getByTestId('orientation-probe', { hidden: true });
    expect(box.props.pointerEvents).toBe('none');
    expect(box.props.accessibilityElementsHidden).toBe(true);
  });
});
