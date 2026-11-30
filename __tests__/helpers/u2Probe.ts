/**
 * U2 のテストの道具：本物の種類の動きを呼びながら、ある引数だけを範囲の外の値にする試しの種類（T-N1〜T-N9）。
 * 世界は、作るときは定義の motion（PREY_KINDS）、進めるときは PREY_BEHAVIORS を使うので、両方を替えて、あとで戻す。
 */
import { definePreyKind } from '../../src/prey/kinds/define';
import { PREY_BEHAVIORS, PREY_KINDS } from '../../src/prey/kinds';
import type { Behavior, BehaviorWithExtras, Field, Rand, StepResult, VisibleRect } from '../../src/prey/types';

/** 進める（step）の引数のうち、決めたものだけを範囲の外の値に替える。 */
export type Bad = { bodySize?: number; dt?: number; now?: number; visible?: VisibleRect | null };

/** 本物の動き base の step を、引数だけ替えて呼ぶ動きにする（ほかの操作は本物のまま）。 */
export function badStep(base: BehaviorWithExtras, bad: Bad | (() => Bad)): BehaviorWithExtras {
  const wrapped: BehaviorWithExtras = {
    ...base,
    step(state: unknown, field: Field, now: number, dt: number, rand: Rand, bodySize?: number, visible?: VisibleRect, timeScale?: number): StepResult {
      const b = typeof bad === 'function' ? bad() : bad;
      return (base as unknown as Behavior<unknown>).step(
        state,
        field,
        'now' in b ? (b.now as number) : now,
        'dt' in b ? (b.dt as number) : dt,
        rand,
        'bodySize' in b ? b.bodySize : bodySize,
        'visible' in b ? (b.visible as VisibleRect | undefined) : visible,
        timeScale,
      );
    },
  };
  return wrapped;
}

/**
 * 種類 kindId の動きを、試しの動き（本物のふだんの動きを、引数だけ替えて呼ぶ。部品はそのままかぶせる）にして fn を動かし、終わったら戻す。
 */
export function withProbedKinds(probes: Record<string, Bad | (() => Bad)>, fn: () => void): void {
  const saved: { id: string; motion: unknown; behavior: unknown; table: Behavior<unknown> }[] = [];
  try {
    for (const [id, bad] of Object.entries(probes)) {
      const kind = PREY_KINDS.find((k) => k.id === id);
      if (!kind) throw new Error(`種類 ${id} がありません`);
      saved.push({ id, motion: kind.motion, behavior: kind.behavior, table: PREY_BEHAVIORS[id] });
      const probed = definePreyKind({ ...kind, baseMotion: badStep(kind.baseMotion as unknown as BehaviorWithExtras, bad) as unknown as Behavior<unknown> });
      (kind as { motion: unknown }).motion = probed.motion;
      (kind as { behavior: unknown }).behavior = probed.behavior;
      PREY_BEHAVIORS[id] = probed.motion;
    }
    fn();
  } finally {
    for (const s of saved) {
      const kind = PREY_KINDS.find((k) => k.id === s.id)!;
      (kind as { motion: unknown }).motion = s.motion;
      (kind as { behavior: unknown }).behavior = s.behavior;
      PREY_BEHAVIORS[s.id] = s.table;
    }
  }
}
