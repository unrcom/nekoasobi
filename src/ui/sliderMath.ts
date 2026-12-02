/**
 * ValueSlider の数の決まり（PD3。NFR5.7）。純粋で、投げない。値は整数の index で数え、最後に刻みの小数の桁に丸める
 * （0.1 刻みで 0.30000000000000004 が出ないように）。
 *   fitSlider(value, min, max, step)  範囲の外・刻みに合わない・数でない value を、min〜max に収めて刻みに合わせる。数でないときは min
 *   indexFromX(x, width, count)       指の位置（トラックの左端から）を index に
 */

export type SliderSpec = { min: number; max: number; step: number };

/** 刻みの小数の桁数（0.1 → 1、0.25 → 2、1 → 0）。指数の形（1e-7）も読む */
export function decimalsOf(step: number): number {
  if (!Number.isFinite(step) || step <= 0) return 0;
  const text = String(step);
  const exp = /e-(\d+)$/.exec(text);
  const mantissa = text.replace(/e-\d+$/, '');
  const fraction = mantissa.includes('.') ? mantissa.split('.')[1].length : 0;
  return Math.min(20, fraction + (exp ? Number(exp[1]) : 0));
}

/** 使える範囲と刻みか。そうでなければ、動かさない（呼び手は、min だけを見せる） */
export function isValidSpec({ min, max, step }: SliderSpec): boolean {
  return [min, max, step].every(Number.isFinite) && step > 0 && max >= min;
}

/** index の数（0 〜 count）。刻みで割り切れない範囲は、切り捨てる（max を超えない） */
export function stepCount({ min, max, step }: SliderSpec): number {
  if (!isValidSpec({ min, max, step })) return 0;
  return Math.floor((max - min) / step + 1e-9);
}

export function valueAt(index: number, spec: SliderSpec): number {
  const count = stepCount(spec);
  const i = Math.min(Math.max(Math.round(index), 0), count);
  return Number((spec.min + i * spec.step).toFixed(decimalsOf(spec.step)));
}

/** 収めた index と、その値。数でない・使えない範囲は、index 0・値は min（min も数でなければ 0） */
export function fitSlider(value: unknown, spec: SliderSpec): { index: number; value: number } {
  const count = stepCount(spec);
  if (count === 0 && !isValidSpec(spec)) return { index: 0, value: Number.isFinite(spec.min) ? spec.min : 0 };
  if (typeof value !== 'number' || !Number.isFinite(value)) return { index: 0, value: valueAt(0, spec) };
  const raw = (value - spec.min) / spec.step;
  const index = Math.min(Math.max(Math.round(raw), 0), count);
  return { index, value: valueAt(index, spec) };
}

/** トラックの左端からの位置 x（pt）を index に。幅が 0 以下・数でないときは null（動かさない） */
export function indexFromX(x: unknown, width: number, spec: SliderSpec): number | null {
  const count = stepCount(spec);
  if (typeof x !== 'number' || !Number.isFinite(x) || !(width > 0) || count === 0) return null;
  const ratio = Math.min(Math.max(x / width, 0), 1);
  return Math.round(ratio * count);
}
