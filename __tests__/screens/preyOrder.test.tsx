/**
 * 新しい S7「獲物の順番」（`src/screens/PreyOrderScreen.tsx`。U3。BR1.1〜BR1.10・BR2.1・BR4.1・BR4.2・NFR1.2〜NFR1.4・NFR4.1・NFR6.2・NFR7.3）。
 * 本物の provider・controller（偽物の U6・U3・通信）。U1 の決まりの関数（`check`・`apply`）は本物。絵は `drawStill` の呼び数を数える差しかえ。
 * 読み上げは `rig.spoken`、フォーカスの移り先は `focusHandleOf` で受けた部品の testID で確かめる。実機の読み上げ・フォーカスは、Build and Test で確かめる（NFR2.1）。
 */
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { readFileSync } from 'fs';
import { join } from 'path';
import React from 'react';
import { AccessibilityInfo } from 'react-native';

import { PREY_KINDS } from '../../src/prey/kinds';
import { addedText, movedText, ORDER_TEXT, orderCountLine, removedText } from '../../src/preySetup/orderTexts';
import { SETUP_TEXT } from '../../src/preySetup/setupTexts';
import { PreyOrderScreen } from '../../src/screens/PreyOrderScreen';
import { apply, defaults } from '../../src/settings';
import { parseStored } from '../../src/settings/reader';
import type { Change, DeviceSettings } from '../../src/settings/types';
import { SCREEN_TEXT } from '../../src/shell/screenTexts';
import { TEST_CATALOG, storedText } from '../helpers/settingsHarness';
import { mockRouter, resetRouter } from '../helpers/routerMock';
import { resetFocus, setFocus } from '../helpers/u9/fakeFocus';
import { countOf, resetRig } from '../helpers/u9/previewRig';
import { createRig, flush, mountScreen, prepareEnv } from '../helpers/u9/screens';
import { clearStillCache } from '../../src/ui/PreyStill';

jest.mock('expo-router', () => require('../helpers/u9/routerU9'));
jest.mock('../../src/prey/engine/drawStill', () => require('../helpers/u9/previewRig').drawStillModuleMock());
jest.mock('../../src/preySetup/useScreenFocus', () => require('../helpers/u9/fakeFocus'));

/** `Stepper` の描かれた数（testID ごと）。1 枚の枠が描き直されると、中の 2 つの Stepper が描かれる（NFR1.3） */
const mockStepperRenders: Record<string, number> = {};
jest.mock('../../src/ui/Stepper', () => {
  const actual = jest.requireActual('../../src/ui/Stepper');
  return {
    ...actual,
    Stepper: (p: { testID: string }) => {
      mockStepperRenders[p.testID] = (mockStepperRenders[p.testID] ?? 0) + 1;
      return actual.Stepper(p);
    },
  };
});

let focusNodes: unknown[] = [];
let focusSpy: jest.SpyInstance;

beforeEach(() => {
  prepareEnv();
  resetRouter();
  resetRig();
  resetFocus(true);
  clearStillCache();
  for (const key of Object.keys(mockStepperRenders)) delete mockStepperRenders[key];
  focusNodes = [];
  focusSpy = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus').mockImplementation(() => undefined);
  focusSpy.mockClear(); // 前の試験の呼びを持ち越さない
});

afterEach(() => jest.restoreAllMocks());

const nameOf = (id: string) => PREY_KINDS.find((k) => k.id === id)!.name;
type StepSpec = [kindId: string, count?: number, seconds?: number];
const withOrder = (steps: StepSpec[]): DeviceSettings => ({
  ...defaults(TEST_CATALOG),
  preyOrder: steps.map(([kindId, count = 1, displaySeconds = 30]) => ({ kindId, count, displaySeconds })),
});
/** 14 段（7 種類を 2 回ずつ） */
const fullOrder = (): DeviceSettings => withOrder(Array.from({ length: 14 }, (_, i) => [TEST_CATALOG[i % 7].id] as StepSpec));

const handleOf = (node: unknown) => {
  focusNodes.push(node);
  return focusNodes.length;
};
/** フォーカスを移した先の部品の testID（移した順） */
const focusedIds = () => focusSpy.mock.calls.map(([handle]) => (focusNodes[(handle as number) - 1] as { props?: { testID?: string } })?.props?.testID);
const lastFocused = () => focusedIds()[focusedIds().length - 1];

const press = async (el: Parameters<typeof fireEvent.press>[0]) => {
  await fireEvent.press(el);
  await act(async () => flush());
};
const byId = (id: string) => screen.getByTestId(id);
const textOf = (id: string) => byId(id).props.children as string;

async function mount(settings: DeviceSettings = withOrder([['mouse', 3, 30], ['bird', 2, 45], ['string', 1, 10]]), options: { notice?: boolean; debug?: boolean; ready?: boolean } = {}) {
  const r = createRig();
  r.settings.setRead({ status: options.notice ? 'repaired' : 'ok', settings, notice: options.notice === true });
  if (options.debug) r.flags.loaded = { cameraDebugOn: true };
  await mountScreen(<PreyOrderScreen focusHandleOf={handleOf} />, r, { ready: options.ready });
  return r;
}

const lastSaved = (r: Awaited<ReturnType<typeof mount>>) => r.settings.saved[r.settings.saved.length - 1];
const expectedAfter = (s: DeviceSettings, change: Change) => apply(s, change);

describe('V4U3-BR1.1: 段の一覧の表示', () => {
  it('V4U3-BR1.1: 見出し「獲物の順番」・「< ホーム」・説明が出る。段は並びの順に「1 番目」「2 番目」…の枠で、種類・匹数・時間を出す', async () => {
    await mount();
    expect(textOf('prey-order-heading')).toBe(SETUP_TEXT.s7OrderHeading);
    expect(textOf('prey-order-intro')).toBe(ORDER_TEXT.intro);
    expect(byId('prey-order-back')).toBeTruthy();
    expect(screen.getAllByTestId(/^prey-step-\d+$/).map((e) => e.props.testID)).toEqual(['prey-step-0', 'prey-step-1', 'prey-step-2']);
    expect(textOf('prey-step-0-heading')).toBe('1 番目');
    expect(textOf('prey-step-2-heading')).toBe('3 番目');
    expect(screen.getByText(`種類：${nameOf('mouse')}`)).toBeTruthy();
    expect(screen.getByText(`種類：${nameOf('bird')}`)).toBeTruthy();
    expect(textOf('prey-step-0-count-value')).toBe('3 匹');
    expect(textOf('prey-step-1-seconds-value')).toBe('45 秒');
    expect(textOf('prey-order-count')).toBe(orderCountLine(3));
    expect(screen.queryByTestId('prey-order-empty')).toBeNull();
  });

  it('V4U3-BR1.4: 同じ種類を 2 段（続けて・離して）入れても、段ごとに枠が出る。それぞれが自分の匹数と時間を持つ', async () => {
    await mount(withOrder([['mouse', 1, 10], ['mouse', 4, 60], ['bird', 2, 30], ['mouse', 5, 120]]));
    expect(screen.getAllByTestId(/^prey-step-\d+$/)).toHaveLength(4);
    expect(textOf('prey-step-0-count-value')).toBe('1 匹');
    expect(textOf('prey-step-1-count-value')).toBe('4 匹');
    expect(textOf('prey-step-3-seconds-value')).toBe('120 秒');
    expect(screen.getAllByText(`種類：${nameOf('mouse')}`)).toHaveLength(3);
  });

  it('V4U3-BR1.1: 段が 0 のとき、枠は出ず、「順番が空です」と「段を足す」（押せる）と「順番：0 段」が出る', async () => {
    await mount(withOrder([]));
    expect(screen.queryByTestId('prey-step-0')).toBeNull();
    expect(textOf('prey-order-empty')).toBe(ORDER_TEXT.empty);
    expect(byId('prey-order-add').props.accessibilityState.disabled).toBe(false);
    expect(textOf('prey-order-count')).toBe(orderCountLine(0));
  });

  it('V4U3-BR1.10: 段が 1 つのとき、「上へ」「下へ」の両方が押せない。「消す」は押せる', async () => {
    await mount(withOrder([['mouse']]));
    expect(byId('prey-step-0-up').props.accessibilityState.disabled).toBe(true);
    expect(byId('prey-step-0-down').props.accessibilityState.disabled).toBe(true);
    expect(byId('prey-step-0-remove').props.accessibilityState.disabled).toBe(false);
  });

  it('V4U3-BR1.5: 各段に止まった絵（飾り）が出る。動く見本は出ない。14 段でも、絵を作るのは 7 回（種類ごとに 1 回）', async () => {
    await mount(fullOrder());
    expect(screen.getAllByTestId(/^prey-step-\d+-still-canvas$/, { includeHiddenElements: true })).toHaveLength(14);
    expect(screen.queryAllByTestId(/preview/i, { includeHiddenElements: true })).toHaveLength(0);
    expect(countOf('drawStill')).toBe(7);
  });

  it('V4U3-BR1.6: 「✓」・種類ごとの数・合計の行・まとめて選ぶボタンがない（確かめ用の表示がオンでも）', async () => {
    await mount(withOrder([['mouse', 3]]), { debug: true });
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.queryByText(/合計/)).toBeNull();
    expect(screen.queryByText(/選んでいる獲物/)).toBeNull();
    // 古い S7 の確かめ用のまとめて選ぶ（見出しと 3 つのボタンの文。文の表からは消えたので、文字で見る）
    for (const old of ['確かめ用：まとめて選ぶ', 'v0.0.0 と同じ', '各 6 匹', '各 10 匹']) expect(screen.queryByText(old)).toBeNull();
    expect(screen.queryByTestId('prey-order-debug')).toBeNull();
    expect(screen.queryByTestId('prey-select-debug')).toBeNull();
  });

  it('V4U3-NFR4.1: 0.3.1 の保存（「✓」と数だけ・順番がない）を U1 が順番に作り替えた設定でも、順番が出る（「✓」の種類が、並びの順に 1 段ずつ）', async () => {
    const legacy = parseStored(storedText({ prey: { mouse: { selected: false }, bird: { count: 4 }, tail: { selected: false }, teaser: { selected: false }, ball: { selected: false }, kedama: { selected: false } } }), TEST_CATALOG).result.settings;
    expect(legacy.preyOrder.map((s) => s.kindId)).toEqual(['string', 'bird']);
    await mount(legacy);
    expect(screen.getAllByTestId(/^prey-step-\d+$/)).toHaveLength(2);
    expect(screen.getByText(`種類：${nameOf('string')}`)).toBeTruthy();
    expect(textOf('prey-step-1-count-value')).toBe('4 匹');
  });

  it('V4U3-BR1.1: 設定を読み込み中は、「読み込み中」だけ出る。段の枠・「段を足す」は出ない', async () => {
    await mount(undefined, { ready: false });
    expect(textOf('prey-order-loading')).toBe(ORDER_TEXT.loading);
    expect(screen.queryByTestId('prey-step-0')).toBeNull();
    expect(screen.queryByTestId('prey-order-add')).toBeNull();
    expect(screen.queryByTestId('prey-order-count')).toBeNull();
  });

  it('V4U3-BR1.1: 設定を読めなかったとき（M32）、見出しの下に帯が出る。読めたときは出ない', async () => {
    await mount(undefined, { notice: true });
    expect(byId('prey-order-notice')).toBeTruthy();
    expect(screen.getByText(SCREEN_TEXT.M32)).toBeTruthy();
  });

  it('V4U3-BR1.1: 設定を読めたときは、M32 の帯は出ない', async () => {
    await mount();
    expect(screen.queryByTestId('prey-order-notice')).toBeNull();
  });

  it('V4U3-BR4.2: 一覧の ScrollView は縦の線を出さない（B-35）。「< ホーム」で戻れる', async () => {
    await mount();
    expect(byId('prey-order-scroll').props.showsVerticalScrollIndicator).toBe(false);
    await press(byId('prey-order-back'));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });
});

describe('V4U3-BR1.8: 「段を足す」', () => {
  const rowIds = () => screen.queryAllByTestId(/^prey-order-picker-row-/).map((e) => e.props.testID);

  it('V4U3-BR1.8: 押すと、7 種類の一覧が PREY_KINDS の順に開く（いまの種類の印はない）。開いたとき「種類を選んでください」を読む。まだ何も保存しない', async () => {
    const r = await mount();
    expect(rowIds()).toEqual([]);
    await press(byId('prey-order-add'));
    expect(rowIds()).toEqual(PREY_KINDS.map((k) => `prey-order-picker-row-${k.id}`));
    expect(screen.queryByTestId('prey-order-picker-current')).toBeNull();
    expect(r.spoken).toContain(ORDER_TEXT.pickerTitle);
    expect(r.settings.saved).toHaveLength(0);
  });

  it('V4U3-BR1.8: 1 つ選ぶと、一覧が閉じ、その種類の段が末尾に足される（匹数 1・30 秒）。足した段の「種類」の行へフォーカスを移し、「N 番目に、○○の段を足しました」を読む', async () => {
    const s = withOrder([['mouse', 3, 30], ['bird', 2, 45]]);
    const r = await mount(s);
    await press(byId('prey-order-add'));
    await press(byId('prey-order-picker-row-teaser'));
    expect(r.settings.saved).toHaveLength(1);
    expect(lastSaved(r)).toEqual(expectedAfter(s, { type: 'addStep', kindId: 'teaser' }));
    expect(lastSaved(r).preyOrder[2]).toEqual({ kindId: 'teaser', count: 1, displaySeconds: 30 });
    expect(rowIds()).toEqual([]); // 閉じた
    expect(screen.getByText(`種類：${nameOf('teaser')}`)).toBeTruthy();
    expect(textOf('prey-order-count')).toBe(orderCountLine(3));
    expect(r.spoken).toContain(addedText(3, nameOf('teaser')));
    expect(lastFocused()).toBe('prey-step-2-kind');
  });

  it('V4U3-BR1.8: 段が 0 のとき、足すと 1 番目になり、その「種類」の行にフォーカスが移る。同じ種類が入っていても、一覧には 7 種類とも出る（足せる）', async () => {
    const r = await mount(withOrder([['mouse'], ['mouse']]));
    await press(byId('prey-order-add'));
    expect(rowIds()).toHaveLength(7);
    await press(byId('prey-order-picker-row-mouse'));
    expect(lastSaved(r).preyOrder.map((x) => x.kindId)).toEqual(['mouse', 'mouse', 'mouse']);
    expect(lastFocused()).toBe('prey-step-2-kind');
    const empty = await mount(withOrder([]));
    await press(byId('prey-order-add'));
    await press(byId('prey-order-picker-row-bird'));
    expect(lastSaved(empty).preyOrder).toEqual([{ kindId: 'bird', count: 1, displaySeconds: 30 }]);
    expect(lastFocused()).toBe('prey-step-0-kind');
  });

  it('V4U3-BR1.8: 閉じるボタンで閉じると、何も足さず、「段を足す」へフォーカスを戻す', async () => {
    const r = await mount();
    await press(byId('prey-order-add'));
    await press(byId('prey-order-picker-close'));
    expect(rowIds()).toEqual([]);
    expect(r.settings.saved).toHaveLength(0);
    expect(textOf('prey-order-count')).toBe(orderCountLine(3));
    expect(lastFocused()).toBe('prey-order-add');
  });

  it('V4U3-BR1.8: 14 段のとき、「段を足す」は押せない見た目で、押すと「順番は 14 段までです」を読む。一覧は開かず、保存もしない', async () => {
    const r = await mount(fullOrder());
    expect(byId('prey-order-add').props.accessibilityState.disabled).toBe(true);
    await press(byId('prey-order-add'));
    expect(r.spoken).toContain(ORDER_TEXT.orderFull);
    expect(rowIds()).toEqual([]);
    expect(r.settings.saved).toHaveLength(0);
  });

  it('V4U3-BR1.8: 13 段のときは足せる（14 段になり、そのあと「段を足す」が押せなくなる）', async () => {
    const s = fullOrder();
    const r = await mount({ ...s, preyOrder: s.preyOrder.slice(0, 13) });
    expect(byId('prey-order-add').props.accessibilityState.disabled).toBe(false);
    await press(byId('prey-order-add'));
    await press(byId('prey-order-picker-row-ball'));
    expect(lastSaved(r).preyOrder).toHaveLength(14);
    expect(byId('prey-order-add').props.accessibilityState.disabled).toBe(true);
  });
});

describe('V4U3-BR1.2: 種類の変更', () => {
  it('V4U3-BR1.4: 種類の行を押すと一覧が開き、その段の種類に「いまの種類」の印が付く（印は 1 つだけ）', async () => {
    await mount();
    await press(byId('prey-step-1-kind'));
    expect(screen.getAllByTestId(/^prey-order-picker-row-/)).toHaveLength(7);
    expect(screen.getAllByTestId('prey-order-picker-current')).toHaveLength(1);
    expect(byId('prey-order-picker-row-bird').props.accessibilityState).toMatchObject({ selected: true });
    expect(byId('prey-order-picker-row-mouse').props.accessibilityState).toMatchObject({ selected: false });
  });

  it('V4U3-BR1.2: 別の種類を選ぶと、その段の種類だけが変わる（匹数・時間・ほかの段は変わらない）。「種類」の行へフォーカスが戻る', async () => {
    const s = withOrder([['mouse', 3, 30], ['bird', 2, 45], ['string', 1, 10]]);
    const r = await mount(s);
    await press(byId('prey-step-1-kind'));
    await press(byId('prey-order-picker-row-ball'));
    expect(r.settings.saved).toHaveLength(1);
    expect(lastSaved(r)).toEqual(expectedAfter(s, { type: 'setStepKind', position: 1, kindId: 'ball' }));
    expect(lastSaved(r).preyOrder).toEqual([
      { kindId: 'mouse', count: 3, displaySeconds: 30 },
      { kindId: 'ball', count: 2, displaySeconds: 45 },
      { kindId: 'string', count: 1, displaySeconds: 10 },
    ]);
    expect(screen.queryByTestId('prey-order-picker-row-ball')).toBeNull(); // 閉じた
    expect(lastFocused()).toBe('prey-step-1-kind');
  });

  it('V4U3-BR1.4: 同じ種類を選ぶと、保存を頼まず、閉じるだけ（フォーカスは「種類」の行へ）', async () => {
    const r = await mount();
    await press(byId('prey-step-1-kind'));
    await press(byId('prey-order-picker-row-bird'));
    expect(r.settings.saved).toHaveLength(0);
    expect(screen.queryByTestId('prey-order-picker-row-bird')).toBeNull();
    expect(lastFocused()).toBe('prey-step-1-kind');
  });

  it('V4U3-BR1.2: 一覧を閉じるボタンで閉じると、種類は変わらず、保存もしない', async () => {
    const r = await mount();
    await press(byId('prey-step-2-kind'));
    await press(byId('prey-order-picker-close'));
    expect(r.settings.saved).toHaveLength(0);
    expect(screen.getByText(`種類：${nameOf('string')}`)).toBeTruthy();
    expect(lastFocused()).toBe('prey-step-2-kind');
  });

  it('V4U3-BR1.7: 位置は、いまの設定から読む。2 段目の種類を開いた直後に、一覧のいまの種類は、その段の種類', async () => {
    await mount(withOrder([['mouse'], ['mouse'], ['kedama']]));
    await press(byId('prey-step-2-kind'));
    expect(byId('prey-order-picker-row-kedama').props.accessibilityState).toMatchObject({ selected: true });
    expect(byId('prey-order-picker-row-mouse').props.accessibilityState).toMatchObject({ selected: false });
  });
});

describe('V4U3-BR1.3: 匹数の「−」「＋」', () => {
  it('V4U3-BR1.3: 「＋」で 1 匹増え、「−」で 1 匹減る。押した段だけが変わる（位置を渡す）', async () => {
    const s = withOrder([['mouse', 3], ['bird', 2], ['string', 4]]);
    const r = await mount(s);
    await press(byId('prey-step-1-count-inc'));
    expect(lastSaved(r)).toEqual(expectedAfter(s, { type: 'stepStepCount', position: 1, delta: 1 }));
    expect(lastSaved(r).preyOrder.map((x) => x.count)).toEqual([3, 3, 4]);
    await press(byId('prey-step-2-count-dec'));
    expect(lastSaved(r).preyOrder.map((x) => x.count)).toEqual([3, 3, 3]);
    expect(r.settings.saved).toHaveLength(2);
  });

  it('V4U3-BR1.3: 1 匹の「−」は押せず、押すと理由を読み、保存を頼まない。「＋」は押せる（端の 1 つ内側の 2 匹は「−」も押せる）', async () => {
    const r = await mount(withOrder([['mouse', 1], ['bird', 2]]));
    expect(byId('prey-step-0-count-dec').props.accessibilityState.disabled).toBe(true);
    expect(byId('prey-step-0-count-inc').props.accessibilityState.disabled).toBe(false);
    expect(byId('prey-step-1-count-dec').props.accessibilityState.disabled).toBe(false);
    await press(byId('prey-step-0-count-dec'));
    expect(r.spoken).toEqual([ORDER_TEXT.countAtMin]);
    expect(r.settings.saved).toHaveLength(0);
    expect(textOf('prey-step-0-count-value')).toBe('1 匹');
  });

  it('V4U3-BR1.3: 5 匹の「＋」は押せず、押すと理由を読み、保存を頼まない。4 匹の「＋」は押せて、5 匹で止まる', async () => {
    const r = await mount(withOrder([['mouse', 5], ['bird', 4]]));
    expect(byId('prey-step-0-count-inc').props.accessibilityState.disabled).toBe(true);
    expect(byId('prey-step-1-count-inc').props.accessibilityState.disabled).toBe(false);
    await press(byId('prey-step-0-count-inc'));
    expect(r.spoken).toEqual([ORDER_TEXT.countAtMax]);
    expect(r.settings.saved).toHaveLength(0);
    await press(byId('prey-step-1-count-inc'));
    expect(lastSaved(r).preyOrder[1].count).toBe(5);
    expect(byId('prey-step-1-count-inc').props.accessibilityState.disabled).toBe(true);
  });
});

describe('V4U3-BR1.2: 見せる時間の「−」「＋」（端は U1 の定数。5 秒ずつ）', () => {
  it('V4U3-BR1.2: 「＋」で 5 秒増え、「−」で 5 秒減る。押した段だけが変わる', async () => {
    const s = withOrder([['mouse', 1, 30], ['bird', 1, 45]]);
    const r = await mount(s);
    await press(byId('prey-step-1-seconds-inc'));
    expect(lastSaved(r)).toEqual(expectedAfter(s, { type: 'setStepSeconds', position: 1, value: 50 }));
    expect(lastSaved(r).preyOrder.map((x) => x.displaySeconds)).toEqual([30, 50]);
    await press(byId('prey-step-0-seconds-dec'));
    expect(lastSaved(r).preyOrder.map((x) => x.displaySeconds)).toEqual([25, 50]);
  });

  it('V4U3-BR1.2: 5 秒の「−」は押せず、押すと理由を読み、保存を頼まない。10 秒の「−」は押せて、5 秒で止まる', async () => {
    const r = await mount(withOrder([['mouse', 1, 5], ['bird', 1, 10]]));
    expect(byId('prey-step-0-seconds-dec').props.accessibilityState.disabled).toBe(true);
    expect(byId('prey-step-1-seconds-dec').props.accessibilityState.disabled).toBe(false);
    await press(byId('prey-step-0-seconds-dec'));
    expect(r.spoken).toEqual([ORDER_TEXT.secondsAtMin]);
    expect(r.settings.saved).toHaveLength(0);
    await press(byId('prey-step-1-seconds-dec'));
    expect(lastSaved(r).preyOrder[1].displaySeconds).toBe(5);
    expect(byId('prey-step-1-seconds-dec').props.accessibilityState.disabled).toBe(true);
  });

  it('V4U3-BR1.2: 120 秒の「＋」は押せず、押すと理由を読み、保存を頼まない。115 秒の「＋」は押せて、120 秒で止まる', async () => {
    const r = await mount(withOrder([['mouse', 1, 120], ['bird', 1, 115]]));
    expect(byId('prey-step-0-seconds-inc').props.accessibilityState.disabled).toBe(true);
    expect(byId('prey-step-1-seconds-inc').props.accessibilityState.disabled).toBe(false);
    await press(byId('prey-step-0-seconds-inc'));
    expect(r.spoken).toEqual([ORDER_TEXT.secondsAtMax]);
    expect(r.settings.saved).toHaveLength(0);
    await press(byId('prey-step-1-seconds-inc'));
    expect(lastSaved(r).preyOrder[1].displaySeconds).toBe(120);
    expect(byId('prey-step-1-seconds-inc').props.accessibilityState.disabled).toBe(true);
  });
});

describe('V4U3-BR1.10: 上へ・下へ', () => {
  it('V4U3-BR1.10: 「上へ」で 1 つ前の段と入れかわる。「N 番目の段を M 番目に動かしました」を読み、動かした段の「上へ」へフォーカスを移す', async () => {
    const s = withOrder([['mouse'], ['bird'], ['string']]);
    const r = await mount(s);
    await press(byId('prey-step-1-up'));
    expect(lastSaved(r)).toEqual(expectedAfter(s, { type: 'moveStepUp', position: 1 }));
    expect(lastSaved(r).preyOrder.map((x) => x.kindId)).toEqual(['bird', 'mouse', 'string']);
    expect(r.spoken).toContain(movedText(2, 1));
    expect(lastFocused()).toBe('prey-step-0-up');
    expect(screen.getByTestId('prey-step-0-kind').props.accessibilityLabel).toContain(nameOf('bird'));
  });

  it('V4U3-BR1.10: 「下へ」で 1 つ後ろの段と入れかわる。「2 番目の段を 3 番目に動かしました」を読み、動かした段の「下へ」へフォーカスを移す', async () => {
    const s = withOrder([['mouse'], ['bird'], ['string']]);
    const r = await mount(s);
    await press(byId('prey-step-1-down'));
    expect(lastSaved(r)).toEqual(expectedAfter(s, { type: 'moveStepDown', position: 1 }));
    expect(lastSaved(r).preyOrder.map((x) => x.kindId)).toEqual(['mouse', 'string', 'bird']);
    expect(r.spoken).toContain(movedText(2, 3));
    expect(lastFocused()).toBe('prey-step-2-down');
  });

  it('V4U3-BR1.10: 1 番目の「上へ」は押せず、押すと理由を読み、保存を頼まない。「下へ」は押せる', async () => {
    const r = await mount(withOrder([['mouse'], ['bird']]));
    expect(byId('prey-step-0-up').props.accessibilityState.disabled).toBe(true);
    expect(byId('prey-step-0-down').props.accessibilityState.disabled).toBe(false);
    await press(byId('prey-step-0-up'));
    expect(r.spoken).toEqual([ORDER_TEXT.atTop]);
    expect(r.settings.saved).toHaveLength(0);
    expect(focusedIds()).toEqual(['prey-order-back']); // 初めのフォーカスだけ（動かしていない）
  });

  it('V4U3-BR1.10: 最後の段の「下へ」は押せず、押すと理由を読み、保存を頼まない。「上へ」は押せる', async () => {
    const r = await mount(withOrder([['mouse'], ['bird']]));
    expect(byId('prey-step-1-down').props.accessibilityState.disabled).toBe(true);
    expect(byId('prey-step-1-up').props.accessibilityState.disabled).toBe(false);
    await press(byId('prey-step-1-down'));
    expect(r.spoken).toEqual([ORDER_TEXT.atBottom]);
    expect(r.settings.saved).toHaveLength(0);
  });
});

describe('V4U3-BR1.9: 消す', () => {
  it('V4U3-BR1.9: 確認なしで、すぐ消える。「N 番目の段を消しました」を読み、番号が詰まる。フォーカスは、次の段（詰めて来た段）の「消す」へ', async () => {
    const s = withOrder([['mouse'], ['bird'], ['string']]);
    const r = await mount(s);
    await press(byId('prey-step-1-remove'));
    expect(r.settings.saved).toHaveLength(1);
    expect(lastSaved(r)).toEqual(expectedAfter(s, { type: 'removeStep', position: 1 }));
    expect(lastSaved(r).preyOrder.map((x) => x.kindId)).toEqual(['mouse', 'string']);
    expect(r.spoken).toContain(removedText(2));
    expect(screen.queryByTestId('prey-step-2')).toBeNull();
    expect(screen.getByText(`種類：${nameOf('string')}`)).toBeTruthy();
    expect(textOf('prey-order-count')).toBe(orderCountLine(2));
    expect(lastFocused()).toBe('prey-step-1-remove');
  });

  it('V4U3-BR1.9: いちばん後ろの段を消したときは、前の段の「消す」へフォーカスが移る', async () => {
    const r = await mount(withOrder([['mouse'], ['bird'], ['string']]));
    await press(byId('prey-step-2-remove'));
    expect(lastSaved(r).preyOrder.map((x) => x.kindId)).toEqual(['mouse', 'bird']);
    expect(lastFocused()).toBe('prey-step-1-remove');
  });

  it('V4U3-BR1.9: 最後の 1 段も消せる。消すと「順番が空です」が出て、フォーカスは「段を足す」へ移る', async () => {
    const r = await mount(withOrder([['mouse']]));
    await press(byId('prey-step-0-remove'));
    expect(lastSaved(r).preyOrder).toEqual([]);
    expect(textOf('prey-order-empty')).toBe(ORDER_TEXT.empty);
    expect(r.spoken).toContain(removedText(1));
    expect(lastFocused()).toBe('prey-order-add');
  });

  it('V4U3-BR1.7: 位置は、いまの設定から読む。並べ替えた直後に、同じ位置の「消す」を押すと、いま、その位置にいる段が消える', async () => {
    const r = await mount(withOrder([['mouse'], ['bird'], ['string']]));
    await press(byId('prey-step-0-down')); // bird, mouse, string
    await press(byId('prey-step-0-remove')); // 位置 0 ＝ bird が消える
    expect(lastSaved(r).preyOrder.map((x) => x.kindId)).toEqual(['mouse', 'string']);
  });

  it('V4U3-BR1.7: 続けて 2 回押しても（保存の結果を待たずに）、2 回目は、1 回目を当てた設定に対して判断する（14 段に足したあとの「足す」・消したあとの位置）', async () => {
    const r = await mount(withOrder([['mouse'], ['bird'], ['string']]));
    const hold = r.settings.holdNextSave();
    await fireEvent.press(byId('prey-step-0-remove')); // bird, string（保存はまだ）
    await fireEvent.press(byId('prey-step-0-remove')); // 位置 0 ＝ bird が消える
    await act(async () => hold.finish());
    await act(async () => flush());
    // 偽の保存は、止めていない 2 回目が先に終わる。大事なのは、2 回目が「1 回目を当てた設定」から作られたこと（位置 0 ＝ bird が消えた）
    expect(r.settings.saved.map((x) => x.preyOrder.map((s) => s.kindId))).toEqual(expect.arrayContaining([['bird', 'string'], ['string']]));
    expect(screen.getAllByTestId(/^prey-step-\d+$/)).toHaveLength(1);
    expect(screen.getByText(`種類：${nameOf('string')}`)).toBeTruthy();
  });
});

describe('V4U3-BR1.7: どの位置の段でも、押した段の位置で操作が頼まれる（位置を渡す所の見張り）', () => {
  const order = (): StepSpec[] => [['mouse', 2, 30], ['bird', 3, 45], ['string', 4, 60], ['ball', 2, 90]];
  const s = () => withOrder(order());
  const positions = [0, 1, 2, 3];

  it.each(positions)('V4U3-BR1.7: 位置 %i の「匹数 ＋」「時間 ＋」「時間 −」は、その段だけを変える（ほかの段は、そのまま）', async (p) => {
    const r = await mount(s());
    await press(byId(`prey-step-${p}-count-dec`));
    expect(lastSaved(r)).toEqual(expectedAfter(s(), { type: 'stepStepCount', position: p, delta: -1 }));
    await press(byId(`prey-step-${p}-seconds-inc`));
    expect(lastSaved(r).preyOrder.map((x, i) => (i === p ? x.displaySeconds : 0))).toEqual(order().map(([, , sec], i) => (i === p ? (sec as number) + 5 : 0)));
    await press(byId(`prey-step-${p}-seconds-dec`));
    expect(lastSaved(r).preyOrder).toEqual(expectedAfter(s(), { type: 'stepStepCount', position: p, delta: -1 }).preyOrder);
    expect(r.settings.saved).toHaveLength(3);
  });

  it.each([1, 2, 3])('V4U3-BR1.10: 位置 %i の「上へ」は、その段と 1 つ前の段を入れかえる', async (p) => {
    const r = await mount(s());
    await press(byId(`prey-step-${p}-up`));
    expect(lastSaved(r)).toEqual(expectedAfter(s(), { type: 'moveStepUp', position: p }));
    expect(lastFocused()).toBe(`prey-step-${p - 1}-up`);
  });

  it.each([0, 1, 2])('V4U3-BR1.10: 位置 %i の「下へ」は、その段と 1 つ後ろの段を入れかえる', async (p) => {
    const r = await mount(s());
    await press(byId(`prey-step-${p}-down`));
    expect(lastSaved(r)).toEqual(expectedAfter(s(), { type: 'moveStepDown', position: p }));
    expect(lastFocused()).toBe(`prey-step-${p + 1}-down`);
  });

  it.each(positions)('V4U3-BR1.9: 位置 %i の「消す」は、その段だけを消す', async (p) => {
    const r = await mount(s());
    await press(byId(`prey-step-${p}-remove`));
    expect(lastSaved(r)).toEqual(expectedAfter(s(), { type: 'removeStep', position: p }));
    expect(lastSaved(r).preyOrder).toHaveLength(3);
  });

  it.each(positions)('V4U3-BR1.2: 位置 %i の「種類」から別の種類を選ぶと、その段の種類だけが変わる', async (p) => {
    const r = await mount(s());
    await press(byId(`prey-step-${p}-kind`));
    await press(byId('prey-order-picker-row-kedama'));
    expect(lastSaved(r)).toEqual(expectedAfter(s(), { type: 'setStepKind', position: p, kindId: 'kedama' }));
  });

  it.each(positions)('V4U3-BR2.1: 位置 %i の「設定」は、その段の種類の S8 を開く', async (p) => {
    await mount(s());
    await press(byId(`prey-step-${p}-settings`));
    expect(mockRouter.push).toHaveBeenCalledWith(`/prey/${order()[p][0]}`);
  });
});

describe('V4U3-BR2.1: 「設定」で S8 へ・戻るとフォーカスが戻る', () => {
  it('V4U3-BR2.1: 「設定」で、その段の種類の S8（/prey/<種類>）が開く。順番は変えない・保存もしない', async () => {
    const r = await mount();
    await press(byId('prey-step-1-settings'));
    expect(mockRouter.push).toHaveBeenCalledTimes(1);
    expect(mockRouter.push).toHaveBeenCalledWith('/prey/bird');
    expect(r.settings.saved).toHaveLength(0);
  });

  it('V4U3-NFR7.3: S8 から戻ると（画面が前に出直すと）、開いた段の「設定」へフォーカスが 1 回移る。そのあとの前に出直しでは移さない', async () => {
    await mount();
    const atStart = focusSpy.mock.calls.length;
    await press(byId('prey-step-2-settings'));
    await act(async () => setFocus(false)); // S8 が前に出る
    expect(focusSpy.mock.calls.length).toBe(atStart);
    await act(async () => setFocus(true)); // S8 から戻る
    expect(focusSpy.mock.calls.length).toBe(atStart + 1);
    expect(lastFocused()).toBe('prey-step-2-settings');
    await act(async () => setFocus(false));
    await act(async () => setFocus(true)); // ただの前に出直し
    expect(focusSpy.mock.calls.length).toBe(atStart + 1);
  });

  it('V4U3-NFR7.3: S8 を開いていない前に出直し（アプリを後ろに回して戻した）では、フォーカスを移さない。開いた段が変わると、戻る先も変わる', async () => {
    await mount();
    const atStart = focusSpy.mock.calls.length;
    await act(async () => setFocus(false));
    await act(async () => setFocus(true));
    expect(focusSpy.mock.calls.length).toBe(atStart);
    await press(byId('prey-step-0-settings'));
    await act(async () => setFocus(false));
    await act(async () => setFocus(true));
    expect(lastFocused()).toBe('prey-step-0-settings');
    await press(byId('prey-step-1-settings'));
    await act(async () => setFocus(false));
    await act(async () => setFocus(true));
    expect(lastFocused()).toBe('prey-step-1-settings');
  });
});

describe('V4U3-BR4.1: 保存の失敗の文の場所', () => {
  const failedUnder = (id: string) => within(byId(id)).queryByText(SCREEN_TEXT.M22);

  it('V4U3-BR4.1: 匹数の変更の失敗は、その段の下に出る（一覧の下には出ない）。値は、最後に保存できた値に戻る', async () => {
    const r = await mount(withOrder([['mouse', 3], ['bird', 2]]));
    r.settings.failNextSave();
    await press(byId('prey-step-1-count-inc'));
    expect(failedUnder('prey-step-1')).toBeTruthy();
    expect(failedUnder('prey-step-0')).toBeNull();
    expect(screen.queryByTestId('prey-order-error')).toBeNull();
    expect(textOf('prey-step-1-count-value')).toBe('2 匹');
  });

  it('V4U3-BR4.1: 見せる時間・種類の変更の失敗も、その段の下に出る', async () => {
    const r = await mount(withOrder([['mouse', 3], ['bird', 2]]));
    r.settings.failNextSave();
    await press(byId('prey-step-0-seconds-inc'));
    expect(failedUnder('prey-step-0')).toBeTruthy();
    expect(screen.queryByTestId('prey-order-error')).toBeNull();
    r.settings.failNextSave();
    await press(byId('prey-step-1-kind'));
    await press(byId('prey-order-picker-row-ball'));
    expect(failedUnder('prey-step-1')).toBeTruthy();
    expect(failedUnder('prey-step-0')).toBeNull(); // 前の失敗は、新しい失敗に入れかわった
    expect(screen.getByText(`種類：${nameOf('bird')}`)).toBeTruthy(); // 戻った
  });

  it('V4U3-NFR6.2: 足す・消す・並べ替えの失敗は、設定が戻って位置がずれるので、一覧の下の 1 つに出す（どの段の下にも出さない）', async () => {
    const r = await mount(withOrder([['mouse'], ['bird'], ['string']]));
    for (const action of [
      async () => {
        await press(byId('prey-order-add'));
        await press(byId('prey-order-picker-row-ball'));
      },
      () => press(byId('prey-step-1-remove')),
      () => press(byId('prey-step-1-up')),
      () => press(byId('prey-step-1-down')),
    ]) {
      r.settings.failNextSave();
      await action();
      expect(screen.getAllByTestId('prey-order-error')).toHaveLength(1);
      for (const id of ['prey-step-0', 'prey-step-1', 'prey-step-2']) expect(failedUnder(id)).toBeNull();
      expect(screen.getAllByText(SCREEN_TEXT.M22)).toHaveLength(1);
      expect(screen.getAllByTestId(/^prey-step-\d+$/)).toHaveLength(3); // 戻った
      expect(screen.getAllByTestId(/^prey-step-\d+-kind$/).map((e) => e.props.accessibilityLabel.split('、')[2])).toEqual([nameOf('mouse'), nameOf('bird'), nameOf('string')]);
      await press(byId('prey-step-0-count-inc')); // 成功すると、文は消える
      expect(screen.queryByTestId('prey-order-error')).toBeNull();
    }
  });

  it('V4U3-BR4.1: 失敗がなければ、失敗の文はどこにも出ない', async () => {
    await mount();
    expect(screen.queryByText(SCREEN_TEXT.M22)).toBeNull();
    expect(screen.queryByTestId('prey-order-error')).toBeNull();
  });
});

describe('V4U3-NFR1.3: 1 つの段を操作しても、変わっていない段の枠は描き直されない', () => {
  it('V4U3-NFR1.3: 14 段のとき、3 番目の匹数を変えても、ほかの 13 段の Stepper は描き直されない。変えた段だけ描き直される', async () => {
    await mount(fullOrder());
    const before = { ...mockStepperRenders };
    await press(byId('prey-step-3-count-inc'));
    for (let i = 0; i < 14; i += 1) {
      const delta = (mockStepperRenders[`prey-step-${i}-count`] ?? 0) - (before[`prey-step-${i}-count`] ?? 0);
      if (i === 3) expect(delta).toBeGreaterThan(0);
      else expect(delta).toBe(0);
    }
  });

  it('V4U3-NFR1.2: 段の操作（匹数・並べ替え）のあとも、絵は作り直されない（drawStill の呼び数が増えない）', async () => {
    await mount(fullOrder());
    expect(countOf('drawStill')).toBe(7);
    await press(byId('prey-step-3-count-inc'));
    await press(byId('prey-step-5-down'));
    await press(byId('prey-step-0-seconds-inc'));
    expect(countOf('drawStill')).toBe(7);
  });
});

describe('V4U3-NFR8.3: 画面は端の数を自分で書かない', () => {
  const source = readFileSync(join(__dirname, '../../src/screens/PreyOrderScreen.tsx'), 'utf8')
    .split('\n')
    .filter((line) => !/^\s*(\/\*\*|\*|\/\/)/.test(line))
    .join('\n');

  it('V4U3-NFR8.3: 5・14・120 の数、「N 匹」「N 段」「N 秒」の文を直に書いていない（U1 の定数と文の表から読む）', () => {
    expect(source).not.toMatch(/\b(5|14|120)\b/);
    expect(source).not.toMatch(/[0-9０-９]\s*(匹|段|秒)/);
  });

  it('V4U3-NFR6.1: 通信・サーバー・端末の保存の部品を読み込まない。設定の保存は updateSettings を通すだけ', () => {
    expect(source).not.toMatch(/from '[^']*(supabase|account|net|AsyncStorage|keyValueStorage|fetch)[^']*'/i);
    expect(source).not.toMatch(/\bfetch\(/);
  });
});
