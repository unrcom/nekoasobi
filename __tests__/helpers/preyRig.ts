/**
 * U2 のテストの道具：決まった乱数・警告の入れ物・動きの作り方。時刻と乱数は、引数で渡して決める。
 */
import { applyModifiers } from '../../src/prey/behaviors/modifiers';
import { MODIFIERS } from '../../src/prey/kinds/modifierRegistry';
import type { BehaviorWithExtras, CreateContext, Field, ModifierUse, NoteSlots, Rand, VisibleRect } from '../../src/prey/types';

export const FIELD: Field = { width: 800, height: 1000 };
export const FULL: VisibleRect = { left: 0, top: 0, width: 800, height: 1000 };
export const DT = 1 / 60;
export const STEP_MS = 1000 / 60;

/** 決まった乱数（毎回同じ並び）。 */
export function seeded(seed = 7): Rand {
  let x = seed;
  return () => {
    x = (x * 16807) % 2147483647;
    return x / 2147483647;
  };
}

/** 決めた値を順に返す乱数（足りなくなったら、最初に戻る）。 */
export function seq(...values: number[]): Rand {
  let i = 0;
  return () => values[i++ % values.length];
}

export function makeNotes(): NoteSlots {
  return { seen: [0, 0], count: 0, codes: new Array(64).fill(0), got: new Array(64).fill(0) };
}

export function ctxOf(scale = 1, notes: NoteSlots | null = null, field: Field = FIELD): CreateContext {
  return { field, isTablet: true, scale, now: 0, rand: () => 0.5, notes };
}

/** ふだんの動きに、modifiers の順で部品をかぶせる（本物の一覧 MODIFIERS から引く）。 */
export function wrapped(base: BehaviorWithExtras, uses: readonly ModifierUse[], kindId = 'test'): BehaviorWithExtras {
  return applyModifiers(base, uses, MODIFIERS, kindId);
}

export const DASH_USE = (noteBase: number, extra: Record<string, unknown> = {}): ModifierUse => ({
  id: 'dash',
  params: { prob: 1, firstWaitSec: [2, 5], nextWaitSec: [4, 8], stopSec: [1, 3], dashFactor: 2.5, easeSec: 1, noteBase, ...extra },
});

export const PEEK_USE = (noteBase: number, extra: Record<string, unknown> = {}): ModifierUse => ({
  id: 'peek',
  params: { hideProb: 0.6, hideSec: [1, 2.5], staySec: [0.8, 2], peeks: [1, 3], comeOutProb: 0.35, noteBase, ...extra },
});
