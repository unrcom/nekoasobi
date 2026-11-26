import { splitEvenly, toPreyCounts, type PreyCounts } from '../../src/prey/mix';
import type { PreySpawnSpec } from '../../src/prey/types';

/** 合計 total 匹を、5 種類に同じ数ずつ分けた種類ごとの数（30 匹なら各 6 匹）。 */
export function evenly(total: number): PreyCounts {
  return toPreyCounts(splitEvenly(total));
}

/**
 * 種類ごとの数を、世界に渡す出し方にする。間 0 秒・ばらつき 0 秒（最初のコマで出る）、大きさと速さは 1 倍。
 * 作ったあと、1 コマ進めると、獲物がみな出る。0 匹の種類は入れない。
 */
export function specsOf(counts: PreyCounts, intervalSec = 0, spreadSec = 0): PreySpawnSpec[] {
  return Object.entries(counts)
    .filter(([, count]) => count > 0)
    .map(([kindId, count]) => ({ kindId, count, intervalSec, spreadSec, sizeScale: 1, speedScale: 1 }));
}
