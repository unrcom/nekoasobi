/**
 * 値の守りの小道具（PreyEngine。SD2〜SD8）。今は show だけ。isUsableSize・finiteOr・warnOnce・pickPalette は Step 19 で足す。
 * どれも worklet（UI スレッドでも呼ぶため）。
 */

/**
 * 警告の文に入れる、受け取った値の見せ方（投げない）。数と短い文字はそのまま、ほかは型の名前だけにする
 * （長い文字・オブジェクト・関数・Symbol の中身は出さない）。
 */
export function show(value: unknown): string {
  'worklet';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return value.length <= 20 ? `"${value}"` : 'string';
  if (value === null) return 'null';
  return typeof value;
}
