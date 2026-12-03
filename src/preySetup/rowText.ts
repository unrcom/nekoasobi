/**
 * U9 数と間の文・値の文（`interaction-spec.md` の §2）。S7 の行と S8 の「再び出てくるまで」が、同じ関数を使う。純粋。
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

/** S7 の行：「3 匹・12 秒 ± 5 秒」 */
export function rowSummary(count: number, intervalSec: number, spreadSec: number): string {
  return `${count} 匹・${intervalText(intervalSec, spreadSec)}`;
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

/** 行の読み上げ：「ネズミ、選んでいます、3 匹、12 秒 ± 5 秒」／「じゃらし、選んでいません」 */
export function rowLabel(name: string, selected: boolean, count: number, intervalSec: number, spreadSec: number): string {
  return selected ? `${name}、選んでいます、${count} 匹、${intervalText(intervalSec, spreadSec)}` : `${name}、選んでいません`;
}
