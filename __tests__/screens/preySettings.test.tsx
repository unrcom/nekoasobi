/**
 * S8 獲物個別設定（`src/screens/PreySettingsScreen.tsx`）：機能の仕様 8 章の WF4〜WF7・4.2〜4.4 と、UT-03（画面の分）・UT-04・UT-05・UT-07（本物の AppState）・UT-08・UT-09・UT-10・UT-11・PT-08。
 * 本物の provider・controller（偽物の U6・U3・通信）。U3 の決まりの関数・U7 の ValueSlider・Stepper は本物。見本は偽の PreyEngine（描かない）。
 */
import { act, fireEvent, screen, within } from '@testing-library/react-native';
import { createAudioPlayer } from 'expo-audio';
import { readFileSync } from 'fs';
import { join } from 'path';
import React from 'react';
import { StyleSheet } from 'react-native';

import { PREY_KINDS, PREY_KIND_IDS } from '../../src/prey/kinds';
import { SOUND_CATALOG } from '../../src/prey/sounds';
import { fieldKey, PREY_ITEMS, type PreyItem } from '../../src/preySetup/boundary';
import { SETUP_TEXT } from '../../src/preySetup/setupTexts';
import { PreySettingsScreen } from '../../src/screens/PreySettingsScreen';
import { apply, NO_SOUND, resetKind, SOUND_IDS } from '../../src/settings';
import type { DeviceSettings } from '../../src/settings/types';
import { SCREEN_TEXT } from '../../src/shell/screenTexts';
import { usePlay, useScreen } from '../../src/state/AppStateProvider';
import { MIN_TOUCH } from '../../src/ui/theme';
import { PREVIEW_GAP_MS } from '../../src/ui/useSoundPreview';
import { mockRouter, resetRouter } from '../helpers/routerMock';
import { resetFocus } from '../helpers/u9/fakeFocus';
import { resetRig, rig } from '../helpers/u9/previewRig';
import { setParams } from '../helpers/u9/routerU9';
import { createRig, flush, mountScreen, noneSelected, prepareEnv, touch, X } from '../helpers/u9/screens';
import type { TestRig } from '../helpers/u7/services';

jest.mock('expo-router', () => require('../helpers/u9/routerU9'));
jest.mock('react-native-reanimated', () => require('../helpers/u9/previewRig').reanimatedMock());
jest.mock('react-native-worklets', () => require('../helpers/u9/previewRig').workletsMock());
jest.mock('../../src/prey/engine/world', () => require('../helpers/u9/previewRig').worldModuleMock());
jest.mock('../../src/prey/engine/drawWorld', () => require('../helpers/u9/previewRig').drawWorldModuleMock());
jest.mock('../../src/prey/engine/drawStill', () => require('../helpers/u9/previewRig').drawStillModuleMock());
jest.mock('../../src/preySetup/useScreenFocus', () => require('../helpers/u9/fakeFocus'));

let warns: string[] = [];
/** 本物の provider の中身を、テストが読む・呼ぶための印（rig.controller は provider が使うものと別なので使わない） */
const probe: { play?: ReturnType<typeof usePlay>; screen?: ReturnType<typeof useScreen> } = {};
function Probe() {
  probe.play = usePlay();
  probe.screen = useScreen();
  return null;
}
beforeEach(() => {
  prepareEnv();
  resetRouter();
  resetRig();
  resetFocus(true);
  setParams({ kind: 'mouse' });
  warns = [];
  jest.spyOn(console, 'warn').mockImplementation((m: unknown) => void warns.push(String(m)));
  jest.spyOn(console, 'error').mockImplementation((m: unknown) => void warns.push(String(m)));
});
afterEach(() => jest.restoreAllMocks());

const MOUSE = { selected: true, count: 3, intervalSec: 12, spreadSec: 5, sizeScale: 1, speedScale: 1 };
const mouseOnly = (over: Partial<typeof MOUSE> = {}) => noneSelected({ mouse: { ...MOUSE, ...over } });
const t = (id: string) => screen.getByTestId(id);
const text = (id: string) => t(id).props.children as string;
const value = (id: string) => t(id).props.accessibilityValue;
const savedMouse = (r: TestRig, i = -1) => {
  const s = r.settings.saved.at(i) as DeviceSettings;
  return s.preySetups.find((p) => p.kindId === 'mouse')!;
};
const press = async (el: Parameters<typeof fireEvent.press>[0]) => {
  await fireEvent.press(el);
  await act(async () => flush());
};
const step = async (id: string, action: 'increment' | 'decrement') => {
  await fireEvent(t(id), 'accessibilityAction', { nativeEvent: { actionName: action } });
  await act(async () => flush());
};
/** スライダーを指で動かす（幅 150 pt）。end：離す・取り消される */
async function drag(id: string, fromX: number, toX: number, end: 'release' | 'terminate' = 'release') {
  await fireEvent(t(id), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 150, height: 44 } } });
  await act(async () => {
    t(id).props.onResponderGrant(touch(fromX));
    t(id).props.onResponderMove(touch(toX, 2));
  });
  await act(async () => t(id).props[end === 'release' ? 'onResponderRelease' : 'onResponderTerminate'](touch(toX, 3)));
  await act(async () => flush());
}

async function mount(settings: DeviceSettings = mouseOnly(), options: { notice?: boolean; ready?: boolean; kind?: unknown } = {}) {
  const r = createRig();
  r.settings.setRead({ status: options.notice ? 'repaired' : 'ok', settings, notice: options.notice === true });
  if ('kind' in options) setParams({ kind: options.kind });
  const view = await mountScreen(
    <>
      <PreySettingsScreen focusHandleOf={() => 3} />
      <Probe />
    </>,
    r,
    { ready: options.ready },
  );
  return { r, view };
}

describe('S8 の表示（WF4。FR5.7・FR5.8）', () => {
  it('U9 FT-WF4-1: 見出しは獲物の名前。M18 がある。間・ばらつき・大きさ・速さ・初めの値に戻す・見本がある。色と形・動きを変える部品はない（数の行は、V4U3-BR2.2 の試験）', async () => {
    await mount();
    expect(text('prey-settings-heading')).toBe(PREY_KINDS.find((k) => k.id === 'mouse')!.name);
    expect(text('prey-settings-m18')).toBe(SETUP_TEXT.M18);
    for (const id of ['prey-settings-interval', 'prey-settings-spread', 'prey-settings-size', 'prey-settings-speed', 'prey-settings-reset']) expect(t(id)).toBeTruthy();
    expect(screen.queryByText(/色を変える|形を変える|動きを変える/)).toBeNull();
    expect(JSON.stringify(screen.toJSON()).match(/"accessibilityRole":"adjustable"/g)).toHaveLength(4); // 4 つのスライダーだけ
  });

  it('V4U3-BR2.2: 「同時に出る数」の行がない（行・「−」「＋」・値・保存の失敗の表示）。数が 1・20・合計 50 のどれでも出ない', async () => {
    const full = noneSelected({ mouse: { ...MOUSE, count: 20 }, string: { selected: true, count: 20 }, tail: { selected: true, count: 10 } });
    for (const s of [mouseOnly({ count: 1 }), mouseOnly({ count: 20 }), full]) {
      const { view } = await mount(s);
      expect(screen.queryByTestId('prey-settings-count')).toBeNull();
      expect(screen.queryByTestId('prey-settings-count-dec')).toBeNull();
      expect(screen.queryByTestId('prey-settings-count-inc')).toBeNull();
      expect(screen.queryByTestId('prey-settings-count-value')).toBeNull();
      expect(screen.queryByTestId('prey-settings-error-count')).toBeNull();
      expect(screen.queryByText('同時に出る数')).toBeNull();
      expect(screen.queryByText(/[0-9]+ 匹/)).toBeNull();
      await view.unmount();
    }
  });

  it('V4U3-BR2.2: 「✓」なしの獲物でも、M17 の帯は出ない（「✓」がなくなったため）。M32 は読めなかったときだけ出る', async () => {
    const unselected = noneSelected({ mouse: { ...MOUSE, selected: false }, string: { selected: true, count: 1 } });
    const a = await mount(unselected, { notice: true });
    expect(screen.queryByTestId('prey-settings-m17')).toBeNull();
    expect(screen.queryByText(/この獲物は今回出しません/)).toBeNull();
    expect(screen.getByText(SCREEN_TEXT.M32)).toBeTruthy();
    await a.view.unmount();
    await mount(unselected);
    expect(screen.queryByTestId('prey-settings-m17')).toBeNull();
    expect(screen.queryByTestId('prey-settings-notice')).toBeNull();
  });

  it('V4U3-BR2.2: 戻る名前は「獲物の順番」（「< 獲物の順番」）。「獲物を選ぶ」ではない', async () => {
    await mount();
    expect(t('prey-settings-back').props.accessibilityLabel).toBe(SETUP_TEXT.s8BackToOrder);
    expect(screen.getByText('< 獲物の順番')).toBeTruthy();
    expect(screen.queryByText('< 獲物を選ぶ')).toBeNull();
  });

  it('U9 FT-WF4-4: 「再び出てくるまで：間 ± ばらつき」。間もばらつきも 0 なら「すぐ」', async () => {
    const a = await mount();
    expect(text('prey-settings-reappear')).toBe('再び出てくるまで：12 秒 ± 5 秒');
    await a.view.unmount();
    await mount(mouseOnly({ intervalSec: 0, spreadSec: 0 }));
    expect(text('prey-settings-reappear')).toBe('再び出てくるまで：すぐ');
  });

  it('U9 FT-WF4-5: 設定を読み込み中は、値が「…」で動かせない', async () => {
    await mount(mouseOnly(), { ready: false });
    expect(value('prey-settings-interval').text).toBe('…');
    expect(t('prey-settings-interval').props.accessibilityState.disabled).toBe(true);
  });

  it('U9 FT-WF4-6: 見本は S8 の「full」（遊びと同じ動き）で、押して止められる', async () => {
    await mount();
    const args = rig.createWorldArgs[0] as { preview: { motionVariant: string } };
    expect(args.preview.motionVariant).toBe('full');
    expect(t('prey-settings-preview').props.accessibilityRole).toBe('button');
    expect(t('prey-settings-preview').props.accessibilityLabel).toBe(SETUP_TEXT.previewStop);
  });
});

describe('U9 FT-WF8-S8: 見本が画面の中に見えているときだけ動く（PD4。S7 の行と同じ決め）', () => {
  const layoutAll = async (previewTop: number) => {
    await fireEvent(t('prey-settings-scroll'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 360, height: 640 } } });
    await fireEvent(t('prey-settings-preview-box'), 'layout', { nativeEvent: { layout: { x: 0, y: previewTop, width: 328, height: 160 } } });
    await act(async () => flush());
  };

  it('U9 FT-WF8-S8: 位置が分かるまでは動かさない。画面の中に入ったら動く。スクロールで外れたら休み、戻ったら続きから動く', async () => {
    await mount();
    expect(rig.setActiveCalls.includes(true)).toBe(false);
    await layoutAll(100);
    expect(rig.setActiveCalls[rig.setActiveCalls.length - 1]).toBe(true);
    await fireEvent.scroll(t('prey-settings-scroll'), { nativeEvent: { contentOffset: { x: 0, y: 400 } } });
    await act(async () => flush());
    expect(rig.setActiveCalls[rig.setActiveCalls.length - 1]).toBe(false);
    expect(t('prey-settings-preview').props.accessibilityLabel).toBe(SETUP_TEXT.previewStop); // 休んでいる見本も、押せる見本のまま
    await fireEvent.scroll(t('prey-settings-scroll'), { nativeEvent: { contentOffset: { x: 0, y: 0 } } });
    await act(async () => flush());
    expect(rig.setActiveCalls[rig.setActiveCalls.length - 1]).toBe(true);
  });
});

describe('U9 UT-03: 種類の確かめ（S8 の画面）', () => {
  it('U9 UT-03: 知らない種類は、何も出さず、S7 に置きかえる（push でない）。createWorld 0 回・保存 0 回・記録 1 回', async () => {
    const { r } = await mount(mouseOnly(), { kind: 'dragon' });
    expect(screen.queryByTestId('prey-settings')).toBeNull();
    expect(screen.queryByTestId('prey-settings-heading')).toBeNull();
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).toHaveBeenCalledWith('/prey');
    expect(mockRouter.push).not.toHaveBeenCalled();
    expect(rig.createWorldArgs).toHaveLength(0);
    expect(r.settings.saved).toHaveLength(0);
    expect(warns.filter((w) => w.includes('unknown_kind'))).toHaveLength(1);
  });

  it('U9 UT-03: 並び・空・undefined・大文字・__proto__ も同じ。並びのときは文字の中身を書かず array(2)', async () => {
    for (const kind of [['mouse', 'bird'], '', undefined, 'Mouse', '__proto__']) {
      mockRouter.replace.mockClear();
      warns.length = 0;
      const { view } = await mount(mouseOnly(), { kind });
      expect(screen.queryByTestId('prey-settings')).toBeNull();
      expect(mockRouter.replace).toHaveBeenCalledWith('/prey');
      if (Array.isArray(kind)) expect(warns.join('\n')).toContain('array(2)');
      await view.unmount();
    }
  });

  it('U9 UT-03: 7 種類のどれでも S8 が出て、記録はない', async () => {
    for (const kind of PREY_KIND_IDS) {
      warns.length = 0;
      const { view } = await mount(noneSelected({ [kind]: { selected: true, count: 2 } }), { kind });
      expect(screen.getByTestId('prey-settings')).toBeTruthy();
      expect(warns.filter((w) => w.includes('unknown_kind'))).toHaveLength(0);
      await view.unmount();
    }
  });
});

describe('スライダー（WF6。FR5.2・FR5.3・FR5.5・FR5.6。PT-08・UT-09）', () => {
  it('U9 PT-08: (a)(b) 指で動かしている間は、見本の倍率だけが変わり、保存は 0 回。離したら、最後に見せた値で 1 回', async () => {
    const { r } = await mount();
    await fireEvent(t('prey-settings-size'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 150, height: 44 } } });
    await act(async () => {
      t('prey-settings-size').props.onResponderGrant(touch(X(5)));
      t('prey-settings-size').props.onResponderMove(touch(X(8), 2));
    });
    expect(r.settings.saved).toHaveLength(0);
    expect(rig.scaleArgs.some(([, size]) => size === 1.3)).toBe(true);
    expect(value('prey-settings-size').text).toBe('1.3 倍');
    await act(async () => t('prey-settings-size').props.onResponderRelease(touch(X(8), 3)));
    await act(async () => flush());
    expect(r.settings.saved).toHaveLength(1);
    expect(savedMouse(r).sizeScale).toBe(1.3);
  });

  it('U9 PT-08: (c) 取り消されても、最後に見せた値で 1 回（U7 の約束）。(f)(g) 動かして元の値に戻した・触っただけは 0 回', async () => {
    const { r } = await mount();
    await drag('prey-settings-size', X(5), X(10), 'terminate');
    expect(r.settings.saved).toHaveLength(1);
    expect(savedMouse(r).sizeScale).toBe(1.5);
    const b = await mount();
    await drag('prey-settings-speed', X(5), X(5));
    expect(b.r.settings.saved).toHaveLength(0);
  });

  it('U9 PT-08: (e) 動かしている途中で S8 を離れても、保存を 1 回頼む（最後に見せた値。M22 は出ない）', async () => {
    const { r, view } = await mount();
    await fireEvent(t('prey-settings-size'), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 150, height: 44 } } });
    await act(async () => {
      t('prey-settings-size').props.onResponderGrant(touch(X(5)));
      t('prey-settings-size').props.onResponderMove(touch(X(9), 2));
    });
    await view.unmount();
    await act(async () => flush());
    expect(r.settings.saved).toHaveLength(1);
    expect(savedMouse(r).sizeScale).toBe(1.4);
  });

  it('U9 PT-08: (i) 読み上げの 1 段（increment）は、onSliding なしで 1 回保存。0.1 ずつ変わり、新しい値を読む', async () => {
    const { r } = await mount();
    await step('prey-settings-speed', 'increment');
    expect(r.settings.saved).toHaveLength(1);
    expect(savedMouse(r).speedScale).toBe(1.1);
    expect(value('prey-settings-speed').text).toBe('1.1 倍');
  });

  it('U9 FT-WF6-1: 間を 12 秒から 3 秒にすると、ばらつき（5 秒）も 3 秒に下がる。間を 12 秒に戻しても、3 秒のまま（知らせも出ない）', async () => {
    const { r } = await mount();
    // 幅 150 pt・0〜30 秒なので 1 秒 = 5 pt（0.3.1 で間の最大が 60 から 30 になり、2.5 pt から変わった）
    await drag('prey-settings-interval', 12 * 5, 3 * 5); // 12 秒 → 3 秒
    expect(savedMouse(r).intervalSec).toBe(3);
    expect(savedMouse(r).spreadSec).toBe(3);
    expect(value('prey-settings-spread').max).toBe(3);
    await drag('prey-settings-interval', 3 * 5, 12 * 5);
    expect(savedMouse(r).intervalSec).toBe(12);
    expect(savedMouse(r).spreadSec).toBe(3);
    expect(screen.queryByText(SCREEN_TEXT.M22)).toBeNull();
  });

  it('U9 FT-WF6-2: 間が「すぐ」（0 秒）のとき、ばらつきのスライダーは押せず、M33。読み上げに理由が入る', async () => {
    await mount(mouseOnly({ intervalSec: 0, spreadSec: 0 }));
    expect(t('prey-settings-spread').props.accessibilityState.disabled).toBe(true);
    expect(text('prey-settings-m33')).toBe(SETUP_TEXT.M33);
    expect(t('prey-settings-spread').props.accessibilityLabel).toBe(SETUP_TEXT.spreadBlocked);
    expect(value('prey-settings-spread').now).toBe(0);
  });

  it('U9 FT-WF6-3: 間を 0.5 秒にすると、ばらつきは 0 秒のまま・押せる（右の端は 0.5 秒）', async () => {
    const { r } = await mount(mouseOnly({ intervalSec: 12, spreadSec: 0 }));
    await step('prey-settings-interval', 'decrement');
    expect(savedMouse(r).intervalSec).toBe(11.5);
    expect(screen.queryByTestId('prey-settings-m33')).toBeNull();
  });

  it('U9 FT-WF6-4: 大きさ・速さは 0.5〜2 倍で止まる（端の外には出ない）', async () => {
    const { r } = await mount(mouseOnly({ sizeScale: 2 }));
    await step('prey-settings-size', 'increment');
    expect(r.settings.saved.length === 0 || savedMouse(r).sizeScale === 2).toBe(true);
    expect(value('prey-settings-size').max).toBe(2);
    expect(value('prey-settings-size').min).toBe(0.5);
  });

  it('U9 UT-09: 増減の操作を 3 段なら 3 回（スライダーの「増やす」）。保存は 1 段ごと', async () => {
    const { r } = await mount(mouseOnly({ sizeScale: 1 }));
    await step('prey-settings-size', 'increment');
    await step('prey-settings-size', 'increment');
    await step('prey-settings-size', 'increment');
    expect(r.settings.saved).toHaveLength(3);
    expect(savedMouse(r).sizeScale).toBe(1.3);
  });
});

describe('初めの値に戻す（WF7）', () => {
  it('U9 FT-WF7-1: 5 つの値が初めの値になり、「✓」は変わらない。M19 を読む。見本も初めの倍率に戻る', async () => {
    const s = mouseOnly({ count: 9, intervalSec: 30, spreadSec: 10, sizeScale: 1.8, speedScale: 0.6 });
    const { r } = await mount(s);
    await press(t('prey-settings-reset'));
    expect(r.settings.saved).toHaveLength(1);
    expect(r.settings.saved[0]).toEqual(resetKind(s, 'mouse', PREY_KINDS));
    expect(savedMouse(r).selected).toBe(true);
    expect(r.spoken).toContain(SETUP_TEXT.M19);
    expect(rig.scaleArgs[rig.scaleArgs.length - 1].slice(1)).toEqual([savedMouse(r).sizeScale, savedMouse(r).speedScale]);
  });

  it('V4U3-BR2.3: 「初めの値に戻す」は、順番の段（種類・匹数・見せる時間・並び）に触れない。戻るのは間・ばらつき・大きさ・速さだけ', async () => {
    const base = mouseOnly({ intervalSec: 30, spreadSec: 10, sizeScale: 1.8, speedScale: 0.6 });
    const order = [
      { kindId: 'mouse', count: 4, displaySeconds: 75 },
      { kindId: 'bird', count: 2, displaySeconds: 10 },
      { kindId: 'mouse', count: 5, displaySeconds: 120 },
    ];
    const s = { ...base, preyOrder: order };
    const { r } = await mount(s);
    await press(t('prey-settings-reset'));
    expect(r.settings.saved).toHaveLength(1);
    expect(r.settings.saved[0].preyOrder).toEqual(order);
    expect(savedMouse(r).sizeScale).toBe(1);
    expect(savedMouse(r).speedScale).toBe(1);
    expect(savedMouse(r).intervalSec).not.toBe(30);
    expect(savedMouse(r).spreadSec).not.toBe(10);
  });

  it('U9 FT-WF7-2: 保存できなかったら、「初めの値に戻す」の下に M22。値は戻る', async () => {
    const { r } = await mount(mouseOnly({ count: 9 }));
    const before = value('prey-settings-interval').text;
    r.settings.failNextSave();
    await press(t('prey-settings-reset'));
    expect(within(t('prey-settings')).getAllByText(SCREEN_TEXT.M22)).toHaveLength(1);
    expect(screen.getByTestId('prey-settings-error-reset')).toBeTruthy();
    expect(value('prey-settings-interval').text).toBe(before);
  });
});

describe('保存の失敗（UT-08・UT-05。SD5・SD4）', () => {
  it('U9 UT-08: 大きさを 2.0 にして保存に失敗 → 大きさの下に M22。スライダーと見本は前の値に戻る', async () => {
    const { r } = await mount();
    r.settings.failNextSave();
    await drag('prey-settings-size', X(5), X(15));
    expect(screen.getByTestId('prey-settings-error-size')).toBeTruthy();
    expect(screen.queryByTestId('prey-settings-error-speed')).toBeNull();
    expect(value('prey-settings-size').now).toBe(1);
    expect(rig.scaleArgs[rig.scaleArgs.length - 1].slice(1)).toEqual([1, 1]);
  });

  it('U9 UT-08: 別の獲物の項目（bird.size）の失敗は、ネズミの S8 に M22 を出さない', async () => {
    const { r } = await mount();
    r.settings.failNextSave();
    await act(async () => probe.play!.updateSettings(mouseOnly(), 'S8', 'bird.size'));
    await act(async () => flush());
    expect(screen.queryByText(SCREEN_TEXT.M22)).toBeNull();
  });

  it('U9 UT-08: 決めた形でない項目（size・mouse.）は M22 を出さず、記録 1 回', async () => {
    const { r } = await mount();
    for (const bad of ['size', 'mouse.']) {
      r.settings.failNextSave();
      await act(async () => probe.play!.updateSettings(mouseOnly(), 'S8', bad));
      await act(async () => flush());
      expect(screen.queryByText(SCREEN_TEXT.M22)).toBeNull();
    }
    expect(warns.filter((w) => w.includes('save_field_malformed')).length).toBeGreaterThanOrEqual(1);
  });

  it('U9 UT-05: 範囲の外 3.5 は、スライダーと見本が 2.0。保存は頼まない。記録は 1 回', async () => {
    const { r } = await mount(mouseOnly({ sizeScale: 3.5 }));
    expect(value('prey-settings-size').now).toBe(2);
    expect(rig.scaleArgs[rig.scaleArgs.length - 1][1]).toBe(2);
    expect(r.settings.saved).toHaveLength(0);
    expect(warns.filter((w) => w.includes('value_repaired'))).toHaveLength(1);
  });

  it('U9 UT-05: 数でない値（NaN）は、初めの値（U3 の resetKind）。正しい値では記録しない', async () => {
    await mount(mouseOnly({ speedScale: Number.NaN }));
    expect(value('prey-settings-speed').now).toBe(1);
    expect(warns.filter((w) => w.includes('value_repaired'))).toHaveLength(1);
  });

  it('U9 UT-05: 正しい値では、記録しない', async () => {
    await mount(mouseOnly({ sizeScale: 1.5 }));
    expect(warns.filter((w) => w.includes('value_repaired'))).toHaveLength(0);
  });
});

describe('戻る（4.4。FR11.4）', () => {
  it('U9 FT-4.4-S8: 「< 獲物の順番」で戻る（S7 へ）', async () => {
    await mount();
    await press(t('prey-settings-back'));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('U9 FT-4.4-S8: 保存の結果を待つ間も、戻れる。結果があとで来て失敗しても、離れていれば M22 は出ない', async () => {
    const { r, view } = await mount();
    const hold = r.settings.holdNextSave();
    await step('prey-settings-size', 'increment');
    await press(t('prey-settings-back'));
    expect(mockRouter.back).toHaveBeenCalled();
    await view.unmount();
    await act(async () => hold.finish({ ok: false, error: 'save_failed' }));
    await act(async () => flush());
    expect(screen.queryByText(SCREEN_TEXT.M22)).toBeNull();
  });
});

describe('U9 UT-07: 本物の AppState（保存だけを失敗させる）で、7 種類 × 6 項目の全部の組', () => {
  const actionOf: Record<PreyItem, () => Promise<void>> = {
    interval: () => step('prey-settings-interval', 'increment'),
    spread: () => step('prey-settings-spread', 'increment'),
    size: () => step('prey-settings-size', 'increment'),
    speed: () => step('prey-settings-speed', 'increment'),
    sound: () => press(t('prey-settings-sound-tail')), // 0.4.0 U10：音の行の 1 つを押す
    reset: () => press(t('prey-settings-reset')),
  };

  it('U9 UT-07: 全部の組で、失敗した項目の下だけに M22 が出る（数は PREY_KIND_IDS と PREY_ITEMS の積。積が 0 でない）', async () => {
    const product = PREY_KIND_IDS.length * PREY_ITEMS.length;
    expect(product).toBeGreaterThan(0);
    let passed = 0;
    for (const kind of PREY_KIND_IDS) {
      for (const item of PREY_ITEMS) {
        const { r, view } = await mount(noneSelected({ [kind]: { selected: true, count: 2 } }), { kind });
        r.settings.failNextSave();
        await actionOf[item]();
        expect(probe.screen!.saveError.S8).toBe(fieldKey(kind, item));
        expect(screen.queryAllByText(SCREEN_TEXT.M22)).toHaveLength(1);
        expect(screen.getByTestId(`prey-settings-error-${item}`)).toBeTruthy();
        passed += 1;
        await view.unmount();
      }
    }
    expect(passed).toBe(product);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// 0.4.0 U10：「音」の行（BR5.1〜BR5.5・BR1.3・BR1.4・BR3.3・BR3.4）と、試し鳴らし（`useSoundPreview`。BR5.2）。
// 偽の再生器の呼びを数える。本物の再生器・実機の聞こえ方・止め方（pause の使い方）・音の仕組みの設定は、自動テストでは見えない（実機で確かめる）。
// ---------------------------------------------------------------------------------------------------------------
type FakePlayer = { play: jest.Mock; pause: jest.Mock; seekTo: jest.Mock; remove: jest.Mock; release: jest.Mock; currentTime: number };
const audio = createAudioPlayer as jest.Mock;
const fakePlayer = () => ({
  play: jest.fn(),
  pause: jest.fn(),
  seekTo: jest.fn(() => Promise.resolve()),
  remove: jest.fn(),
  release: jest.fn(),
  addListener: jest.fn(() => ({ remove: jest.fn() })),
  currentTime: 0,
  volume: 1,
});
/** S8 が作った試し鳴らしの再生器（一覧の並びで、音のファイルごとに 1 つ） */
const previewPlayers = () => audio.mock.results.filter((r) => r.type === 'return').map((r) => r.value as FakePlayer);
/** 一覧の音 `soundId` の、最初のファイルの再生器 */
function previewPlayerOf(soundId: string): FakePlayer {
  let index = 0;
  for (const entry of SOUND_CATALOG) {
    if (entry.id === soundId) return previewPlayers()[index];
    index += entry.sources.length;
  }
  throw new Error(`no such sound ${soundId}`);
}
const totalPlays = () => previewPlayers().reduce((n, p) => n + p.play.mock.calls.length, 0);
const soundSettings = (soundId: string, soundOn = true): DeviceSettings => {
  const s = noneSelected({ mouse: { ...MOUSE, soundId } });
  return { ...s, playPreferences: { ...s.playPreferences, soundOn } };
};

describe('U10 S8 の「音」の行（BR5.1〜BR5.5）', () => {
  beforeEach(() => {
    audio.mockClear();
    audio.mockImplementation(fakePlayer);
  });

  it('BR5.1・BR1.3・BR1.4: 「音」の行に、用意した音の 8 つ（一覧の名前）と「音なし」が、この順で並ぶ。いま選んでいる音（初めの音）だけが選ばれた形', async () => {
    await mount();
    expect(t('prey-settings-sound-group').props.accessibilityLabel).toBe(SETUP_TEXT.soundLabel);
    const ids = [...SOUND_IDS, NO_SOUND];
    expect(ids).toHaveLength(9);
    const names = SOUND_CATALOG.map((e) => e.name);
    expect(names).toEqual(['テケテケ', 'チッ', 'パタタッ', 'シュッ', 'ポワン', 'ボヨーン', 'ぼよーん', 'ふわっ']);
    ids.forEach((id, i) => {
      const label = id === NO_SOUND ? SETUP_TEXT.soundNone : names[i];
      expect(t(`prey-settings-sound-${id}`).props.accessibilityLabel).toBe(`${SETUP_TEXT.soundLabel} ${label}`);
      expect(t(`prey-settings-sound-${id}`).props.accessibilityState).toMatchObject({ checked: id === 'mouse-step', disabled: false });
      expect(t(`prey-settings-sound-${id}`).props.accessibilityRole).toBe('radio');
    });
  });

  it('BR5.1: 種類ごとに、その種類の初めの音が選ばれた形で出る（ボールは新しい「ぼよーん」）', async () => {
    setParams({ kind: 'ball' });
    await mount(noneSelected({ ball: { selected: true } }), { kind: 'ball' });
    expect(t('prey-settings-sound-ball-bounce').props.accessibilityState).toMatchObject({ checked: true });
    expect(t('prey-settings-sound-mouse-step').props.accessibilityState).toMatchObject({ checked: false });
  });

  it('BR5.1・BR3.3: 音を押すと、その種類の音の選びだけが保存を頼まれる（setSound）。間・大きさなど、ほかの値は変わらない。選んだ形に変わる', async () => {
    const { r } = await mount();
    await press(t('prey-settings-sound-tail'));
    expect(r.settings.saved).toHaveLength(1);
    expect(savedMouse(r)).toEqual({ kindId: 'mouse', ...MOUSE, soundId: 'tail' });
    expect(t('prey-settings-sound-tail').props.accessibilityState).toMatchObject({ checked: true });
    expect(t('prey-settings-sound-mouse-step').props.accessibilityState).toMatchObject({ checked: false });
  });

  it('BR5.2: 音を選ぶと、その音を 1 回鳴らす（選んだ音の再生器だけ。ほかは鳴らさない）', async () => {
    await mount();
    expect(previewPlayers()).toHaveLength(SOUND_CATALOG.reduce((n, e) => n + e.sources.length, 0)); // S8 が開いている間の再生器：一覧のファイルごと
    await press(t('prey-settings-sound-teaser'));
    expect(previewPlayerOf('teaser').play).toHaveBeenCalledTimes(1);
    expect(totalPlays()).toBe(1);
  });

  it('BR5.2: 続けて選ぶと、前の音を止めて頭に戻してから、最後に選んだ音を鳴らす（重ねない）', async () => {
    await mount();
    await press(t('prey-settings-sound-tail'));
    await press(t('prey-settings-sound-teaser'));
    expect(previewPlayerOf('tail').pause).toHaveBeenCalledTimes(1);
    expect(previewPlayerOf('tail').seekTo).toHaveBeenCalledWith(0);
    expect(previewPlayerOf('teaser').play).toHaveBeenCalledTimes(1);
    expect(previewPlayerOf('tail').play).toHaveBeenCalledTimes(1);
  });

  it('BR5.2: ファイルが 2 つの音（テケテケ）は、順に鳴らす（テ → ケ）', async () => {
    jest.useFakeTimers();
    try {
      await mount();
      await press(t('prey-settings-sound-teaser'));
      await press(t('prey-settings-sound-mouse-step'));
      const [te, ke] = [previewPlayers()[0], previewPlayers()[1]];
      expect(te.play).toHaveBeenCalledTimes(1);
      expect(ke.play).not.toHaveBeenCalled();
      await act(async () => {
        jest.advanceTimersByTime(PREVIEW_GAP_MS);
      });
      expect(ke.play).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('BR5.2: 全体の音がオフのときは、選びは保存するが、鳴らさない', async () => {
    const { r } = await mount(soundSettings('mouse-step', false));
    await press(t('prey-settings-sound-tail'));
    expect(savedMouse(r).soundId).toBe('tail');
    expect(totalPlays()).toBe(0);
  });

  it('BR5.2・BR1.4: 「音なし」を選ぶと、保存するが、鳴らさない。前に鳴らした音は止まる', async () => {
    const { r } = await mount();
    await press(t('prey-settings-sound-tail'));
    await press(t('prey-settings-sound-none'));
    expect(savedMouse(r).soundId).toBe(NO_SOUND);
    expect(totalPlays()).toBe(1); // 鳴ったのは、最初の「ポワン」だけ
    expect(previewPlayerOf('tail').pause).toHaveBeenCalledTimes(1);
    expect(warns.some((w) => w.includes('no preview sound'))).toBe(false); // 「音なし」は、音がない（作りの誤り）のではなく、選び
  });

  it('BR5.2: 「テケテケ」を選んだ直後に別の音を選ぶと、順に鳴らす予定だった「ケ」は鳴らさない（前の予定を取り消す）', async () => {
    jest.useFakeTimers();
    try {
      await mount();
      await press(t('prey-settings-sound-mouse-step'));
      await press(t('prey-settings-sound-teaser'));
      await act(async () => {
        jest.advanceTimersByTime(PREVIEW_GAP_MS * 3);
      });
      expect(previewPlayers()[1].play).not.toHaveBeenCalled(); // 「ケ」
      expect(previewPlayerOf('teaser').play).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });

  it('BR5.3: 選ぶと、選んだ音の名前を読み上げる（「音なし」も）。選択肢は radio で、名前と選びの状態が読み上げに入る', async () => {
    const { r } = await mount();
    await press(t('prey-settings-sound-tail'));
    expect(r.spoken).toContain('音は、ポワンにしました');
    await press(t('prey-settings-sound-none'));
    expect(r.spoken).toContain('音は、音なしにしました');
    expect(t('prey-settings-sound-none').props.accessibilityState).toMatchObject({ checked: true });
  });

  it('BR5.3: 押せる範囲は 44 pt 以上（行の中の選択肢すべて）', async () => {
    await mount();
    for (const id of [...SOUND_IDS, NO_SOUND]) {
      const style = StyleSheet.flatten(t(`prey-settings-sound-${id}`).props.style);
      expect(style.minHeight).toBeGreaterThanOrEqual(MIN_TOUCH);
      expect(style.minWidth).toBeGreaterThanOrEqual(MIN_TOUCH);
    }
  });

  it('BR5.4・BR5.5: 音の名前は、一覧の 1 か所（SoundEntry.name）から引く。画面のファイルに、音の名前を直書きしない。行の名前・「音なし」は画面の文の表', async () => {
    // コメントは除いて、コードだけを見る（説明の文には、「音なし」などの語が出てよい）
    const source = readFileSync(join(__dirname, '../../src/screens/PreySettingsScreen.tsx'), 'utf8')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');
    for (const entry of SOUND_CATALOG) expect(source).not.toContain(entry.name);
    expect(source).not.toContain('音なし');
    expect(SETUP_TEXT.soundLabel).toBe('音');
    expect(SETUP_TEXT.soundNone).toBe('音なし');
  });

  it('BR3.4: 「初めの値に戻す」で、音も、その種類の初めの音に戻る（ほかの種類の音は変えない）', async () => {
    const s = noneSelected({ mouse: { ...MOUSE, soundId: NO_SOUND }, ball: { soundId: 'teaser' } });
    const { r } = await mount(s);
    await press(t('prey-settings-reset'));
    expect(r.settings.saved).toHaveLength(1);
    expect(savedMouse(r).soundId).toBe('mouse-step');
    expect((r.settings.saved[0] as DeviceSettings).preySetups.find((p) => p.kindId === 'ball')?.soundId).toBe('teaser');
    expect(r.spoken).toContain(SETUP_TEXT.M19);
    expect(totalPlays()).toBe(0); // 戻したときは、鳴らさない
  });

  it('BR5.1: 保存に失敗すると、「音」の行の下に M22 が出る（ほかの行の下には出ない）', async () => {
    const { r } = await mount();
    r.settings.failNextSave();
    await press(t('prey-settings-sound-tail'));
    expect(probe.screen!.saveError.S8).toBe('mouse.sound');
    expect(screen.queryAllByText(SCREEN_TEXT.M22)).toHaveLength(1);
    expect(t('prey-settings-error-sound')).toBeTruthy();
    expect(screen.queryByTestId('prey-settings-error-speed')).toBeNull();
  });

  it('BR5.1: 読み込み中は、音の選択肢を押せない（押しても保存を頼まない・鳴らさない）', async () => {
    const { r } = await mount(mouseOnly(), { ready: false });
    expect(t('prey-settings-sound-tail').props.accessibilityState).toMatchObject({ disabled: true });
    await press(t('prey-settings-sound-tail'));
    expect(r.settings.saved).toHaveLength(0);
    expect(totalPlays()).toBe(0);
  });

  it('BR5.2: 再生器が作れなくても、選びは保存され、画面は止まらない（知らせて、鳴らさない）', async () => {
    audio.mockImplementation(() => {
      throw new Error('no audio device');
    });
    const { r } = await mount();
    await press(t('prey-settings-sound-tail'));
    expect(savedMouse(r).soundId).toBe('tail');
    expect(warns.some((w) => w.includes('could not create player'))).toBe(true);
    expect(totalPlays()).toBe(0);
  });

  it('BR5.2: S8 を閉じると、試し鳴らしの再生器をすべて外す（開いている間だけ作る）', async () => {
    const { view } = await mount();
    const created = previewPlayers();
    expect(created.length).toBeGreaterThan(0);
    created.forEach((p) => expect(p.remove).not.toHaveBeenCalled());
    await view.unmount();
    created.forEach((p) => expect(p.remove).toHaveBeenCalled());
  });

  it('S8 を閉じると、試し鳴らしの再生器を `release()` で放す（`remove()` だけでは残る。AudioTrack の上限 40 本）。Android も iOS も同じ', async () => {
    const { Platform } = jest.requireActual('react-native');
    const before = Platform.OS;
    try {
      for (const os of ['android', 'ios'] as const) {
        Platform.OS = os;
        audio.mockClear();
        const { view } = await mount();
        const created = previewPlayers();
        expect(created.length).toBeGreaterThan(0);
        created.forEach((p) => expect(p.release).not.toHaveBeenCalled());
        await view.unmount();
        created.forEach((p) => expect(p.remove).toHaveBeenCalled());
        created.forEach((p) => expect(p.release).toHaveBeenCalledTimes(1));
      }
    } finally {
      Platform.OS = before;
    }
  });
});
