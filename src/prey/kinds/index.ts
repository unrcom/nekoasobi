/**
 * 獲物の種類の一覧（FR1.2）。種類の情報はここ 1 か所にまとめる。
 * 新しい種類を足すときは、定義のファイルを作って、この一覧に 1 行足す（遊び画面は書き換えない。FR1.4）。
 * 一覧の順番は、獲物を混ぜる順番（端数は先頭から足す）・描く順番・当たりを調べる順番になる。
 */
import type { Behavior, PreyColor, PreyKind, Render } from '../types';
import { ballKind } from './ball';
import { birdJointKind } from './birdJoint';
import { kedamaKind } from './kedama';
import { mouseKind } from './mouse';
import { stringKind } from './string';
import { tailKind } from './tail';
import { teaserKind } from './teaser';

/* eslint-disable @typescript-eslint/no-explicit-any -- 状態の形は種類ごとに違うので、一覧ではまとめて扱う */
// 小鳥は関節と視線のある小鳥（範囲の変更、2026-11-07）。前の小鳥の定義（kinds/bird.ts の birdKind）と Rive の表示は、
// Rive を外すとき（U1 Step 24）に消した。動きの数・大きさ・音・色は kinds/birdJoint.ts にある
export const PREY_KINDS: readonly PreyKind<any>[] = [stringKind, tailKind, teaserKind, mouseKind, birdJointKind, ballKind, kedamaKind];

export const PREY_KIND_IDS: readonly string[] = PREY_KINDS.map((k) => k.id);

// UI スレッドの関数（worklet）に渡すのは、ここから下の、React の部品を含まない表だけにする
/** 種類 → 動きの部品 */
export const PREY_BEHAVIORS: Record<string, Behavior<any>> = Object.fromEntries(PREY_KINDS.map((k) => [k.id, k.motion]));
/** 種類 → 描き方 */
export const PREY_RENDERERS: Record<string, Render<any>> = Object.fromEntries(PREY_KINDS.map((k) => [k.id, k.render]));
/** 種類 → かぶせる前の動き・描き方（見本の base で使う。BR6.5） */
export const PREY_BASE_BEHAVIORS: Record<string, Behavior<any>> = Object.fromEntries(PREY_KINDS.map((k) => [k.id, k.baseMotion]));
export const PREY_BASE_RENDERERS: Record<string, Render<any>> = Object.fromEntries(PREY_KINDS.map((k) => [k.id, k.baseRender]));
/* eslint-enable @typescript-eslint/no-explicit-any */
/** 種類 → 色の番号 */
export const PREY_COLORS: Record<string, PreyColor> = Object.fromEntries(PREY_KINDS.map((k) => [k.id, k.color]));

/** 種類から定義を引く。ない種類は undefined。 */
export function preyKindOf(id: string): PreyKind<unknown> | undefined {
  return PREY_KINDS.find((k) => k.id === id);
}
