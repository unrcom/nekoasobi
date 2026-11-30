/**
 * 数の計算（LC2。BR6.1〜BR6.4・WF4）。整数の商と余りだけで計算し、小数・乱数・時計を使わない（NFR7.4）。
 * 保存・ログに触れない。今の `src/prey/mix.ts` の 3 つの計算（splitEvenly・totalOf・toPreyCounts）は、
 * ここに写してある（Q-E の A：今の mix.ts は U3 では書きかえない。U7 が古い部品を消すときに終わる）。
 */
import { TOTAL_MAX } from './constants';
import type { DeviceSettings, PreySetup, ScaleDownResult } from './types';

export type KindCount = { kind: string; count: number };

/** 種類ごとの数（種類の id → 匹数）。書いていない種類は 0 匹。 */
export type PreyCounts = Readonly<Record<string, number>>;

function countOf(counts: PreyCounts, kind: string): number {
  const n = Object.prototype.hasOwnProperty.call(counts, kind) ? counts[kind] : 0;
  return typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** 合計を、種類の一覧の数で同じ数ずつに分ける（一覧の順番）。割り切れないときは先頭の種類から 1 匹ずつ足す。 */
export function splitEvenly(total: number, kindIds: readonly string[]): KindCount[] {
  if (kindIds.length === 0) return [];
  const n = Number.isFinite(total) && total > 0 ? Math.floor(total) : 0;
  const extra = n % kindIds.length;
  const each = (n - extra) / kindIds.length;
  return kindIds.map((kind, i) => ({ kind, count: each + (i < extra ? 1 : 0) }));
}

/** 種類ごとの数の一覧（KindCount の並び）を、種類の id → 匹数 の形にする。 */
export function toPreyCounts(mix: readonly KindCount[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const { kind, count } of mix) out[kind] = count;
  return out;
}

/** 種類ごとの数の合計（kindIds にある種類だけを数える）。 */
export function totalOfCounts(counts: PreyCounts, kindIds: readonly string[]): number {
  return kindIds.reduce((sum, kind) => sum + countOf(counts, kind), 0);
}

/** 設定の「✓」の獲物の数の合計（BR2.1）。「✓」なしは数えない。 */
export function totalOf(settings: DeviceSettings): number {
  return settings.preySetups.reduce((sum, s) => sum + (s.selected ? s.count : 0), 0);
}

/**
 * 合計が 50 を超えるとき、「✓」の獲物の数を、同じ割合で減らして 50 にする（WF4。BR6.1〜BR6.4）。
 * 50 以下なら、同じ settings をそのまま返す。「✓」なしの獲物には触らない。
 */
export function scaleDownTo50(settings: DeviceSettings): ScaleDownResult {
  const total = totalOf(settings);
  if (total <= TOTAL_MAX) return { settings, overflowTrimmed: false };

  type Slot = { index: number; q: number; r: number; raised: boolean; base: number };
  const slots: Slot[] = [];
  settings.preySetups.forEach((setup, index) => {
    if (!setup.selected) return;
    const product = setup.count * TOTAL_MAX;
    const r = product % total;
    const q = (product - r) / total;
    slots.push({ index, q, r, raised: q === 0, base: Math.max(q, 1) });
  });

  const baseSum = slots.reduce((sum, s) => sum + s.base, 0);
  let overflowTrimmed = false;

  if (baseSum < TOTAL_MAX) {
    // 足りない分を、1 匹に上げていない獲物に、余りの大きい順（同じなら並び順の先）に 1 匹ずつ足す（BR6.3）
    const need = TOTAL_MAX - baseSum;
    const order = slots.filter((s) => !s.raised).sort((a, b) => b.r - a.r || a.index - b.index);
    for (let i = 0; i < need && i < order.length; i += 1) order[i].base += 1;
  } else if (baseSum > TOTAL_MAX) {
    // 1 匹に上げた分で超えたとき：1 匹に上げていない 2 匹以上の獲物を、余りの小さい順（同じなら並び順の後ろ）に 1 匹ずつ減らす（BR6.4）
    overflowTrimmed = true;
    let over = baseSum - TOTAL_MAX;
    const order = slots.filter((s) => !s.raised && s.base >= 2).sort((a, b) => a.r - b.r || b.index - a.index);
    for (let i = 0; i < over && i < order.length; i += 1) order[i].base -= 1;
    over = slots.reduce((sum, s) => sum + s.base, 0) - TOTAL_MAX;
    // 守り（作りの上では起きない）：まだ超えていれば、いちばん多い獲物から 1 匹ずつ減らして、いつも 50 にする
    while (over > 0) {
      const biggest = slots.reduce((best, s) => (s.base > best.base ? s : best), slots[0]);
      if (biggest.base <= 1) break;
      biggest.base -= 1;
      over -= 1;
    }
  }

  const baseByIndex = new Map(slots.map((s) => [s.index, s.base]));
  const next: PreySetup[] = settings.preySetups.map((setup, index) => {
    const base = baseByIndex.get(index);
    return base === undefined ? setup : { ...setup, count: base };
  });
  return { settings: { ...settings, preySetups: next }, overflowTrimmed };
}
