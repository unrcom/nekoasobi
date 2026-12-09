/**
 * U4 遊びの画面（S3。`app/play.tsx`）のカメラ・回数・写しの配線。名前の頭の `V4U4-BR<番号>:` は、どの決まりの試験かを示す。
 * 写しに順番と「使うか」が入る・`sequence` が渡り `preyItems` が渡らない・使う遊びで許可を頼み、使わない遊びで頼まない・回数は 1 しか増えない・
 * 許可を断られたとき設定のカメラを OFF に戻す（1 回）・使えないとき設定が変わらない。
 * カメラ（LookDetectionHost）・AppState は偽物、遊びの状態は本物。**本物の許可の画面・許可の状態の値は、ここでは確かめられない**（Build and Test の実機）。
 */
import { act, screen } from '@testing-library/react-native';
import { readFileSync } from 'fs';
import { join } from 'path';
import React from 'react';
import { AppState } from 'react-native';

import PlayScreen from '../../app/play';
import * as orderModule from '../../src/settings/order';
import { defaults, toPlaySequence } from '../../src/settings';
import type { DeviceSettings } from '../../src/settings';
import { usePlay } from '../../src/state/AppStateProvider';
import { clearLatestResult } from '../../src/state/resultStore';
import { drawStroke, makeHarness, renderWithApp, type Harness } from '../helpers/appHarness';
import { mockRouter, resetRouter } from '../helpers/routerMock';
import { TEST_CATALOG } from '../helpers/settingsHarness';
import { createU8AppState } from '../helpers/u8/fakeAppState';
import { feed, running } from '../helpers/u8/fakeLookFeed';
import { lookHost } from '../helpers/u8/fakeLookHost';
import { alphaStroke } from '../fixtures/strokes';

jest.mock('expo-router', () => require('../helpers/routerMock'));
jest.mock('../../src/ui/LookDetection', () => require('../helpers/u8/fakeLookHost'));

/** `PlayField` が受け取った props（描かれるたびに 1 つ）。`sequence`・`preyItems` の渡り方を見る */
const mockFieldProps: Record<string, unknown>[] = [];
jest.mock('../../src/ui/PlayField', () => {
  const actual = jest.requireActual('../../src/ui/PlayField');
  const react = require('react');
  const Capturing = react.memo(function PlayField(props: Record<string, unknown>) {
    mockFieldProps.push(props);
    return react.createElement(actual.PlayField.type, props);
  });
  return { ...actual, PlayField: Capturing };
});

type Mark = 'unmarked' | 'legacy' | 'new';

function settingsOf(o: { cameraOn?: boolean; mark?: Mark; count?: number; order?: DeviceSettings['preyOrder'] } = {}): DeviceSettings {
  const base = defaults(TEST_CATALOG);
  return {
    ...base,
    preyOrder: o.order ?? base.preyOrder,
    playPreferences: { ...base.playPreferences, playCapMinutes: 'unlimited', cameraOn: o.cameraOn ?? false },
    cameraInvitation: { playCount: o.count ?? 0, legacyCameraUserMark: o.mark ?? 'new' },
  };
}

/** 画面の下の AppStateProvider の中身（`usePlay()`）を覚える部品（画面は `renderWithApp` が作る controller を使う） */
const latest: { play: ReturnType<typeof usePlay> | null } = { play: null };
function Probe() {
  latest.play = usePlay();
  return null;
}
const playNow = () => latest.play as NonNullable<typeof latest.play>;

async function start(o: Parameters<typeof settingsOf>[0] = {}, options: { strict?: boolean } = {}) {
  const h = makeHarness();
  h.settings.setRead({ status: 'ok', settings: settingsOf(o) });
  jest.spyOn(AppState, 'addEventListener').mockImplementation(createU8AppState().addEventListener as never);
  const screenElement = options.strict ? (
    <React.StrictMode>
      <PlayScreen />
    </React.StrictMode>
  ) : (
    <PlayScreen />
  );
  const view = await renderWithApp(
    <>
      <Probe />
      {screenElement}
    </>,
    h,
  );
  return { h, view };
}

async function advance(ms: number) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
}

const saves = (h: Harness) => h.settings.counts.save;
const lastSaved = (h: Harness) => h.settings.saved[h.settings.saved.length - 1];

beforeEach(() => {
  jest.useFakeTimers();
  resetRouter();
  clearLatestResult();
  lookHost.reset();
  mockFieldProps.length = 0;
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('V4U4-BR8.1: 写しに順番を入れて、新しい入口（sequence）へ渡す', () => {
  it('V4U4-BR8.1: PlayField に、設定の順番の写し（toPlaySequence）が sequence で渡り、古い入口（preyItems）は渡らない', async () => {
    const order = [
      { kindId: 'bird', count: 2, displaySeconds: 15 },
      { kindId: 'string', count: 1, displaySeconds: 60 },
    ];
    await start({ order });
    const props = mockFieldProps[mockFieldProps.length - 1];
    expect((props.sequence as ReturnType<typeof toPlaySequence>).steps).toEqual(toPlaySequence(settingsOf({ order })).steps);
    expect((props.sequence as ReturnType<typeof toPlaySequence>).steps.map((s) => s.kindId)).toEqual(['bird', 'string']);
    expect(props.preyItems).toBeUndefined();
    expect('preyItems' in props).toBe(false);
  });

  it('V4U4-BR8.2: 写しは遊びの間変わらない（途中で設定の順番・カメラが変わっても、sequence も、カメラの有効も、始めたときのまま）', async () => {
    const { h } = await start({ cameraOn: true });
    const first = mockFieldProps[mockFieldProps.length - 1].sequence;
    const changed = { ...playNow().settings, preyOrder: [{ kindId: 'ball', count: 5, displaySeconds: 120 }], playPreferences: { ...playNow().settings.playPreferences, cameraOn: false } };
    await act(async () => playNow().updateSettings(changed, 'S9', 'order'));
    await advance(3000);
    await act(async () => lookHost.set(running('visible', 'absent', Date.now())));
    await drawStroke(screen.getByTestId('play-field'), alphaStroke(), 1); // メニューを開く（描き直しが起きる）
    expect(new Set(mockFieldProps.map((p) => p.sequence)).size).toBe(1);
    expect(mockFieldProps[mockFieldProps.length - 1].sequence).toBe(first);
    expect(lookHost.enabledSeen.every((e) => e)).toBe(true);
    expect(h.settings.saved.some((s) => s.playPreferences.cameraOn === false)).toBe(true); // 設定そのものは変わった（保存された）
  });

  it('V4U4-BR8.2: 描き直しても、順番の写し（toPlaySequence）は作り直さない（呼ぶのは遊びを始める時の 1 回）', async () => {
    const spy = jest.spyOn(orderModule, 'toPlaySequence');
    await start({ cameraOn: true });
    expect(spy).toHaveBeenCalledTimes(1);
    await act(async () => lookHost.set(running('visible', 'absent', Date.now())));
    await drawStroke(screen.getByTestId('play-field'), alphaStroke(), 1);
    await advance(11_000);
    await act(async () => lookHost.set(running('looking', 'absent', Date.now())));
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe('V4U4-BR2.1: この遊びでカメラを使うか（写しの答え）', () => {
  it('V4U4-BR2.2: 設定のカメラが ON の遊び：LookDetectionHost が有効で、許可を 1 回頼む（1〜10 回目でも、設定が勝つ）', async () => {
    await start({ cameraOn: true, count: 0 });
    expect(lookHost.enabledSeen.length).toBeGreaterThan(0);
    expect(lookHost.enabledSeen.every((e) => e)).toBe(true);
    expect(lookHost.requests).toBe(1);
  });

  it('V4U4-BR2.3: 設定のカメラが OFF の遊び：LookDetectionHost が無効で、許可の頼みは 0 回（橋を置かない）', async () => {
    await start({ cameraOn: false, count: 3 });
    expect(lookHost.enabledSeen.length).toBeGreaterThan(0);
    expect(lookHost.enabledSeen.every((e) => !e)).toBe(true);
    expect(lookHost.requests).toBe(0);
    await advance(30_000);
    expect(lookHost.requests).toBe(0);
  });

  it('V4U4-BR2.1: 答えは設定のカメラと同じ：OFF なら、印「そう」・回数 10 以上（案内が出る回）でも、この画面ではカメラを使わない', async () => {
    await start({ cameraOn: false, mark: 'legacy', count: 20 });
    expect(lookHost.enabledSeen.every((e) => !e)).toBe(true);
    expect(lookHost.requests).toBe(0);
  });

  it('V4U4-BR2.3: カメラを使わない遊びでも、触って遊べて、順番が世界に渡る（sequence は渡る）', async () => {
    await start({ cameraOn: false });
    expect(mockFieldProps[mockFieldProps.length - 1].sequence).toBeDefined();
    await drawStroke(screen.getByTestId('play-field'), alphaStroke(), 1);
    expect(screen.getByTestId('owner-menu')).toBeOnTheScreen();
  });
});

describe('V4U4-BR3.1: 回数を足す（遊びの画面が開いた時に 1 回）', () => {
  it('V4U4-BR3.1: 開くと回数が 1 増え、保存を 1 回頼む。設定のカメラ・印は変わらない', async () => {
    const { h } = await start({ mark: 'new', count: 3, cameraOn: false });
    await act(async () => undefined);
    expect(saves(h)).toBe(1);
    expect(lastSaved(h).cameraInvitation).toEqual({ playCount: 4, legacyCameraUserMark: 'new' });
    expect(lastSaved(h).playPreferences.cameraOn).toBe(false);
    expect(playNow().settings.cameraInvitation.playCount).toBe(4);
  });

  it('V4U4-NFR8.3: 厳しい描き（StrictMode。効果が 2 回走る）でも、回数は 1 しか増えない', async () => {
    const { h } = await start({ mark: 'new', count: 3 }, { strict: true });
    await act(async () => undefined);
    expect(saves(h)).toBe(1);
    expect(playNow().settings.cameraInvitation.playCount).toBe(4);
  });

  it('V4U4-BR3.1: 遊びの間（tick・見分けの結果・メニュー）に、保存の頼みが増えない', async () => {
    const { h } = await start({ mark: 'new', count: 3, cameraOn: true });
    await act(async () => undefined);
    const before = saves(h);
    expect(before).toBe(1);
    for (let i = 0; i < 20; i += 1) {
      await act(async () => lookHost.set(running(i % 2 ? 'looking' : 'visible', 'absent', Date.now() + i)));
      await advance(250);
    }
    await drawStroke(screen.getByTestId('play-field'), alphaStroke(), 3);
    await advance(11_000);
    expect(saves(h)).toBe(before);
  });

  it('V4U4-BR3.3: 印が「そう」の端末では、回数を足さず、保存もしない', async () => {
    const { h } = await start({ mark: 'legacy', count: 3, cameraOn: true });
    await act(async () => undefined);
    expect(saves(h)).toBe(0);
    expect(playNow().settings.cameraInvitation.playCount).toBe(3);
  });

  it('V4U4-BR3.1: 上限（99,999）では足さず、保存もしない', async () => {
    const { h } = await start({ mark: 'new', count: 99999 });
    await act(async () => undefined);
    expect(saves(h)).toBe(0);
    expect(playNow().settings.cameraInvitation.playCount).toBe(99999);
  });

  it('V4U4-BR3.1: 画面が開いてすぐ外れても（遊びを終えずに）、回数は足されている（途中でやめた遊びも数える）', async () => {
    const { h, view } = await start({ mark: 'new', count: 9 });
    await view.unmount();
    await act(async () => undefined);
    expect(saves(h)).toBe(1);
    expect(lastSaved(h).cameraInvitation.playCount).toBe(10);
  });

  it('V4U4-BR3.4: 回数の保存が失敗しても、遊びは止まらず、画面の知らせも出ない（ログが 1 つ）', async () => {
    const h = makeHarness();
    h.settings.setRead({ status: 'ok', settings: settingsOf({ mark: 'new', count: 3, cameraOn: true }) });
    h.settings.failNextSave();
    jest.spyOn(AppState, 'addEventListener').mockImplementation(createU8AppState().addEventListener as never);
    await renderWithApp(
      <>
        <Probe />
        <PlayScreen />
      </>,
      h,
    );
    await act(async () => undefined);
    await advance(5_000);
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(screen.getByTestId('play-field')).toBeOnTheScreen();
    expect(h.spoken).toEqual([]);
    expect(h.log.count('save_failed_after_leave')).toBe(1);
  });
});

describe('V4U4-BR6.1: 許可を断られたとき（設定のカメラを OFF に戻す）', () => {
  it('V4U4-BR6.1: 断られた知らせが来ると、設定のカメラを OFF にする保存を 1 回だけ頼む。同じ遊びで何度知らせが来ても 1 回', async () => {
    const { h } = await start({ mark: 'new', count: 3, cameraOn: true });
    await act(async () => undefined);
    expect(saves(h)).toBe(1); // 回数
    await act(async () => lookHost.set(feed('denied')));
    await act(async () => undefined);
    expect(saves(h)).toBe(2);
    expect(lastSaved(h).playPreferences.cameraOn).toBe(false);
    expect(lastSaved(h).cameraInvitation).toEqual({ playCount: 4, legacyCameraUserMark: 'new' }); // 回数・印は変わらない
    await act(async () => lookHost.set(feed('denied')));
    await advance(2000);
    await act(async () => lookHost.set(feed('denied')));
    expect(saves(h)).toBe(2);
    expect(h.log.count('camera_off_by_denial')).toBe(1);
    expect(playNow().settings.playPreferences.cameraOn).toBe(false);
  });

  it('V4U4-BR6.1: 断られても、その回は遊びが続く（カメラなしで遊ぶ）。許可は頼み直さない', async () => {
    const { h } = await start({ mark: 'legacy', cameraOn: true });
    await act(async () => lookHost.set(feed('denied')));
    await advance(10_000);
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(lookHost.requests).toBe(1);
    expect(saves(h)).toBe(1); // 印「そう」は回数を足さないので、OFF の保存だけ
  });

  it('V4U4-BR6.1: OFF の保存が失敗しても、遊びは続く。画面の知らせは出ず、ログが 1 つ（ON のまま残り、次の遊びでまた頼む）', async () => {
    const h = makeHarness();
    h.settings.setRead({ status: 'ok', settings: settingsOf({ mark: 'legacy', cameraOn: true }) });
    h.settings.failNextSave(); // 印「そう」は回数を足さないので、最初の保存は OFF の頼み
    jest.spyOn(AppState, 'addEventListener').mockImplementation(createU8AppState().addEventListener as never);
    await renderWithApp(
      <>
        <Probe />
        <PlayScreen />
      </>,
      h,
    );
    await act(async () => lookHost.set(feed('denied')));
    await act(async () => undefined);
    await advance(5_000);
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(h.spoken).toEqual([]);
    expect(h.log.count('save_failed_after_leave')).toBe(1);
    expect(h.settings.saved).toEqual([]);
    expect(playNow().settings.playPreferences.cameraOn).toBe(true); // 保存できた最後の値（ON）に戻る
  });

  it('V4U4-BR6.3: カメラが使えない（unsupported）ときは、設定を変えず、保存もしない', async () => {
    const { h } = await start({ mark: 'legacy', cameraOn: true });
    await act(async () => lookHost.set(feed('unsupported')));
    await advance(5_000);
    expect(saves(h)).toBe(0);
    expect(playNow().settings.playPreferences.cameraOn).toBe(true);
    expect(h.log.count('camera_off_by_denial')).toBe(0);
  });

  it('V4U4-BR6.1: 許可が出て見分けが動いている（running）間は、OFF に戻さない', async () => {
    const { h } = await start({ mark: 'legacy', cameraOn: true });
    await act(async () => lookHost.set(feed('asking')));
    await act(async () => lookHost.set(running('visible', 'absent', Date.now())));
    await advance(3_000);
    expect(saves(h)).toBe(0);
    expect(playNow().settings.playPreferences.cameraOn).toBe(true);
  });

  it('V4U4-BR6.1: 使わない遊び（橋がない）には、断られた知らせが届かず、設定のカメラは OFF のまま（保存は回数だけ）', async () => {
    const { h } = await start({ mark: 'new', count: 3, cameraOn: false });
    await act(async () => lookHost.set(feed('denied')));
    await act(async () => undefined);
    expect(saves(h)).toBe(1);
    expect(h.log.count('camera_off_by_denial')).toBe(0);
  });
});

describe('V4U4-BR6.1: 読み合わせ（橋は設定を読まず・書かない）', () => {
  const strip = (text: string) => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

  it('V4U4-BR6.1: PlayLookBridge.tsx は、設定・AppState の部品を読まない（知らせを上へ渡すだけ）', () => {
    const source = strip(readFileSync(join(__dirname, '../../src/play/PlayLookBridge.tsx'), 'utf8'));
    for (const word of ['usePlay', 'AppStateProvider', 'updateSettings', 'setCameraOn', 'addPlayCount', '../settings']) expect(source).not.toContain(word);
    expect(source).toContain('onPermissionDenied');
  });

  it('V4U4-BR2.3: app/play.tsx は、カメラの有効を固定にしない（CAMERA_ENABLED を持たない）・古い入口（toPlayInput・preyItems）を使わない', () => {
    const source = strip(readFileSync(join(__dirname, '../../app/play.tsx'), 'utf8'));
    expect(source).not.toMatch(/CAMERA_ENABLED/);
    expect(source).not.toMatch(/toPlayInput|preyItems/);
    expect(source).toMatch(/enabled=\{start\.config\.useCamera\}/);
  });
});
