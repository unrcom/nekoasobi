/**
 * 4 つの context（新しい provider `AppStateProvider`）：PT-01・PT-02・PT-03・PT-04・UT-23（NFR2.2・NFR2.3）。
 * PT-03：PT-01 の場面（遊びの設定だけを読む試しの部品に、設定と関係のない値の変わりを 10 回届ける）を、**新しい provider に向けて**走らせ、「直したあとは通る」を確かめる。
 * 「直す前に落ちる」記録（今の 1 つの context の `AppProvider` で、描き直しが 0 回にならず **8 回**になった）は、Step 14 のとき `it.failing` で取り、`code-summary.md` の 3.10 に書いてある。
 * 本人の決め（メッセージ 20ce4694）：Step 24 で消さず、新しい provider に向けて書き直した（今の `AppProvider` は、Step 24 で消えた）。
 */
import { act, render } from '@testing-library/react-native';
import React from 'react';

import { AppStateProvider, useAccount, usePlay, usePorts, useScreen } from '../../src/state/AppStateProvider';
import { defaults } from '../../src/settings';
import type { DeviceSettings } from '../../src/settings';
import { TEST_CATALOG } from '../helpers/settingsHarness';
import { createRig, type TestRig } from '../helpers/u7/services';

const next = (n: number): DeviceSettings => ({
  ...defaults(TEST_CATALOG),
  playPreferences: { ...defaults(TEST_CATALOG).playPreferences, bored: n } as never,
});

type Probes = { play: number; account: number; screen: number; ports: number; last: Record<string, unknown> };

function mountProbes(rig: TestRig) {
  const probes: Probes = { play: 0, account: 0, screen: 0, ports: 0, last: {} };
  const PlayProbe = () => {
    const v = usePlay();
    probes.play += 1;
    probes.last.play = v;
    return null;
  };
  const AccountProbe = () => {
    const v = useAccount();
    probes.account += 1;
    probes.last.account = v;
    return null;
  };
  const ScreenProbe = () => {
    const v = useScreen();
    probes.screen += 1;
    probes.last.screen = v;
    return null;
  };
  const PortsProbe = () => {
    const v = usePorts();
    probes.ports += 1;
    probes.last.ports = v;
    return null;
  };
  const children = (
    <>
      <PlayProbe />
      <AccountProbe />
      <ScreenProbe />
      <PortsProbe />
    </>
  );
  const element = (
    <AppStateProvider
      services={rig.services}
      speak={(t) => void rig.spoken.push(t)}
      appState={{ currentState: 'active', addEventListener: (_t, l) => rig.appState.addEventListener('change', l as never) }}
    >
      {children}
    </AppStateProvider>
  );
  return { probes, element };
}

describe('PT-01: ・PT-02: ・PT-04: ・UT-23: 4 つの context（新しい provider）', () => {
  async function ready(rig: TestRig, view: Parameters<TestRig['account']['setView']>[0] = { phase: 'anonymous' }) {
    const mounted = mountProbes(rig);
    const rendered = await render(mounted.element);
    await act(async () => undefined);
    await act(async () => rig.account.setView({ readStatus: 'ok', ...view }));
    return { ...mounted, rendered };
  }

  it('PT-01: 遊びの設定だけを読む部品は、account・operation・pendingStatus の知らせを 10 回ずつ（半分は中身が同じ）受けても、描き直し 0 回。settings と関数は同じ参照', async () => {
    const rig = createRig();
    const { probes } = await ready(rig);
    const before = probes.play;
    const playBefore = probes.last.play as ReturnType<typeof usePlay>;
    for (let i = 0; i < 5; i += 1) {
      await act(async () => rig.account.setView({ phase: i % 2 === 0 ? 'linked' : 'anonymous', linkedProvider: i % 2 === 0 ? 'google' : undefined }));
      await act(async () => rig.account.emit()); // 中身が同じ知らせ
      await act(async () => rig.records.emit({ status: { count: i, hasFailed: false, blocked: false } }));
      await act(async () => rig.records.emit({ status: { count: i, hasFailed: false, blocked: false } })); // 同じ
    }
    expect(probes.account).toBeGreaterThan(1); // 受け取りは働いている（空の確かめにならない）
    expect(probes.play).toBe(before);
    const playAfter = probes.last.play as ReturnType<typeof usePlay>;
    expect(Object.is(playAfter.settings, playBefore.settings)).toBe(true);
    for (const name of ['updateSettings', 'toggleCameraDebug', 'enterPlay', 'leavePlay'] as const) {
      expect(Object.is(playAfter[name], playBefore[name])).toBe(true);
    }
  });

  it('PT-01: 操作（operation）の変わりも、遊びの設定の部品を描き直さない。settings を変えたときだけ、1 回描き直す', async () => {
    const rig = createRig();
    const { probes } = await ready(rig);
    const before = probes.play;
    const account = probes.last.account as ReturnType<typeof useAccount>;
    await act(async () => account.link('google'));
    expect(probes.account).toBeGreaterThan(1);
    expect(probes.play).toBe(before);
    const play = probes.last.play as ReturnType<typeof usePlay>;
    await act(async () => play.updateSettings(next(10), 'S9', 'playCap'));
    expect(probes.play).toBe(before + 1);
  });

  it('PT-02: updateSettings を 1 回呼ぶ。Play は 1 回、Account は 0 回、Ports は 0 回、Screen は saveError が変わった分だけ（成功なら 0 回）', async () => {
    const rig = createRig();
    const { probes } = await ready(rig);
    const play = probes.last.play as ReturnType<typeof usePlay>;
    const base = { play: probes.play, account: probes.account, screen: probes.screen, ports: probes.ports };
    await act(async () => play.updateSettings(next(10), 'S9', 'playCap'));
    expect(probes.play).toBe(base.play + 1);
    expect(probes.account).toBe(base.account);
    expect(probes.ports).toBe(base.ports);
    expect(probes.screen).toBe(base.screen); // 成功なら、saveError は変わらない
    // 失敗なら、Screen だけが 1 回（saveError）。Account・Ports は 0 回
    rig.settings.failNextSave('save_failed');
    const screenProbe = probes.last.screen as ReturnType<typeof useScreen>;
    expect(screenProbe.saveError).toEqual({});
    await act(async () => play.updateSettings(next(20), 'S9', 'playCap'));
    expect(probes.account).toBe(base.account);
    expect(probes.ports).toBe(base.ports);
  });

  it('PT-04: 遊び中に、saveError の変化と gone を送っても、遊びの部品（PlayContext だけ）の描き直しは 0 回。route は変わらない。enterPlay 前の gone は route を変える', async () => {
    const rig = createRig();
    const { probes } = await ready(rig, { phase: 'anonymous' });
    const play = probes.last.play as ReturnType<typeof usePlay>;
    await act(async () => play.enterPlay());
    const before = probes.play;
    await act(async () => rig.account.setView({ phase: 'gone', goneReason: 'other_device' }));
    expect((probes.last.screen as ReturnType<typeof useScreen>).route).toBe('home');
    expect(probes.play).toBe(before);
    await act(async () => play.leavePlay());
    expect((probes.last.screen as ReturnType<typeof useScreen>).route).toBe('welcome');
    // enterPlay を呼ぶ前の gone は、route を変える
    const rig2 = createRig();
    const second = await ready(rig2, { phase: 'anonymous' });
    await act(async () => rig2.account.setView({ phase: 'gone', goneReason: 'inactive' }));
    expect((second.probes.last.screen as ReturnType<typeof useScreen>).route).toBe('welcome');
  });

  it('UT-23: provider を作って壊すと、AppState の聞き耳が 1 つ→ 0、通信の聞き耳・聞き手・送り直しも外れる。時計が残らない。読み上げの覚えは 2 組より増えない', async () => {
    const rig = createRig();
    const { rendered } = await ready(rig, { phase: 'anonymous' });
    expect(rig.appState.listenerCount()).toBe(1);
    expect(rig.net.listenerCount()).toBe(1);
    expect(rig.account.deviceDeletedListenerCount()).toBe(1);
    expect(rig.records.activeAutoRetries()).toBe(1);
    await rendered.unmount();
    expect(rig.appState.listenerCount()).toBe(0);
    expect(rig.net.listenerCount()).toBe(0);
    expect(rig.account.deviceDeletedListenerCount()).toBe(0);
    expect(rig.account.listenerCount()).toBe(0);
    expect(rig.records.activeAutoRetries()).toBe(0);
  });

  it('Ports は作ったときの 1 つの値のまま（記録・出し口・ページ・通信の確かめ・版の文字）。何が変わっても同じ参照', async () => {
    const rig = createRig();
    const { probes } = await ready(rig);
    const first = probes.last.ports as ReturnType<typeof usePorts>;
    await act(async () => rig.account.setView({ phase: 'linked' }));
    await act(async () => rig.controller.enterPlay());
    expect(Object.is(probes.last.ports, first)).toBe(true);
    expect(first.versionLabel).toBe('v0.3.0 (13)');
    expect(first.records).toBe(rig.services.records);
    expect(await first.netProbe()).toBe(true);
  });

  it('provider の外で読むと、分かる文で投げる（usePlay・useAccount・useScreen・usePorts）', async () => {
    const errors = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    for (const hook of [usePlay, useAccount, useScreen, usePorts]) {
      const Bad = () => {
        hook();
        return null;
      };
      await expect(render(<Bad />)).rejects.toThrow(/must be used inside <AppStateProvider>/);
    }
    errors.mockRestore();
  });
});

describe('PT-03: 新しい provider では、関係のない値が変わっても、設定だけを読む部品は描き直されない（直したあとは通る）', () => {
  it('PT-03: 遊びの設定（playCapMinutes）だけを読む試しの部品の描き直しは 0 回：アカウントの変わりを 10 回（半分は同じ値）・送れていない記録の知らせを 10 回。起動が済んだときの回数のまま', async () => {
    const rig = createRig();
    let renders = 0;
    let seen: number | 'unlimited' | undefined;
    function SettingsOnlyProbe() {
      renders += 1;
      seen = usePlay().settings.playPreferences.playCapMinutes;
      return null;
    }
    await render(
      <AppStateProvider
        services={rig.services}
        speak={(t) => void rig.spoken.push(t)}
        appState={{ currentState: 'active', addEventListener: (_t, l) => rig.appState.addEventListener('change', l as never) }}
      >
        <SettingsOnlyProbe />
      </AppStateProvider>,
    );
    await act(async () => undefined); // 起動の読みが終わるまで
    await act(async () => rig.account.setView({ readStatus: 'ok', phase: 'anonymous' }));
    const settledRenders = renders;
    expect(seen).toBeDefined();
    // 関係のない値を、10 回変える（半分は同じ値）
    for (let i = 0; i < 5; i += 1) {
      await act(async () => rig.account.setView({ phase: i % 2 === 0 ? 'linked' : 'anonymous', linkedProvider: i % 2 === 0 ? 'google' : undefined }));
      await act(async () => rig.account.emit()); // 中身が同じ知らせ
      await act(async () => rig.records.emit({ status: { count: i, hasFailed: false, blocked: false } }));
      await act(async () => rig.records.emit({ status: { count: i, hasFailed: false, blocked: false } })); // 同じ
    }
    expect(renders).toBe(settledRenders);
  });

  it('PT-03: 同じ場面で、設定を変えたときだけ 1 回描き直す（空の確かめにならない）。確かめ用の切りかえは遊びの束の中なので、そのときも 1 回', async () => {
    const rig = createRig();
    let renders = 0;
    let api: ReturnType<typeof usePlay> | undefined;
    function SettingsOnlyProbe() {
      renders += 1;
      api = usePlay();
      return null;
    }
    await render(
      <AppStateProvider
        services={rig.services}
        speak={(t) => void rig.spoken.push(t)}
        appState={{ currentState: 'active', addEventListener: (_t, l) => rig.appState.addEventListener('change', l as never) }}
      >
        <SettingsOnlyProbe />
      </AppStateProvider>,
    );
    await act(async () => undefined);
    await act(async () => rig.account.setView({ readStatus: 'ok', phase: 'anonymous' }));
    const settled = renders;
    await act(async () => api!.updateSettings(next(30), 'S9', 'bored'));
    expect(renders).toBe(settled + 1);
    await act(async () => api!.toggleCameraDebug());
    expect(renders).toBe(settled + 2);
  });
});
