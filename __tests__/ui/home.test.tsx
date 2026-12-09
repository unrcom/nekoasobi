/**
 * S2 ホーム（`src/screens/HomeScreen.tsx`。Step 20）：UT-28（4 つの入口・獲物の要約・帯・版・確かめ用の表示・2 列・ログアウトなし）と、
 * CT-07 の画面の側（確かめ用の表示の「ログインの復元」の 1 行）。偽物の U6・U3・通信だけで、本物の provider・controller を動かす。
 * 要約の文を作る純粋な関数（`homeTexts.ts`）も、ここで確かめる。
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { AccessibilityInfo, Dimensions } from 'react-native';

import type { PendingStatus } from '../../src/account/recordSyncTypes';
import { defaults } from '../../src/settings';
import type { DeviceSettings } from '../../src/settings';
import { HOME_TEXT, loginRestoreLine, preySummaryLine, selectedPreyNames } from '../../src/shell/homeTexts';
import { HomeScreen } from '../../src/screens/HomeScreen';
import { AppStateProvider } from '../../src/state/AppStateProvider';
import { PENDING_BLOCKED_TEXT, RETRY_ERROR_TEXT } from '../../src/ui/PendingBanner';
import { SAVE_STATUS_TEXT } from '../../src/ui/SaveStatus';
import { PREY_KINDS } from '../../src/prey/kinds';
import { mockRouter, resetRouter } from '../helpers/routerMock';
import { TEST_CATALOG } from '../helpers/settingsHarness';
import { createRig, flush, type TestRig } from '../helpers/u7/services';

jest.mock('expo-router', () => require('../helpers/routerMock'));

const VERSION = 'v0.3.0 (13)';

beforeEach(() => resetRouter());

/** 「✓」の獲物の id を決めた設定（それ以外は ✓ なし）。古い要約・古い操作の試験（U4 が消すまで残る）だけが使う */
function withSelected(ids: string[]): DeviceSettings {
  const base = defaults(TEST_CATALOG);
  return { ...base, preySetups: base.preySetups.map((s) => ({ ...s, selected: ids.includes(s.kindId) })) };
}

/** 獲物の順番（段の種類の id を、並びの順に）を決めた設定。各 1 匹・30 秒（U3） */
function withOrder(ids: string[]): DeviceSettings {
  return { ...defaults(TEST_CATALOG), preyOrder: ids.map((kindId) => ({ kindId, count: 1, displaySeconds: 30 })) };
}

type MountOptions = {
  view?: Parameters<TestRig['account']['setView']>[0];
  pending?: PendingStatus;
  settings?: DeviceSettings;
  /** M32 の印を立てる（設定の一部を読めなかった） */
  repaired?: boolean;
  debugOn?: boolean;
};

async function mount(rig: TestRig, options: MountOptions = {}) {
  if (options.settings || options.repaired) {
    rig.settings.setRead({
      status: options.repaired ? 'repaired' : 'ok',
      notice: options.repaired === true,
      settings: options.settings ?? defaults(TEST_CATALOG),
    });
  }
  if (options.debugOn) rig.flags.loaded = { cameraDebugOn: true };
  if (options.pending) rig.records.setStatus(options.pending);
  const rendered = await render(
    <AppStateProvider
      services={rig.services}
      speak={(t) => void rig.spoken.push(t)}
      appState={{ currentState: 'active', addEventListener: (_t, l) => rig.appState.addEventListener('change', l as never) }}
    >
      <HomeScreen focusHandleOf={() => 3} versionLabel={VERSION} />
    </AppStateProvider>,
  );
  await act(async () => undefined);
  await act(async () => rig.account.setView({ readStatus: 'ok', phase: 'anonymous', ...(options.view ?? {}) }));
  await flush();
  return rendered;
}

const label = (id: string) => screen.getByTestId(id).props.accessibilityLabel as string;

describe('UT-28: S2 の表示（FR11.1・FR8.7）', () => {
  it('見出し「ホーム」・アプリ名・4 つの入口（遊ぶ・獲物・記録・設定）・要約・版が出る。入口は決めた住所へ', async () => {
    const rig = createRig();
    await mount(rig, { settings: withOrder(['string', 'mouse', 'kedama']) });
    expect(screen.getByRole('header', { name: 'ホーム' })).toBeTruthy();
    expect(screen.getByTestId('home-app-name')).toHaveTextContent('ネコあそび');
    expect(screen.getByRole('button', { name: HOME_TEXT.play })).toBeTruthy();
    expect(screen.getByRole('button', { name: HOME_TEXT.prey })).toBeTruthy();
    expect(screen.getByRole('button', { name: HOME_TEXT.records })).toBeTruthy();
    expect(screen.getByRole('button', { name: HOME_TEXT.settings })).toBeTruthy();
    expect(screen.getByTestId('home-prey-summary')).toHaveTextContent('獲物の順番：紐 → ネズミ → けだま');
    expect(label('home-version')).toBe(VERSION);

    await fireEvent.press(screen.getByTestId('home-play'));
    await fireEvent.press(screen.getByTestId('home-prey'));
    await fireEvent.press(screen.getByTestId('home-records'));
    await fireEvent.press(screen.getByTestId('home-settings'));
    expect(mockRouter.push.mock.calls.map((c) => c[0])).toEqual(['/guide', '/prey', '/records', '/settings']);
  });

  it('「ログアウト」と遊びの設定（秒・音・背景）は、置かない（FR8.7）', async () => {
    const rig = createRig();
    await mount(rig);
    expect(screen.queryByText(/ログアウト/)).toBeNull();
    expect(screen.queryByTestId('home-logout-button')).toBeNull();
    expect(screen.queryByTestId('settings-sound-switch')).toBeNull();
    expect(screen.queryByText(/いなくなってから|音|背景/)).toBeNull();
  });

  it('見出しにフォーカスを移す（初めのフォーカス）', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus').mockImplementation(() => undefined);
    const rig = createRig();
    await mount(rig);
    expect(focus).toHaveBeenCalledWith(3);
    focus.mockRestore();
  });

  it.each([
    [['string'], '獲物の順番：紐'],
    [['string', 'mouse'], '獲物の順番：紐 → ネズミ'],
    [['string', 'mouse', 'kedama'], '獲物の順番：紐 → ネズミ → けだま'],
    // v0.4.0（BR3.2）：4 段から、最初の 3 段のあとに「ほか ○ 段」（○ ＝ 段の数 − 3）
    [['string', 'tail', 'teaser', 'mouse'], '獲物の順番：紐 → しっぽ → じゃらし ほか 1 段'],
    [['string', 'tail', 'teaser', 'mouse', 'bird'], '獲物の順番：紐 → しっぽ → じゃらし ほか 2 段'],
    // 同じ種類が続いても、段ごとに名前を出す
    [['mouse', 'mouse', 'bird', 'mouse', 'mouse'], '獲物の順番：ネズミ → ネズミ → 小鳥 ほか 2 段'],
    // 14 段でも、文は最初の 3 段だけから作る
    [Array.from({ length: 14 }, (_, i) => TEST_CATALOG[i % 7].id), '獲物の順番：紐 → しっぽ → じゃらし ほか 11 段'],
  ])('V4U3-BR3.2: 要約の書き方：%j', async (ids, expected) => {
    const rig = createRig();
    await mount(rig, { settings: withOrder(ids) });
    expect(screen.getByTestId('home-prey-summary')).toHaveTextContent(expected);
    expect(screen.getByTestId('home-prey-summary').props.children).toBe(expected); // 文字そのまま（余りがない）
    expect(screen.queryByTestId('home-play-blocked')).toBeNull();
  });

  describe('V4U3-BR3.1: 「ネコを遊ばせる」は、順番が空のとき押せず、理由の行が出る', () => {
    it('V4U3-BR3.1: 順番が空のとき、押せない見た目で、押しても /guide へ進まない。理由の行が出て、要約は出ない', async () => {
      await mount(createRig(), { settings: withOrder([]) });
      const play = screen.getByTestId('home-play');
      expect(play.props.accessibilityState.disabled).toBe(true);
      expect(screen.getByTestId('home-play-blocked')).toHaveTextContent(HOME_TEXT.playBlocked);
      expect(screen.queryByTestId('home-prey-summary')).toBeNull();
      await fireEvent.press(play);
      expect(mockRouter.push).not.toHaveBeenCalled();
    });

    it('V4U3-BR3.1: 順番が空でも、「獲物」「記録」「設定」は押せる（獲物で段を足しに行ける）', async () => {
      await mount(createRig(), { settings: withOrder([]) });
      await fireEvent.press(screen.getByTestId('home-prey'));
      await fireEvent.press(screen.getByTestId('home-records'));
      await fireEvent.press(screen.getByTestId('home-settings'));
      expect(mockRouter.push.mock.calls.map((c) => c[0])).toEqual(['/prey', '/records', '/settings']);
    });

    it('V4U3-BR3.1: 段が 1 つあれば、押せる（理由の行は出ない）。押すと /guide へ', async () => {
      await mount(createRig(), { settings: withOrder(['mouse']) });
      expect(screen.getByTestId('home-play').props.accessibilityState.disabled).toBe(false);
      expect(screen.queryByTestId('home-play-blocked')).toBeNull();
      await fireEvent.press(screen.getByTestId('home-play'));
      expect(mockRouter.push).toHaveBeenCalledWith('/guide');
    });

    it('V4U3-BR3.1: 読み込み中は、今のまま（押せる・理由の行なし）。順番が空の設定でも、読み込めるまでは止めない', async () => {
      const rig = createRig();
      rig.settings.setRead({ status: 'ok', notice: false, settings: withOrder([]) });
      await render(
        <AppStateProvider
          services={rig.services}
          speak={(t) => void rig.spoken.push(t)}
          appState={{ currentState: 'active', addEventListener: (_t, l) => rig.appState.addEventListener('change', l as never) }}
        >
          <HomeScreen focusHandleOf={() => 3} versionLabel={VERSION} />
        </AppStateProvider>,
      );
      await act(async () => undefined); // 起動はまだ終わっていない（アカウントの知らせが来ていない）
      expect(screen.getByTestId('home-play').props.accessibilityState.disabled).toBe(false);
      expect(screen.queryByTestId('home-play-blocked')).toBeNull();
    });

    it('V4U3-BR3.1: 設定を読めなかったとき（M32）は、U1 が戻した初めの順番（7 段）が出る。押せて、理由の行はなく、「設定を読めませんでした」が出る', async () => {
      await mount(createRig(), { repaired: true });
      expect(screen.getByTestId('home-play').props.accessibilityState.disabled).toBe(false);
      expect(screen.queryByTestId('home-play-blocked')).toBeNull();
      expect(screen.getByTestId('home-settings-unreadable')).toBeTruthy();
      expect(screen.getByTestId('home-prey-summary')).toHaveTextContent('獲物の順番：紐 → しっぽ → じゃらし ほか 4 段');
    });
  });

  it('M32：S7・S8・S9 に印が残っている間は、要約の下に「設定を読めませんでした」。要約はそのまま出す。印がなければ出ない', async () => {
    const rig = createRig();
    await mount(rig, { repaired: true });
    expect(screen.getByTestId('home-settings-unreadable')).toHaveTextContent('設定を読めませんでした');
    expect(screen.getByTestId('home-prey-summary')).toBeTruthy();
  });

  it('M32 の印がなければ、「設定を読めませんでした」は出ない', async () => {
    const rig = createRig();
    await mount(rig, { settings: withOrder(['string']) });
    expect(screen.getByTestId('home-prey-summary')).toBeTruthy();
    expect(screen.queryByTestId('home-settings-unreadable')).toBeNull();
  });
});

describe('UT-28: S2 の送れていない記録の帯（FR8.10。WF4 の 5・6）', () => {
  it('pending で記録が 1 件以上なら帯が出る（保存待ち・再試行）。0 件なら出ない', async () => {
    const withRecords = createRig();
    await mount(withRecords, { view: { phase: 'pending' }, pending: { count: 2, hasFailed: false, blocked: false } });
    expect(screen.getByTestId('home-pending')).toBeTruthy();
    expect(screen.getByTestId('home-pending-status')).toHaveTextContent(SAVE_STATUS_TEXT.pending);
    expect(screen.getByRole('button', { name: '再試行' })).toBeTruthy();
  });

  it('UT-15: （S2 の側）件数にあって一覧に出ない記録（確かめられないメモ）があっても、帯は hasFailed か pending の決めのまま：anonymous で失敗なしなら出ない・pending なら出る', async () => {
    const quiet = createRig();
    const first = await mount(quiet, { view: { phase: 'anonymous' }, pending: { count: 3, hasFailed: false, blocked: false } });
    expect(screen.queryByTestId('home-pending')).toBeNull();
    await first.unmount();
    const waiting = createRig();
    await mount(waiting, { view: { phase: 'pending' }, pending: { count: 3, hasFailed: false, blocked: false } });
    expect(screen.getByTestId('home-pending')).toBeTruthy();
  });

  it('pending で記録が 0 件なら、帯は出ない。anonymous で失敗もなければ出ない', async () => {
    const none = createRig();
    await mount(none, { view: { phase: 'pending' }, pending: { count: 0, hasFailed: false, blocked: false } });
    expect(screen.queryByTestId('home-pending')).toBeNull();
  });

  it('anonymous で、記録が端末にあっても、失敗がなければ帯は出ない', async () => {
    const rig = createRig();
    await mount(rig, { view: { phase: 'anonymous' }, pending: { count: 3, hasFailed: false, blocked: false } });
    expect(screen.queryByTestId('home-pending')).toBeNull();
  });

  it('送り直しが続けて失敗している記録（hasFailed）があれば、帯が出る。blocked が真なら M55 が足される', async () => {
    const rig = createRig();
    await mount(rig, { view: { phase: 'linked' }, pending: { count: 1, hasFailed: true, blocked: true } });
    expect(label('home-pending-status')).toBe(SAVE_STATUS_TEXT.failed);
    expect(screen.getByTestId('home-pending-blocked')).toHaveTextContent(PENDING_BLOCKED_TEXT);
  });

  it('知らせで、帯が出て、消える（通信が戻って送れたとき）', async () => {
    const rig = createRig();
    await mount(rig, { view: { phase: 'anonymous' } });
    expect(screen.queryByTestId('home-pending')).toBeNull();
    await act(async () => rig.records.emit({ status: { count: 1, hasFailed: true, blocked: false } }));
    expect(screen.getByTestId('home-pending')).toBeTruthy();
    await act(async () => rig.records.emit({ status: { count: 0, hasFailed: false, blocked: false } }));
    expect(screen.queryByTestId('home-pending')).toBeNull();
  });

  it('「再試行」：続けて押しても頼みは 1 回。送れなかったときは「送れませんでした。通信状態を確認してください」', async () => {
    const rig = createRig();
    await mount(rig, { view: { phase: 'linked' }, pending: { count: 1, hasFailed: true, blocked: false } });
    await act(async () => rig.records.emit({ status: { count: 1, hasFailed: true, blocked: false } }));
    // 1 回目の頼みを止めておく。止めている間の 2 度目の押しは、頼みにならない
    let release: () => void = () => undefined;
    let calls = 0;
    rig.services.records.retry = () => {
      calls += 1;
      return new Promise<void>((resolve) => (release = resolve));
    };
    await fireEvent.press(screen.getByTestId('home-pending-retry'));
    await fireEvent.press(screen.getByTestId('home-pending-retry'));
    await flush();
    expect(calls).toBe(1);
    expect(label('home-pending-status')).toBe(SAVE_STATUS_TEXT.retrying);
    await act(async () => release());
    await flush();
    expect(screen.getByTestId('home-pending-error')).toHaveTextContent(`!${RETRY_ERROR_TEXT}`);
    const before = rig.records.counts.retry;
    rig.services.records.retry = async () => void (rig.records.counts.retry += 1);
    // 終わったあとは、もう一度押せる
    await fireEvent.press(screen.getByTestId('home-pending-retry'));
    await flush();
    expect(rig.records.counts.retry - before).toBe(1);
  });

  describe('送れたとき（時計は偽物）', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('「記録しました」を出し、3 秒たつと消える。画面を離れたあとは、時計が残らない', async () => {
      const rig = createRig();
      await mount(rig, { view: { phase: 'linked' }, pending: { count: 1, hasFailed: true, blocked: false } });
      rig.services.records.retry = async () => {
        rig.records.setStatus({ count: 0, hasFailed: false, blocked: false });
        rig.records.emit({ status: { count: 0, hasFailed: false, blocked: false } });
      };
      await act(async () => rig.records.emit({ status: { count: 1, hasFailed: true, blocked: false } }));
      await fireEvent.press(screen.getByTestId('home-pending-retry'));
      await flush();
      expect(screen.getByTestId('home-pending-success')).toHaveTextContent(SAVE_STATUS_TEXT.saved);
      await act(async () => void jest.advanceTimersByTime(2999));
      expect(screen.getByTestId('home-pending-success')).toBeTruthy();
      await act(async () => void jest.advanceTimersByTime(1));
      expect(screen.queryByTestId('home-pending')).toBeNull();
    });

    it('送れたあと、画面を離れると、時計は止まる（残らない）', async () => {
      const rig = createRig();
      const view = await mount(rig, { view: { phase: 'linked' }, pending: { count: 1, hasFailed: true, blocked: false } });
      rig.services.records.retry = async () => {
        rig.records.setStatus({ count: 0, hasFailed: false, blocked: false });
        rig.records.emit({ status: { count: 0, hasFailed: false, blocked: false } });
      };
      await act(async () => rig.records.emit({ status: { count: 1, hasFailed: true, blocked: false } }));
      const set = jest.spyOn(global, 'setTimeout');
      const clear = jest.spyOn(global, 'clearTimeout');
      await fireEvent.press(screen.getByTestId('home-pending-retry'));
      await flush();
      // 送れた文を消す 3 秒の時計が 1 つ置かれる
      const index = set.mock.calls.findIndex((call) => call[1] === 3000);
      expect(index).toBeGreaterThanOrEqual(0);
      const id = set.mock.results[index]?.value;
      expect(clear).not.toHaveBeenCalledWith(id);
      await view.unmount();
      expect(clear).toHaveBeenCalledWith(id);
      set.mockRestore();
      clear.mockRestore();
    });
  });

  it('アカウントがない（pending）間は、再試行が通っても、まだ端末にある記録を「記録しました」にしない', async () => {
    const rig = createRig();
    await mount(rig, { view: { phase: 'pending' }, pending: { count: 2, hasFailed: false, blocked: false } });
    await act(async () => rig.records.emit({ status: { count: 2, hasFailed: false, blocked: false } }));
    await fireEvent.press(screen.getByTestId('home-pending-retry'));
    await flush();
    expect(screen.queryByTestId('home-pending-success')).toBeNull();
    expect(screen.getByTestId('home-pending-status')).toHaveTextContent(SAVE_STATUS_TEXT.pending);
  });
});

describe('UT-28: S2 の確かめ用の表示（FR11.5・FR12.3）', () => {
  it('オフのときは、確かめの入口も「ログインの復元」の行もない', async () => {
    const rig = createRig();
    rig.account.setLoginRestore('decrypted');
    await mount(rig);
    expect(screen.queryByTestId('home-camera-probe')).toBeNull();
    expect(screen.queryByTestId('home-login-restore')).toBeNull();
  });

  it('版を 7 回たたくと、オンになる（保存を 1 回頼む）。入口が出て、押すと確かめの住所へ。もう 7 回でオフに戻る', async () => {
    const rig = createRig();
    await mount(rig);
    for (let i = 0; i < 7; i += 1) await fireEvent.press(screen.getByTestId('home-version'));
    await flush();
    expect(rig.flags.saved).toEqual([{ cameraDebugOn: true }]);
    await fireEvent.press(screen.getByTestId('home-camera-probe'));
    expect(mockRouter.push).toHaveBeenLastCalledWith('/camera-probe');
    for (let i = 0; i < 7; i += 1) await fireEvent.press(screen.getByTestId('home-version'));
    await flush();
    expect(rig.flags.saved).toEqual([{ cameraDebugOn: true }, { cameraDebugOn: false }]);
    expect(screen.queryByTestId('home-camera-probe')).toBeNull();
  });

  it('6 回では切りかわらない', async () => {
    const rig = createRig();
    await mount(rig);
    for (let i = 0; i < 6; i += 1) await fireEvent.press(screen.getByTestId('home-version'));
    await flush();
    expect(rig.flags.saved).toEqual([]);
  });
});

describe('UT-28: S2 の広さ（NFR7.3）', () => {
  const original = Dimensions.get('window');
  afterEach(async () => {
    await act(async () => Dimensions.set({ window: original }));
  });
  const sized = async (width: number, height: number) => {
    await act(async () => Dimensions.set({ window: { ...original, width, height } }));
  };

  it('タブレットの横向きは 2 列（左：遊ぶ・獲物・要約。右：記録・設定）。縦向き・スマートフォンは 1 列', async () => {
    await sized(1024, 768);
    const rig = createRig();
    const wide = await mount(rig);
    expect(screen.getByTestId('home-columns')).toBeTruthy();
    expect(screen.queryByTestId('home-column')).toBeNull();
    await wide.unmount();

    await sized(768, 1024);
    await mount(createRig());
    expect(screen.getByTestId('home-column')).toBeTruthy();
    expect(screen.queryByTestId('home-columns')).toBeNull();
  });

  it('スマートフォンの横向き（短い辺が 600 pt 未満）は 1 列', async () => {
    await sized(844, 390);
    await mount(createRig());
    expect(screen.getByTestId('home-column')).toBeTruthy();
  });
});

describe('CT-07: 確かめ用の表示の「ログインの復元」（C-A7。画面の側）', () => {
  it.each(['none', 'decrypted', 'discarded'] as const)('オンのとき、「ログインの復元：%s」の 1 行だけが出る（値のほかは何も入れない）', async (value) => {
    const rig = createRig();
    rig.account.setLoginRestore(value);
    await mount(rig, { debugOn: true });
    expect(screen.getByTestId('home-login-restore')).toHaveTextContent(`ログインの復元：${value}`);
  });

  it('知らない値は、controller が none にして警告 1 つ。画面は「ログインの復元：none」だけ', async () => {
    const rig = createRig();
    rig.account.setLoginRestore('weird-value' as never);
    await mount(rig, { debugOn: true });
    expect(screen.getByTestId('home-login-restore')).toHaveTextContent('ログインの復元：none');
    expect(screen.queryByText(/weird-value/)).toBeNull();
  });
});

describe('UT-28: S2 の文を作る関数（homeTexts）', () => {
  it('preySummaryLine：0 種類は出さない。1・3 種類は全部の名前。4 種類から「ほか」', () => {
    expect(preySummaryLine([])).toBeUndefined();
    expect(preySummaryLine(['紐'])).toBe('選んでいる獲物：紐（1 種類）');
    expect(preySummaryLine(['紐', 'ネズミ', 'けだま'])).toBe('選んでいる獲物：紐・ネズミ・けだま（3 種類）');
    expect(preySummaryLine(['a', 'b', 'c', 'd'])).toBe('選んでいる獲物：a・b ほか 2 種類');
    expect(preySummaryLine(['a', 'b', 'c', 'd', 'e', 'f', 'g'])).toBe('選んでいる獲物：a・b ほか 5 種類');
  });

  it('selectedPreyNames：種類の一覧の並びで、「✓」のものだけ。設定にあっても一覧にない id・一覧にあっても設定にない id は数えない', () => {
    const settings = withSelected(['kedama', 'string', 'not-in-catalog']);
    expect(selectedPreyNames(settings, PREY_KINDS)).toEqual(['紐', 'けだま']);
    expect(selectedPreyNames({ ...settings, preySetups: [] }, PREY_KINDS)).toEqual([]);
  });

  it('loginRestoreLine：3 つの値だけ。ほかは出さない', () => {
    expect(loginRestoreLine('none')).toBe('ログインの復元：none');
    expect(loginRestoreLine('decrypted')).toBe('ログインの復元：decrypted');
    expect(loginRestoreLine('discarded')).toBe('ログインの復元：discarded');
    for (const bad of [undefined, null, 1, '', 'None', { a: 1 }]) expect(loginRestoreLine(bad)).toBeUndefined();
  });
});
