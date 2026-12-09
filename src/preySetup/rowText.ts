/**
 * U9 数と間の文・値の文（`interaction-spec.md` の §2）。S8 の「再び出てくるまで」・スライダーの値が使う。純粋。
 * （v0.4.0 U3：古い S7 の行の文 `rowSummary`・`rowLabel` は、S7 を置きかえたとき、使い手がなくなったので消した）
 * 秒は、整数なら小数を書かず、0.5 のように半端なときだけ小数 1 桁（12.5）。
 */
export function secondsText(sec: number): string {
  return Number.isInteger(sec) ? String(sec) : sec.toFixed(1);
}

/** 「12 秒 ± 5 秒」「12 秒」「すぐ」。間が 0（すぐ）のときは、ばらつきは 0 で、すぐ */
export function intervalText(intervalSec: number, spreadSec: number): string {
  if (intervalSec <= 0) return 'すぐ';
  if (spreadSec <= 0) return `${secondsText(intervalSec)} 秒`;
  return `${secondsText(intervalSec)} 秒 ± ${secondsText(spreadSec)} 秒`;
}

/** S8 の「再び出てくるまで：…」 */
export function reappearText(intervalSec: number, spreadSec: number): string {
  return `再び出てくるまで：${intervalText(intervalSec, spreadSec)}`;
}

export function intervalValueText(sec: number): string {
  return sec <= 0 ? 'すぐ' : `${secondsText(sec)} 秒`;
}

export function spreadValueText(sec: number): string {
  return `± ${secondsText(sec)} 秒`;
}

export function scaleValueText(scale: number): string {
  return `${scale.toFixed(1)} 倍`;
}
