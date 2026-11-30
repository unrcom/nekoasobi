/**
 * 範囲と刻みに合わせる（BR5.3）。純粋で、小数の誤差を残さない（0.1 + 0.2 のような入力でも刻みの値になる。NFR7.4）。
 * 値は「刻みの数の整数」で比べ、真ん中（同じ近さ）は大きいほうにする。範囲の外の有限の数は端にする。
 */

/** 数として使える値か（NaN・無限・数でないものを止める。SD8） */
export function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** step は 1 / 整数（0.5・0.1・1）。min・max は step の倍数。 */
export function snapToStep(value: number, min: number, max: number, step: number): number {
  const unit = Math.round(1 / step);
  const lo = Math.round(min * unit);
  const hi = Math.round(max * unit);
  // 1e-9 は、2.5 のような真ん中の値が浮動小数の誤差で小さいほうに寄らないための足し
  const n = Math.floor(value * unit + 0.5 + 1e-9);
  const clamped = Math.min(hi, Math.max(lo, n));
  return clamped / unit;
}

/** 選択肢のうち、いちばん近い値（同じ近さなら大きいほう。BR9.4）。options は昇順。 */
export function nearestOption<T extends number>(value: number, options: readonly T[]): T {
  let best = options[0];
  let bestDistance = Math.abs(value - best);
  for (const option of options) {
    const distance = Math.abs(value - option);
    if (distance < bestDistance || (distance === bestDistance && option > best)) {
      best = option;
      bestDistance = distance;
    }
  }
  return best;
}
