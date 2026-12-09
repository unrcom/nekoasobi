/**
 * U9 PT-12（確かめ用の表示：オフでは何も付かない。オンで窓が 1 つ出て 2 行）・PT-12-R11b（窓が開いたまま画面を離れたら `valid no` の 1 組）。
 * コマ数の測り（`PreviewFpsMeter.tsx`）は、動いている見本の数（SharedValue）だけを見る。コマは、テストが送る。
 */
import { act, render, screen } from '@testing-library/react-native';
import React from 'react';

import { parseFpsLines, type TallyWindow } from '../../../src/preySetup/fpsTally';
import { MEASURE_LINES } from '../../../src/preySetup/measureLines';
import { PreyOrderScreen } from '../../../src/screens/PreyOrderScreen';
import { PreySettingsScreen } from '../../../src/screens/PreySettingsScreen';
import { PreviewFpsMeter } from '../../../src/ui/PreviewFpsMeter';
import { resetFocus } from '../../helpers/u9/fakeFocus';
import { resetRig, rig } from '../../helpers/u9/previewRig';
import { setParams } from '../../helpers/u9/routerU9';
import { createRig, mountScreen, prepareEnv } from '../../helpers/u9/screens';

jest.mock('expo-router', () => require('../../helpers/u9/routerU9'));
jest.mock('react-native-reanimated', () => require('../../helpers/u9/previewRig').reanimatedMock());
jest.mock('react-native-worklets', () => require('../../helpers/u9/previewRig').workletsMock());
jest.mock('../../../src/prey/engine/world', () => require('../../helpers/u9/previewRig').worldModuleMock());
jest.mock('../../../src/prey/engine/drawWorld', () => require('../../helpers/u9/previewRig').drawWorldModuleMock());
jest.mock('../../../src/prey/engine/drawStill', () => require('../../helpers/u9/previewRig').drawStillModuleMock());
jest.mock('../../../src/preySetup/useScreenFocus', () => require('../../helpers/u9/fakeFocus'));

beforeEach(() => {
  prepareEnv();
  resetRig();
  resetFocus(true);
});
afterEach(() => jest.restoreAllMocks());

const send = async (ts: number) => act(async () => rig.frameCalls[rig.frameCalls.length - 1].cb({ timestamp: ts }));
/** 60 コマ／秒で、fromMs から toMs まで送る */
async function run(fromMs: number, toMs: number) {
  for (let ts = fromMs; ts <= toMs; ts += 1000 / 60) await send(ts);
}

async function mountMeter(over: { windowMs?: number | null; emit?: (l: string) => void; onWindow?: (w: TallyWindow) => void } = {}) {
  const count = { value: 0 };
  const lines: string[] = [];
  const windows: TallyWindow[] = [];
  const utils = await render(
    <PreviewFpsMeter
      screen="S7"
      label="previews"
      runningCount={count as never}
      preyCount={7}
      isTablet
      windowMs={over.windowMs ?? null}
      emit={over.emit ?? ((l) => void lines.push(l))}
      onWindow={over.onWindow ?? ((w) => void windows.push(w))}
    />,
  );
  return { count, lines, windows, utils };
}

describe('U9 PT-12: 確かめ用の表示（オフでは何も付かない）', () => {
  // 0.4.0 U3：S7 から動く見本（と、この測りの表示）がなくなった。測りの表示が残るのは S8 だけ（見本は 1 つ）
  it('U9 PT-12: オフのとき、コマ数の部品（useFrameCallback）が付かない。オンのときは 1 つ増える（動いている見本の数を書く SharedValue も、オンのときだけ渡される）。S8 の画面で確かめる', async () => {
    setParams({ kind: 'mouse' });
    const off = createRig();
    const a = await mountScreen(<PreySettingsScreen focusHandleOf={() => 3} />, off);
    const distinct = () => new Set(rig.frameCalls.map((c) => c.cb)).size;
    const withoutMeter = distinct();
    expect(withoutMeter).toBe(1); // 1 つの見本だけ
    expect(screen.queryByTestId('fps-meter-S8')).toBeNull();
    await a.unmount();
    resetRig();
    const on = createRig();
    on.flags.loaded = { cameraDebugOn: true };
    await mountScreen(<PreySettingsScreen focusHandleOf={() => 3} />, on);
    expect(screen.getByTestId('fps-meter-S8', { includeHiddenElements: true })).toBeTruthy();
    expect(distinct()).toBeGreaterThan(withoutMeter);
  });

  it('V4U3-BR1.5: 新しい S7（獲物の順番）は、動く見本も、コマ数の測りの表示も出さない（確かめ用の表示がオンでも）。コマの関数を 1 つも付けない', async () => {
    const on = createRig();
    on.flags.loaded = { cameraDebugOn: true };
    await mountScreen(<PreyOrderScreen focusHandleOf={() => 3} />, on);
    expect(rig.frameCalls).toHaveLength(0);
    expect(screen.queryByTestId('fps-meter-S7', { includeHiddenElements: true })).toBeNull();
    expect(screen.queryByTestId(/fps-meter/, { includeHiddenElements: true })).toBeNull();
  });

  it('U9 PT-12: オンで、見本が動いて止まると、窓が 1 つ出て、ログが 2 行（読み取りの形に合う）。画面の隅にも出る', async () => {
    const { count, lines, windows } = await mountMeter();
    count.value = 7;
    await run(16.7, 5_200);
    expect(lines).toHaveLength(0); // まだ窓が開いている
    count.value = 0;
    await send(5_300);
    expect(windows).toHaveLength(1);
    expect(lines).toHaveLength(2);
    const parsed = parseFpsLines(lines[0], lines[1]);
    expect(parsed).toMatchObject({ screen: 'S7', label: 'previews', prey: 7, floor: MEASURE_LINES.floorFps, valid: true });
    expect(windows[0].valid).toBe(true);
    expect(windows[0].avgFps).toBeGreaterThan(55);
    expect(screen.getByText(/\[fps\] S7 previews/, { includeHiddenElements: true })).toBeTruthy();
  });

  it('U9 PT-12: build が debug（Jest は __DEV__ が真）のとき、ログは build debug・pass no。release なら build release', async () => {
    const dev = await mountMeter();
    dev.count.value = 7;
    await run(16.7, 5_200);
    dev.count.value = 0;
    await send(5_300);
    expect(dev.lines[0]).toContain('S7 previews ');
    expect(dev.lines[0]).toContain('build debug');
    expect(dev.lines[1]).toContain('pass no');
    await dev.utils.unmount();
    const original = (globalThis as { __DEV__?: boolean }).__DEV__;
    (globalThis as { __DEV__?: boolean }).__DEV__ = false;
    try {
      resetRig();
      const rel = await mountMeter();
      rel.count.value = 7;
      await run(16.7, 5_200);
      rel.count.value = 0;
      await send(5_300);
      expect(rel.lines[0]).toContain('build release');
      expect(rel.lines[1]).toContain('valid yes pass yes');
    } finally {
      (globalThis as { __DEV__?: boolean }).__DEV__ = original;
    }
  });

  it('U9 PT-12: 出し口（emit）が投げても、結果・次の窓・見本の動きは変わらない', async () => {
    const seen: string[] = [];
    const { count, windows } = await mountMeter({
      emit: (l) => {
        seen.push(l);
        throw new Error('log failed');
      },
    });
    count.value = 7;
    await run(16.7, 5_200);
    count.value = 0;
    await send(5_300);
    expect(windows).toHaveLength(1);
    count.value = 7;
    await run(6_000, 11_200);
    count.value = 0;
    await send(11_300);
    expect(windows).toHaveLength(2); // 次の窓も出る
    expect(seen.length).toBeGreaterThanOrEqual(1);
  });

  it('U9 PT-12: S8 の窓は、窓の長さ（10 秒）に届いたら閉じる（動いたまま）', async () => {
    const { count, windows } = await mountMeter({ windowMs: 10_000 });
    count.value = 1;
    await run(16.7, 9_900);
    expect(windows).toHaveLength(0);
    await run(9_950, 10_100);
    expect(windows).toHaveLength(1);
    expect(windows[0].valid).toBe(true);
  });
});

describe('U9 PT-12-R11b: 窓が開いたまま画面を離れる', () => {
  it('U9 PT-12-R11b: valid no の 1 組が出る（記録が黙って失われない）。次に離れても、2 回は出ない', async () => {
    const { count, lines, windows, utils } = await mountMeter();
    count.value = 7;
    await run(16.7, 2_000);
    expect(windows).toHaveLength(0);
    await utils.unmount();
    expect(windows).toHaveLength(1);
    expect(windows[0].valid).toBe(false);
    expect(lines).toHaveLength(2);
    expect(parseFpsLines(lines[0], lines[1])).toMatchObject({ valid: false, pass: null }); // valid no の窓は pass n/a（参考で、合否に使わない）
    expect(lines[1]).toMatch(/valid no pass n\/a$/);
  });

  it('U9 PT-12-R11b: 窓が開いていなければ（見本が動いていない）、離れても何も出ない', async () => {
    const { lines, utils } = await mountMeter();
    await utils.unmount();
    expect(lines).toHaveLength(0);
  });
});
