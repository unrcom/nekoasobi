import { stepFrame } from '../../src/prey/engine/frame';
import { createSequenceWorld, createWorld } from '../../src/prey/engine/world';
import { copyWorldLikeUi } from '../helpers/copyWorldLikeUi';
import { installNotesProbe } from '../helpers/notesProbe';
import { specsOf } from '../helpers/preyCounts';
import { step } from '../helpers/sequenceSteps';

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

// U2（獲物の順番）：新しい項目も、写しで保たれる。世界の様子の中の「入れ物のある種類」は、世界の持つ並びとは別の物になる（出てくる所ごとに新しい物）
describe('V4-NFR8.3: 順番の世界の写し', () => {
  const steps = [step(0, 'string', { count: 2, displaySeconds: 3, intervalSec: 0, spreadSec: 0 }), step(1, 'mouse', { count: 1 })];
  const make = () => createSequenceWorld({ steps, field: tablet, isTablet: true, now: 0, rand: () => 0.5 });

  it('V4-NFR8.3: the cursor, the view, the pooled kinds, the steps, the first-shown time and the leave marks are in the copy with the same values', () => {
    const w = make();
    w.agents[0].leaveRequested = true;
    w.firstShownAt = 777;
    const copy = copyWorldLikeUi(w);
    expect(copy.sequenceCursor).toEqual(w.sequenceCursor);
    expect(copy.sequenceView).toEqual(w.sequenceView);
    expect(copy.pooledKinds).toEqual(['string', 'mouse']);
    expect(copy.sequenceSteps).toEqual(w.sequenceSteps);
    expect(copy.firstShownAt).toBe(777);
    expect(copy.agents.map((a) => a.leaveRequested)).toEqual(w.agents.map((a) => a.leaveRequested));
  });

  it('V4-NFR8.3: the objects of the copy are new ones (the cursor, the view and the pooled kinds are not shared with the original or with each other)', () => {
    const w = make();
    const copy = copyWorldLikeUi(w);
    expect(copy.sequenceCursor).not.toBe(w.sequenceCursor);
    expect(copy.sequenceView).not.toBe(w.sequenceView);
    expect(copy.pooledKinds).not.toBe(w.pooledKinds);
    expect(copy.sequenceView!.pooledKinds).not.toBe(copy.pooledKinds); // 写しでは、別の物になる
  });

  it('V4-NFR8.3: the copy goes on through the order (the view is taken from the world every frame), and the original is not changed by it', () => {
    const w = make();
    const before = JSON.stringify(w);
    const copy = copyWorldLikeUi(w);
    for (let i = 1; i <= 30; i += 1) stepFrame(copy, tablet, i * 16, () => 0.5);
    expect(copy.sequenceCursor!.phase).not.toBe('idle');
    expect(copy.agents.some((a) => a.phase === 'out')).toBe(true);
    expect(copy.sequenceView!.pooledKinds).toEqual(copy.pooledKinds);
    expect(JSON.stringify(w)).toBe(before);
  });
});
