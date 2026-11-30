/**
 * UI スレッドへ渡ったあとの形（偽の写し）で、警告の入れ直し（bindNotes）を確かめる（N2・N4・前提 P1・GR13）。
 * worklet は使う関数を定義のときに取り込むので、bindNotes を見張りに替えられない。入れ直しの「結果」（どの持ち物が、どの物を指すか）で確かめる。
 */
import { NOTE_LABELS } from '../../src/prey/kinds/noteLabels';
import { createWorld, pointWorld, setBoredMultiplier, stepWorld, touchWorld } from '../../src/prey/engine/world';
import { drawWorld } from '../../src/prey/engine/drawWorld';
import type { World } from '../../src/prey/types';
import { copyWorldLikeUi } from '../helpers/copyWorldLikeUi';
import { installNotesProbe, probeControl } from '../helpers/notesProbe';
import { evenly, specsOf } from '../helpers/preyCounts';

/** 警告の 1 行の文（表 NOTE_LABELS の文 ＋ 受け取った値） */
const noted = (code: number, got: string): string => `${NOTE_LABELS[code]} 受け取った値=${got}`;

const tablet = { width: 1024, height: 768 };
const half = () => 0.5;

const OPERATIONS: [string, (w: World) => unknown][] = [
  ['stepWorld', (w) => stepWorld(w, tablet, 16, half)],
  ['touchWorld', (w) => touchWorld(w, { x: 500, y: 500 }, tablet, 16, half)],
  ['pointWorld', (w) => pointWorld(w, { x: 5, y: 5 }, 16, tablet)],
  ['drawWorld', (w) => drawWorld(w, 'dark', 16, tablet)],
  ['setBoredMultiplier', (w) => setBoredMultiplier(w, 1, 1)],
];

type Stacked = { own: { notes: unknown }; inner: { own: { notes: unknown }; inner: { notes: unknown } } };
/** notes を持つ持ち物（かぶせた種類は、外の部品の own・内の部品の own・いちばん中の状態）を、全部集める */
function holdersOf(w: World): unknown[] {
  const s = w.agents[0].state as Stacked;
  return [s.own.notes, s.inner.own.notes, s.inner.inner.notes];
}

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

function stackedWorld(shape: 'plain' | 'bare' | 'stacked' = 'stacked'): World {
  uninstall?.(); // 前に足した試しの種類を、先に外す（同じ id が 2 つ並ばないように）
  uninstall = installNotesProbe('notes-probe', shape).uninstall;
  return createWorld({ specs: specsOf({ 'notes-probe': 1 }), field: tablet, isTablet: true, now: 0, rand: half });
}

describe('警告の入れ直し N-i1〜N-i7 (N2, N4, 前提 P1, GR13)', () => {
  it('N-i1: in the copied world, none of the holders is the same object as world.warned.notes', () => {
    const w = copyWorldLikeUi(stackedWorld());
    for (const holder of holdersOf(w)) expect(holder).not.toBe(w.warned!.notes);
    expect(w.warned!.boundTo).toBeNull();
  });

  it.each(OPERATIONS)('N-i2: after the first call of %s, every holder (the parts and the innermost state) is the same object as world.warned.notes, and boundTo is notes', (_name, operation) => {
    const w = copyWorldLikeUi(stackedWorld());
    operation(w);
    for (const holder of holdersOf(w)) expect(holder).toBe(w.warned!.notes);
    expect(w.warned!.boundTo).toBe(w.warned!.notes);
  });

  it('N-i3: the second call does not bind again (a holder that was swapped is not written)', () => {
    const w = copyWorldLikeUi(stackedWorld());
    stepWorld(w, tablet, 16, half);
    const swapped = { swapped: true };
    (w.agents[0].state as Stacked).inner.inner.notes = swapped;
    stepWorld(w, tablet, 32, half);
    touchWorld(w, { x: 5, y: 5 }, tablet, 48, half);
    expect((w.agents[0].state as Stacked).inner.inner.notes).toBe(swapped);
  });

  it('N-i4: after binding, a probe that calls noteOnce makes one console.warn at the end of that operation, and count goes back to 0', () => {
    const w = copyWorldLikeUi(stackedWorld());
    stepWorld(w, tablet, 16, half); // 入れ直す（appear）
    probeControl.fire = true;
    probeControl.code = 21;
    probeControl.got = Number.NaN;
    warn.mockClear();
    stepWorld(w, tablet, 32, half);
    expect(warn.mock.calls.map((c) => c[0])).toEqual([noted(21, 'NaN')]);
    expect(w.warned!.notes.count).toBe(0);
    // 同じ code は、もう出ない
    stepWorld(w, tablet, 48, half);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('N-i5: a world copied again (a new world) has boundTo that is not notes, so it binds once more', () => {
    const first = copyWorldLikeUi(stackedWorld());
    stepWorld(first, tablet, 16, half);
    const second = copyWorldLikeUi(first);
    for (const holder of holdersOf(second)) expect(holder).not.toBe(second.warned!.notes);
    expect(second.warned!.boundTo).not.toBe(second.warned!.notes);
    stepWorld(second, tablet, 32, half);
    for (const holder of holdersOf(second)) expect(holder).toBe(second.warned!.notes);
  });

  it('N-i6: a state with no notes (the five kinds, a bare probe) is skipped without throwing, two parts both get it, and an own that is not an object does not throw', () => {
    // 今の 5 種類
    const five = copyWorldLikeUi(createWorld({ specs: specsOf(evenly(10)), field: tablet, isTablet: true, now: 0, rand: half }));
    for (const [, operation] of OPERATIONS) expect(() => operation(five)).not.toThrow();
    // notes を持たない試しの状態
    const bare = copyWorldLikeUi(stackedWorld('bare'));
    expect(() => stepWorld(bare, tablet, 16, half)).not.toThrow();
    expect((bare.agents[0].state as { notes?: unknown }).notes).toBeUndefined();
    // 部品を 2 つ重ねた種類は、2 つの own の両方に入る
    const stacked = copyWorldLikeUi(stackedWorld());
    stepWorld(stacked, tablet, 16, half);
    expect((stacked.agents[0].state as Stacked).own.notes).toBe(stacked.warned!.notes);
    expect((stacked.agents[0].state as Stacked).inner.own.notes).toBe(stacked.warned!.notes);
    // own が object でないとき（null・数）も、投げない
    for (const odd of [null, 3, 'x']) {
      const w = copyWorldLikeUi(stackedWorld());
      (w.agents[0].state as { own: unknown }).own = odd;
      expect(() => setBoredMultiplier(w, 1, 1)).not.toThrow(); // 動きの操作は呼ばず、入れ直しだけを起こす
      expect(w.warned!.boundTo).toBe(w.warned!.notes);
    }
  });

  it('N-i7: a world that was already bound and is copied once more is bound again, exactly once, and notes written after that are printed (GR13)', () => {
    const w1 = copyWorldLikeUi(stackedWorld());
    stepWorld(w1, tablet, 16, half); // 入れ直しの済んだ世界
    // JS のスレッドで読んで書き戻した（もう 1 回写した）世界
    const w2 = copyWorldLikeUi(w1);
    // (1) 写しの獲物の notes は、写しの warned.notes と同じ物でない
    for (const holder of holdersOf(w2)) expect(holder).not.toBe(w2.warned!.notes);
    // (2) 次の最初の操作で入れ直す（1 回だけ）
    stepWorld(w2, tablet, 32, half);
    // (3) notes を持つ持ち物すべてが、同じ物
    for (const holder of holdersOf(w2)) expect(holder).toBe(w2.warned!.notes);
    expect(w2.warned!.boundTo).toBe(w2.warned!.notes);
    // (4) まだ印のない code を noteOnce で書くと、その操作の終わりに console.warn が 1 回
    probeControl.fire = true;
    probeControl.code = 30;
    probeControl.got = 7;
    warn.mockClear();
    stepWorld(w2, tablet, 48, half);
    expect(warn.mock.calls.map((c) => c[0])).toEqual([noted(30, '7')]);
    // (5) 写さずにもう 1 回操作しても、入れ直さない
    const swapped = { swapped: true };
    (w2.agents[0].state as Stacked).own.notes = swapped;
    stepWorld(w2, tablet, 64, half);
    expect((w2.agents[0].state as Stacked).own.notes).toBe(swapped);
  });
});
