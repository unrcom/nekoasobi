/**
 * 警告の受け渡しの「書く側」（PreyMotions。N3）。獲物の動きの中（UI スレッド）から呼ぶ。
 * 書いたものは、世界の操作の終わりに、PreyEngine の drainNotes が端末のログに出す。
 * PreyMotions が PreyEngine の守りの小道具を読まない決めの、ただ 1 つの例外（NoteSlots の中の配列に書くだけで、ほかを読まない）。
 */
import type { NoteSlots } from '../types';

/**
 * 値の名前の番号 code（0〜63）ごとに、1 回だけ、受け取った値 got を記録する。
 * notes が null（止まった形・単体のテストなど）なら何もしない。印があれば何もしない。新しい配列や物は作らない。
 */
export function noteOnce(notes: NoteSlots | null | undefined, code: number, got: number): void {
  'worklet';
  if (!notes) return;
  if (!(code >= 0 && code < 64) || code !== Math.floor(code)) return;
  const w = code >> 5;
  const bit = 1 << (code & 31);
  if ((notes.seen[w] & bit) !== 0) return;
  notes.seen[w] |= bit;
  notes.codes[notes.count] = code;
  notes.got[notes.count] = got;
  notes.count += 1;
}
