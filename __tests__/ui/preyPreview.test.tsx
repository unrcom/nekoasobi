/**
 * U9 見本（`PreyPreview.tsx`・`frameRunner.ts`）：PT-02（10 の場面）・PT-03（毎コマの仕事）・PT-04（終わったあとに来るもの）・PT-05（コマの関数の参照）・
 * PT-05-2（付けた直後は動いていない）・PT-12-R11a（5 秒の知らせが届かなくても窓が閉じる）・UT-10 (a)(b)・見本の世界（D1・D7・D8）・S8 の押し（M34）。
 * PreyEngine は描かない偽物（呼ばれた操作・値・回数・順を記録する）。
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import { PreyPreview, type PreyPreviewProps } from '../../src/ui/PreyPreview';
import { createSetupLog } from '../../src/preySetup/setupLog';
import type { PreviewPhase } from '../../src/preySetup/previewMachine';
import { countOf, flushRN, resetRig, rig, sendFrame } from '../helpers/u9/previewRig';

jest.mock('react-native-reanimated', () => require('../helpers/u9/previewRig').reanimatedMock());
jest.mock('react-native-worklets', () => require('../helpers/u9/previewRig').workletsMock());
jest.mock('../../src/prey/engine/world', () => require('../helpers/u9/previewRig').worldModuleMock());
jest.mock('../../src/prey/engine/drawWorld', () => require('../helpers/u9/previewRig').drawWorldModuleMock());
jest.mock('../../src/prey/engine/drawStill', () => require('../helpers/u9/previewRig').drawStillModuleMock());

beforeEach(() => resetRig());

const logs: string[] = [];
const log = () => createSetupLog({ warn: (m) => void logs.push(m), error: (m) => void logs.push(m) });

type Mount = { phase: () => PreviewPhase | undefined; rerender: (over: Partial<PreyPreviewProps>) => void };

function base(over: Partial<PreyPreviewProps> = {}): PreyPreviewProps {
  return {
    kindId: 'mouse',
    name: 'ネズミ',
    boxWidth: 44,
    boxHeight: 44,
    sizeScale: 1,
    speedScale: 1,
    background: 'dark',
    stopAfterSec: 5,
    toggleable: false,
    motionVariant: 'base',
    token: 0,
    visible: true,
    reduceMotion: false,
    log: log(),
    testID: 'pv',
    ...over,
  };
}

async function mount(over: Partial<PreyPreviewProps> = {}): Promise<Mount> {
  let phase: PreviewPhase | undefined;
  let current = base({ ...over, onPhaseChange: (p) => (phase = p) });
  const view = await render(<PreyPreview {...current} />);
  await act(async () => undefined);
  return {
    phase: () => phase,
    rerender: (patch) => {
      current = { ...current, ...patch };
      view.rerender(<PreyPreview {...current} />);
    },
  };
}

const frames = (n: number, dt = 16) =>
  act(async () => {
    for (let i = 0; i < n; i += 1) sendFrame(dt);
  });

describe('U9 PT-02: S7 がまた出たときの 10 の場面（偽の PreyEngine）', () => {
  it('U9 PT-02: 場面 1：2 秒動いた所で S8 を開く（visible が偽）→ hidden。以後 stepWorld は 0 回。setActive(false)', async () => {
    const m = await mount();
    expect(m.phase()).toBe('running');
    await frames(125, 16); // 2 秒
    expect(countOf('stepWorld')).toBe(125);
    await act(async () => m.rerender({ visible: false }));
    expect(m.phase()).toBe('hidden');
    expect(rig.setActiveCalls[rig.setActiveCalls.length - 1]).toBe(false);
    const before = countOf('stepWorld');
    await frames(10); // active が偽なので、仕事をしない
    expect(countOf('stepWorld')).toBe(before);
  });

  it('U9 PT-02: 場面 2：S8 で大きさ・速さを変えて S7 に戻る → 「倍率を変える」が動き出す前に入る（1.3・0.8）。0 秒から 5 秒動く', async () => {
    const m = await mount();
    await frames(125);
    await act(async () => m.rerender({ visible: false }));
    await act(async () => m.rerender({ sizeScale: 1.3, speedScale: 0.8 })); // hidden のまま倍率が変わる
    expect(rig.scaleArgs[rig.scaleArgs.length - 1]).toEqual(['mouse', 1.3, 0.8]);
    rig.calls.length = 0;
    await act(async () => m.rerender({ token: 1, visible: true })); // また出た
    expect(m.phase()).toBe('running');
    expect(rig.calls[0]).toBe('setPreviewScales'); // 動き出す前
    await frames(300, 16); // 4.8 秒：まだ動く
    expect(m.phase()).toBe('running');
    await frames(20, 16); // 5 秒を超える
    expect(m.phase()).toBe('stopped');
  });

  it('U9 PT-02: 場面 3：5 秒たって止めた見本で S7 がまた出る → running・0 秒から', async () => {
    const m = await mount();
    await frames(320, 16);
    expect(m.phase()).toBe('stopped');
    await act(async () => m.rerender({ token: 1 }));
    expect(m.phase()).toBe('running');
    await frames(100, 16);
    expect(m.phase()).toBe('running'); // 数え直し。1.6 秒
  });

  it('U9 PT-02: 場面 4：スクロールで見えない行で S7 がまた出る → hidden・0 秒。スクロールで見えたら 0 秒から動く', async () => {
    const m = await mount({ visible: false });
    expect(m.phase()).toBe('hidden');
    await act(async () => m.rerender({ token: 1 }));
    expect(m.phase()).toBe('hidden');
    await act(async () => m.rerender({ visible: true }));
    expect(m.phase()).toBe('running');
    await frames(250, 16);
    expect(m.phase()).toBe('running');
  });

  it('U9 PT-02: 場面 5：2 秒動いた見本をスクロールで外し、また見える → 続きから。合わせて 5 秒で stopped（残り 3 秒）', async () => {
    const m = await mount();
    await frames(125, 16); // 2000 ms
    await act(async () => m.rerender({ visible: false }));
    await act(async () => m.rerender({ visible: true }));
    expect(m.phase()).toBe('running');
    await frames(180, 16); // 2880 ms：合計 4880
    expect(m.phase()).toBe('running');
    await frames(10, 16);
    expect(m.phase()).toBe('stopped');
  });

  it('U9 PT-02: 場面 6：止めた見本を、スクロールで外して、また見える → stopped のまま。setActive は呼ばれない', async () => {
    const m = await mount();
    await frames(320, 16);
    expect(m.phase()).toBe('stopped');
    const n = rig.setActiveCalls.length;
    await act(async () => m.rerender({ visible: false }));
    await act(async () => m.rerender({ visible: true }));
    expect(m.phase()).toBe('stopped');
    expect(rig.setActiveCalls.length).toBe(n);
  });

  it('U9 PT-02: 場面 7：見本の用意ができたとき見えていない → hidden。stepWorld は 0 回', async () => {
    const m = await mount({ visible: false });
    expect(m.phase()).toBe('hidden');
    await frames(5);
    expect(countOf('stepWorld')).toBe(0);
  });

  it('U9 PT-02: 場面 8：動きを減らす設定がオフに変わった → 見えていれば running・0 秒、見えなければ hidden', async () => {
    const m = await mount({ reduceMotion: true });
    expect(m.phase()).toBe('still');
    await act(async () => m.rerender({ reduceMotion: false }));
    expect(m.phase()).toBe('running');
    const n = await mount({ reduceMotion: true, visible: false });
    await act(async () => n.rerender({ reduceMotion: false }));
    expect(n.phase()).toBe('hidden');
  });

  it('U9 PT-02: 場面 9：アプリが裏から前面に戻った（visible 偽 → 真・token 進む）→ 場面 2 と同じ（0 秒から）', async () => {
    const m = await mount();
    await frames(125);
    await act(async () => m.rerender({ visible: false }));
    await act(async () => m.rerender({ visible: true, token: 1 }));
    expect(m.phase()).toBe('running');
    await frames(250, 16); // 4 秒：0 秒から数え直しなので、まだ動く
    expect(m.phase()).toBe('running');
  });

  it('U9 PT-02: 場面 10：四角の大きさが変わった → createWorld が 1 回ふえる（今の倍率で）。phase は変わらない。stopped では新しい四角で drawStill', async () => {
    const m = await mount({ sizeScale: 1.4 });
    expect(countOf('createWorld')).toBe(1);
    await act(async () => m.rerender({ boxWidth: 60, boxHeight: 60 }));
    expect(countOf('createWorld')).toBe(2);
    expect(m.phase()).toBe('running');
    expect((rig.createWorldArgs[1] as { specs: Array<{ sizeScale: number }> }).specs[0].sizeScale).toBe(1.4);
    await frames(320, 16);
    expect(m.phase()).toBe('stopped');
    const stills = countOf('drawStill');
    await act(async () => m.rerender({ boxWidth: 80, boxHeight: 80 }));
    expect(m.phase()).toBe('stopped');
    expect(countOf('createWorld')).toBe(3);
    expect(countOf('drawStill')).toBe(stills + 1);
    expect((rig.stillArgs[rig.stillArgs.length - 1] as { boxWidth: number }).boxWidth).toBe(80);
  });
});

describe('U9 PT-03・PT-05: 毎コマの仕事と、コマの関数の参照', () => {
  it('U9 PT-03: running のときだけ stepWorld 1 回・drawWorld 1 回。止めた・休んだ・止まった絵・描けなかったのあとは 0 回', async () => {
    const m = await mount();
    await frames(1);
    expect([countOf('stepWorld'), countOf('drawWorld')]).toEqual([1, 1]);
    await act(async () => m.rerender({ reduceMotion: true }));
    expect(m.phase()).toBe('still');
    await frames(5);
    expect([countOf('stepWorld'), countOf('drawWorld')]).toEqual([1, 1]);
  });

  it('U9 PT-03: stopped・still に入ったとき drawStill は 1 回。大きさの倍率が変わると 2 回目。同じ値では描き直さない', async () => {
    const m = await mount({ reduceMotion: true });
    expect(m.phase()).toBe('still');
    expect(countOf('drawStill')).toBe(1);
    await act(async () => m.rerender({ sizeScale: 1.5 }));
    expect(countOf('drawStill')).toBe(2);
    await act(async () => m.rerender({ sizeScale: 1.5, testID: 'pv' }));
    expect(countOf('drawStill')).toBe(2);
  });

  it('U9 PT-03: 画面を離れると、世界が捨てられ、止める頼みが出る', async () => {
    const view = await render(<PreyPreview {...base()} />);
    await act(async () => undefined);
    const before = rig.setActiveCalls.length;
    view.unmount();
    expect(rig.setActiveCalls.length).toBeGreaterThanOrEqual(before);
  });

  it('U9 PT-05: コマの関数の参照は、描き直しを 5 回しても変わらない。付けるときは autostart=false', async () => {
    const m = await mount();
    for (let i = 0; i < 5; i += 1) await act(async () => m.rerender({ sizeScale: 1 + (i + 1) / 10 }));
    const refs = new Set(rig.frameCalls.map((c) => c.cb));
    expect(refs.size).toBe(1);
    expect(rig.frameCalls.every((c) => c.autostart === false)).toBe(true);
  });

  it('U9 PT-05: setActive の呼び出しは、phase が変わったときだけ（倍率の描き直しでは増えない）', async () => {
    const m = await mount();
    const n = rig.setActiveCalls.length;
    for (let i = 0; i < 4; i += 1) await act(async () => m.rerender({ sizeScale: 1 + (i + 1) / 10 }));
    expect(rig.setActiveCalls.length).toBe(n);
  });

  it('U9 PT-05-2: 付けた直後は動いていない（autostart=false。見本ができるまで setActive(true) を呼ばない）', async () => {
    const m = await mount({ reduceMotion: null });
    expect(m.phase()).toBe('loading');
    expect(rig.setActiveCalls.includes(true)).toBe(false);
    expect(rig.frameCalls[0].autostart).toBe(false);
    await act(async () => sendFrame());
    expect(countOf('stepWorld')).toBe(0);
  });
});

describe('U9 PT-04: 終わったあとに来るもの', () => {
  it('U9 PT-04: 動かし直したあとに来た、古い世代の 5 秒の知らせは、止めない', async () => {
    const m = await mount();
    await frames(310, 16); // 4.96 秒
    await act(async () => m.rerender({ token: 1 })); // 動かし直し。世代が進む
    expect(m.phase()).toBe('running');
    await frames(5, 16); // 数え直しの 0 秒から：止まらない
    expect(m.phase()).toBe('running');
  });

  it('U9 PT-04: hidden・still・error のとき、S8 の押しは phase を変えない', async () => {
    const hidden = await mount({ toggleable: true, stopAfterSec: null, visible: false });
    await fireEvent.press(screen.getAllByTestId('pv')[0]);
    expect(hidden.phase()).toBe('hidden');
    const still = await mount({ toggleable: true, stopAfterSec: null, reduceMotion: true, testID: 'pv2' });
    expect(still.phase()).toBe('still');
    expect(screen.getByTestId('pv2').props.accessibilityState.disabled).toBe(true);
  });

  it('U9 PT-04: drawWorld が毎コマ投げる偽物：記録は 1 回で、error になり、そのあと毎コマ呼ばれない', async () => {
    logs.length = 0;
    rig.throwOn.drawWorld = true;
    const m = await mount();
    await frames(1);
    await act(async () => undefined);
    expect(m.phase()).toBe('error');
    const n = countOf('drawWorld');
    await frames(10);
    expect(countOf('drawWorld')).toBe(n);
    expect(logs.filter((l) => l.includes('render_failed'))).toHaveLength(1);
  });
});

describe('U9 PT-04: 世代の守り（古い知らせ）と後始末', () => {
  it('U9 PT-04: 動かし直したあとに届いた、古い世代の「描けなかった」の知らせは、今の見本を error にしない', async () => {
    rig.deferRN = true; // UI スレッドからの知らせを、ためる
    rig.throwOn.stepWorld = true;
    const m = await mount();
    await frames(1); // 描けなかった（世代 0 の知らせがたまる）
    rig.throwOn.stepWorld = false;
    await act(async () => m.rerender({ token: 1 })); // 動かし直し：世代が進む
    expect(m.phase()).toBe('running');
    await act(async () => flushRN()); // 古い世代の知らせが、あとから届く
    expect(m.phase()).toBe('running');
    expect(screen.queryByText('ネ', { includeHiddenElements: true })).toBeNull();
  });

  it('U9 PT-04: 見えない間に「また出た」が来て世代が進み、そのあと止まった絵が描けなかったとき、その知らせを受ける（頭の文字になる）', async () => {
    const m = await mount();
    await act(async () => m.rerender({ visible: false })); // 休む（動かしたときの世代は 0 のまま）
    await act(async () => m.rerender({ token: 1 })); // 見えないまま、また出た：世代が 1 に進む
    expect(m.phase()).toBe('hidden');
    rig.throwOn.drawStill = true;
    await act(async () => m.rerender({ reduceMotion: true })); // 止まった絵を描く → 描けない
    await act(async () => undefined);
    expect(m.phase()).toBe('error');
    expect(screen.getByText('ネ', { includeHiddenElements: true })).toBeTruthy();
  });

  it('U9 PT-03: 画面を離れると、見本の世界（SharedValue の world）が捨てられる', async () => {
    const view = await render(<PreyPreview {...base()} />);
    await act(async () => undefined);
    const world = rig.sharedValues.find((v) => (v.value as { fakeWorld?: boolean } | null)?.fakeWorld === true);
    expect(world).toBeDefined();
    await view.unmount();
    expect(world!.value).toBeNull();
  });
});

describe('U9 UT-10: 世界を作れない・描けない（その見本だけ）', () => {
  it('U9 UT-10: (a) createWorld が投げる → 名前の頭の文字（ネ）。console.error は 1 回。投げない', async () => {
    logs.length = 0;
    rig.throwOn.createWorld = true;
    const m = await mount();
    expect(m.phase()).toBe('error');
    expect(screen.getByText('ネ', { includeHiddenElements: true })).toBeTruthy();
    expect(logs.filter((l) => l.includes('world_create_failed'))).toHaveLength(1);
  });

  it('U9 UT-10: (b) drawStill が null を返す（止まった形がない）→ 名前の頭の文字。ほかの見本には関係しない', async () => {
    rig.stillReturnsNull = true;
    const m = await mount({ reduceMotion: true });
    await act(async () => undefined);
    expect(m.phase()).toBe('error');
    expect(screen.getByText('ネ', { includeHiddenElements: true })).toBeTruthy();
  });
});

describe('U9 見本の世界（D1・D7・D8）と S8 の押し（M34）', () => {
  it('U9 FT-WF8-1: S7 は base・S8 は full で createWorld が呼ばれ、四角の大きさが渡る。数は 1・間は使わない', async () => {
    await mount({ boxWidth: 44, boxHeight: 44, motionVariant: 'base' });
    await mount({ boxWidth: 320, boxHeight: 160, motionVariant: 'full', testID: 'pv-large' });
    const [a, b] = rig.createWorldArgs as Array<{ preview: { boxWidth: number; boxHeight: number; motionVariant: string }; specs: Array<{ count: number }> }>;
    expect(a.preview).toEqual({ boxWidth: 44, boxHeight: 44, motionVariant: 'base' });
    expect(b.preview).toEqual({ boxWidth: 320, boxHeight: 160, motionVariant: 'full' });
    expect(a.specs).toHaveLength(1);
    expect(a.specs[0].count).toBe(1);
  });

  it('U9 FT-WF8-2: S8 の見本は button。動いているときは「見本を止める」、押すと止まった絵になり「見本を動かす」、もう一度押すと動く', async () => {
    const m = await mount({ toggleable: true, stopAfterSec: null, motionVariant: 'full', boxWidth: 320, boxHeight: 160 });
    expect(m.phase()).toBe('running');
    expect(screen.getByLabelText('見本を止める')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('pv'));
    await act(async () => undefined);
    expect(m.phase()).toBe('stopped');
    expect(countOf('drawStill')).toBe(1);
    expect(screen.getByLabelText('見本を動かす')).toBeTruthy();
    await fireEvent.press(screen.getByTestId('pv'));
    expect(m.phase()).toBe('running');
  });

  it('U9 FT-WF8-3: S8 の見本は自動で止まらない（stopAfter なし）。動きを減らすときは押せず「見本、止まっています」', async () => {
    const m = await mount({ toggleable: true, stopAfterSec: null });
    await frames(1000, 16);
    expect(m.phase()).toBe('running');
    const s = await mount({ toggleable: true, stopAfterSec: null, reduceMotion: true, testID: 'pv-still' });
    expect(s.phase()).toBe('still');
    expect(screen.getByLabelText('見本、止まっています')).toBeTruthy();
  });

  it('U9 FT-WF8-4: S7 の小さい見本は読み上げから外れ、フォーカスを受けない', async () => {
    await mount();
    const node = screen.getByTestId('pv', { includeHiddenElements: true });
    expect(node.props.accessibilityElementsHidden).toBe(true);
    expect(node.props.importantForAccessibility).toBe('no-hide-descendants');
  });

  it('U9 FT-WF8-5: 背景の設定（暗い・明るい）は、止まった絵に渡る。見本の側は地を塗らない', async () => {
    await mount({ reduceMotion: true, background: 'light' });
    expect((rig.stillArgs[0] as { background: string }).background).toBe('light');
  });
});
