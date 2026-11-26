/**
 * 値の守りの小道具（PreyEngine。SD2〜SD8）。今は show・isUsableSize・pickPalette（警告なし）。finiteOr・warnOnce と、
 * 毎コマの入口の確かめ、警告の 1 回の印は Step 19 で足す。
 * どれも worklet（UI スレッドでも呼ぶため）。
 */
import { toyPalette, type PlayPalette } from '../kinds/palette';

/** 広さの値が使えるか（数で、有限で、0 より大きい）。見本の四角と、世界の広さに使う。 */
export function isUsableSize(width: unknown, height: unknown): boolean {
  'worklet';
  return typeof width === 'number' && typeof height === 'number' && Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0;
}

/** 背景の設定から、色の組を選ぶ。明るい（'light'）以外は、暗い色の組（知らない値でも落ちない。SD4）。 */
export function pickPalette(background: unknown): PlayPalette {
  'worklet';
  return toyPalette(background === 'light' ? 'light' : 'dark');
}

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
