/**
 * 横尾さん（読み上げ・大きい文字）の流れから導いた受入基準のテスト（0.3.1。AC4.x）。
 * 偽物が見せられるのは、値・呼び出し・文だけ。VoiceOver・TalkBack の実際の読み上げ（AC4.1.1 の実機・AC4.1.2・AC4.3.3 など）は、
 * ここでは「読み上げに渡す名前・値の文字」だけを確かめる（`code-summary.md` に「自動の側だけ。実機が要る」と書く）。
 * S8 の画面を出す偽物の置き方は、`us2-imai-s8.test.tsx`・`__tests__/screens/preySettings.test.tsx` と同じ。
 */
import { act, fireEvent, screen } from '@testing-library/react-native';
import React from 'react';
import { AccessibilityInfo } from 'react-native';

import {
  catWatchedMs,
  elapsedAtMenuMs,
  elapsedMs,
  endByOwner,
  observeLook,
  openMenu,
  outcomeOf,
  startSession,
  type LookObservation,
} from '../../src/domain/playSession';
import { PREY_KINDS } from '../../src/prey/kinds';
import { SETUP_TEXT } from '../../src/preySetup/setupTexts';
import { orderSummaryLine } from '../../src/shell/homeTexts';
import { PreySettingsScreen } from '../../src/screens/PreySettingsScreen';
import type { DeviceSettings } from '../../src/settings/types';
import { mockRouter, resetRouter } from '../helpers/routerMock';
import { resetFocus } from '../helpers/u9/fakeFocus';
import { resetRig } from '../helpers/u9/previewRig';
import { setParams } from '../helpers/u9/routerU9';
import { mountHome, mountRecords, mountSettings, mountWelcome, withOrder } from '../helpers/storyMounts';
import { createRig, flush, mountScreen, noneSelected, prepareEnv, touch as touchAt } from '../helpers/u9/screens';
import { drawStroke } from '../helpers/appHarness';
import { anonymousDevice, createFlow, currentPath, mountFlow, serveInsertedRecords } from '../helpers/flowHarness';
import { createHarness as createSettingsHarness } from '../helpers/settingsHarness';
import { cropRisks, expectSentence, isTouchButton, spokenText, squash, touchSize, visibleText } from '../helpers/textChecks';
import { longestSettings } from '../helpers/settingsHarness';
import { MESSAGES } from '../../src/shell/operationMessages';
import { WELCOME_TEXT } from '../../src/shell/screenTexts';
import type { AccountOperation } from '../../src/account/types';
import { alphaStroke, lineStroke } from '../fixtures/strokes';
import { clearLatestResult, getLatestResult } from '../../src/state/resultStore';
import { RECORDS_TEXT } from '../../src/shell/recordsTexts';
import { SETTINGS_TEXT, secondsLabel } from '../../src/shell/settingsTexts';
import { ACCOUNT_TEXT } from '../../src/ui/AccountSection';

jest.mock('expo-router', () => require('../helpers/u9/routerU9'));
jest.mock('react-native-reanimated', () => require('../helpers/u9/previewRig').reanimatedMock());
jest.mock('react-native-worklets', () => require('../helpers/u9/previewRig').workletsMock());
// 見本の偽物の世界に、遊びの画面（`PlayField`）が触る関数を足す（流れ全体のテスト。当たらない・音の合図なしの世界）
jest.mock('../../src/prey/engine/world', () => ({
  ...require('../helpers/u9/previewRig').worldModuleMock(),
  touchWorld: () => ({ hit: false, cues: [], hitKinds: [] }),
  pointWorld: () => undefined,
  setBoredMultiplier: () => undefined,
}));
jest.mock('../../src/prey/engine/drawWorld', () => require('../helpers/u9/previewRig').drawWorldModuleMock());
jest.mock('../../src/prey/engine/drawStill', () => require('../helpers/u9/previewRig').drawStillModuleMock());
jest.mock('../../src/preySetup/useScreenFocus', () => require('../helpers/u9/fakeFocus'));

beforeEach(() => {
  prepareEnv();
  resetRouter();
  resetRig();
  resetFocus(true);
  setParams({ kind: 'mouse' });
  jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

const MOUSE = { selected: true, count: 3, intervalSec: 12, spreadSec: 5, sizeScale: 1, speedScale: 1 };
const mouseOnly = (over: Partial<typeof MOUSE> = {}) => noneSelected({ mouse: { ...MOUSE, ...over } });
const t = (id: string) => screen.getByTestId(id);

async function mount(settings: DeviceSettings = mouseOnly(), options: { ready?: boolean } = {}) {
  const r = createRig();
  r.settings.setRead({ status: 'ok', settings, notice: false });
  const view = await mountScreen(<PreySettingsScreen focusHandleOf={() => 3} />, r, options);
  return { r, view };
}

// v0.4.0 U3：ホームの要約は、「選んでいる獲物」から「獲物の順番：A → B → C」（最初の 3 段・4 段から「ほか ○ 段」）に変わった（BR3.2）。
// B-06（数を二重に言わない）の性質は、新しい要約でも守る：名前の数と「ほか ○ 段」の数で、段の数が 1 回だけ分かる。
describe('横尾さん：ホームの獲物の要約は、数を二重に言わない（B-06。US4.3。v0.4.0 で「獲物の順番」の要約に変わった）', () => {
  const ALL = PREY_KINDS.map((k) => k.id);
  const nameOf = (id: string) => PREY_KINDS.find((k) => k.id === id)!.name;
  const summary = () => screen.getByTestId('home-prey-summary').props.children as string;

  test('AC4.3.1 獲物を 7 段入れていると、要約は「獲物の順番：A → B → C ほか 4 段」。「（7 種類）」「7 段」は付かない', async () => {
    expect(ALL).toHaveLength(7);
    await mountHome(createRig(), { settings: withOrder(ALL) });
    expect(summary()).toBe(`獲物の順番：${nameOf(ALL[0])} → ${nameOf(ALL[1])} → ${nameOf(ALL[2])} ほか 4 段`);
    expect(summary()).not.toMatch(/（\d+ 種類）/);
    expect(summary()).not.toMatch(/7 (種類|段)/);
  });

  test('AC4.3.2 獲物を 4 段入れていると、「A → B → C ほか 1 段」の形（段の並びのまま。一覧の並びに直さない）', async () => {
    const four = ['mouse', 'bird', 'kedama', 'ball'];
    await mountHome(createRig(), { settings: withOrder(four) });
    expect(summary()).toBe(`獲物の順番：${nameOf('mouse')} → ${nameOf('bird')} → ${nameOf('kedama')} ほか 1 段`);
    expect(summary()).not.toMatch(/（4 種類）/);
  });

  test.each([
    [4, 1],
    [5, 2],
    [6, 3],
    [7, 4],
    [14, 11],
  ])('AC4.3.1・AC4.3.2 %i 段のとき、「ほか」の数は %i（段の数 − 3）。名前は並びの初めの 3 つだけ', (n, rest) => {
    const names = Array.from({ length: n }, (_, i) => String.fromCharCode(65 + i));
    expect(orderSummaryLine(names)).toBe(`獲物の順番：A → B → C ほか ${rest} 段`);
  });

  test('AC4.3.1 3 段までは、全部の名前（「ほか」は付かない）。境目は 3 と 4', () => {
    expect(orderSummaryLine(['A', 'B', 'C'])).toBe('獲物の順番：A → B → C');
    expect(orderSummaryLine(['A', 'B', 'C', 'D'])).toBe('獲物の順番：A → B → C ほか 1 段');
    expect(orderSummaryLine([])).toBeUndefined();
  });

  test('AC4.3.3（自動の側。実機が要る）読み上げに渡る文は、見える文と同じ 1 つの文字（別の読み上げ用の文を持たない）', async () => {
    await mountHome(createRig(), { settings: withOrder(ALL) });
    const el = screen.getByTestId('home-prey-summary');
    expect(el.props.accessibilityLabel).toBeUndefined(); // 見える文字がそのまま読まれる
    expect(typeof el.props.children).toBe('string');
  });
});

describe('横尾さん：S8 のスライダーは、名前と値が読み上げられる（B-30。US4.1）', () => {
  test('AC4.1.1 4 つのスライダーが、読み上げに渡す名前・今の値・範囲を持つ（役割は adjustable）', async () => {
    await mount();
    const read = (name: string) => {
      const p = t(`prey-settings-${name}`).props;
      return { role: p.accessibilityRole, label: p.accessibilityLabel, value: p.accessibilityValue };
    };
    expect(read('interval')).toEqual({ role: 'adjustable', label: '間', value: { min: 0, max: 30, now: 12, text: '12 秒' } });
    expect(read('spread')).toEqual({ role: 'adjustable', label: 'ばらつき', value: { min: 0, max: 12, now: 5, text: '± 5 秒' } });
    expect(read('size')).toEqual({ role: 'adjustable', label: '大きさ', value: { min: 0.5, max: 2, now: 1, text: '1.0 倍' } });
    expect(read('speed')).toEqual({ role: 'adjustable', label: '速さ', value: { min: 0.5, max: 2, now: 1, text: '1.0 倍' } });
  });

  test('AC4.1.1 読み上げの名前は、画面に見える名前と同じ文字（見えない名前を別に読まない）', async () => {
    await mount();
    for (const [name, label] of [
      ['interval', SETUP_TEXT.intervalLabel],
      ['spread', SETUP_TEXT.spreadLabel],
      ['size', SETUP_TEXT.sizeLabel],
      ['speed', SETUP_TEXT.speedLabel],
    ] as const) {
      expect(t(`prey-settings-${name}`).props.accessibilityLabel).toBe(label);
      expect(screen.getByTestId(`prey-settings-${name}-name`, { includeHiddenElements: true }).props.children).toBe(label);
    }
  });

  test('AC4.1.1 「間」が 30 秒（最大）・0 秒（すぐ）のときの読み上げの値の文字', async () => {
    const hi = await mount(mouseOnly({ intervalSec: 30, spreadSec: 30 }));
    expect(t('prey-settings-interval').props.accessibilityValue).toEqual({ min: 0, max: 30, now: 30, text: '30 秒' });
    expect(t('prey-settings-spread').props.accessibilityValue).toEqual({ min: 0, max: 30, now: 30, text: '± 30 秒' });
    await hi.view.unmount();
    await mount(mouseOnly({ intervalSec: 0, spreadSec: 0 }));
    expect(t('prey-settings-interval').props.accessibilityValue.text).toBe('すぐ');
    // ばらつきは、間がすぐのとき押せない。読み上げの名前は、その理由の文
    expect(t('prey-settings-spread').props.accessibilityLabel).toBe(SETUP_TEXT.spreadBlocked);
    expect(t('prey-settings-spread').props.accessibilityState.disabled).toBe(true);
  });

  test('AC4.1.1 読み込み中は、読み上げの値も見える値も「…」（値を作らない）', async () => {
    await mount(mouseOnly(), { ready: false });
    expect(t('prey-settings-size').props.accessibilityValue.text).toBe('…');
    expect(screen.getByTestId('prey-settings-size-value', { includeHiddenElements: true }).props.children).toBe('…');
  });

  test('AC4.1.2（自動の側。実機が要る）調整の操作（increment・decrement）で、読み上げの値が 1 段ずつ変わる', async () => {
    const { r } = await mount();
    const step = async (action: 'increment' | 'decrement') => {
      await fireEvent(t('prey-settings-size'), 'accessibilityAction', { nativeEvent: { actionName: action } });
      await act(async () => flush());
    };
    await step('increment');
    expect(t('prey-settings-size').props.accessibilityValue).toEqual({ min: 0.5, max: 2, now: 1.1, text: '1.1 倍' });
    await step('decrement');
    await step('decrement');
    expect(t('prey-settings-size').props.accessibilityValue.text).toBe('0.9 倍');
    expect(r.settings.saved).toHaveLength(3);
  });
});

// ======================================================================
// Step 14：ネコが何匹いても、時間は増えない（B-14。US4.4）
// ======================================================================

describe('横尾さん：ネコが同時に何匹いても、時間は増えない（B-14。US4.4。数の決めだけ。実機は別）', () => {
  const T = 9_000_000;
  const SEC = 1000;
  const PREFS = { playCapMinutes: 5, absentEndSeconds: 30 } as const;
  /** アプリが見るのは「ネコが見ているか」だけ（1 つの値）。何匹いても、この 1 つの値しか届かない */
  const WATCHING: LookObservation = { cat: 'looking', human: 'absent' };

  /** 1 秒ごとに、同じ「見ている」を `perTick` 回、同じ時刻に流す（ネコの数だけ流しても、数は増えない） */
  function playWatched(seconds: number, perTick: number) {
    let s = startSession(T, PREFS);
    for (let sec = 0; sec <= seconds; sec += 1) {
      for (let i = 0; i < perTick; i += 1) s = observeLook(s, T + sec * SEC, WATCHING);
    }
    return s;
  }

  test.each([1, 2, 5])('AC4.4.1 ネコが %s 匹同時に見ていても、30 秒後のネコの時間は 30 秒（±1 秒）。匹数ぶんに増えない', (cats) => {
    const s = playWatched(30, cats);
    expect(Math.abs(catWatchedMs(s, T + 30 * SEC) - 30 * SEC)).toBeLessThanOrEqual(SEC);
    expect(catWatchedMs(s, T + 30 * SEC)).toBeLessThan(31 * SEC);
  });

  test('AC4.4.1 5 匹のときのメニューの遊んだ時間も、実際の時間（30 秒）のまま。結果の値も同じ数え方で 30 秒', () => {
    const watching = playWatched(30, 5);
    const menu = openMenu(watching, T + 30 * SEC);
    expect(elapsedAtMenuMs(menu, T + 30 * SEC)).toBe(30 * SEC);
    const ended = endByOwner(menu, T + 33 * SEC);
    expect(elapsedMs(ended)).toBe(33 * SEC);
    const outcome = outcomeOf(ended);
    expect(outcome.recorded && outcome.catDurationMs).toBeLessThanOrEqual(30 * SEC);
    expect(outcome.recorded && outcome.durationMs).toBe(33 * SEC);
  });

  test('AC4.4.1 アプリが受け取る見分けの形は、ネコごとの値ではなく 1 つの値（匹数を持てない）', () => {
    expect(Object.keys(WATCHING).sort()).toEqual(['cat', 'human']);
    const s = observeLook(startSession(T, PREFS), T + SEC, WATCHING);
    expect(s.activeWatch).toEqual({ subject: 'cat', since: T + SEC });
  });

  test('AC4.4.2（自動の側。実機が要る）メニューの値 ≤ 結果の値で、差は開いていた時間だけ（ネコが何匹映っていても同じ）', () => {
    const watching = playWatched(23, 3);
    const menu = openMenu(watching, T + 23 * SEC);
    const menuValue = elapsedAtMenuMs(menu, T + 23 * SEC);
    const resultValue = elapsedMs(endByOwner(menu, T + 29 * SEC));
    expect(menuValue).toBeLessThanOrEqual(resultValue);
    expect(resultValue - menuValue).toBe(6 * SEC);
  });
});

// ======================================================================
// Step 19：流れ全体（US4.5。AC4.5.1・AC4.5.2）。文字を最大にして（`fontScale`）、読み上げ（VoiceOver）が入っている端末で、
// ホーム → 遊ぶ前に → 遊び → 飼い主メニュー → 結果 → 記録 → 設定（S9・S7・S8）を、本物の部品で順に通す。
// 見せられるのは、読み上げに渡る文字・役割・押せる範囲の指定・文字が切れる持ち物（`numberOfLines`・決めた高さ）だけ。
// 本物の VoiceOver・TalkBack の読み方と、文字を最大にしたときの実際の折り返し・高さは、実機が要る（`code-summary.md`）。
// ======================================================================

/** iOS の「さらに大きな文字」の最大に近い値（AX5 は約 3.1 倍）。Android の最大は 2.0 倍 */
const LARGEST_FONT_SCALE = 3.1;

/** 画面の幅・高さ（iPhone 15 の縦）と、文字の大きさの倍率を、`useWindowDimensions` の偽物で決める（既存のテスト `preyRow.test.tsx` と同じ置き方） */
function useLargestText(fontScale = LARGEST_FONT_SCALE) {
  jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({ width: 390, height: 844, scale: 3, fontScale });
}

/**
 * 1 つの部品が、(1) 読み上げに渡る文字が、見える文字と同じ（空白の違いは同じとみなす）、(2) 文字が切れる持ち物がない、
 * (3) ボタンなら、役割が button で押せる範囲が 44 pt 以上、であること。部品を返す
 */
function expectReadable(id: string, options: { button?: boolean; spoken?: string; visible?: string } = {}) {
  const el = screen.getByTestId(id);
  const visible = options.visible ?? visibleText(el);
  expect({ id, spoken: squash(spokenText(el)) }).toEqual({ id, spoken: squash(options.spoken ?? visible) });
  expect({ id, risks: cropRisks(el) }).toEqual({ id, risks: [] });
  if (options.button) expect({ id, ...isTouchButton(el) }).toEqual({ id, button: true, tall: true, wide: true });
  return el;
}

describe('横尾さん：文字を最大にして読み上げが入っていても、ホーム → … → 設定が、止まらずに通り、新しい文・名前・値が読め、切れない（US4.5）', () => {
  const ALL = PREY_KINDS.map((k) => k.id);
  const nameOf = (id: string) => PREY_KINDS.find((k) => k.id === id)!.name;
  const SEC = 1000;
  let announced: jest.SpyInstance;

  beforeEach(() => {
    jest.useFakeTimers();
    clearLatestResult();
    useLargestText();
    jest.spyOn(AccessibilityInfo, 'isScreenReaderEnabled').mockImplementation(() => Promise.resolve(true));
    announced = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
  });
  afterEach(() => jest.useRealTimers());

  const advance = async (ms: number) =>
    act(async () => {
      jest.advanceTimersByTime(ms);
    });
  const press = async (id: string) => {
    await fireEvent.press(screen.getByTestId(id));
    await act(async () => flush(60));
  };

  /** 7 段（要約が「ほか ○ 段」の形になる）で、ネズミの間 12 秒・ばらつき 5 秒の設定を、本物の store に保存してある端末 */
  async function device() {
    const settings = createSettingsHarness();
    const base = withOrder(ALL);
    await settings.store.saveSettings({
      ...base,
      preySetups: base.preySetups.map((s) => (s.kindId === 'mouse' ? { ...s, count: 3, intervalSec: 12, spreadSec: 5 } : s)),
    });
    const account = await anonymousDevice();
    serveInsertedRecords(account);
    return createFlow({ account, settings });
  }

  test('AC4.5.1 流れ全体：ホーム → 遊ぶ前に → 遊び（VoiceOver のままで、メニューを開き、「遊びを終える」）→ 結果 → 記録 → 設定（S9・S7・S8）が、どこでも止まらず、新しい文・名前・値が読め、切れる持ち物がない（自動の側だけ。実機（本物）が要る）', async () => {
    await mountFlow(await device());

    // ホーム（S2）：新しい要約「A・B ほか 5 種類」・版とビルド番号・ボタン
    expect(currentPath()).toBe('/');
    expectReadable('home-prey-summary', { visible: `獲物の順番：${nameOf(ALL[0])} → ${nameOf(ALL[1])} → ${nameOf(ALL[2])} ほか 4 段` });
    expectReadable('home-version', { visible: 'v0.3.1 (29)' });
    for (const id of ['home-play', 'home-prey', 'home-records', 'home-settings']) expectReadable(id, { button: true });

    // 遊ぶ前に
    await press('home-play');
    expect(currentPath()).toBe('/guide');
    expectReadable('guide-heading', { visible: '遊ぶ前に' });
    expectReadable('guide-alpha-text');
    expectReadable('guide-start-button', { button: true, visible: 'すぐ始める' });
    await press('guide-start-button');

    // 遊び（S3）：VoiceOver が入っていても、「α」でメニューが開き、読み上げに知らされ、「遊びを終える」で結果の画面へ出られる
    expect(currentPath()).toBe('/play');
    await drawStroke(screen.getByTestId('play-field'), lineStroke(), 1);
    await advance(23 * SEC);
    await drawStroke(screen.getByTestId('play-field'), alphaStroke(), 2);
    expect(announced).toHaveBeenCalledWith('飼い主メニューを開きました');
    expectReadable('owner-menu-played-time', { spoken: '遊んだ時間 23秒' }); // 新しい「遊んだ時間」の値
    expectReadable('owner-menu-end-button', { button: true, visible: '遊びを終える' });
    expectReadable('owner-menu-resume-button', { button: true, visible: '遊びに戻る' });
    await press('owner-menu-end-button');

    // 結果（S5）：今の版から変えていない画面。読み上げは、今まで以上に悪くならない（大きい数字の読み上げは「遊んだ時間 …」）
    expect(currentPath()).toBe('/result');
    const result = getLatestResult();
    expect(result).toMatchObject({ recorded: true, endReason: 'owner' });
    expect(screen.getByTestId('result-time').props.accessibilityLabel).toMatch(/^遊んだ時間 /);
    expect(cropRisks(screen.getByTestId('result-time'))).toEqual([]);

    // 結果の「α」でホームへ → 記録（S6）：サーバーの一覧の 1 行。平均の行・「まだ送っていません」は出ない
    await drawStroke(screen.getByTestId('result-screen'), alphaStroke(), 3);
    await act(async () => flush(60));
    expect(currentPath()).toBe('/');
    await press('home-records');
    await act(async () => flush(60));
    expect(currentPath()).toBe('/records');
    expectReadable('records-heading', { visible: '記録' });
    const rows = screen.getAllByTestId(/^records-item-/);
    expect(rows).toHaveLength(1);
    expect(cropRisks(rows[0])).toEqual([]);
    expect(screen.queryByText(/まだ送っていません|3 回遊ぶと/)).toBeNull();
    expectReadable('records-back', { button: true, spoken: RECORDS_TEXT.back }); // 見える「< ホーム」の「<」は読まない（今までどおり）
    await press('records-back');
    expect(currentPath()).toBe('/');

    // 獲物の順番（S7）→ ネズミの設定（S8）：4 つのスライダーが、名前と値を読み上げに渡し、見える名前・値と同じ
    // （S7 は、v0.4.0 U3 で「獲物の順番」の画面になった。この端末の順番は 7 段で、ネズミは 4 番目の段（位置 3））
    await press('home-prey');
    expect(currentPath()).toBe('/prey');
    expectReadable('prey-order-heading');
    expect(ALL.indexOf('mouse')).toBe(3);
    await press('prey-step-3-settings');
    expect(currentPath()).toBe('/prey/mouse');
    const sliders = [
      ['interval', '間', '12 秒'],
      ['spread', 'ばらつき', '± 5 秒'],
      ['size', '大きさ', '1.0 倍'],
      ['speed', '速さ', '1.0 倍'],
    ] as const;
    for (const [name, label, value] of sliders) {
      const slider = t(`prey-settings-${name}`);
      expect(slider.props.accessibilityLabel).toBe(label);
      expect(slider.props.accessibilityValue.text).toBe(value);
      expect(touchSize(slider).height).toBeGreaterThanOrEqual(44);
      const shownName = screen.getByTestId(`prey-settings-${name}-name`, { includeHiddenElements: true });
      const shownValue = screen.getByTestId(`prey-settings-${name}-value`, { includeHiddenElements: true });
      expect([visibleText(shownName), visibleText(shownValue)]).toEqual([label, value]);
      expect(cropRisks(shownName)).toEqual([]);
      expect(cropRisks(shownValue)).toEqual([]);
    }
    expectReadable('prey-settings-back', { button: true, spoken: SETUP_TEXT.s8BackToOrder });
    await press('prey-settings-back');
    await press('prey-order-back');
    expect(currentPath()).toBe('/');

    // 設定（S9）：「記録を守る」の見出し・説明・サインインのボタン・新しい名前の設定（AC4.5.2）
    await press('home-settings');
    expect(currentPath()).toBe('/settings');
    const protect = expectReadable('settings-account-protect-google', { button: true, visible: ACCOUNT_TEXT.signIn.google });
    expect(protect).toBeTruthy();
    expect(screen.getByText(ACCOUNT_TEXT.protectBoth)).toBeTruthy();
    const group = t('settings-absent-group');
    expect(group.props.accessibilityLabel).toBe(SETTINGS_TEXT.absentEnd);
    expect(SETTINGS_TEXT.absentEnd).toBe('ネコも人もいなくなってから終わるまで');
    expect(cropRisks(screen.getByText(SETTINGS_TEXT.absentEnd))).toEqual([]);
    // 流れは、最後まで止まらなかった（移りの順）
    expect(mockRouter.push.mock.calls.map((c) => c[0])).toEqual(['/guide', '/records', '/prey', '/prey/mouse', '/settings']);
  });

  test('AC4.5.2 新しい名前の設定「ネコも人もいなくなってから終わるまで」に触れると、新しい名前と今の値が読み上げられる（選んでいる選択肢は「30 秒」で、選択済み）', async () => {
    await mountFlow(await device(), { start: '/settings' });
    expect(currentPath()).toBe('/settings');
    const name = SETTINGS_TEXT.absentEnd;
    expect(t('settings-absent-group').props.accessibilityLabel).toBe(name);
    // 選択肢ごとの読み上げ：「名前 値」。いまの値（30 秒）は選択済み
    const on = t('settings-absent-30');
    expect(on.props.accessibilityLabel).toBe(`${name} ${secondsLabel(30)}`);
    expect(on.props.accessibilityRole).toBe('radio');
    expect(on.props.accessibilityState.checked).toBe(true);
    expect(visibleText(on)).toBe(`✓ ${secondsLabel(30)}`);
    for (const other of [60, 120, 300]) {
      const el = t(`settings-absent-${other}`);
      expect(el.props.accessibilityLabel).toBe(`${name} ${secondsLabel(other)}`);
      expect(el.props.accessibilityState.checked).toBe(false);
      expect(touchSize(el).height).toBeGreaterThanOrEqual(44);
    }
    // 古い名前は、読み上げにも見える文字にも出ない
    expect(screen.queryByLabelText(/いなくなってから 30 秒で終わる|ネコがいなくなってから/)).toBeNull();
  });
});

// ======================================================================
// Step 20：読み上げ・文字の大きさ（AC4.1.1 の自動の側・AC4.2.2・AC4.2.3）
// 文字を最大にしたときの実際の折り返し・高さ・読み上げは、偽物では見えない（自動の側だけ。実機（本物）が要る）。
// 見えるのは：読み上げに渡る文字と見える文字の同じさ・`numberOfLines` などの切る持ち物がないこと・押せる範囲の指定（44 pt）・スクロールできること
// ======================================================================

describe('横尾さん：0.3.1 で言い方を変えた文が、読み上げに画面と同じ文字で渡り、文字を最大にしても切る持ち物がない（AC4.2.2・AC4.2.3）', () => {
  const errorOf = (kind: string): AccountOperation => ({ kind: 'restore_merge', status: 'failed', error: { kind } }) as unknown as AccountOperation;

  /** 変えた文（M3・M6・M9・M13・M29・M30・M35・M36・M42・M54・M63）を、実際に出る場所に出して、1 つずつ確かめる */
  async function checkChangedSentences() {
    // S9（匿名）：待つ間（M3）→ 結果（M29・M6・M9・M63）
    const rig = createRig();
    const s9 = await mountSettings(rig);
    const hold = rig.account.holdNextOperation('restore_merge');
    await fireEvent.press(t('settings-account-protect-google'));
    await flush();
    expectSentence(ACCOUNT_TEXT.M3);
    await act(async () => hold.finish({ kind: 'restore_merge', status: 'succeeded', notice: 'restored' } as unknown as AccountOperation));
    await flush();
    expectSentence(MESSAGES.M29);
    const results: Array<[AccountOperation, string, boolean]> = [
      [{ kind: 'restore_merge', status: 'succeeded', notice: 'linked_no_records' } as unknown as AccountOperation, MESSAGES.M6, false],
      [errorOf('incomplete'), MESSAGES.M9, true],
      [errorOf('email_exists'), MESSAGES.M63, true],
    ];
    for (const [result, message, error] of results) {
      rig.account.nextResult('restore_merge', result);
      await fireEvent.press(t('settings-account-protect-google'));
      await flush();
      expectSentence(message, { error });
    }
    await s9.unmount();

    // S0：M35・M36（消えたわけ）・M54（片付け中）・M42（サインインの回数の上限）・M30（Android）
    for (const [view, message] of [
      [{ goneReason: 'merged' }, WELCOME_TEXT.M35],
      [{ goneReason: 'session_lost' }, WELCOME_TEXT.M36],
      [{ cleanupPending: true }, WELCOME_TEXT.M54],
    ] as const) {
      const w = await mountWelcome(createRig(), { view: view as never });
      expectSentence(message);
      await w.unmount();
    }
    const welcomeRig = createRig();
    const w = await mountWelcome(welcomeRig);
    welcomeRig.account.nextResult('restore_welcome', { kind: 'restore_welcome', status: 'failed', error: { kind: 'rate_limited' } } as unknown as AccountOperation);
    await fireEvent.press(t('welcome-account-restore-google'));
    await flush();
    expectSentence(MESSAGES.M42, { error: true });
    await w.unmount();
    const android = await mountWelcome(createRig({ platform: 'android' }), { providers: ['google'] });
    expectSentence(ACCOUNT_TEXT.M30);
    await android.unmount();

    // S6（記録が 0 件）：M13
    await mountRecords(createRig(), { ok: true, records: [] });
    expectSentence(RECORDS_TEXT.M13);
    // M7 は、もう出さない（表にない）
    expect(Object.keys(MESSAGES)).not.toContain('M7');
  }

  test('AC4.2.3 文字がふつうの大きさ：M3・M6・M9・M13・M29・M30・M35・M36・M42・M54・M63 が、見える文字と同じ読み上げで渡る（M7 はもう出ない）（自動の側だけ。VoiceOver・TalkBack は実機（本物）が要る）', async () => {
    await checkChangedSentences();
  });

  test('AC4.2.2 文字を最大にしても、同じ文の全部が、読み上げも同じで、文字を切る持ち物（numberOfLines・決めた高さ）がない（実際の折り返しは実機が要る）', async () => {
    useLargestText();
    await checkChangedSentences();
  });

  test('AC4.2.2 文字を最大にした S8：4 つのスライダーの名前・値・両端の文字に切る持ち物がなく、押せる範囲は 44 pt 以上。画面はスクロールできる（いちばん長い値でも）', async () => {
    useLargestText();
    const longest = longestSettings();
    const target = longest.preySetups.find((s) => s.selected)!;
    setParams({ kind: target.kindId });
    await mount({ ...longest, preySetups: longest.preySetups.map((s) => ({ ...s, selected: s.kindId === target.kindId })) });
    for (const name of ['interval', 'spread', 'size', 'speed']) {
      expect(touchSize(t(`prey-settings-${name}`)).height).toBeGreaterThanOrEqual(44);
      for (const part of ['name', 'value', 'end-min', 'end-max']) {
        const el = screen.getByTestId(`prey-settings-${name}-${part}`, { includeHiddenElements: true });
        expect({ name, part, risks: cropRisks(el) }).toEqual({ name, part, risks: [] });
      }
    }
    expect(t('prey-settings-scroll').props.scrollEnabled).not.toBe(false);
    expect(t('prey-settings-scroll').props.showsVerticalScrollIndicator).toBe(false);
    expect(screen.queryByTestId('prey-settings-count-dec')).toBeNull(); // 数の行は S8 になくなった（U3。数は順番の段が持つ）
    expect(screen.queryByTestId('prey-settings-count-inc')).toBeNull();
    for (const id of ['prey-settings-reset']) {
      expect({ id, ...isTouchButton(t(id)) }).toMatchObject({ id, tall: true });
    }
  });

  test('AC4.2.2 S9：新しい名前「ネコも人もいなくなってから終わるまで」とその選択肢は、文字を最大にしても切る持ち物がなく、44 pt 以上', async () => {
    useLargestText();
    await mountSettings(createRig());
    const name = expectSentence(SETTINGS_TEXT.absentEnd);
    expect(name).toBeTruthy();
    for (const v of [30, 60, 120, 300]) {
      const el = t(`settings-absent-${v}`);
      expect({ v, risks: cropRisks(el) }).toEqual({ v, risks: [] });
      expect(touchSize(el).height).toBeGreaterThanOrEqual(44);
    }
  });
});

describe('横尾さん：S8 のスライダーの読み上げの名前・値が、見える名前・値と、動かしても同じ文字のまま（AC4.1.1 の自動の側）', () => {
  test('AC4.1.1 4 つのスライダーを、最小・途中・最大に動かしても、読み上げの名前＝見える名前・読み上げの値の文字＝見える値（動かしている間も）', async () => {
    await mount();
    const names: Record<string, string> = { interval: '間', spread: 'ばらつき', size: '大きさ', speed: '速さ' };
    for (const name of Object.keys(names)) {
      const id = `prey-settings-${name}`;
      await fireEvent(t(id), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 150, height: 44 } } });
      for (const x of [0, 75, 150]) {
        await act(async () => {
          t(id).props.onResponderGrant(touchAt(x));
          t(id).props.onResponderMove(touchAt(x, 2));
        });
        const shown = screen.getByTestId(`${id}-value`, { includeHiddenElements: true }).props.children as string;
        expect({ id, x, spoken: t(id).props.accessibilityValue.text }).toEqual({ id, x, spoken: shown }); // 動かしている間
        expect(t(id).props.accessibilityLabel).toBe(visibleText(screen.getByTestId(`${id}-name`, { includeHiddenElements: true })));
        await act(async () => t(id).props.onResponderRelease(touchAt(x, 3)));
        await act(async () => flush());
        const after = screen.getByTestId(`${id}-value`, { includeHiddenElements: true }).props.children as string;
        expect({ id, x, spoken: t(id).props.accessibilityValue.text }).toEqual({ id, x, spoken: after }); // 離したあと（保存した値）
      }
    }
  });
});
