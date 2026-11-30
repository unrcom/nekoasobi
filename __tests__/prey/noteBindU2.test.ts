/**
 * T-N9：「出る」で覚えの参照が消えない。UI スレッドへ渡して別の写しになっても、入れ直しで世界の warned.notes につながる（前提 P1・R-13）。
 * ボール・けだま（peek・dash つき）の、鎖のすべての持ち物 notes（dash の own・peek の own・いちばん中の状態）が対象。
 * 偽の写し（helpers/copyWorldLikeUi.ts）は、出てくる所ごとに新しい物を作る。世界を 2 回写す形も確かめる（boundTo の形。R-13・R-14）。
 */
import { isModifiedState } from '../../src/prey/behaviors/modifiers';
import { noteOnce } from '../../src/prey/behaviors/notes';
import { PREY_BEHAVIORS } from '../../src/prey/kinds';
import { createWorld, stepWorld } from '../../src/prey/engine/world';
import type { Agent, Field, World } from '../../src/prey/types';
import { copyWorldLikeUi } from '../helpers/copyWorldLikeUi';
import { specsOf } from '../helpers/preyCounts';
import { withProbedKinds } from '../helpers/u2Probe';

const field: Field = { width: 800, height: 600 };
const half = () => 0.5;
const STEP_MS = 1000 / 60;

let warn: jest.SpyInstance;
beforeEach(() => {
  warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

function world(counts: Record<string, number>): World {
  return createWorld({ specs: specsOf(counts), field, isTablet: true, now: 0, rand: half });
}

/** 獲物の状態の鎖（かぶせた状態の own と、いちばん中の状態）のうち、notes を持つ持ち物。 */
function holders(agent: Agent): { notes: unknown }[] {
  const out: { notes: unknown }[] = [];
  let s: unknown = agent.state;
  while (s !== null && typeof s === 'object') {
    if (isModifiedState(s)) {
      const own = s.own as { notes?: unknown } | null;
      if (own && typeof own === 'object' && 'notes' in own) out.push(own as { notes: unknown });
      s = s.inner;
    } else {
      if ('notes' in s) out.push(s as { notes: unknown });
      break;
    }
  }
  return out;
}

const allHolders = (w: World): { notes: unknown }[] => w.agents.flatMap((a) => holders(a));

function run(w: World, frames: number, from = 0): number {
  let now = from;
  for (let i = 0; i < frames; i += 1) {
    now += STEP_MS;
    stepWorld(w, field, now, half);
  }
  return now;
}

describe('T-N9: 覚えの参照が、世界の warned.notes につながる', () => {
  it('T-N9: 作った世界（JS のスレッドの形）で、ボール・けだまの鎖のすべての notes が、世界の warned.notes と同じ参照（===）', () => {
    const w = world({ ball: 2, kedama: 2 });
    const hs = allHolders(w);
    expect(hs.length).toBe(2 * 2 + 2 * 3); // ボール：dash の own ＋ 中の状態。けだま：dash の own ＋ peek の own ＋ 中の状態
    for (const h of hs) expect(h.notes).toBe(w.warned!.notes);
  });

  it('T-N9: 「出る」を 2 回呼んでも、状態の notes は同じ参照のまま（部品の初期化で notes を消さない）', () => {
    const w = world({ ball: 1, kedama: 1 });
    run(w, 3);
    for (const a of w.agents) {
      const behavior = PREY_BEHAVIORS[a.kind];
      const before = holders(a).map((h) => h.notes);
      behavior.appear(a.state, field, 5000, half, 1, { left: 0, top: 0, width: 800, height: 600 });
      behavior.appear(a.state, field, 6000, half, 1, { left: 0, top: 0, width: 800, height: 600 });
      expect(holders(a).map((h) => h.notes)).toEqual(before);
      for (const h of holders(a)) expect(h.notes).toBe(w.warned!.notes);
    }
  });

  it('T-N9: 偽の写しの直後は、獲物の notes が世界の notes と別の物。1 回操作すると、すべて世界の warned.notes に入れ直される', () => {
    const w = world({ ball: 2, kedama: 2 });
    const copy = copyWorldLikeUi(w);
    for (const h of allHolders(copy)) expect(h.notes).not.toBe(copy.warned!.notes);
    // 別の物に書いても、世界の count は 0 のまま（入れ直しがないと、ログが出ない形を、テストが見つけられる）
    noteOnce(allHolders(copy)[0].notes as never, 5, 1);
    expect(copy.warned!.notes.count).toBe(0);
    stepWorld(copy, field, 16, half);
    for (const h of allHolders(copy)) expect(h.notes).toBe(copy.warned!.notes);
    expect(copy.warned!.boundTo).toBe(copy.warned!.notes);
  });

  it('T-N9: 2 回写す（R-13・R-14）：入れ直しの済んだ世界をもう 1 回写しても、また入れ直しが働き、ログが出る（ちょうど 1 回）', () => {
    withProbedKinds({ kedama: { bodySize: Number.NaN } }, () => {
      const w = world({ kedama: 10, ball: 2 });
      const first = copyWorldLikeUi(w);
      let now = run(first, 5); // 1 回目の写しで入れ直す（範囲の外の値の記録が 1 回出る）
      for (const h of allHolders(first)) expect(h.notes).toBe(first.warned!.notes);
      expect(warn).toHaveBeenCalledTimes(1);
      warn.mockClear();
      const second = copyWorldLikeUi(first); // 読んで書き戻した形
      for (const h of allHolders(second)) expect(h.notes).not.toBe(second.warned!.notes);
      now = run(second, 100, now);
      expect(warn.mock.calls.length).toBe(0); // 1 回目で出した code は、写しにも「出した」覚え（seen）があるので、もう出ない（同じ code は 1 回だけ）
      for (const h of allHolders(second)) expect(h.notes).toBe(second.warned!.notes);
    });
  });

  it('T-N9: 作り直した世界を 2 回写して、写しの世界で初めて起きる範囲の外の値のログが、ちょうど 1 回（100 コマ）', () => {
    withProbedKinds({ kedama: { bodySize: Number.NaN } }, () => {
      const w = world({ kedama: 10 });
      const copy = copyWorldLikeUi(copyWorldLikeUi(w)); // 世界を 2 回写す
      for (const h of allHolders(copy)) expect(h.notes).not.toBe(copy.warned!.notes);
      run(copy, 100);
      expect(warn).toHaveBeenCalledTimes(1);
      for (const h of allHolders(copy)) expect(h.notes).toBe(copy.warned!.notes);
    });
  });
});
