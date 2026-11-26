import { createWorld } from '../../src/prey/engine/world';
import { copyWorldLikeUi } from '../helpers/copyWorldLikeUi';
import { installNotesProbe } from '../helpers/notesProbe';
import { specsOf } from '../helpers/preyCounts';

const tablet = { width: 1024, height: 768 };

describe('偽の写し（テストの道具）', () => {
  it('N-i1: in the copy, the notes of a prey state is not the same object as world.warned.notes (the copy really separates them)', () => {
    const { uninstall } = installNotesProbe();
    try {
      const w = createWorld({ specs: specsOf({ 'notes-probe': 1 }), field: tablet, isTablet: true, now: 0, rand: () => 0.5 });
      const state = w.agents[0].state as { notes: unknown };
      expect(state.notes).toBe(w.warned!.notes); // 作った世界（JS のスレッドの形）では、同じ物
      const copy = copyWorldLikeUi(w);
      expect((copy.agents[0].state as { notes: unknown }).notes).not.toBe(copy.warned!.notes);
      expect((copy.agents[0].state as { notes: unknown }).notes).toEqual(copy.warned!.notes); // 中身は同じ
    } finally {
      uninstall();
    }
  });

  it('copies an object that appears in two places into two different objects', () => {
    const shared = { n: 1 };
    const copy = copyWorldLikeUi({ a: shared, b: [shared, shared] });
    expect(copy.a).toEqual(shared);
    expect(copy.a).not.toBe(shared);
    expect(copy.b[0]).not.toBe(copy.b[1]);
    expect(copy.b[0]).not.toBe(copy.a);
  });

  it('uses the same function, and copies arrays and nested objects', () => {
    const fn = () => 1;
    const copy = copyWorldLikeUi({ fn, list: [1, { x: [2] }], n: null, s: 'a', u: undefined });
    expect(copy.fn).toBe(fn);
    expect(copy.list).toEqual([1, { x: [2] }]);
    expect(copy.n).toBeNull();
    expect(copy.s).toBe('a');
    expect(copy.u).toBeUndefined();
  });

  it('does not change the original world', () => {
    const w = createWorld({ specs: specsOf({ string: 1 }), field: tablet, isTablet: true, now: 0, rand: () => 0.5 });
    const before = JSON.stringify(w);
    const copy = copyWorldLikeUi(w);
    copy.agents[0].phase = 'out';
    copy.warned!.notes.count = 5;
    copy.warned!.notes.seen[0] = 7;
    expect(JSON.stringify(w)).toBe(before);
  });
});
