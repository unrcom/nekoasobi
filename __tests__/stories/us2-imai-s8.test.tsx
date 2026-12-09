/**
 * 今井さん（毎日遊ぶ）：S8（獲物ごとの設定）のスライダーの受入基準のテスト（0.3.1。AC2.2.x・AC2.3.x・AC2.4.2）。
 * `us2-imai.test.tsx` と別のファイルにしたのは、S8 の見本の部品（reanimated・世界・描き）の偽物が、ファイルの全部に効くため
 * （`us2-imai.test.tsx` の AC2.1.5 は、本物の世界を使う）。S8 の画面を出す作りは `__tests__/screens/preySettings.test.tsx` と同じ。
 *
 * 偽物が見せられるのは、値・呼び出し・文・配置の数だけ。実機でしか分からない基準（AC2.2.3 つまみが欠けない・AC2.4.1 右端の引き・
 * AC2.3.1 の iPad の縦の払い）は、ここでは「自動の側」だけを確かめる（`code-summary.md` に「実機が要る」と書く）。
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import { SLIDER_EDGE_MARGIN, SLIDER_THUMB, ValueSlider } from '../../src/ui/ValueSlider';
import { createDirectionGate, DIRECTION_SLOP_PT } from '../../src/ui/sliderDrag';
import { SETUP_TEXT, spreadEnds } from '../../src/preySetup/setupTexts';
import { PreySettingsScreen } from '../../src/screens/PreySettingsScreen';
import type { DeviceSettings } from '../../src/settings/types';
import { mockRouter, resetRouter } from '../helpers/routerMock';
import { resetFocus } from '../helpers/u9/fakeFocus';
import { resetRig, rig } from '../helpers/u9/previewRig';
import { setParams } from '../helpers/u9/routerU9';
import { anonymousDevice, createFlow, currentPath, mountFlow } from '../helpers/flowHarness';
import { createHarness as createSettingsHarness } from '../helpers/settingsHarness';
import type { PreySpawnSpec } from '../../src/prey/types';
import { createRig, flush, mountScreen, noneSelected, prepareEnv, touch, X } from '../helpers/u9/screens';
import type { TestRig } from '../helpers/u7/services';

jest.mock('expo-router', () => require('../helpers/u9/routerU9'));
jest.mock('react-native-reanimated', () => require('../helpers/u9/previewRig').reanimatedMock());
jest.mock('react-native-worklets', () => require('../helpers/u9/previewRig').workletsMock());
jest.mock('../../src/prey/engine/world', () => require('../helpers/u9/previewRig').worldModuleMock());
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
/** ネズミだけの設定。U4：遊びは順番で動くので、順番も、ネズミの 1 段（匹数 3・30 秒）だけにする */
const mouseOnly = (over: Partial<typeof MOUSE> = {}): DeviceSettings => ({
  ...noneSelected({ mouse: { ...MOUSE, ...over } }),
  preyOrder: [{ kindId: 'mouse', count: 3, displaySeconds: 30 }],
});
const t = (id: string) => screen.getByTestId(id);
/** 見える文字（名前・値・両端）は、読み上げからは外してある（二重に読まない）ので、隠れたものも含めて探す */
const textOf = (id: string) => screen.getByTestId(id, { includeHiddenElements: true }).props.children as string;
const savedMouse = (r: TestRig, i = -1) => (r.settings.saved.at(i) as DeviceSettings).preySetups.find((p) => p.kindId === 'mouse')!;

async function mount(settings: DeviceSettings = mouseOnly()) {
  const r = createRig();
  r.settings.setRead({ status: 'ok', settings, notice: false });
  const view = await mountScreen(<PreySettingsScreen focusHandleOf={() => 3} />, r);
  return { r, view };
}

const layoutOf = (id: string) => fireEvent(t(id), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 150, height: 44 } } });

/** 1 本の指の「動いた」入力（PanResponder が dx・dy を出す元。現在の位置と、ひとつ前の位置） */
function moveEvent(stamp: number, from: { x: number; y: number }, to: { x: number; y: number }, start = { x: 100, y: 100 }) {
  const e = touch(to.x, stamp);
  e.nativeEvent.touches = [{}] as never;
  const bank = e.touchHistory.touchBank[0];
  Object.assign(bank, {
    startPageX: start.x,
    startPageY: start.y,
    previousPageX: from.x,
    previousPageY: from.y,
    currentPageX: to.x,
    currentPageY: to.y,
    currentTimeStamp: stamp,
    previousTimeStamp: stamp - 1,
  });
  return e;
}

/** 新しく触れた入力（PanResponder が 1 本のとき、dx・dy を 0 に戻す。スライダーは、縦横の決めを消す） */
function startEvent(stamp: number) {
  const e = touch(100, stamp);
  e.nativeEvent.touches = [{}] as never;
  return e;
}

describe('今井さん：S8 のスライダーに名前と今の値が見える（B-30。US2.2）', () => {
  test('AC2.2.1 4 つのスライダー（間・ばらつき・大きさ・速さ）に、見える名前と今の値が出る。V4U3 から、「数」の行は S8 にない（数は順番の段が持つ。AC1.5.5・AC1.5.6）', async () => {
    await mount();
    expect([textOf('prey-settings-interval-name'), textOf('prey-settings-interval-value')].join('|')).toBe('間|12 秒');
    expect([textOf('prey-settings-spread-name'), textOf('prey-settings-spread-value')].join('|')).toBe('ばらつき|± 5 秒');
    expect([textOf('prey-settings-size-name'), textOf('prey-settings-size-value')].join('|')).toBe('大きさ|1.0 倍');
    expect([textOf('prey-settings-speed-name'), textOf('prey-settings-speed-value')].join('|')).toBe('速さ|1.0 倍');
    // 「数」の行（「−」「＋」の部品）は、もうない
    expect(screen.queryByTestId('prey-settings-count-name')).toBeNull();
    expect(screen.queryByTestId('prey-settings-count')).toBeNull();
    expect(screen.queryByTestId('prey-settings-count-dec')).toBeNull();
    expect(screen.queryByTestId('prey-settings-count-inc')).toBeNull();
    const adjustables = ['interval', 'spread', 'size', 'speed'].map((n) => t(`prey-settings-${n}`).props.accessibilityRole);
    expect(adjustables).toEqual(['adjustable', 'adjustable', 'adjustable', 'adjustable']);
  });

  test('AC2.2.1 見える名前・値・両端の文字は、読み上げからは外れる（読み上げは、スライダー自身の名前と値だけ。二重に読まない）', async () => {
    await mount();
    for (const id of ['prey-settings-interval-name', 'prey-settings-interval-value', 'prey-settings-spread-end-min', 'prey-settings-size-end-max']) {
      expect(screen.queryByTestId(id)).toBeNull(); // 読み上げに出る要素の中には、ない
      expect(screen.getByTestId(id, { includeHiddenElements: true })).toBeTruthy(); // 画面には、ある
    }
    expect(t('prey-settings-interval').props.accessibilityLabel).toBe('間');
  });

  test('AC2.2.1 両端の文字：「間」は すぐ〜30 秒、「ばらつき」は 0 秒〜今の間（最小・最大）、「大きさ」「速さ」は今までの文', async () => {
    await mount();
    const ends = (n: string) => [textOf(`prey-settings-${n}-end-min`), textOf(`prey-settings-${n}-end-max`)];
    expect(ends('interval')).toEqual(['すぐ', '30 秒']);
    expect(ends('spread')).toEqual(['0 秒', '12 秒']);
    expect(ends('size')).toEqual(['小さい', '大きい']);
    expect(ends('speed')).toEqual(['ゆっくり', '速い']);
  });

  test('AC2.2.1 「ばらつき」の右端は、今の「間」に合わせて変わる（間 20 秒なら 20 秒）。半端な秒は小数 1 桁', async () => {
    await mount(mouseOnly({ intervalSec: 20, spreadSec: 3 }));
    expect(textOf('prey-settings-spread-end-max')).toBe('20 秒');
    expect(spreadEnds(12.5)).toEqual(['0 秒', '12.5 秒']);
    expect(spreadEnds(0)).toEqual([SETUP_TEXT.ends.spreadMin, '0 秒']);
    expect(spreadEnds(NaN)).toEqual(['0 秒', '0 秒']);
  });

  test('AC2.2.1 「間」がすぐ（0 秒）のとき、見える値は「すぐ」。「ばらつき」は押せない側で、名前は「ばらつき」のまま', async () => {
    await mount(mouseOnly({ intervalSec: 0, spreadSec: 0 }));
    expect(textOf('prey-settings-interval-value')).toBe('すぐ');
    expect(textOf('prey-settings-spread-name')).toBe('ばらつき'); // 読み上げの名前は押せない理由の文だが、見える名前は変えない
    expect(t('prey-settings-spread').props.accessibilityLabel).toBe(SETUP_TEXT.spreadBlocked);
  });

  test('AC2.2.2 つまみを動かすと、見える値も同じ動きで変わる（動かしている間は保存せず、離すと 1 回保存）', async () => {
    const { r } = await mount();
    await layoutOf('prey-settings-size');
    await act(async () => {
      t('prey-settings-size').props.onResponderGrant(touch(X(5)));
      t('prey-settings-size').props.onResponderMove(touch(X(8), 2));
    });
    expect(textOf('prey-settings-size-value')).toBe('1.3 倍');
    expect(t('prey-settings-size').props.accessibilityValue.text).toBe('1.3 倍'); // 読み上げの値も同じ
    await act(async () => {
      t('prey-settings-size').props.onResponderMove(touch(X(10), 3));
    });
    expect(textOf('prey-settings-size-value')).toBe('1.5 倍');
    expect(r.settings.saved).toHaveLength(0);
    await act(async () => t('prey-settings-size').props.onResponderRelease(touch(X(10), 4)));
    await act(async () => flush());
    expect(r.settings.saved).toHaveLength(1);
    expect(savedMouse(r).sizeScale).toBe(1.5);
    expect(textOf('prey-settings-size-value')).toBe('1.5 倍');
  });

  test('AC2.2.2 部品だけで見ても、動かしている間は、使う側が値を返さなくても、見える値がつまみに付いて変わる（離すと、使う側の値に戻る）', async () => {
    const changes: number[] = [];
    await render(
      <ValueSlider min={0.5} max={2} step={0.1} value={1} label="大きさ" valueText={(v) => `${v} 倍`} accessibilityLabel="大きさ" onChange={(v) => void changes.push(v)} testID="solo" />,
    );
    await fireEvent(screen.getByTestId('solo'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 150, height: 44 } } });
    const visible = () => screen.getByTestId('solo-value', { includeHiddenElements: true }).props.children;
    expect(visible()).toBe('1 倍');
    await act(async () => {
      screen.getByTestId('solo').props.onResponderGrant(touch(X(5)));
      screen.getByTestId('solo').props.onResponderMove(touch(X(11), 2));
    });
    expect(visible()).toBe('1.6 倍');
    expect(screen.getByTestId('solo').props.accessibilityValue.text).toBe('1.6 倍');
    await act(async () => screen.getByTestId('solo').props.onResponderRelease(touch(X(11), 3)));
    expect(changes).toEqual([1.6]);
    expect(visible()).toBe('1 倍'); // 使う側が値を変えなければ、元の値に戻る
  });

  test('AC2.2.2 「間」も「ばらつき」も、動かすと見える値が変わる。「間」を短くすると、「ばらつき」の見える値と右端も下がる', async () => {
    await mount();
    await layoutOf('prey-settings-interval');
    // 幅 150 pt・0〜30 秒なので 1 秒 = 5 pt
    await act(async () => {
      t('prey-settings-interval').props.onResponderGrant(touch(12 * 5));
      t('prey-settings-interval').props.onResponderMove(touch(3 * 5, 2));
    });
    expect(textOf('prey-settings-interval-value')).toBe('3 秒');
    await act(async () => t('prey-settings-interval').props.onResponderRelease(touch(3 * 5, 3)));
    await act(async () => flush());
    expect(textOf('prey-settings-spread-value')).toBe('± 3 秒');
    expect(textOf('prey-settings-spread-end-max')).toBe('3 秒');
  });

  test('AC2.2.3（自動の側。実機が要る）つまみは両端でも、トラックの左右の余白の中に収まる（余白は つまみの半分より大きい）', async () => {
    await mount();
    expect(SLIDER_EDGE_MARGIN).toBeGreaterThanOrEqual(SLIDER_THUMB / 2);
    expect(SLIDER_EDGE_MARGIN).toBe(24);
    const leftOf = (id: string) => (t(id).props.style.flat().find((s: { left?: number }) => s?.left !== undefined) as { left: number }).left;
    for (const name of ['interval', 'size', 'speed']) await layoutOf(`prey-settings-${name}`);
    // 最大（右端）：つまみの中心がトラックの右端。右の端は トラック幅 + つまみの半分 まで出る → 余白の中
    await act(async () => {
      t('prey-settings-size').props.onResponderGrant(touch(X(5)));
      t('prey-settings-size').props.onResponderMove(touch(X(15), 2));
    });
    const right = leftOf('prey-settings-size-thumb') + SLIDER_THUMB;
    expect(right).toBeLessThanOrEqual(150 + SLIDER_EDGE_MARGIN);
    // 最小（左端）：左の端は 0 より左（つまみの半分）まで出る → 余白の中
    await act(async () => t('prey-settings-size').props.onResponderMove(touch(X(0), 3)));
    const left = leftOf('prey-settings-size-thumb');
    expect(left).toBeGreaterThanOrEqual(-SLIDER_EDGE_MARGIN);
    expect(left).toBe(-SLIDER_THUMB / 2);
    await act(async () => t('prey-settings-size').props.onResponderRelease(touch(X(0), 4)));
  });
});

describe('今井さん：縦にスクロールしても、値は変わらず保存もされない（B-33。US2.3）', () => {
  test('AC2.3.1 スライダーの上で縦に払うと、つまみの動きにならない（応答者にならない）。値は 1.0 のまま、保存の書き込みは 0 回', async () => {
    const { r } = await mount();
    await layoutOf('prey-settings-size');
    const slider = t('prey-settings-size');
    expect(slider.props.onStartShouldSetResponder).toBeUndefined(); // 触れただけでは取らない
    await act(async () => void slider.props.onStartShouldSetResponderCapture(startEvent(1)));
    // 縦に 30 pt（横は 3 pt）：最初の区間で縦が大きい
    let claimed = true;
    await act(async () => {
      claimed = slider.props.onMoveShouldSetResponderCapture(moveEvent(2, { x: 100, y: 100 }, { x: 103, y: 130 }));
    });
    expect(claimed).toBe(false);
    expect(slider.props.onMoveShouldSetResponder).toBeUndefined();
    await act(async () => flush());
    expect(textOf('prey-settings-size-value')).toBe('1.0 倍');
    expect(t('prey-settings-size').props.accessibilityValue.now).toBe(1);
    expect(r.settings.saved).toHaveLength(0);
  });

  test('AC2.3.1 縦と決まったあとに、横へ大きくぶれても、つまみは動かない（最初の区間で決めて、触れている間は変えない）', async () => {
    const { r } = await mount();
    await layoutOf('prey-settings-size');
    const slider = t('prey-settings-size');
    await act(async () => void slider.props.onStartShouldSetResponderCapture(startEvent(1)));
    expect(slider.props.onMoveShouldSetResponderCapture(moveEvent(2, { x: 100, y: 100 }, { x: 101, y: 112 }))).toBe(false);
    // 続けて、横へ 60 pt（合計 dx = 61・dy = 12）：最初の区間の決めは縦のまま
    expect(slider.props.onMoveShouldSetResponderCapture(moveEvent(3, { x: 101, y: 112 }, { x: 161, y: 112 }))).toBe(false);
    expect(r.settings.saved).toHaveLength(0);
    expect(textOf('prey-settings-size-value')).toBe('1.0 倍');
  });

  test('AC2.3.1 万一、縦と決まった触れ方で応答者を渡されても（grant）、値は動かず・保存も頼まない', async () => {
    const { r } = await mount();
    await layoutOf('prey-settings-size');
    const slider = t('prey-settings-size');
    await act(async () => void slider.props.onStartShouldSetResponderCapture(startEvent(1)));
    slider.props.onMoveShouldSetResponderCapture(moveEvent(2, { x: 100, y: 100 }, { x: 102, y: 125 })); // 縦
    await act(async () => {
      slider.props.onResponderGrant(touch(X(5)));
      slider.props.onResponderMove(touch(X(12), 3));
      slider.props.onResponderRelease(touch(X(12), 4));
    });
    await act(async () => flush());
    expect(r.settings.saved).toHaveLength(0);
    expect(textOf('prey-settings-size-value')).toBe('1.0 倍');
  });

  test('AC2.3.2 つまみをつかんで横に動かすと、値が変わる。指を離すと保存される（今までの動き）', async () => {
    const { r } = await mount();
    await layoutOf('prey-settings-size');
    const slider = t('prey-settings-size');
    await act(async () => void slider.props.onStartShouldSetResponderCapture(startEvent(1)));
    let claimed = false;
    await act(async () => {
      claimed = slider.props.onMoveShouldSetResponderCapture(moveEvent(2, { x: 100, y: 100 }, { x: 120, y: 103 })); // 横 20・縦 3
    });
    expect(claimed).toBe(true);
    await act(async () => {
      slider.props.onResponderGrant(touch(X(5)));
      slider.props.onResponderMove(touch(X(9), 3));
    });
    expect(textOf('prey-settings-size-value')).toBe('1.4 倍');
    expect(r.settings.saved).toHaveLength(0);
    await act(async () => slider.props.onResponderRelease(touch(X(9), 4)));
    await act(async () => flush());
    expect(r.settings.saved).toHaveLength(1);
    expect(savedMouse(r).sizeScale).toBe(1.4);
  });

  // 最初の区間の決め：触れてから、縦か横のどちらかが DIRECTION_SLOP_PT（6 pt）に届いた最初の動きで決める。縦が横より大きければ縦。横が縦以上なら横
  test.each([
    ['横が大きい（10・4）', 10, 4, true],
    ['縦が大きい（4・10）', 4, 10, false],
    ['同じ（8・8）：横が縦以上なので横', 8, 8, true],
    ['縦がわずかに大きい（5・6）', 5, 6, false],
    ['横がわずかに大きい（6・5）', 6, 5, true],
    ['まだ小さい・縦ぎみ（2・3）：決めない。取らない', 2, 3, false],
    ['まだ小さい・横ぎみ（5・1）：決めない。取らない（6 pt に届くまで待つ）', 5, 1, false],
    ['動いていない（0・0）：取らない', 0, 0, false],
    ['左へ横（-12・2）：向きは問わない', -12, 2, true],
    ['上へ縦（1・-15）：向きは問わない', 1, -15, false],
  ] as const)('AC2.3.3 最初の区間：%s → 取る＝%s', async (_name, dx, dy, expected) => {
    await mount();
    const slider = t('prey-settings-size');
    await act(async () => void slider.props.onStartShouldSetResponderCapture(startEvent(1)));
    const got = slider.props.onMoveShouldSetResponderCapture(moveEvent(2, { x: 100, y: 100 }, { x: 100 + dx, y: 100 + dy }));
    expect(got).toBe(expected);
  });

  test('AC2.3.3 横と決まったあとに縦へぶれても、取ったまま。新しく触れると、決めは消える', async () => {
    await mount();
    const slider = t('prey-settings-size');
    await act(async () => void slider.props.onStartShouldSetResponderCapture(startEvent(1)));
    expect(slider.props.onMoveShouldSetResponderCapture(moveEvent(2, { x: 100, y: 100 }, { x: 115, y: 102 }))).toBe(true);
    expect(slider.props.onMoveShouldSetResponderCapture(moveEvent(3, { x: 115, y: 102 }, { x: 116, y: 160 }))).toBe(true);
    // 新しく触れて、縦に動く：前の決めは引き継がない
    await act(async () => void slider.props.onStartShouldSetResponderCapture(startEvent(10)));
    expect(slider.props.onMoveShouldSetResponderCapture(moveEvent(11, { x: 100, y: 100 }, { x: 101, y: 120 }))).toBe(false);
  });

  test('AC2.3.3 向きの決め（createDirectionGate）：数は 6 pt。決める前は undecided。決めたら reset まで変えない。数でない値は決めない', () => {
    expect(DIRECTION_SLOP_PT).toBe(6);
    const gate = createDirectionGate();
    expect(gate.current()).toBe('undecided');
    expect(gate.update(5, 5.9)).toBe('undecided');
    expect(gate.update(NaN, 100)).toBe('undecided');
    expect(gate.update(Infinity, 0)).toBe('undecided');
    expect(gate.update(5, 6)).toBe('vertical');
    expect(gate.update(200, 0)).toBe('vertical');
    gate.reset();
    expect(gate.current()).toBe('undecided');
    expect(gate.update(6, 6)).toBe('horizontal');
    expect(gate.update(0, 300)).toBe('horizontal');
    // 6 pt を変えた入れ物でも、同じ決め方
    const wide = createDirectionGate(20);
    expect(wide.update(10, 15)).toBe('undecided');
    expect(wide.update(10, 21)).toBe('vertical');
  });

  test('AC2.3.2・AC2.3.3 「間」「ばらつき」「速さ」の 3 つも、縦の払いでは動かず、横なら動く（4 つとも同じ部品）', async () => {
    const { r } = await mount();
    for (const name of ['interval', 'spread', 'speed']) {
      const slider = t(`prey-settings-${name}`);
      await act(async () => void slider.props.onStartShouldSetResponderCapture(startEvent(1)));
      expect(slider.props.onMoveShouldSetResponderCapture(moveEvent(2, { x: 100, y: 100 }, { x: 101, y: 140 }))).toBe(false);
      await act(async () => void slider.props.onStartShouldSetResponderCapture(startEvent(5)));
      expect(slider.props.onMoveShouldSetResponderCapture(moveEvent(6, { x: 100, y: 100 }, { x: 140, y: 101 }))).toBe(true);
    }
    expect(r.settings.saved).toHaveLength(0);
  });
});

describe('今井さん：スクロールのバーを出さない（B-35。US2.5。S8 の分）', () => {
  test('AC2.5.1 S8 の縦スクロールの部品は、バーを出さない設定。スクロール自体はできる', async () => {
    await mount();
    const scroll = t('prey-settings-scroll');
    expect(scroll.props.showsVerticalScrollIndicator).toBe(false);
    expect(scroll.props.scrollEnabled).not.toBe(false);
  });
});

describe('今井さん：右端から引いても、前の画面へ戻る操作とぶつからない（B-31。US2.4）', () => {
  test('AC2.4.2 戻るボタン（左上）は、今までどおり使える。押すと前の画面（S7）へ戻る', async () => {
    await mount();
    await fireEvent.press(t('prey-settings-back'));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  test('AC2.4.2（自動の側。AC2.4.1 は実機が要る）スライダーの左右の余白は、スライダーの受け口を持たない（余白に触れてもつまみは取らない）', async () => {
    await mount();
    const edge = t('prey-settings-size-edge');
    expect(edge.props.style).toMatchObject({ paddingHorizontal: SLIDER_EDGE_MARGIN });
    for (const prop of ['onStartShouldSetResponderCapture', 'onMoveShouldSetResponderCapture', 'onResponderGrant', 'onStartShouldSetResponder']) {
      expect(edge.props[prop]).toBeUndefined();
    }
    // つまみを受ける部分（トラック）は、余白の内側だけ：4 つとも同じ余白
    for (const name of ['interval', 'spread', 'size', 'speed']) expect(t(`prey-settings-${name}-edge`).props.style).toMatchObject({ paddingHorizontal: 24 });
  });
});

// ======================================================================
// Step 19：流れ全体（US2.9。AC2.9.3）。本物の設定の保存（偽物は端末の保存だけ）・controller・画面・遊びの画面を通し、遊びが使う値を見る。
// 遊びの世界（順番の入口 `createSequenceWorld`）はこのファイルでは偽物（見本の偽物と同じ）なので、世界に渡った順番の段（steps）を見る。
// U4：遊びの画面は、古い入口（`createWorld`・`specs`）を使わず、順番の写し（`toPlaySequence`）を渡す
// ======================================================================

describe('今井さん：S8 で「間」と「大きさ」を変えて保存し、ホームへ戻って次の遊びを始めると、その値で遊ぶ（US2.9。AC2.9.3）', () => {
  const press = async (id: string) => {
    await fireEvent.press(t(id));
    await act(async () => flush(60));
  };
  /** スライダーを、幅 150 pt のトラックの x の位置までなぞって離す（1 つの指） */
  async function drag(id: string, x: number) {
    await layoutOf(id);
    await act(async () => {
      t(id).props.onResponderGrant(touch(x));
      t(id).props.onResponderMove(touch(x, 2));
    });
    await act(async () => t(id).props.onResponderRelease(touch(x, 3)));
    await act(async () => flush(60));
  }
  /** 遊びの画面が世界に渡した順番の段を、種類ごとの出し方の形（kindId・count・間・ばらつき・大きさ・速さ）にして返す */
  const startedSpecs = (): PreySpawnSpec[] => {
    const made = rig.createSequenceWorldArgs as Array<{ steps: Array<PreySpawnSpec & { position: number; displaySeconds: number }> }>;
    return made[made.length - 1].steps.map(({ kindId, count, intervalSec, spreadSec, sizeScale, speedScale }) => ({ kindId, count, intervalSec, spreadSec, sizeScale, speedScale }));
  };

  /** ホーム → S7 → S8（ネズミ）で、「間」を 20 秒・「大きさ」を 1.5 倍にして離し、S7 → ホームへ戻る */
  async function changeAndGoHome(flow: ReturnType<typeof createFlow>) {
    await mountFlow(flow);
    await press('home-prey');
    expect(currentPath()).toBe('/prey');
    await press('prey-step-0-settings'); // 順番の 1 番目の段（このテストの設定は、順番がネズミの 1 段だけ）
    expect(currentPath()).toBe('/prey/mouse');
    expect(textOf('prey-settings-interval-value')).toBe('12 秒'); // 保存してあった値
    await drag('prey-settings-interval', 100); // 0〜30 秒（幅 150 pt）の 100 pt = 20 秒
    await drag('prey-settings-size', X(10)); // 0.5〜2 倍（0.1 刻み）の index 10 = 1.5 倍
    expect(textOf('prey-settings-interval-value')).toBe('20 秒');
    expect(textOf('prey-settings-size-value')).toBe('1.5 倍');
    await press('prey-settings-back');
    expect(currentPath()).toBe('/prey');
    await press('prey-order-back');
    expect(currentPath()).toBe('/');
  }

  async function storedMouseDevice() {
    const settings = createSettingsHarness();
    await settings.store.saveSettings(mouseOnly({ intervalSec: 12, sizeScale: 1, count: 3 }));
    return settings;
  }

  const mouseSpec = (specs: PreySpawnSpec[]) => specs.find((s) => s.kindId === 'mouse');

  test('AC2.9.3 同じアプリのまま：S8 で変えて離す → S7 → ホーム → 遊ぶ前に → 遊び：世界に渡る出し方が、変えた「間」20 秒・「大きさ」1.5 倍（ほかは、そのまま）', async () => {
    const settings = await storedMouseDevice();
    const flow = createFlow({ account: await anonymousDevice(), settings });
    await changeAndGoHome(flow);

    resetRig(); // S7・S8 の見本が作った世界を消す。ここから先は、遊びの画面が作る世界だけ
    await press('home-play');
    await press('guide-start-button');
    expect(currentPath()).toBe('/play');
    const specs = startedSpecs();
    expect(specs).toHaveLength(1); // ✓ の獲物だけ
    expect(mouseSpec(specs)).toEqual({ kindId: 'mouse', count: 3, intervalSec: 20, spreadSec: 5, sizeScale: 1.5, speedScale: 1 });
  });

  test('AC2.9.3 保存の読み直しを通る：保存の文字に 20 秒・1.5 倍が書かれ、アプリを開き直しても（同じ保存を新しい store・画面で読む）、遊びはその値で動く', async () => {
    const settings = await storedMouseDevice();
    const first = createFlow({ account: await anonymousDevice(), settings });
    await changeAndGoHome(first);

    // 本物の store で読み直す（端末の保存の文字から）
    const reread = await createSettingsHarness({ storage: settings.storage }).store.loadSettings();
    expect(reread.status).toBe('ok');
    expect(reread.settings.preySetups.find((s) => s.kindId === 'mouse')).toMatchObject({ intervalSec: 20, sizeScale: 1.5, count: 3, spreadSec: 5, speedScale: 1, selected: true });

    // アプリを開き直す：新しい store・新しい provider・新しい画面。同じ端末の保存だけを引き継ぐ
    const reopened = createFlow({ account: await anonymousDevice(), settings: createSettingsHarness({ storage: settings.storage }) });
    resetRig();
    await mountFlow(reopened);
    await press('home-play');
    await press('guide-start-button');
    expect(currentPath()).toBe('/play');
    expect(mouseSpec(startedSpecs())).toEqual({ kindId: 'mouse', count: 3, intervalSec: 20, spreadSec: 5, sizeScale: 1.5, speedScale: 1 });
  });

  test('AC2.9.3 変えなければ、前の値のまま（12 秒・1.0 倍）：比べの足場。「変えた値」と「前の値」を見分けられる', async () => {
    const settings = await storedMouseDevice();
    const flow = createFlow({ account: await anonymousDevice(), settings });
    await mountFlow(flow);
    resetRig();
    await press('home-play');
    await press('guide-start-button');
    expect(mouseSpec(startedSpecs())).toEqual({ kindId: 'mouse', count: 3, intervalSec: 12, spreadSec: 5, sizeScale: 1, speedScale: 1 });
  });
});

// ======================================================================
// Step 28（Build and Test の戻り 3）：つまみが両端にあるとき、つまみの外側の半分（余白へはみ出した部分）にも触れて動かせる
// 偽物が見せられるのは、触れる範囲の設定（hitSlop）と、余白の側の指の位置を渡したときの値だけ。React Native が、実際に余白の指を
// 受けるかは、実機（iPhone 15。指を置く位置を変えて）で見る
// ======================================================================
describe('今井さん：つまみが右端・左端にあっても、外側の半分に触れて動かせる（B-32。AC2.2.3 の動かす側。戻り 3）', () => {
  const NAMES = ['interval', 'spread', 'size', 'speed'] as const;
  const W = 150; // layoutOf の幅

  test('4 つのスライダーとも、触れる範囲（hit）に、左右へ余白の分（24 pt）の hitSlop がある。上下は広げない', async () => {
    await mount();
    for (const n of NAMES) {
      expect(t(`prey-settings-${n}`).props.hitSlop).toEqual({ left: SLIDER_EDGE_MARGIN, right: SLIDER_EDGE_MARGIN });
    }
    expect(SLIDER_EDGE_MARGIN).toBe(24);
  });

  test('右端（最大）：つまみの外側の半分（幅より右の余白）に指を置いて、左へ動かすと、値が下がり、離すと 1 回保存される（大きさ 2.0 倍 → 1.0 倍）', async () => {
    const { r } = await mount(mouseOnly({ sizeScale: 2 }));
    await layoutOf('prey-settings-size');
    expect(textOf('prey-settings-size-value')).toBe('2.0 倍');
    await act(async () => {
      t('prey-settings-size').props.onResponderGrant(touch(W + 10)); // 余白の側
      t('prey-settings-size').props.onResponderMove(touch(W / 2, 2));
    });
    expect(textOf('prey-settings-size-value')).not.toBe('2.0 倍');
    await act(async () => t('prey-settings-size').props.onResponderRelease(touch(W / 2, 3)));
    await act(async () => flush());
    expect(r.settings.saved).toHaveLength(1);
    expect(savedMouse(r).sizeScale).toBeLessThan(2);
    expect(savedMouse(r).sizeScale).toBeGreaterThanOrEqual(1.2);
  });

  test('左端（最小）：つまみの外側の半分（0 より左の余白）に指を置いて、右へ動かすと、値が上がり、離すと 1 回保存される（大きさ 0.5 倍）', async () => {
    const { r } = await mount(mouseOnly({ sizeScale: 0.5 }));
    await layoutOf('prey-settings-size');
    await act(async () => {
      t('prey-settings-size').props.onResponderGrant(touch(-10));
      t('prey-settings-size').props.onResponderMove(touch(W / 2, 2));
    });
    await act(async () => t('prey-settings-size').props.onResponderRelease(touch(W / 2, 3)));
    await act(async () => flush());
    expect(r.settings.saved).toHaveLength(1);
    expect(savedMouse(r).sizeScale).toBeGreaterThan(0.5);
  });

  test('余白の側へ指が出ても（幅より右・0 より左）、つまみは両端に丸まる（最大・最小をこえない）。右へ出ても、値は最大のまま変わらない', async () => {
    const { r } = await mount(mouseOnly({ sizeScale: 2 }));
    await layoutOf('prey-settings-size');
    await act(async () => {
      t('prey-settings-size').props.onResponderGrant(touch(W - 5));
      t('prey-settings-size').props.onResponderMove(touch(W + 40, 2));
      t('prey-settings-size').props.onResponderMove(touch(W + 90, 3));
    });
    await act(async () => t('prey-settings-size').props.onResponderRelease(touch(W + 90, 4)));
    await act(async () => flush());
    expect(r.settings.saved).toHaveLength(0); // 最大のまま。動かした中身が変わらないので、保存しない
    expect(textOf('prey-settings-size-value')).toBe('2.0 倍');
  });

  test('単体の部品でも、hitSlop が付く（S8 以外で使っても、両端で外側の半分に触れる）', async () => {
    await render(<ValueSlider min={0} max={10} step={1} value={10} accessibilityLabel="x" onChange={() => undefined} testID="solo-slop" />);
    expect(screen.getByTestId('solo-slop').props.hitSlop).toEqual({ left: 24, right: 24 });
  });
});
