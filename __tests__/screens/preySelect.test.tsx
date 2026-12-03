/**
 * S7 獲物選択（`src/screens/PreySelectScreen.tsx`・`src/ui/PreyRow.tsx`）：機能の仕様 8 章の WF1〜WF3・4.1・4.4 と、UT-04（S7 の分）・UT-08 (S7)・UT-12・UT-13・PT-09。
 * 本物の provider・controller（偽物の U6・U3・通信）。U3 の決まりの関数は本物。見本は偽の PreyEngine（描かない）。
 */
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import React from 'react';
import { AccessibilityInfo } from 'react-native';

import { PREY_KINDS } from '../../src/prey/kinds';
import { rowLabel } from '../../src/preySetup/rowText';
import { SETUP_TEXT } from '../../src/preySetup/setupTexts';
import { PreySelectScreen } from '../../src/screens/PreySelectScreen';
import { apply, totalOf } from '../../src/settings';
import { SCREEN_TEXT } from '../../src/shell/screenTexts';
import { mockRouter, resetRouter } from '../helpers/routerMock';
import { setFocus, resetFocus } from '../helpers/u9/fakeFocus';
import { resetRig, rig } from '../helpers/u9/previewRig';
import { createRig, flush, mountScreen, noneSelected, prepareEnv } from '../helpers/u9/screens';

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
});

afterEach(() => jest.restoreAllMocks());

const ids = PREY_KINDS.map((k) => k.id);
const nameOf = (id: string) => PREY_KINDS.find((k) => k.id === id)!.name;
const toggle = (id: string) => screen.getByTestId(`prey-row-${id}-toggle`);
const text = (id: string) => screen.getByTestId(id).props.children as string;
const total = () => text('prey-select-total');
const press = async (el: Parameters<typeof fireEvent.press>[0]) => {
  await fireEvent.press(el);
  await act(async () => flush());
};

async function mount(settings = noneSelected({ mouse: { selected: true, count: 3, intervalSec: 12, spreadSec: 5 } }), options: { debug?: boolean; notice?: boolean } = {}) {
  const r = createRig();
  r.settings.setRead({ status: options.notice ? 'repaired' : 'ok', settings, notice: options.notice === true });
  if (options.debug) r.flags.loaded = { cameraDebugOn: true };
  await mountScreen(<PreySelectScreen focusHandleOf={() => 3} />, r);
  return r;
}

describe('S7 の表示（WF1。FR4.1・FR4.3）', () => {
  it('U9 FT-WF1-1: 見出し「獲物を選ぶ」・「< ホーム」・説明・7 つの行が PreyCatalog の並びで出る', async () => {
    await mount();
    expect(screen.getByTestId('prey-select-heading')).toBeTruthy();
    expect(text('prey-select-heading')).toBe(SETUP_TEXT.s7Heading);
    expect(screen.getByText(SETUP_TEXT.s7Intro)).toBeTruthy();
    expect(ids).toHaveLength(7);
    const rows = screen.getAllByTestId(/^prey-row-[a-z]+$/);
    expect(rows.map((r) => r.props.testID)).toEqual(ids.map((id) => `prey-row-${id}`));
  });

  it('U9 FT-WF1-2: 行の読み上げ「ネズミ、選んでいます、3 匹、12 秒 ± 5 秒」・「○○、選んでいません」。「設定」は「ネズミの設定」', async () => {
    await mount();
    expect(toggle('mouse').props.accessibilityLabel).toBe(rowLabel(nameOf('mouse'), true, 3, 12, 5));
    expect(toggle('mouse').props.accessibilityState).toMatchObject({ checked: true });
    expect(toggle('string').props.accessibilityLabel).toBe(`${nameOf('string')}、選んでいません`);
    expect(toggle('string').props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.getByTestId('prey-row-mouse-settings').props.accessibilityLabel).toBe(`${nameOf('mouse')}の設定`);
  });

  it('U9 FT-WF1-3: 数と間は「✓」の行だけ。「3 匹・12 秒 ± 5 秒」「3 匹・12 秒」「3 匹・すぐ」', async () => {
    await mount(
      noneSelected({
        mouse: { selected: true, count: 3, intervalSec: 12, spreadSec: 5 },
        string: { selected: true, count: 3, intervalSec: 12, spreadSec: 0 },
        tail: { selected: true, count: 3, intervalSec: 0, spreadSec: 0 },
      }),
    );
    expect(text('prey-row-mouse-summary')).toBe('3 匹・12 秒 ± 5 秒');
    expect(text('prey-row-string-summary')).toBe('3 匹・12 秒');
    expect(text('prey-row-tail-summary')).toBe('3 匹・すぐ');
    expect(screen.queryByTestId('prey-row-teaser-summary')).toBeNull();
  });

  it('U9 FT-WF1-4: 合計の行は「選んでいる獲物：○ 種類・合計 ○ 匹」（U3 の totalOf。「✓」の獲物だけ）', async () => {
    const s = noneSelected({ mouse: { selected: true, count: 3 }, string: { selected: true, count: 4 }, tail: { selected: false, count: 9 } });
    await mount(s);
    expect(total()).toBe(`選んでいる獲物：2 種類・合計 ${totalOf(s)} 匹`);
    expect(totalOf(s)).toBe(7);
  });

  it('U9 FT-WF1-5: 設定を読み込み中は、行は名前だけ。チェックボックスと「設定」を押せない。合計の行は「読み込み中」', async () => {
    const r = createRig();
    await mountScreen(<PreySelectScreen focusHandleOf={() => 3} />, r, { ready: false });
    expect(total()).toBe(SETUP_TEXT.totalLoading);
    expect(toggle('mouse').props.accessibilityState.disabled).toBe(true);
    expect(screen.getByTestId('prey-row-mouse-settings').props.accessibilityState.disabled).toBe(true);
    expect(toggle('mouse').props.accessibilityLabel).toBe(nameOf('mouse'));
  });

  it('U9 FT-WF1-6: 設定を読めなかったとき（M32）、見出しの下に帯が出る。読めたときは出ない', async () => {
    await mount(undefined, { notice: true });
    expect(screen.getByTestId('prey-select-notice')).toBeTruthy();
    expect(screen.getByText(SCREEN_TEXT.M32)).toBeTruthy();
  });

  it('U9 FT-WF1-7: 設定を読めたときは、M32 の帯は出ない', async () => {
    await mount();
    expect(screen.queryByTestId('prey-select-notice')).toBeNull();
  });
});

describe('S7 の「✓」（WF2。FR4.1・FR4.3・UT-04）', () => {
  it('U9 FT-WF2-1: 「✓」を付けると、U3 の apply と同じ設定が 1 回だけ保存に渡り、合計の行が変わる', async () => {
    const s = noneSelected({ mouse: { selected: true, count: 3 } });
    const r = await mount(s);
    await press(toggle('string'));
    expect(r.settings.saved).toHaveLength(1);
    expect(r.settings.saved[0]).toEqual(apply(s, { type: 'toggleSelected', kindId: 'string' }));
    expect(total()).toContain('2 種類');
    expect(r.spoken).toContain(total());
  });

  it('U9 FT-WF2-2: 最後の 1 つを外そうとすると、外れず、M15。知らせは合計の行の下で、押した行の下ではない。読み上げる', async () => {
    const r = await mount();
    await press(toggle('mouse'));
    expect(r.settings.saved).toHaveLength(0);
    expect(toggle('mouse').props.accessibilityState.checked).toBe(true);
    expect(screen.getByText(SETUP_TEXT.M15)).toBeTruthy();
    expect(screen.getByTestId('prey-select-error')).toBeTruthy();
    expect(within(screen.getByTestId('prey-row-mouse')).queryByText(SETUP_TEXT.M15)).toBeNull();
    expect(r.spoken).toContain(SETUP_TEXT.M15);
  });

  it('U9 FT-WF2-3: 合計が 50 匹を超える「✓」は付かず、M16', async () => {
    const r = await mount(
      noneSelected({
        string: { selected: true, count: 20 },
        tail: { selected: true, count: 20 },
        teaser: { selected: true, count: 8 },
        mouse: { selected: false, count: 3 },
      }),
    );
    await press(toggle('mouse'));
    expect(r.settings.saved).toHaveLength(0);
    expect(screen.getByText(SETUP_TEXT.M16)).toBeTruthy();
    expect(r.spoken).toContain(SETUP_TEXT.M16);
  });

  it('U9 FT-WF2-4: ちょうど 50 匹になる「✓」は付く（M16 は出ない）。「✓」なしの獲物の数は合計に入れない', async () => {
    const r = await mount(
      noneSelected({
        string: { selected: true, count: 20 },
        tail: { selected: true, count: 20 },
        teaser: { selected: true, count: 7 },
        mouse: { selected: false, count: 3 },
        bird: { selected: false, count: 15 },
      }),
    );
    await press(toggle('mouse'));
    expect(r.settings.saved).toHaveLength(1);
    expect(screen.queryByText(SETUP_TEXT.M16)).toBeNull();
  });

  it('U9 FT-WF2-5: 最後の 1 つの行も、押せない色にはしない（disabled でない。押すと M15）', async () => {
    await mount();
    expect(toggle('mouse').props.accessibilityState.disabled).toBeFalsy();
  });

  it('U9 UT-08: 保存できなかったら、合計の行の下に M22（行の下ではない）。値は最後に保存できた値に戻る', async () => {
    const r = await mount();
    r.settings.failNextSave();
    await press(toggle('string'));
    expect(screen.getByText(SCREEN_TEXT.M22)).toBeTruthy();
    expect(toggle('string').props.accessibilityState.checked).toBe(false); // 戻った
    expect(within(screen.getByTestId('prey-row-string')).queryByText(SCREEN_TEXT.M22)).toBeNull();
  });

  it('U9 UT-13: 知らせはいつも 1 つだけ。M15 → M16 → M22 と入れかわる。「✓」を変えられたら消える', async () => {
    const r = await mount(
      noneSelected({
        string: { selected: true, count: 20 },
        tail: { selected: true, count: 20 },
        teaser: { selected: true, count: 8 },
        mouse: { selected: false, count: 3 },
        bird: { selected: false, count: 1 },
      }),
    );
    await press(toggle('mouse')); // M16
    expect(screen.getAllByTestId('prey-select-error')).toHaveLength(1);
    expect(screen.queryByText(SETUP_TEXT.M16)).toBeTruthy();
    r.settings.failNextSave();
    await press(toggle('teaser')); // 外す（保存に失敗）→ M22
    expect(screen.getAllByTestId('prey-select-error')).toHaveLength(1);
    expect(screen.queryByText(SETUP_TEXT.M16)).toBeNull();
    expect(screen.queryByText(SCREEN_TEXT.M22)).toBeTruthy();
    await press(toggle('bird')); // 付ける（保存に成功）→ 消える
    expect(screen.queryByTestId('prey-select-error')).toBeNull();
  });

  it('U9 UT-13: M15 が出ているとき、ほかの「✓」を変えられたら、M15 は消える（知らせは「✓」を変えたときに消える）', async () => {
    await mount();
    await press(toggle('mouse')); // M15
    expect(screen.getByText(SETUP_TEXT.M15)).toBeTruthy();
    await press(toggle('string')); // 付けられる
    expect(screen.queryByTestId('prey-select-error')).toBeNull();
    expect(screen.queryByText(SETUP_TEXT.M15)).toBeNull();
  });

  it('U9 UT-13: S7 を離れたら（画面が前から外れたら）、知らせは消える', async () => {
    await mount();
    await press(toggle('mouse'));
    expect(screen.queryByTestId('prey-select-error')).toBeTruthy();
    await act(async () => setFocus(false));
    expect(screen.queryByTestId('prey-select-error')).toBeNull();
  });

  it('U9 PT-09: 保存を待つ間も、新しい値と合計の行がすぐ出る（保存の結果を待たない）', async () => {
    const r = await mount();
    const hold = r.settings.holdNextSave();
    await fireEvent.press(toggle('string'));
    expect(toggle('string').props.accessibilityState.checked).toBe(true);
    expect(total()).toContain('2 種類');
    expect(r.settings.saved).toHaveLength(0);
    await act(async () => hold.finish());
    await act(async () => flush());
    expect(screen.queryByTestId('prey-select-error')).toBeNull();
  });
});

describe('確かめ用のまとめて選ぶ（WF3。FR4.4。UT-12）', () => {
  it('U9 UT-12: 確かめ用の表示がオフのとき、ボタンは出ない', async () => {
    await mount();
    expect(screen.queryByTestId('prey-select-debug')).toBeNull();
    expect(screen.queryByTestId('prey-select-preset-each6')).toBeNull();
  });

  it('U9 UT-12: オンのとき 3 つのボタンが出て、「各 6 匹」で 7 種類が「✓」・合計 42 匹', async () => {
    const r = await mount(undefined, { debug: true });
    expect(screen.getByText(SETUP_TEXT.debugHeading)).toBeTruthy();
    await press(screen.getByTestId('prey-select-preset-each6'));
    expect(r.settings.saved).toHaveLength(1);
    expect(total()).toBe('選んでいる獲物：7 種類・合計 42 匹');
  });

  it('U9 FT-WF3-1: 「v0.0.0 と同じ」は 4 つが「✓」・1 匹（合計 4 匹）。「各 10 匹」は 50 匹に収まる', async () => {
    await mount(undefined, { debug: true });
    await press(screen.getByTestId('prey-select-preset-v0'));
    expect(total()).toBe('選んでいる獲物：4 種類・合計 4 匹');
    await press(screen.getByTestId('prey-select-preset-each10'));
    expect(total()).toContain('合計 50 匹');
    expect(total()).toContain('7 種類');
  });

  it('U9 FT-WF3-2: まとめて選ぶと、合計の行の下の知らせは消える', async () => {
    await mount(undefined, { debug: true });
    await press(toggle('mouse')); // M15
    expect(screen.queryByTestId('prey-select-error')).toBeTruthy();
    await press(screen.getByTestId('prey-select-preset-each6'));
    expect(screen.queryByTestId('prey-select-error')).toBeNull();
  });
});

describe('S7 のフォーカス：S8 から戻ったときだけ、その行の「設定」へ戻す（4.4）', () => {
  it('U9 FT-4.4-S7: 「設定」を押して S8 を開き、戻ると、フォーカスをもう 1 回移す。アプリを後ろに回して戻しただけ（S8 を開いていない）では、移さない', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus').mockImplementation(() => undefined);
    await mount();
    const atStart = focus.mock.calls.length; // 「< ホーム」へ初めのフォーカス
    await act(async () => setFocus(false));
    await act(async () => setFocus(true)); // 開いていないのに、前に出直した（アプリを後ろに回して戻したのと同じ「また出た」）
    expect(focus.mock.calls.length).toBe(atStart);
    await press(screen.getByTestId('prey-row-mouse-settings'));
    await act(async () => setFocus(false)); // S8 が前に出る
    await act(async () => setFocus(true)); // S8 から戻る
    expect(focus.mock.calls.length).toBe(atStart + 1);
    await act(async () => setFocus(false));
    await act(async () => setFocus(true)); // 1 回戻したあとの、ただの前に出直しは、移さない
    expect(focus.mock.calls.length).toBe(atStart + 1);
  });
});

describe('S7 の戻る・設定・見本の入力（4.4・WF8）', () => {
  it('U9 FT-4.4-S7: 「< ホーム」で戻る。「設定」で、その獲物の S8（/prey/<種類>）へ', async () => {
    await mount();
    await press(screen.getByTestId('prey-select-back'));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    await press(screen.getByTestId('prey-row-mouse-settings'));
    expect(mockRouter.push).toHaveBeenCalledWith('/prey/mouse');
  });

  it('U9 FT-WF8-S7: 行が画面の中に入るまで、見本は動かない（見えない行は休む）。入ったら動き出す', async () => {
    await mount();
    expect(rig.setActiveCalls.includes(true)).toBe(false);
    await fireEvent(screen.getByTestId('prey-select-scroll'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 640 } } });
    await fireEvent(screen.getByTestId('prey-row-mouse'), 'layout', { nativeEvent: { layout: { x: 0, y: 100, width: 360, height: 56 } } });
    await act(async () => flush());
    expect(rig.setActiveCalls.includes(true)).toBe(true);
    expect(rig.createWorldArgs).toHaveLength(7); // 7 つの見本は、それぞれ 1 匹だけの世界
  });

  it('U9 FT-WF8-S7: 見本は読み上げから外れ、行の読み上げに見本は入らない', async () => {
    await mount();
    const preview = screen.getByTestId('prey-row-mouse-preview', { includeHiddenElements: true });
    expect(preview.props.accessibilityElementsHidden).toBe(true);
    expect(toggle('mouse').props.accessibilityLabel).not.toContain('見本');
  });
});
