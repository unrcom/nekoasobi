/**
 * U2 のテストの道具：順番の段（U1 の PlayStep の写し）を、試験の中で組み立てる。種類の一覧は、本物の PREY_KINDS（7 種類）を使う。
 * 間・ばらつきは 0 にしやすいよう、引数で変えられる（0 秒なら、段を始めたコマで出る）。
 */
import { PREY_KIND_IDS } from '../../src/prey/kinds';
import type { PlayStep } from '../../src/settings/types';

/** 写しの 1 段（種類以外は、使える値）。extra で、使えない値などに差しかえる */
export function step(position: number, kindId: string, extra: Partial<PlayStep> = {}): PlayStep {
  return { position, kindId, count: 2, displaySeconds: 30, intervalSec: 2, spreadSec: 1, sizeScale: 1, speedScale: 1, ...extra };
}

/** 種類の並びから、同じ値の段の並びを作る（position は並びの順）。 */
export function stepsOf(kindIds: readonly string[], extra: Partial<PlayStep> = {}): PlayStep[] {
  return kindIds.map((kindId, i) => step(i, kindId, extra));
}

/** 7 種類を、一覧の順に 1 段ずつ（NFR1 の条件の形。匹数・見せる時間は引数）。 */
export function allKindSteps(count: number, displaySeconds: number, extra: Partial<PlayStep> = {}): PlayStep[] {
  return stepsOf(PREY_KIND_IDS, { count, displaySeconds, ...extra });
}
