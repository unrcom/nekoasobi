/**
 * 範囲の外の値を直す守りの小道具（U2-SD3・U2-SD4・NFR11.2）。ボール・けだま・peek・dash の動きと、描き方が使う。
 * - 直し方は `security-requirements.md` の「範囲の外の値の直し方」の表のとおり（体の大きさ・進める時間・今の時刻と触られた時刻・
 *   世界の広さ・見えている広さ・乱数・触った所）。数でない値（NaN・無限）を、状態に入れない。例外を投げない。
 * - 直したときだけ、U1 の noteOnce（警告の受け渡し）を呼ぶ。範囲の内なら呼ばない。ログを出すのは、U1 の drainNotes だけ。
 * - note の code ＝ 種類の並びの番号 × 8 ＋ 値の番号（NOTE_VALUE_*）。種類ごとの noteBase（番号 × 8）は、
 *   動きの状態か、部品の params が持つ。
 * - すべて UI スレッドの worklet。毎コマ新しい配列や物を作らない（範囲の外のときの見えている広さだけ、作る）。
 */
import type { Field, NoteSlots, VisibleRect } from '../types';
import { noteOnce } from './notes';

/** 値の番号（noteBase に足す）。ログの文の値の名前は kinds/noteLabels.ts の NOTE_VALUE_NAMES と同じ並び。 */
export const NOTE_VALUE_BODY_SCALE = 0;
export const NOTE_VALUE_DT = 1;
export const NOTE_VALUE_NOW = 2;
export const NOTE_VALUE_TOUCHED_AT = 3;
export const NOTE_VALUE_FIELD = 4;
export const NOTE_VALUE_VISIBLE_RECT = 5;
export const NOTE_VALUE_RAND = 6;
export const NOTE_VALUE_TOUCH_POINT = 7;

/** 数で、有限か（NaN・無限・数でない型を弾く）。 */
export function isFiniteNumber(v: unknown): v is number {
  'worklet';
  return typeof v === 'number' && v - v === 0;
}

/** 体の大きさ：数でない・無限・0 以下 → 1。 */
export function fixScale(notes: NoteSlots | null | undefined, base: number, v: unknown): number {
  'worklet';
  if (isFiniteNumber(v) && v > 0) return v;
  noteOnce(notes, base + 0, isFiniteNumber(v) ? v : Number.NaN);
  return 1;
}

/** 進める時間：数でない・無限・負 → 0（そのコマは進めない）。 */
export function fixDt(notes: NoteSlots | null | undefined, base: number, v: unknown): number {
  'worklet';
  if (isFiniteNumber(v) && v >= 0) return v;
  noteOnce(notes, base + 1, isFiniteNumber(v) ? v : Number.NaN);
  return 0;
}

/** 今の時刻：数でない・無限なら false（そのコマは状態を変えずに返す）。 */
export function nowOk(notes: NoteSlots | null | undefined, base: number, v: unknown): boolean {
  'worklet';
  if (isFiniteNumber(v)) return true;
  noteOnce(notes, base + 2, Number.NaN);
  return false;
}

/**
 * 触られた時刻：null（まだ触られていない）は範囲の外ではない（N6）。数でない・無限なら false
 * （描くときは、触られていないものとして描く）。null も true を返さない：呼ぶ側が null を先に見る。
 */
export function touchedAtOk(notes: NoteSlots | null | undefined, base: number, v: unknown): boolean {
  'worklet';
  if (isFiniteNumber(v)) return true;
  noteOnce(notes, base + 3, Number.NaN);
  return false;
}

/** 世界の広さ：数でない・無限・0 以下の幅か高さがあれば false（進める・今触れる所・描くは、そのコマは状態を変えずに返す）。 */
export function fieldOk(notes: NoteSlots | null | undefined, base: number, field: Field | null | undefined): boolean {
  'worklet';
  if (field === null || field === undefined || typeof field !== 'object') {
    noteOnce(notes, base + 4, Number.NaN);
    return false;
  }
  const w = field.width;
  const h = field.height;
  if (!(isFiniteNumber(w) && w > 0)) {
    noteOnce(notes, base + 4, isFiniteNumber(w) ? w : Number.NaN);
    return false;
  }
  if (!(isFiniteNumber(h) && h > 0)) {
    noteOnce(notes, base + 4, isFiniteNumber(h) ? h : Number.NaN);
    return false;
  }
  return true;
}

/**
 * 「出る」の世界の広さ：範囲の外の幅か高さを 1 として出る所を計算する（数でない値を作らない）。
 * 範囲の内なら、そのまま返す（新しい物を作らない）。範囲の外のときだけ、新しい広さを作る。
 */
export function fieldForAppear(notes: NoteSlots | null | undefined, base: number, field: Field | null | undefined): Field {
  'worklet';
  if (fieldOk(notes, base, field)) return field as Field;
  const f = field as Field | null | undefined;
  const w = f !== null && f !== undefined && isFiniteNumber(f.width) && f.width > 0 ? f.width : 1;
  const h = f !== null && f !== undefined && isFiniteNumber(f.height) && f.height > 0 ? f.height : 1;
  return { width: w, height: h };
}

/**
 * 見えている広さ：未指定（動きだけを単体で呼ぶとき）か、数でない・無限・幅か高さが 0 以下・世界の広さの外にはみ出すなら、
 * 世界の広さを見えている広さとして使う。未指定は範囲の外ではない（ログを出さない）。
 * 世界の広さが使える前提。範囲の外のときだけ、新しい四角を作る。
 */
export function fixVisible(notes: NoteSlots | null | undefined, base: number, visible: VisibleRect | undefined | null, field: Field): VisibleRect {
  'worklet';
  if (visible === undefined || visible === null) return { left: 0, top: 0, width: field.width, height: field.height };
  const l = visible.left;
  const t = visible.top;
  const w = visible.width;
  const h = visible.height;
  const bad =
    !(isFiniteNumber(l) && isFiniteNumber(t) && isFiniteNumber(w) && isFiniteNumber(h)) ||
    w <= 0 ||
    h <= 0 ||
    l < -1e-6 ||
    t < -1e-6 ||
    l + w > field.width + 1e-6 ||
    t + h > field.height + 1e-6;
  if (!bad) return visible;
  noteOnce(notes, base + 5, isFiniteNumber(w) && w <= 0 ? w : isFiniteNumber(h) && h <= 0 ? h : Number.NaN);
  return { left: 0, top: 0, width: field.width, height: field.height };
}

/** 乱数の値：数でない → 0。0 より小さい → 0。1 以上 → 1 に近い 1 未満。 */
export function fixRand(notes: NoteSlots | null | undefined, base: number, v: unknown): number {
  'worklet';
  if (isFiniteNumber(v) && v >= 0 && v < 1) return v;
  noteOnce(notes, base + 6, isFiniteNumber(v) ? v : Number.NaN);
  if (!isFiniteNumber(v) || v < 0) return 0;
  return 0.999999;
}

/** 触った所（逃げる向きを決める点）：数でない・無限なら false（逃げる向きは、今の向きにする）。 */
export function pointOk(notes: NoteSlots | null | undefined, base: number, p: { x: number; y: number } | null | undefined): boolean {
  'worklet';
  if (p !== null && p !== undefined && isFiniteNumber(p.x) && isFiniteNumber(p.y)) return true;
  noteOnce(notes, base + 7, Number.NaN);
  return false;
}

/** 目玉・体の向きの差（ラジアン）を、−π〜π に収める。 */
export function angleDiff(to: number, from: number): number {
  'worklet';
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  else if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** v を min〜max に収める。 */
export function clampNumber(v: number, min: number, max: number): number {
  'worklet';
  return Math.min(max, Math.max(min, v));
}
