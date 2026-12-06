/**
 * UI スレッドと同じ形で、世界の操作を動かす見張り（BR7.3。ビルド 13 の落ちから）。
 * Jest の worklet は「ふつうの関数」なので、閉じ込みの取りこぼしが見えない。helpers/asUiRuntime.ts は、
 * worklet を、UI スレッドへ渡る文字（`__initData.code`）から作り直し、`this.__closure` を渡して動かす。
 * 世界を作るのは JS のスレッドの仕事（ふつうの関数のまま）。毎コマの操作だけを、UI スレッドの形で動かす。
 * 実機の確かめ用に一時に入れて消したコードには頼らない。試しの獲物は、helpers/notesProbe.ts の物を使う。
 */
import { NOTE_LABELS } from '../../src/prey/kinds/noteLabels';
import { createMouse, MOTION } from '../../src/prey/behaviors/toyMotion';
import { noteOnce } from '../../src/prey/behaviors/notes';
import { drawStill } from '../../src/prey/engine/drawStill';
import { drawWorld } from '../../src/prey/engine/drawWorld';
import { drainNotes } from '../../src/prey/engine/notes';
import { createWorld, pointWorld, setBoredMultiplier, setPreviewScales, stepWorld, touchWorld } from '../../src/prey/engine/world';
import { PREY_KIND_IDS } from '../../src/prey/kinds';
import type { World } from '../../src/prey/types';
import { asUiRuntime, createUiRuntime } from '../helpers/asUiRuntime';
import { copyWorldLikeUi } from '../helpers/copyWorldLikeUi';
import { installNotesProbe, probeControl } from '../helpers/notesProbe';
import { evenly, specsOf } from '../helpers/preyCounts';

/** 警告の 1 行の文（表 NOTE_LABELS の文 ＋ 受け取った値） */
const noted = (code: number, got: string): string => `${NOTE_LABELS[code]} 受け取った値=${got}`;

const tablet = { width: 1024, height: 768 };
const half = () => 0.5;
const STEP_MS = 16;

let warn: jest.SpyInstance;
let uninstall: (() => void) | null = null;
beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  uninstall?.();
  uninstall = null;
  probeControl.fire = false;
  jest.restoreAllMocks();
});

/** 世界の操作を、UI スレッドの形に作り直す（試しの種類を足したあと・試しの値を決めたあとに作る）。 */
function uiOperations() {
  return createUiRuntime().toUi({ stepWorld, touchWorld, pointWorld, drawWorld, setBoredMultiplier, setPreviewScales, drawStill, drainNotes });
}

// 自己確かめ用：引数の初めの値が閉じ込みの変数を読む worklet と、本体で読む worklet
const LIMIT = 5;
function withDefault(x: number, limit = LIMIT): number {
  'worklet';
  return x + limit;
}
function withBodyRead(x: number, limit?: number): number {
  'worklet';
  const used = limit ?? LIMIT;
  return x + used;
}

describe('BR7.3: UI スレッドの形で動かす見張り', () => {
  it('BR7.3: the checking tool finds a default value that reads a closure variable (it works in Jest, and fails the way the device does)', () => {
    expect(withDefault(1)).toBe(6); // Jest では、ふつうの関数なので動いてしまう
    expect(() => asUiRuntime(withDefault)(1)).toThrow(/LIMIT/);
    expect(asUiRuntime(withBodyRead)(1)).toBe(6); // 本体で読めば、UI スレッドの形でも動く
    expect(asUiRuntime(withDefault)(1, 2)).toBe(3); // 渡せば動く（落ちるのは、省いたときだけ）
  });

  it('BR7.3: drainNotes called without labels (the way leaveOperation calls it) works in the form of the UI thread', () => {
    const w = createWorld({ specs: specsOf({ string: 1 }), field: tablet, isTablet: true, now: 0, rand: half });
    noteOnce(w.warned!.notes, 4, 8);
    noteOnce(w.warned!.notes, 5, Number.NaN);
    asUiRuntime(drainNotes)(w);
    expect(warn.mock.calls.map((c) => c[0])).toEqual([noted(4, '8'), noted(5, 'NaN')]);
    expect(w.warned!.notes.count).toBe(0);
  });

  it('BR7.3: createMouse called without a size works in the form of the UI thread, and takes the first size of the mouse', () => {
    const mouse = asUiRuntime(createMouse)(0, half);
    expect(mouse.size).toBe(MOTION.mouseScale);
    expect(asUiRuntime(createMouse)(0, half, 1.5).size).toBe(1.5);
  });

  it('BR7.3: every kind in the catalog steps, get touched, are drawn, watch the finger and take the bored multiplier in the form of the UI thread, without throwing', () => {
    const ui = uiOperations();
    const w = createWorld({ specs: specsOf(evenly(30)), field: tablet, isTablet: true, now: 0, rand: half });
    let now = 0;
    for (let i = 0; i < 400; i += 1) {
      now += STEP_MS;
      expect(() => ui.stepWorld(w, tablet, now, half)).not.toThrow();
      if (i % 40 === 0) {
        ui.setBoredMultiplier(w, i % 80 === 0 ? 2 : 1, i % 80 === 0 ? 1.5 : 1);
        ui.pointWorld(w, { x: 100 + i, y: 300 }, now, tablet);
        ui.touchWorld(w, { x: 100 + i, y: 300 }, tablet, now, half);
      }
      if (i % 20 === 0) {
        for (const background of ['dark', 'light', 'sepia']) expect(ui.drawWorld(w, background, now, tablet)).toEqual({ __picture: true });
      }
    }
    // 出ている獲物が、いた（動きが UI スレッドの形で動いた）
    expect(w.agents.some((a) => a.phase === 'out')).toBe(true);
    // 知らない背景の警告は、世界ごとに 1 回
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('知らない背景'))).toHaveLength(1);
  });

  it('BR7.3: a preview world scales, steps and draws, and the still pictures of every kind are made, in the form of the UI thread', () => {
    const ui = uiOperations();
    const w = createWorld({
      specs: specsOf(evenly(5)),
      field: tablet,
      isTablet: true,
      now: 0,
      rand: half,
      preview: { boxWidth: 358, boxHeight: 160, motionVariant: 'full' },
    });
    for (let i = 1; i <= 100; i += 1) ui.stepWorld(w, { width: 1, height: 1 }, i * STEP_MS, half);
    ui.setPreviewScales(w, 'string', 2, 0.5);
    for (let i = 101; i <= 140; i += 1) ui.stepWorld(w, { width: 1, height: 1 }, i * STEP_MS, half);
    expect(ui.drawWorld(w, 'light', 2_000, { width: 1, height: 1 })).toEqual({ __picture: true });
    expect(w.agents.find((a) => a.kind === 'string')!.sizeScale).toBe(2);
    for (const kindId of PREY_KIND_IDS) {
      const picture = ui.drawStill({ kindId, boxWidth: 358, boxHeight: 160, background: 'dark', sizeScale: 1 });
      expect(picture).toEqual({ __picture: true });
    }
    expect(ui.drawStill({ kindId: 'snake', boxWidth: 358, boxHeight: 160, background: 'dark', sizeScale: 1 })).toBeNull();
  });

  it.each(['plain', 'stacked'] as const)(
    'BR7.3: a kind that writes a note in its motion (%s) prints the line at the end of the operation after the world was copied to the UI thread, in the form of the UI thread',
    (shape) => {
      uninstall = installNotesProbe('notes-probe', shape).uninstall;
      probeControl.fire = true;
      probeControl.code = 17;
      probeControl.got = Number.NaN;
      const ui = uiOperations(); // 試しの値を決めたあとに作る
      const w = copyWorldLikeUi(createWorld({ specs: specsOf({ 'notes-probe': 1 }), field: tablet, isTablet: true, now: 0, rand: half }));
      warn.mockClear();
      ui.stepWorld(w, tablet, STEP_MS, half); // 入れ直して、出る（appear）。ここで記録する
      expect(warn.mock.calls.map((c) => c[0])).toEqual([noted(17, 'NaN')]);
      expect(w.warned!.notes.count).toBe(0);
      ui.stepWorld(w, tablet, 2 * STEP_MS, half); // 同じ code は、もう出ない
      ui.touchWorld(w, { x: 100, y: 100 }, tablet, 3 * STEP_MS, half);
      expect(warn).toHaveBeenCalledTimes(1);
    },
  );

  it('BR7.3: a world copied to the UI thread twice (read and written back) is bound again, and prints a note with another code, in the form of the UI thread', () => {
    uninstall = installNotesProbe('notes-probe', 'stacked').uninstall;
    probeControl.fire = true;
    probeControl.code = 20;
    probeControl.got = Number.NaN;
    const ui = uiOperations();
    const first = copyWorldLikeUi(createWorld({ specs: specsOf({ 'notes-probe': 1 }), field: tablet, isTablet: true, now: 0, rand: half }));
    ui.stepWorld(first, tablet, STEP_MS, half);
    const second = copyWorldLikeUi(first); // JS のスレッドで読んで、書き戻した世界
    // 別の code（画面の確かめの③と同じ形）：UI スレッドの形の動きが、別の code を書く。書き戻しのあとも、入れ直されて、出る
    uninstall();
    uninstall = installNotesProbe('notes-probe', 'stacked').uninstall;
    probeControl.fire = true; // 外すと、止まるので、もう 1 回入れる
    probeControl.code = 21;
    const ui2 = uiOperations();
    warn.mockClear();
    ui2.stepWorld(second, tablet, 2 * STEP_MS, half);
    expect(warn.mock.calls.map((c) => c[0])).toEqual([noted(21, 'NaN')]);
  });

  it('BR7.3: every world operation of a world that is a plain literal (no warned) works in the form of the UI thread', () => {
    const ui = uiOperations();
    const w: World = { agents: [], ripples: [], lastNow: 0, pointer: null, boredMultiplier: { speed: 1, size: 1 }, touchBoostUntil: 0 };
    expect(() => {
      ui.stepWorld(w, tablet, 16, half);
      ui.touchWorld(w, { x: 1, y: 1 }, tablet, 32, half);
      ui.pointWorld(w, { x: 1, y: 1 }, 48);
      ui.setBoredMultiplier(w, 1, 1);
      ui.drawWorld(w, 'dark', 64, tablet);
    }).not.toThrow();
  });
});
