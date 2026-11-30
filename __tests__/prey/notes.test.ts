import { noteOnce } from '../../src/prey/behaviors/notes';
import { drainNotes } from '../../src/prey/engine/notes';
import { createWorld, pointWorld, setBoredMultiplier, setPreviewScales, stepWorld, touchWorld } from '../../src/prey/engine/world';
import { drawWorld } from '../../src/prey/engine/drawWorld';
import { NOTE_LABELS } from '../../src/prey/kinds/noteLabels';
import type { World } from '../../src/prey/types';
import { copyWorldLikeUi } from '../helpers/copyWorldLikeUi';
import { installNotesProbe, probeControl } from '../helpers/notesProbe';
import { specsOf } from '../helpers/preyCounts';

/** 警告の 1 行の文（表 NOTE_LABELS の文 ＋ 受け取った値） */
const noted = (code: number, got: string): string => `${NOTE_LABELS[code]} 受け取った値=${got}`;

const tablet = { width: 1024, height: 768 };
const half = () => 0.5;

let warn: jest.SpyInstance;
let uninstall: (() => void) | null = null;
beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => {
  uninstall?.();
  uninstall = null;
  jest.restoreAllMocks();
});

function probeWorld(shape: 'plain' | 'bare' | 'stacked' = 'plain', preview = false): World {
  uninstall?.(); // 前に足した試しの種類を、先に外す（同じ id が 2 つ並ばないように）
  uninstall = installNotesProbe('notes-probe', shape).uninstall;
  return createWorld({
    specs: specsOf({ 'notes-probe': 1 }),
    field: tablet,
    isTablet: true,
    now: 0,
    rand: half,
    ...(preview ? { preview: { boxWidth: 358, boxHeight: 160, motionVariant: 'full' as const } } : {}),
  });
}

describe('警告の受け渡し N1〜N6 (NFR2.9, NFR11.2)', () => {
  it('N-a: drainNotes prints each recorded code once and sets count back to 0, and prints nothing when count is 0', () => {
    const w = probeWorld();
    const n = w.warned!.notes;
    noteOnce(n, 3, 1.5);
    noteOnce(n, 5, Number.NaN);
    expect(n.count).toBe(2);
    drainNotes(w, ['a', 'b', 'c', 'label3', 'e', 'label5']);
    expect(warn.mock.calls.map((c) => c[0])).toEqual(['label3 受け取った値=1.5', 'label5 受け取った値=NaN']);
    expect(n.count).toBe(0);
    warn.mockClear();
    drainNotes(w);
    expect(warn).not.toHaveBeenCalled();
  });

  it('N-a: drainNotes does not reset seen, so the same code never goes into the list again', () => {
    const w = probeWorld();
    const n = w.warned!.notes;
    noteOnce(n, 7, 1);
    drainNotes(w);
    expect(n.seen[0] & (1 << 7)).not.toBe(0);
    noteOnce(n, 7, 2);
    expect(n.count).toBe(0);
    noteOnce(n, 40, 2); // 32 以上の code は、2 つ目の印に入る
    expect(n.count).toBe(1);
    expect(n.seen[1] & (1 << (40 - 32))).not.toBe(0);
  });

  it('N-b: noteOnce keeps only one entry for the same code, and does not throw for null notes', () => {
    const w = probeWorld();
    const n = w.warned!.notes;
    noteOnce(n, 2, 10);
    noteOnce(n, 2, 20);
    expect(n.count).toBe(1);
    expect(n.codes[0]).toBe(2);
    expect(n.got[0]).toBe(10); // 初めの値が残る
    expect(() => noteOnce(null, 2, 1)).not.toThrow();
    expect(() => noteOnce(undefined, 2, 1)).not.toThrow();
    // 範囲の外の code・整数でない code は、何もしない
    for (const bad of [-1, 64, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) noteOnce(n, bad, 1);
    expect(n.count).toBe(1);
  });

  it('N-b: noteOnce does not make new arrays or objects (codes and got stay the same arrays)', () => {
    const w = probeWorld();
    const n = w.warned!.notes;
    const { seen, codes, got } = n;
    noteOnce(n, 9, 1);
    noteOnce(n, 10, 2);
    expect(n.seen).toBe(seen);
    expect(n.codes).toBe(codes);
    expect(n.got).toBe(got);
    expect([seen.length, codes.length, got.length]).toEqual([2, 64, 64]);
  });

  it('N-c: createWorld makes NoteSlots with seen of length 2, codes and got of length 64 filled with 0, count 0; two worlds have different ones', () => {
    const a = createWorld({ specs: specsOf({ string: 1 }), field: tablet, isTablet: true, now: 0, rand: half });
    const b = createWorld({ specs: specsOf({ string: 1 }), field: tablet, isTablet: true, now: 0, rand: half });
    const n = a.warned!.notes;
    expect(n.seen).toEqual([0, 0]);
    expect(n.codes).toEqual(Array(64).fill(0));
    expect(n.got).toEqual(Array(64).fill(0));
    expect(n.count).toBe(0);
    expect(a.warned!.boundTo).toBeNull();
    noteOnce(n, 1, 5);
    expect(b.warned!.notes).not.toBe(n);
    expect(b.warned!.notes.count).toBe(0);
    expect(a.warned).toMatchObject({ background: false, size: false, bored: false, input: false });
  });

  it('N-d: in a world made by createWorld, the notes of the state (and of the parts and the innermost state) are the same object as world.warned.notes; the still pose has null', () => {
    const plain = probeWorld('plain');
    expect((plain.agents[0].state as { notes: unknown }).notes).toBe(plain.warned!.notes);
    uninstall?.();
    const stacked = probeWorld('stacked');
    const outer = stacked.agents[0].state as { modifierId: string; inner: { modifierId: string; inner: { notes: unknown }; own: { notes: unknown } }; own: { notes: unknown } };
    expect(outer.own.notes).toBe(stacked.warned!.notes);
    expect(outer.inner.own.notes).toBe(stacked.warned!.notes);
    expect(outer.inner.inner.notes).toBe(stacked.warned!.notes);
    // 止まった形（stillPose）の notes は null
    const still = installNotesProbe('notes-probe-2', 'plain');
    try {
      expect((still.kind.stillPose({ bodySize: 1, field: tablet }) as { notes: unknown }).notes).toBeNull();
    } finally {
      still.uninstall();
    }
  });

  it.each([
    ['stepWorld', (w: World) => stepWorld(w, tablet, 16, half)],
    ['touchWorld', (w: World) => touchWorld(w, { x: 500, y: 500 }, tablet, 16, half)],
    ['pointWorld', (w: World) => pointWorld(w, { x: 5, y: 5 }, 16, tablet)],
    ['drawWorld', (w: World) => drawWorld(w, 'dark', 16, tablet)],
    ['setBoredMultiplier', (w: World) => setBoredMultiplier(w, 1, 1)],
  ])('N-e: %s binds first when boundTo is not notes, and drains at the end when count is not 0 (and not otherwise)', (_name, operation) => {
    // UI スレッドへ渡ったあとの形（偽の写し）：獲物の状態の notes は、世界の warned.notes と別の物で、boundTo は notes と同じ物でない
    // （worklet は使う関数を定義のときに取り込むので、bindNotes・drainNotes を見張りに替えられない。入れ直しと出すことの「結果」で確かめる）
    const w = copyWorldLikeUi(probeWorld());
    const stateOf = () => w.agents[0].state as { notes: unknown };
    expect(stateOf().notes).not.toBe(w.warned!.notes);
    // 最初：boundTo が notes と同じ物でないので入れ直す。count が 0 なので、何も出さない
    operation(w);
    expect(stateOf().notes).toBe(w.warned!.notes);
    expect(w.warned!.boundTo).toBe(w.warned!.notes);
    expect(warn).not.toHaveBeenCalled();
    // 2 回目：入れ直さない（状態の notes を別の物に替えても、書きかえられない）
    const other = { replaced: true };
    stateOf().notes = other;
    operation(w);
    expect(stateOf().notes).toBe(other);
    // 記録があれば、操作の終わりに出して、count を 0 に戻す
    noteOnce(w.warned!.notes, 4, 8);
    operation(w);
    expect(w.warned!.notes.count).toBe(0);
    expect(warn.mock.calls.map((c) => c[0])).toEqual([noted(4, '8')]);
  });

  it('N-e: setPreviewScales also binds first and drains at the end, and a probe kind that calls noteOnce in step prints one line at the end of that step', () => {
    const w = copyWorldLikeUi(probeWorld('plain', true));
    setPreviewScales(w, 'notes-probe', 1, 1);
    expect((w.agents[0].state as { notes: unknown }).notes).toBe(w.warned!.notes);
    noteOnce(w.warned!.notes, 6, 1);
    setPreviewScales(w, 'notes-probe', 1, 1);
    expect(w.warned!.notes.count).toBe(0);
    expect(warn.mock.calls.map((c) => c[0])).toEqual([noted(6, '1')]);
    warn.mockClear();

    // 試しの種類が、動きの操作の中で noteOnce を呼ぶと、操作の終わりに、console.warn が 1 回出て、count が 0 に戻る
    const play = probeWorld('plain');
    probeControl.fire = true;
    probeControl.code = 11;
    probeControl.got = Number.NaN;
    warn.mockClear();
    stepWorld(play, tablet, 16, half); // 出る（appear）。ここで 1 回記録
    expect(warn.mock.calls.filter((c) => String(c[0]).startsWith(NOTE_LABELS[11]))).toHaveLength(1);
    expect(play.warned!.notes.count).toBe(0);
    stepWorld(play, tablet, 32, half); // 同じ code は、もう出さない
    expect(warn.mock.calls.filter((c) => String(c[0]).startsWith(NOTE_LABELS[11]))).toHaveLength(1);
    probeControl.code = 12;
    stepWorld(play, tablet, 48, half); // 別の code は、1 回出る
    expect(warn.mock.calls.filter((c) => String(c[0]).startsWith(NOTE_LABELS[12]))).toHaveLength(1);
  });

  it('N-f: NOTE_LABELS has at most 64 names, the text is `${NOTE_LABELS[code]} 受け取った値=${show(got)}`, and odd values do not throw', () => {
    expect(NOTE_LABELS.length).toBeLessThanOrEqual(64);
    const w = probeWorld();
    const n = w.warned!.notes;
    noteOnce(n, 1, Number.NaN);
    noteOnce(n, 2, Number.POSITIVE_INFINITY);
    n.codes[n.count] = 3;
    n.got[n.count] = (() => 1) as unknown as number; // 値が関数でも、文を作るときに投げない
    n.count += 1;
    n.codes[n.count] = 4;
    n.got[n.count] = Symbol('s') as unknown as number;
    n.count += 1;
    expect(() => drainNotes(w, ['x', 'first', 'second'])).not.toThrow();
    expect(warn.mock.calls.map((c) => c[0])).toEqual([
      'first 受け取った値=NaN',
      'second 受け取った値=Infinity',
      'note#3 受け取った値=function', // 渡した表（3 つ）にない code は note#<code>
      'note#4 受け取った値=symbol',
    ]);
  });

  it('N-g: a prey that has not been touched has lastTouchedAt null (not NaN or -Infinity)', () => {
    const w = probeWorld();
    expect(w.agents[0].lastTouchedAt).toBeNull();
    const play = createWorld({ specs: specsOf({ string: 2, mouse: 1 }), field: tablet, isTablet: true, now: 0, rand: half });
    expect(play.agents.every((a) => a.lastTouchedAt === null)).toBe(true);
  });
});
