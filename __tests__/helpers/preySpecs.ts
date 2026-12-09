/**
 * テスト用の「出し方」の作り方：種類ごとの数から、種類の一覧の順に、数が 1 匹以上の種類だけの `PreySpawnSpec` を作る。
 * 間とばらつきは `PREY_KINDS` の初めの値・倍率は 1。（U8 が、仮のつなぎ `src/ui/playSpecs.ts` を消したとき、
 * 世界の結合の見本〔`integrationSlice.test.ts`〕のためにここへ移した。本物の画面は、順番の写し（`toPlaySequence`）を使う。古い `toPlayInput` は U4 が消した。）
 */
import { countOf, type PreyCounts } from '../../src/prey/mix';
import { PREY_KINDS } from '../../src/prey/kinds';
import type { PreySpawnSpec } from '../../src/prey/types';

export function specsOfCounts(counts: PreyCounts): PreySpawnSpec[] {
  return PREY_KINDS.flatMap((kind) => {
    const count = countOf(counts, kind.id);
    if (count <= 0) return [];
    return [{ kindId: kind.id, count, intervalSec: kind.defaultIntervalSec, spreadSec: kind.defaultSpreadSec, sizeScale: 1, speedScale: 1 }];
  });
}
