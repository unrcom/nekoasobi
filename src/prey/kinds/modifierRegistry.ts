/**
 * 使える動きの部品の一覧（PreyCatalog。名前 → 部品）。種類の modifiers が、ここから名前で引く（BR7.4）。
 * U1 の 5 種類は部品を使わないので空。U2 が peek・dash を足す。試しの部品 probe はテストだけで使い、ここには入れない。
 */
import type { MotionModifier } from '../types';

export const MODIFIERS: Readonly<Record<string, MotionModifier>> = {};
