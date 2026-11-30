/**
 * 使える動きの部品の一覧（PreyCatalog。名前 → 部品）。種類の modifiers が、ここから名前で引く（BR7.4）。
 * U1 の 5 種類は部品を使わない。U2 が peek（隠れてときどき顔を出す）・dash（止まってから急に走り出す）を足した。
 * 試しの部品 probe はテストだけで使い、ここには入れない。
 */
import { dashModifier } from '../behaviors/dash';
import { peekModifier } from '../behaviors/peek';
import type { MotionModifier } from '../types';

export const MODIFIERS: Readonly<Record<string, MotionModifier>> = {
  peek: peekModifier,
  dash: dashModifier,
};
