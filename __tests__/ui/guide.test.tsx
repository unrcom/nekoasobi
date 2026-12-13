/**
 * S2a 遊ぶ前の案内（`app/guide.tsx`）。FR8.1 の置き方の文（0.3.1 から）と、U4（カメラの案内）：
 * 案内あり（枠・10 秒）・なし（枠なし・5 秒）・4 つの押し方・戻る・2 度進まない・枠が描き直されない・端末の設定の文・iOS と Android の文・空の順番・読み込み中。
 * 名前の頭の `V4U4-BR<番号>:` は、どの決まりの試験かを示す。実機の許可の画面・読み上げは、ここでは確かめられない（Build and Test の実機）。
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';
import { Dimensions, StyleSheet } from 'react-native';
import React from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import GuideScreen from '../../app/guide';
import { defaults } from '../../src/settings';
import type { DeviceSettings } from '../../src/settings';
import { AppStateProvider, usePlay } from '../../src/state/AppStateProvider';
import { makeHarness, renderWithApp, type Harness } from '../helpers/appHarness';
import { mockRouter, resetRouter } from '../helpers/routerMock';
import { TEST_CATALOG } from '../helpers/settingsHarness';
import { flush } from '../helpers/u7/services';
import { fontSize, MIN_TOUCH, spacing } from '../../src/ui/theme';

jest.mock('expo-router', () => require('../helpers/routerMock'));

/** 案内の枠の 2 つのボタンが、描き直された数（枠そのものが描き直されたかを見る）。ほかのボタンは数えない */
const mockButtonRenders: Record<string, number> = {};
jest.mock('../../src/ui/controls', () => {
  const actual = jest.requireActual('../../src/ui/controls');
  const ReactActual = require('react');
  return {
    ...actual,
    Button: (props: { testID: string }) => {
      mockButtonRenders[props.testID] = (mockButtonRenders[props.testID] ?? 0) + 1;
      return ReactActual.createElement(actual.Button, props);
    },
  };
});

beforeEach(() => {
  resetRouter();
  for (const key of Object.keys(mockButtonRenders)) delete mockButtonRenders[key];
  jest.useFakeTimers();
});

afterEach(() => {
  jest.useRealTimers();
});

type Mark = 'unmarked' | 'legacy' | 'new';

function settingsOf(o: { cameraOn?: boolean; mark?: Mark; count?: number; empty?: boolean } = {}): DeviceSettings {
  const base = defaults(TEST_CATALOG);
  return {
    ...base,
    preyOrder: o.empty ? [] : base.preyOrder,
    playPreferences: { ...base.playPreferences, cameraOn: o.cameraOn ?? false },
    cameraInvitation: { playCount: o.count ?? 0, legacyCameraUserMark: o.mark ?? 'new' },
  };
}

/** 設定を読み込ませた偽物の部品を作る（印は初めから「そうでない」にして、起動の印の保存を起こさない） */
function harnessWith(o: Parameters<typeof settingsOf>[0] = {}, options: Parameters<typeof makeHarness>[0] = {}): Harness {
  const h = makeHarness(options);
  h.settings.setRead({ status: 'ok', settings: settingsOf(o) });
  return h;
}

/**
 * 画面の下の AppStateProvider の中身（`usePlay()`）を覚える部品。画面は、`renderWithApp` が作る controller を使うので、
 * 設定・遊び中かは、ここから読む（`h.controller` は、別に作った controller で、画面は使わない）
 */
const latest: { play: ReturnType<typeof usePlay> | null } = { play: null };
function Probe() {
  latest.play = usePlay();
  return null;
}
const renderGuide = (h: Harness) =>
  renderWithApp(
    <>
      <Probe />
      <GuideScreen />
    </>,
    h,
  );

const saves = (h: Harness) => h.settings.counts.save;
const settingsNow = (_h?: Harness) => (latest.play as NonNullable<typeof latest.play>).settings;
const secondsText = () => screen.getByTestId('guide-countdown').props.children.join('');

describe('S2a 遊ぶ前の案内', () => {
  it('tells the owner the device can be placed on the floor or propped up (FR8.1)', async () => {
    await renderGuide(makeHarness());
    expect(screen.getByTestId('guide-placement')).toHaveTextContent(/床に置いても、立てかけても/);
  });
});

describe('V4U4-BR5.1: 案内の有無・カウントダウンの秒数', () => {
  it('V4U4-BR1.2: 案内なし（OFF・回数 0）：枠が出ない。5 秒。置き方の文にカメラの文が出ない', async () => {
    await renderGuide(harnessWith({ count: 0 }));
    expect(screen.queryByTestId('invitation-card')).toBeNull();
    expect(secondsText()).toBe('5 秒後に始まります');
    expect(screen.getByTestId('guide-placement')).toHaveTextContent('端末は、床に置いても、立てかけても、どちらでも遊べます。');
    expect(screen.getByTestId('guide-placement').props.children).not.toMatch(/カメラ/);
  });

  it('V4U4-BR1.1: 案内あり（OFF・回数 10）：枠が出る。10 秒。置き方の文にカメラの文は出ない（この遊びではカメラを使わない）', async () => {
    await renderGuide(harnessWith({ count: 10 }));
    expect(screen.getByTestId('invitation-card')).toBeOnTheScreen();
    expect(secondsText()).toBe('10 秒後に始まります');
    expect(screen.getByTestId('guide-placement').props.children).not.toMatch(/カメラ/);
  });

  it('V4U4-BR1.1: 境目：回数 9 の画面は案内なし、回数 10 の画面は案内あり。印「そう」は回数 0 でも案内あり', async () => {
    const nine = await renderGuide(harnessWith({ count: 9 }));
    expect(screen.queryByTestId('invitation-card')).toBeNull();
    await nine.unmount();
    resetRouter();
    const legacy = await renderGuide(harnessWith({ mark: 'legacy', count: 0 }));
    expect(screen.getByTestId('invitation-card')).toBeOnTheScreen();
    await legacy.unmount();
  });

  it('V4U4-BR1.4: 設定のカメラが ON なら、回数・印にかかわらず枠は出ない（5 秒）。置き方の文にカメラの文が出る', async () => {
    await renderGuide(harnessWith({ cameraOn: true, count: 50, mark: 'legacy' }));
    expect(screen.queryByTestId('invitation-card')).toBeNull();
    expect(secondsText()).toBe('5 秒後に始まります');
    expect(screen.getByTestId('guide-placement')).toHaveTextContent(/どちらでも遊べます。カメラでネコを見分けます。$/);
  });

  it('V4U4-BR5.1: 案内の有無・秒数は、開いた時に決めて、画面の間は変えない（設定が変わっても、描き直しても）', async () => {
    const h = harnessWith({ count: 10 });
    await renderGuide(h);
    expect(screen.getByTestId('invitation-card')).toBeOnTheScreen();
    // 開いたあとに、設定のカメラが ON になっても、この画面の間は、枠も秒数も変わらない
    await act(async () => (latest.play as NonNullable<typeof latest.play>).setCameraOn(true));
    await flush();
    expect(settingsNow(h).playPreferences.cameraOn).toBe(true);
    expect(screen.getByTestId('invitation-card')).toBeOnTheScreen();
    expect(screen.getByTestId('guide-placement').props.children).not.toMatch(/カメラ/);
    await act(async () => jest.advanceTimersByTime(1000));
    expect(secondsText()).toBe('9 秒後に始まります');
  });
});

describe('V4U4-BR5.2: 押したときの動き（4 つの押し方）', () => {
  it('V4U4-BR5.2: 「カメラを使う」：設定のカメラを ON にして保存を 1 回頼み、待たずに /play へ。回数・印は変わらない', async () => {
    const h = harnessWith({ count: 12 });
    await renderGuide(h);
    await fireEvent.press(screen.getByTestId('invitation-card-use'));
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).toHaveBeenCalledWith('/play');
    expect(settingsNow(h).playPreferences.cameraOn).toBe(true); // 保存を待たずに変わる
    await flush();
    expect(saves(h)).toBe(1);
    expect(h.settings.saved[0].playPreferences.cameraOn).toBe(true);
    expect(h.settings.saved[0].cameraInvitation).toEqual({ playCount: 12, legacyCameraUserMark: 'new' });
  });

  it('V4U4-BR5.3: 「今回は使わない」：何も書かず、待たずに /play へ（設定のカメラは OFF のまま）', async () => {
    const h = harnessWith({ count: 12 });
    await renderGuide(h);
    await fireEvent.press(screen.getByTestId('invitation-card-skip'));
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).toHaveBeenCalledWith('/play');
    await flush();
    expect(saves(h)).toBe(0);
    expect(settingsNow(h).playPreferences.cameraOn).toBe(false);
  });

  it('V4U4-BR5.4: 「すぐ始める」：何も書かず、待たずに /play へ。案内がある回でも、ない回でも', async () => {
    for (const count of [0, 10]) {
      resetRouter();
      const h = harnessWith({ count });
      const view = await renderGuide(h);
      await fireEvent.press(screen.getByTestId('guide-start-button'));
      expect(mockRouter.replace).toHaveBeenCalledTimes(1);
      expect(mockRouter.replace).toHaveBeenCalledWith('/play');
      await flush();
      expect(saves(h)).toBe(0);
      await view.unmount();
    }
  });

  it('V4U4-BR5.4: カウントダウンが 0：案内なしは 5 秒、案内ありは 10 秒で、設定を変えずに /play へ（9 秒ではまだ進まない）', async () => {
    const plain = harnessWith({ count: 0 });
    const view = await renderGuide(plain);
    await act(async () => jest.advanceTimersByTime(4000));
    expect(mockRouter.replace).not.toHaveBeenCalled();
    await act(async () => jest.advanceTimersByTime(1000));
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
    expect(saves(plain)).toBe(0);
    await view.unmount();

    resetRouter();
    const invited = harnessWith({ count: 10 });
    await renderGuide(invited);
    await act(async () => jest.advanceTimersByTime(9000));
    expect(mockRouter.replace).not.toHaveBeenCalled();
    await act(async () => jest.advanceTimersByTime(1000));
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).toHaveBeenCalledWith('/play');
    expect(saves(invited)).toBe(0);
    expect(settingsNow(invited).playPreferences.cameraOn).toBe(false);
  });

  it('V4U4-BR3.2: 「< 戻る」：前の画面へ戻り、遊びへ進まず、何も書かない（回数は変わらない）', async () => {
    const h = harnessWith({ count: 12 });
    await renderGuide(h);
    await fireEvent.press(screen.getByTestId('guide-back-button'));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(mockRouter.replace).not.toHaveBeenCalled();
    await flush();
    expect(saves(h)).toBe(0);
    expect(settingsNow(h).cameraInvitation.playCount).toBe(12);
  });

  it('V4U4-BR5.4: 2 度押しでも、進むのは 1 回（「カメラを使う」を 2 回押しても、保存は 1 回）', async () => {
    const h = harnessWith({ count: 12 });
    await renderGuide(h);
    await fireEvent.press(screen.getByTestId('invitation-card-use'));
    await fireEvent.press(screen.getByTestId('invitation-card-use'));
    await fireEvent.press(screen.getByTestId('guide-start-button'));
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
    await flush();
    expect(saves(h)).toBe(1);
  });

  it('V4U4-BR5.4: 押しとカウントダウン 0 の重なりでも、進むのは 1 回（押したあとに時間が来ても、2 回進まない・設定を書き足さない）', async () => {
    const h = harnessWith({ count: 12 });
    await renderGuide(h);
    await fireEvent.press(screen.getByTestId('invitation-card-skip'));
    await act(async () => jest.advanceTimersByTime(20_000));
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
    expect(saves(h)).toBe(0);
  });

  it('V4U4-BR5.4: カウントダウン 0 のあとに押しても、2 回進まず、「カメラを使う」の設定も書かれない', async () => {
    const h = harnessWith({ count: 12 });
    await renderGuide(h);
    await act(async () => jest.advanceTimersByTime(10_000));
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
    await fireEvent.press(screen.getByTestId('invitation-card-use'));
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
    await flush();
    expect(saves(h)).toBe(0);
  });
});

describe('V4U4-BR5.1: 描き直し（NFR1.4）', () => {
  it('V4U4-BR5.1: カウントダウンが進んでも、案内の枠（2 つのボタン）は描き直されない（枠の props が同じ間）', async () => {
    await renderGuide(harnessWith({ count: 12 }));
    const before = { use: mockButtonRenders['invitation-card-use'], skip: mockButtonRenders['invitation-card-skip'] };
    expect(before.use).toBeGreaterThanOrEqual(1);
    await act(async () => jest.advanceTimersByTime(3000));
    expect(secondsText()).toBe('7 秒後に始まります');
    expect(mockButtonRenders['invitation-card-use']).toBe(before.use);
    expect(mockButtonRenders['invitation-card-skip']).toBe(before.skip);
  });
});

describe('V4U4-BR6.2: 端末の設定の文（許可の状態を聞かずに読む）', () => {
  it('V4U4-BR6.2: 断った・制限のとき、案内の枠に端末の設定の文が足される（許可の状態は 1 回だけ読む）', async () => {
    for (const status of ['denied', 'restricted'] as const) {
      resetRouter();
      const h = harnessWith({ count: 12 });
      h.cameraPermission.status = status;
      const before = h.cameraPermission.calls;
      const view = await renderGuide(h);
      expect(screen.getByTestId('invitation-card-os-hint')).toBeOnTheScreen();
      expect(h.cameraPermission.calls - before).toBe(1);
      await view.unmount();
    }
  });

  it('V4U4-BR6.2: 許可ずみ・まだ聞いていない・読めないときは、足さない。読む口が投げても、枠は出て、文は足されない', async () => {
    for (const status of ['authorized', 'not-determined', 'unreadable'] as const) {
      const h = harnessWith({ count: 12 });
      h.cameraPermission.status = status;
      const view = await renderGuide(h);
      expect(screen.getByTestId('invitation-card')).toBeOnTheScreen();
      expect(screen.queryByTestId('invitation-card-os-hint')).toBeNull();
      await view.unmount();
    }
    const throwing = harnessWith({ count: 12 });
    throwing.cameraPermission.throws = true;
    await renderGuide(throwing);
    expect(screen.getByTestId('invitation-card')).toBeOnTheScreen();
    expect(screen.queryByTestId('invitation-card-os-hint')).toBeNull();
  });

  it('V4U4-BR2.3: 案内の枠を出さない回は、許可の状態を読まない（案内がない回・ON の回）', async () => {
    for (const o of [{ count: 0 }, { cameraOn: true, count: 50 }]) {
      const h = harnessWith(o);
      h.cameraPermission.status = 'denied';
      const before = h.cameraPermission.calls;
      const view = await renderGuide(h);
      expect(h.cameraPermission.calls).toBe(before);
      await view.unmount();
    }
  });
});

describe('V4U4-BR5.1: iOS と Android の文・読み上げ', () => {
  it('V4U4-BR5.1: 説明の文は端末の種類で分かれる（iOS：ネコが見ている間／Android：ネコも人もいなくなったとき）', async () => {
    const ios = harnessWith({ count: 12 }, { platform: 'ios' });
    const view = await renderGuide(ios);
    expect(screen.getByTestId('invitation-card-body')).toHaveTextContent(/ネコが見ている間/);
    await view.unmount();
    const android = harnessWith({ count: 12 }, { platform: 'android' });
    await renderGuide(android);
    expect(screen.getByTestId('invitation-card-body')).toHaveTextContent(/ネコも人もいなくなったとき/);
  });

  it('V4U4-BR11.1: 枠の見出しが見出しとして読まれ、2 つのボタンの名前がある。カウントダウンの知らせは、いまのまま（丁寧な生きた範囲）', async () => {
    await renderGuide(harnessWith({ count: 12 }));
    expect(screen.getByRole('header', { name: 'カメラのご案内' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'カメラを使う' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: '今回は使わない' })).toBeOnTheScreen();
    expect(screen.getByTestId('guide-countdown').props.accessibilityLiveRegion).toBe('polite');
  });

  it('V4U4-BR11.1: 枠は、中身をスクロールできる部分（ScrollView）の中にある', async () => {
    await renderGuide(harnessWith({ count: 12 }));
    const scroll = screen.getByTestId('guide-scroll');
    expect(scroll).toContainElement(screen.getByTestId('invitation-card'));
  });
});

describe('V4U4-BR8.3: 順番が空（段が 0）のとき', () => {
  it('V4U4-BR8.3: 理由の 1 行と「< 戻る」だけ。枠・カウントダウン・「すぐ始める」は出ない', async () => {
    await renderGuide(harnessWith({ empty: true, count: 12 }));
    expect(screen.getByTestId('guide-empty-reason')).toHaveTextContent('獲物の順番が空です。『獲物』で、段を足してください。');
    expect(screen.getByTestId('guide-back-button')).toBeOnTheScreen();
    expect(screen.queryByTestId('invitation-card')).toBeNull();
    expect(screen.queryByTestId('guide-countdown')).toBeNull();
    expect(screen.queryByTestId('guide-start-button')).toBeNull();
  });

  it('V4U4-BR8.3: 待っても遊びに進まず、回数も足さず、何も書かない。許可の状態も読まない。「< 戻る」で戻れる', async () => {
    const h = harnessWith({ empty: true, count: 12 });
    const before = h.cameraPermission.calls;
    await renderGuide(h);
    await act(async () => jest.advanceTimersByTime(60_000));
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(saves(h)).toBe(0);
    expect(settingsNow(h).cameraInvitation.playCount).toBe(12);
    expect(h.cameraPermission.calls).toBe(before);
    await fireEvent.press(screen.getByTestId('guide-back-button'));
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('V4U4-BR8.3: 順番が空でも「遊び中」にして、離れたら戻す（LC7 のまま）', async () => {
    const h = harnessWith({ empty: true });
    let hideGuide: () => void = () => undefined;
    function Host() {
      const [show, setShow] = React.useState(true);
      hideGuide = () => setShow(false);
      return (
        <>
          <Probe />
          {show ? <GuideScreen /> : null}
        </>
      );
    }
    await renderWithApp(<Host />, h);
    expect(latest.play?.playing).toBe(true);
    // 画面が外れたら戻す（provider は残して、画面だけを外す）
    await act(async () => hideGuide());
    await act(async () => flush());
    expect(latest.play?.playing).toBe(false);
  });
});

describe('V4U4-BR5.1: 設定を読み込み中の間は、何も決めない', () => {
  it('V4U4-BR5.1: 読み込み中は「読み込み中」だけ（枠も秒数も出ない）。読めたあとの設定で、開いた時に 1 回決める', async () => {
    const h = harnessWith({ count: 12 });
    const hold = h.settings.holdNextLoad();
    await render(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 1024, height: 768 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
        <AppStateProvider
          services={h.services}
          speak={(text) => void h.spoken.push(text)}
          appState={{ currentState: 'active', addEventListener: (_type, listener) => h.appState.addEventListener('change', listener as never) }}
        >
          <GuideScreen />
        </AppStateProvider>
      </SafeAreaProvider>,
    );
    await act(async () => flush());
    expect(screen.getByTestId('loading')).toBeOnTheScreen();
    expect(screen.queryByTestId('guide-countdown')).toBeNull();
    expect(screen.queryByTestId('invitation-card')).toBeNull();
    hold.finish();
    await act(async () => flush());
    await act(async () => h.account.setView({ readStatus: 'ok', phase: 'anonymous' }));
    await act(async () => flush());
    expect(screen.queryByTestId('loading')).toBeNull();
    expect(screen.getByTestId('invitation-card')).toBeOnTheScreen();
    expect(secondsText()).toBe('10 秒後に始まります');
  });
});

// 0.4.0 の実機の直し：「○ 秒後に始まります」「すぐ始める」は、カメラの案内の枠より上。iPhone の横向きは、枠を出す回だけ 2 つの列に分ける
describe('0.4.0 実機の直し：カウント・「すぐ始める」は、枠より上', () => {
  const original = Dimensions.get('window');
  const sized = async (width: number, height: number) => {
    await act(async () => Dimensions.set({ window: { ...original, width, height } }));
  };
  afterEach(async () => {
    await act(async () => Dimensions.set({ window: original }));
  });
  /** 画面の木の中での、その部品の位置（小さいほど、文書の上＝画面の上〔縦に積むとき〕・左〔横に分けるとき〕） */
  const position = (id: string): number => {
    const tree = JSON.stringify(screen.toJSON());
    return tree.indexOf(`"testID":"${id}"`);
  };

  it('縦向き（393×852）：カウント → 「すぐ始める」 → 案内の枠の順（枠が下）', async () => {
    await sized(393, 852);
    await renderGuide(harnessWith({ count: 10 }));
    expect(position('guide-countdown')).toBeGreaterThan(0);
    expect(position('guide-countdown')).toBeLessThan(position('guide-start-button'));
    expect(position('guide-start-button')).toBeLessThan(position('invitation-card'));
    expect(screen.queryByTestId('guide-side-left')).toBeNull();
  });

  it('横向きの電話（852×393）で枠を出す回：左の列に見出し・「α」の文・絵、右の列に置き方・カウント・「すぐ始める」・枠（この順）', async () => {
    await sized(852, 393);
    await renderGuide(harnessWith({ count: 10 }));
    const left = screen.getByTestId('guide-side-left');
    const right = screen.getByTestId('guide-side-text');
    for (const id of ['guide-heading', 'guide-alpha-text', 'guide-alpha-animation']) expect(within(left).getByTestId(id)).toBeTruthy();
    for (const id of ['guide-placement', 'guide-countdown', 'guide-start-button', 'invitation-card-use', 'invitation-card-skip']) {
      expect(within(right).getByTestId(id)).toBeTruthy();
    }
    expect(position('guide-placement')).toBeLessThan(position('guide-countdown'));
    expect(position('guide-start-button')).toBeLessThan(position('invitation-card'));
    const content = StyleSheet.flatten(screen.getByTestId('guide-scroll').props.contentContainerStyle);
    expect(content.alignItems).toBe('flex-start'); // 右の列を上にそろえる（「すぐ始める」「カメラを使う」を、できるだけ上に）
  });

  it('横向きの電話でも、枠を出さない回は、今までの並べ方（右の列に見出しから「すぐ始める」まで）', async () => {
    await sized(852, 393);
    await renderGuide(harnessWith({ count: 0 }));
    expect(screen.queryByTestId('guide-side-left')).toBeNull();
    const right = screen.getByTestId('guide-side-text');
    for (const id of ['guide-heading', 'guide-alpha-text', 'guide-placement', 'guide-countdown', 'guide-start-button']) {
      expect(within(right).getByTestId(id)).toBeTruthy();
    }
  });

  it('高さの見積もり（実機の値ではない）：iPhone 15 の横（852×393）で、枠を出す回の 2 つの列が、「すぐ始める」「カメラを使う」まで 1 画面に入る', () => {
    const viewport = 393 - 21; // 下のホームの線
    const topBar = spacing.sm + MIN_TOUCH;
    const scrollH = viewport - topBar - 2 * spacing.md; // 中身の上下の余白 16 × 2
    const line = Math.round(fontSize.body * 1.3);
    const lines = (chars: number, width: number) => Math.ceil((chars * fontSize.body) / width) * line;
    const width = 852 - 2 * 59;
    const rightW = width - 2 * spacing.md - 170 - spacing.lg;
    const cardInner = rightW - 2 * spacing.md - 3; // 枠の余白と線
    const card = 2 * spacing.md + 3 + line + lines(56, cardInner) + MIN_TOUCH + 2 * spacing.sm; // 見出し・文（iOS 56 字）・ボタンの行
    const right = lines(28, rightW) + MIN_TOUCH + card + 2 * spacing.sm; // 置き方・カウントと「すぐ始める」・枠。部品の間 8 × 2
    const left = Math.round(fontSize.title * 1.3) + lines(28, 170) + 160 + 2 * spacing.sm; // 見出し・「α」の文（幅 170）・絵
    expect(right).toBeLessThanOrEqual(scrollH);
    expect(left).toBeLessThanOrEqual(scrollH + 16); // 左は、絵の下の余白ぶんだけ超えても、ボタンは隠れない
  });
});

describe('「すぐ始める」は、ホームの「ネコを遊ばせる」と同じ大きさで、秒読みの文の下', () => {
  const original = Dimensions.get('window');
  const sized = async (width: number, height: number) => {
    await act(async () => Dimensions.set({ window: { ...original, width, height } }));
  };
  afterEach(async () => {
    await act(async () => Dimensions.set({ window: original }));
  });
  const position = (id: string): number => JSON.stringify(screen.toJSON()).indexOf(`"testID":"${id}"`);

  it.each([
    ['iPhone の縦', 393, 852, 361],
    ['iPad の縦', 820, 1180, 528],
    ['iPad の横', 1180, 820, 562],
  ])('%s（%d×%d）：高さ 96・幅 %d', async (_name, width, height, expected) => {
    await sized(width, height);
    await renderGuide(harnessWith({ count: 0 }));
    expect(StyleSheet.flatten(screen.getByTestId('guide-start-button').props.style)).toMatchObject({ minHeight: 96 });
    const block = StyleSheet.flatten(screen.getByTestId('guide-start-block').props.style);
    expect(block).toMatchObject({ width: expected, alignItems: 'stretch' });
    expect(block.flexDirection).toBeUndefined(); // 上から下へ積む
    expect(position('guide-countdown')).toBeLessThan(position('guide-start-button'));
  });

  it('iPhone の横（2 つに分ける並べ方）：列の幅いっぱい', async () => {
    await sized(852, 393);
    await renderGuide(harnessWith({ count: 0 }));
    const block = StyleSheet.flatten(screen.getByTestId('guide-start-block').props.style);
    expect(block).toMatchObject({ alignSelf: 'stretch', alignItems: 'stretch' });
    expect(block.width).toBeUndefined();
  });
});
