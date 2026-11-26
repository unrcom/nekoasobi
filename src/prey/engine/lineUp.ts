/**
 * 作る獲物を 1 匹ずつ並べる（PreyEngine。今の mix.ts の lineUpPrey を移した。形は変えていない）。
 * order はこのあと世界の中で使わないが、mix.test.ts を書きかえないために残している。
 */
import { PREY_KIND_IDS } from '../kinds';
import { countOf, type PreyCounts } from '../mix';

/**
 * 並びは種類ごと（一覧の順番。描く順番・当たりを調べる順番になる）。
 * order は、種類を順に回したときの順番（紐 → しっぽ → 猫じゃらし → ネズミ → 小鳥 → 紐 → …）で、登場の時刻をずらすのに使う。
 * 0 匹の種類と、数を出し切った種類は飛ばすので、order は 0 から続けて付く。
 */
export function lineUpPrey(counts: PreyCounts, kindIds: readonly string[] = PREY_KIND_IDS): { kind: string; order: number }[] {
  const wanted = kindIds.map((kind) => countOf(counts, kind));
  const orders: number[][] = kindIds.map(() => []);
  let order = 0;
  for (let round = 0; wanted.some((n) => n > round); round += 1) {
    wanted.forEach((n, kindIndex) => {
      if (n > round) {
        orders[kindIndex].push(order);
        order += 1;
      }
    });
  }
  return kindIds.flatMap((kind, kindIndex) => orders[kindIndex].map((o) => ({ kind, order: o })));
}
