/**
 * 値の守りの小道具（PreyEngine。SD2〜SD8）。どれも worklet（UI スレッドでも呼ぶため）。状態は持たず、
 * 警告の「1 回だけ」の印は、世界の持ち物 World.warned に書く（モジュールの大域の状態はない。SD3）。
 * 動きや描き方は、これを読まない（PreyEngine だけが使う。BR7.2。noteOnce だけは PreyMotions にある例外）。
 */
import { toyPalette, type PlayPalette } from '../kinds/palette';
import type { NoteSlots, Warned, World } from '../types';

/** 警告の文に入れる値の見せ方（投げない）。数と短い文字はそのまま、ほかは型の名前だけにする（長い文字・オブジェクト・関数・Symbol の中身は出さない）。 */
export function show(value: unknown): string {
  'worklet';
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') return value.length <= 20 ? `"${value}"` : 'string';
  if (value === null) return 'null';
  return typeof value;
}

/** 広さの値が使えるか（数で、有限で、0 より大きい）。見本の四角と、世界の広さに使う（SD5）。 */
export function isUsableSize(width: unknown, height: unknown): boolean {
  'worklet';
  return typeof width === 'number' && typeof height === 'number' && Number.isFinite(width) && Number.isFinite(height) && width > 0 && height > 0;
}

/** 有限の数ならそのまま、そうでなければ fallback（SD2）。 */
export function finiteOr(value: unknown, fallback: number): number {
  'worklet';
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** 警告の受け渡しの入れ物を作る（N1）。配列は作るときに埋め、長さを変えない。 */
export function createNoteSlots(): NoteSlots {
  'worklet';
  const codes: number[] = [];
  const got: number[] = [];
  for (let i = 0; i < 64; i += 1) {
    codes.push(0);
    got.push(0);
  }
  return { seen: [0, 0], count: 0, codes, got };
}

/** 世界の警告の印と入れ物を作る（D4）。boundTo は null から始める。 */
export function createWarned(): Warned {
  'worklet';
  return {
    background: false,
    size: false,
    bored: false,
    input: false,
    skipped: false,
    noPool: false,
    capped: false,
    noLeave: false,
    notes: createNoteSlots(),
    boundTo: null,
  };
}

/** 世界の警告の印と入れ物。文字どおりに書いたテストの世界など、持っていない世界は、ここで作る。 */
export function warnedOf(world: World): Warned {
  'worklet';
  if (!world.warned) world.warned = createWarned();
  return world.warned;
}

/**
 * 世界ごと・原因ごとに 1 回だけ、警告を端末のログに出す（SD3。外には送らない）。
 * 文は、印を付けるときだけ作る（make を呼ぶ）。印が付いたあとは、値を文字にする仕事もしない。
 */
export function warnOnce(
  world: World,
  key: 'background' | 'size' | 'bored' | 'input' | 'skipped' | 'noPool' | 'capped' | 'noLeave',
  make: () => string,
): void {
  'worklet';
  const warned = warnedOf(world);
  if (warned[key]) return;
  warned[key] = true;
  console.warn(make());
}

/**
 * 背景の設定から、色の組を選ぶ。明るい（'light'）なら明るい色の組、それ以外は暗い色の組（SD4）。
 * 暗くも明るくもない値は、暗い色の組を使い、原因 `background` の警告を 1 回残す。
 * 世界を持たない呼び方（drawStill。world が null）は、世界ごとの印がないので、呼ばれるたびに警告を出す（SD3 の最後）。
 */
export function pickPalette(world: World | null, background: unknown): PlayPalette {
  'worklet';
  if (background === 'light') return toyPalette('light');
  if (background !== 'dark') {
    const text = () => `[prey] 知らない背景の設定を暗い色にした: 受け取った値=${show(background)}`;
    if (world) warnOnce(world, 'background', text);
    else console.warn(text());
  }
  return toyPalette('dark');
}
