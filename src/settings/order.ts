/**
 * 獲物の順番（U1「設定の土台」。BR1.x・BR3.x・BR4.3・BR4.4・BR7.1）。純粋：保存・ログ・時計・乱数・通信に触れず、投げない。
 *
 * 入り口（U2・U3・U4 が使う物）：
 *   defaultPreyStep / defaultPreyOrder   初めの段・初めの順番（BR1.8・BR4.9）
 *   orderFromSetups                      0.3.1 までの「✓」と数から順番を作る（BR7.1。読み手と v0.2 の読み替えが使う）
 *   readOrder                            保存の「order」を 1 段ずつ読む（BR4.3・BR4.4。読み手が使う）
 *   canStartPlay                         遊びを始められるか（BR1.6。U3 のホームが使う）
 *   toPlaySequence                       遊びを始める時の写しを作る（BR3.1〜BR3.4。U4 の遊びの画面が呼び、U2 の動きが読む）
 * 段の操作（足す・消す・上へ・下へ・種類を変える・匹数・時間）は、rules.ts の check / apply（BR1.7）。
 * 位置は保存しない。並びの順から、そのつど出す（BR1.3）。
 */
import {
  PREY_ORDER_MAX,
  STEP_COUNT_MAX,
  STEP_COUNT_MIN,
  STEP_SECONDS_DEFAULT,
  STEP_SECONDS_MAX,
  STEP_SECONDS_MIN,
  STEP_SECONDS_STEP,
} from './constants';
import { isFiniteNumber, snapToStep } from './snap';
import type { Catalog, DeviceSettings, PlaySequence, PlayStep, PreySetup, PreyStep, StartCheck } from './types';

/** 見せる時間を、5〜120 秒・5 秒刻みに合わせる（BR1.4）。真ん中は大きいほう。snapToStep は 1 以下の刻みだけなので、ここで持つ */
export function snapStepSeconds(value: number): number {
  const n = Math.floor(value / STEP_SECONDS_STEP + 0.5 + 1e-9) * STEP_SECONDS_STEP;
  return Math.min(STEP_SECONDS_MAX, Math.max(STEP_SECONDS_MIN, n));
}

/** 段を足すときの初めの値：匹数 1・見せる時間 30 秒（BR1.8） */
export function defaultPreyStep(kindId: string): PreyStep {
  return { kindId, count: STEP_COUNT_MIN, displaySeconds: STEP_SECONDS_DEFAULT };
}

/** 初めの順番：カタログの全種類を、カタログの並びの順に 1 段ずつ（各 1 匹・30 秒。BR4.9）。段の上限（14）を超える分は入れない */
export function defaultPreyOrder(catalog: Catalog): PreyStep[] {
  return catalog.slice(0, PREY_ORDER_MAX).map((kind) => defaultPreyStep(kind.id));
}

/**
 * 0.3.1 までの「✓」と数から、順番を作る（BR7.1）。「✓」の種類を、渡された並びの順に 1 段ずつ。
 * 匹数は今の数（6 以上は 5）・見せる時間は 30 秒。同じ入力からは、いつも同じ順番（BR7.3）。
 * 「✓」が 1 つもないときの手当て（全部を「✓」にする）は、呼ぶ側が先に当てる（手順 1 の 8）。
 */
export function orderFromSetups(setups: readonly PreySetup[]): PreyStep[] {
  const steps: PreyStep[] = [];
  for (const setup of setups) {
    if (!setup.selected) continue;
    const count = isFiniteNumber(setup.count) ? snapToStep(setup.count, STEP_COUNT_MIN, STEP_COUNT_MAX, 1) : STEP_COUNT_MIN;
    steps.push({ kindId: setup.kindId, count, displaySeconds: STEP_SECONDS_DEFAULT });
  }
  return steps.slice(0, PREY_ORDER_MAX);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 自分のキーだけを読む（`__proto__`・`constructor` を、持ち物として読まない） */
function own(obj: Record<string, unknown>, key: string): unknown {
  return Object.prototype.hasOwnProperty.call(obj, key) ? obj[key] : undefined;
}

/**
 * 保存の「order」（項目はある）を、段を 1 つずつ読む（BR4.3・BR4.4）。
 *   並びでない → 初めの順番にして、直した所（order）に数える
 *   まとまりでない段・カタログにない種類の段（`__proto__` などの名前を含む）→ 落とす（order.<番号>）
 *   匹数 → 1〜5 の整数に合わせる。数でないときは 1（order.<番号>.count）
 *   見せる時間 → 5〜120 秒・5 秒刻みに合わせる。数でないときは 30（order.<番号>.displaySeconds）
 *   段が 14 を超える → 先頭の 14 段（order.length）
 *   最初から空 → 空のまま。1 つ以上あったのに全部落ちた → 壊れた保存として初めの順番（order）
 * 直した所の名前は repaired に足す（「order」で始める）。
 */
export function readOrder(raw: unknown, catalog: Catalog, repaired: string[]): PreyStep[] {
  if (!Array.isArray(raw)) {
    repaired.push('order');
    return defaultPreyOrder(catalog);
  }
  const steps: PreyStep[] = [];
  raw.forEach((entry: unknown, index) => {
    if (!isRecord(entry)) {
      repaired.push(`order.${index}`);
      return;
    }
    const kindId = own(entry, 'kindId');
    if (typeof kindId !== 'string' || !catalog.some((k) => k.id === kindId)) {
      repaired.push(`order.${index}`);
      return;
    }
    const rawCount = own(entry, 'count');
    let count: number = STEP_COUNT_MIN;
    if (isFiniteNumber(rawCount)) {
      count = snapToStep(rawCount, STEP_COUNT_MIN, STEP_COUNT_MAX, 1);
      if (count !== rawCount) repaired.push(`order.${index}.count`);
    } else {
      repaired.push(`order.${index}.count`);
    }
    const rawSeconds = own(entry, 'displaySeconds');
    let displaySeconds: number = STEP_SECONDS_DEFAULT;
    if (isFiniteNumber(rawSeconds)) {
      displaySeconds = snapStepSeconds(rawSeconds);
      if (displaySeconds !== rawSeconds) repaired.push(`order.${index}.displaySeconds`);
    } else {
      repaired.push(`order.${index}.displaySeconds`);
    }
    steps.push({ kindId, count, displaySeconds });
  });
  if (raw.length > 0 && steps.length === 0) {
    repaired.push('order');
    return defaultPreyOrder(catalog);
  }
  if (steps.length > PREY_ORDER_MAX) {
    repaired.push('order.length');
    return steps.slice(0, PREY_ORDER_MAX);
  }
  return steps;
}

/** 遊びを始められるか（BR1.6）。順番に段が 1 つ以上あれば始められる。0 なら、始められない（理由：順番が空） */
export function canStartPlay(settings: Pick<DeviceSettings, 'preyOrder'>): StartCheck {
  const order = settings.preyOrder;
  return Array.isArray(order) && order.length > 0 ? { canStart: true, reason: 'none' } : { canStart: false, reason: 'order_empty' };
}

/**
 * 遊びを始める時の写しを作る（BR3.1〜BR3.4）。呼んだ時の設定だけで決まり、設定を変えない（BR3.2）。
 * 順番の各段に、その段の種類の 4 つの設定を合わせて 1 段にする。同じ種類の段は同じ 4 つの値を持つ（BR2.3）。
 * 種類ごとの設定がない段は、飛ばす（BR3.3。投げない）。順番の全体を渡し、どの段から始めるかは決めない（BR3.4）。
 * 位置は、写しの中の並びの順（0 から）。順番が空なら、段が 0 の写し。
 */
export function toPlaySequence(settings: Pick<DeviceSettings, 'preySetups' | 'preyOrder'>): PlaySequence {
  const steps: PlayStep[] = [];
  for (const step of settings.preyOrder) {
    const setup = settings.preySetups.find((s) => s.kindId === step.kindId);
    if (!setup) continue;
    steps.push({
      position: steps.length,
      kindId: step.kindId,
      count: step.count,
      displaySeconds: step.displaySeconds,
      intervalSec: setup.intervalSec,
      spreadSec: setup.spreadSec,
      sizeScale: setup.sizeScale,
      speedScale: setup.speedScale,
    });
  }
  return { steps };
}
