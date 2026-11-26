/**
 * 遊びの画面が世界に渡す「出し方」（PreySpawnSpec）を、今の設定から作る。
 * U8（遊び）ができるまでの渡し方：数は今の設定の「種類ごとの数」、間とばらつきは PreyCatalog の初めの値（BR8.1）、倍率は 1。
 * U8 が獲物ごとの設定（間・ばらつき・大きさ・速さ）から作る形にかえるとき、このファイルごと置きかえる。
 */
import { countOf, type PreyCounts } from '../prey/mix';
import { PREY_KINDS } from '../prey/kinds';
import type { PreySpawnSpec } from '../prey/types';

/** 種類の一覧の順に、数が 1 匹以上の種類だけの出し方を作る。 */
export function specsOfCounts(counts: PreyCounts): PreySpawnSpec[] {
  return PREY_KINDS.flatMap((kind) => {
    const count = countOf(counts, kind.id);
    if (count <= 0) return [];
    return [
      {
        kindId: kind.id,
        count,
        intervalSec: kind.defaultIntervalSec,
        spreadSec: kind.defaultSpreadSec,
        sizeScale: 1,
        speedScale: 1,
      },
    ];
  });
}
