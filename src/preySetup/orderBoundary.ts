/**
 * 新しい S7 の境目の関数（U3。BR1.3〜BR1.10・BR4.1。`rules.md`）。純粋：保存・時計・ログに触れない。
 * - 見せる時間の「−」「＋」が押せるか（`secondsAllowance`）と、押したときの値（`steppedSeconds`）。数は U1 の定数（`settings/constants.ts`）を読み、画面・部品には書かない（NFR8.3）。
 *   U1 の `check` は、見せる時間の端で断らない（5〜120 秒に合わせるだけ）ので、押せるかを画面の側で決める、承認ずみの例外 1 つ（BR1.7 の例外。計画の「見てほしい点」の 1）。
 * - 保存の失敗の項目の名前「order.<位置>.<項目>」を作り・読む（`orderField`・`parseOrderField`）。読めない名前は「一覧の下」に出す（`list`）
 * - 段の位置は、毎回、いまの設定から読む（`stepAt`・`lastPosition`）。古い位置を覚えない（BR1.7）
 * - 消したあとのフォーカスの移り先（`focusAfterRemove`。BR1.9）
 */
import { PREY_ORDER_MAX, STEP_SECONDS_MAX, STEP_SECONDS_MIN, STEP_SECONDS_STEP } from '../settings/constants';
import type { DeviceSettings, PreyStep } from '../settings/types';

export type SecondsAllowance = { canDecrease: boolean; canIncrease: boolean };

/**
 * 見せる時間の「−」「＋」が押せるか。端（U1 の最小・最大）のとき、その側だけ押せない。途中の値（刻みに乗っていない値も）は、どちらも押せる（合わせるのは U1 の `apply`）。
 * 数でない値（NaN など）は、どちらも押せない（比べが偽になる。読み込みで U1 が直すので、ふだんは来ない）。
 */
export function secondsAllowance(seconds: number): SecondsAllowance {
  return { canDecrease: seconds > STEP_SECONDS_MIN, canIncrease: seconds < STEP_SECONDS_MAX };
}

/** 「−」「＋」を押したときに U1 の `setStepSeconds` へ渡す値（いまの値 ∓ 1 刻み）。端と刻みへの合わせは U1 が行う */
export function steppedSeconds(seconds: number, direction: 1 | -1): number {
  return seconds + direction * STEP_SECONDS_STEP;
}

/** 段の中の項目（段の下に失敗の文を出す）：種類の変更・匹数・見せる時間 */
export const STEP_FIELD_ITEMS = ['kind', 'count', 'seconds'] as const;
export type StepFieldItem = (typeof STEP_FIELD_ITEMS)[number];
/** 一覧の操作（段の位置がずれるので、一覧の下に失敗の文を出す。NFR6.2）：足す・消す・並べ替え */
export const LIST_FIELD_ITEMS = ['add', 'remove', 'move'] as const;
export type ListFieldItem = (typeof LIST_FIELD_ITEMS)[number];

export type OrderSaveField = `order.${number}.${StepFieldItem | ListFieldItem}`;

/** `updateSettings` に渡す項目の名前を作る：「order.2.count」。位置は 0 から。作るだけで、位置の正しさは見ない（読むほうが見る） */
export function orderField(position: number, item: StepFieldItem | ListFieldItem): OrderSaveField {
  return `order.${position}.${item}`;
}

export type ParsedOrderField =
  /** この段の下に出す */
  | { tag: 'step'; position: number; item: StepFieldItem }
  /** 一覧の下に出す（足す・消す・並べ替えの失敗と、読めない名前） */
  | { tag: 'list' }
  /** 失敗がない（`undefined`・`null`） */
  | { tag: 'none' };

const FIELD_PATTERN = /^order\.(0|[1-9]\d{0,2})\.(kind|count|seconds|add|remove|move)$/;
const STEP_ITEM_SET: ReadonlySet<string> = new Set(STEP_FIELD_ITEMS);

/**
 * `saveError.S7` の値を読む。段の項目（kind・count・seconds）で、位置が 0〜段の数の上限 − 1 のときだけ `step`。
 * 一覧の操作・負の位置・小数・上限を超えた位置・決めた形でない文字・文字でない値は、`list`（一覧の下に出す。投げない）。
 */
export function parseOrderField(field: unknown): ParsedOrderField {
  if (field === undefined || field === null) return { tag: 'none' };
  if (typeof field !== 'string' || field.length > 32) return { tag: 'list' };
  const match = FIELD_PATTERN.exec(field);
  if (!match) return { tag: 'list' };
  const position = Number(match[1]);
  const item = match[2];
  if (!STEP_ITEM_SET.has(item) || position >= PREY_ORDER_MAX) return { tag: 'list' };
  return { tag: 'step', position, item: item as StepFieldItem };
}

/** いまの設定の、その位置の段。整数でない・範囲の外・順番がない位置は `undefined`（古い位置を覚えない。BR1.7） */
export function stepAt(settings: Pick<DeviceSettings, 'preyOrder'>, position: number): PreyStep | undefined {
  const order = settings.preyOrder;
  if (!Array.isArray(order) || !Number.isInteger(position) || position < 0 || position >= order.length) return undefined;
  return order[position];
}

/** いまの設定の、最後の段の位置。段が 0 なら -1 */
export function lastPosition(settings: Pick<DeviceSettings, 'preyOrder'>): number {
  return Array.isArray(settings.preyOrder) ? settings.preyOrder.length - 1 : -1;
}

export type FocusTarget = { kind: 'step'; position: number } | { kind: 'add' };

/**
 * 段を消したあとのフォーカスの移り先（BR1.9）。消したあとの段の数と、消した段の位置から決める。
 * 次の段（消した位置に詰めて来た段）→ なければ前の段（いちばん後ろを消したとき）→ 段が 0 なら「段を足す」。
 */
export function focusAfterRemove(remainingLength: number, removedPosition: number): FocusTarget {
  if (!Number.isInteger(remainingLength) || remainingLength <= 0) return { kind: 'add' };
  const removed = Number.isInteger(removedPosition) ? Math.max(0, removedPosition) : 0;
  return { kind: 'step', position: Math.min(removed, remainingLength - 1) };
}
