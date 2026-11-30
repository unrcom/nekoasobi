/**
 * 滑らかさを測るときの条件（NFR2.5・U2-LD6。B4 の測りの一時の道）。1 つの値 MEASURE_CONDITION にまとめる。
 * - ふだん（git に記録する値）は null。測りのビルドを作るときだけ、手元で値を入れ、測り終えたら null に戻す。
 * - 使うのは、遊びの画面が世界を作る所の 1 行だけ（今は ui/PlayField.tsx）。確かめ用の表示がオンで、値が null でないときだけ、
 *   値を、世界のふつうの入口（種類ごとの数・間・ばらつき・大きさの倍率・速さの倍率）から渡す。動き・描き方の中に、測りのための分かれ道を作らない。
 * - 飽きの倍率は、この道では作らない。「出す」の測りは、本物のカメラの結果だけで出す（PD3・project.md の Corrections）。
 * - 配るビルドの前に、npm test が通り、MEASURE_CONDITION が null であることを確かめる（U10 へ。G10）。
 */
import { PREY_KINDS } from './kinds';
import type { PreySpawnSpec } from './types';

export type MeasureCondition = {
  /** 種類の id → 匹数 */
  counts: Record<string, number>;
  /** 大きさの倍率（B4 は 2.0） */
  sizeScale: number;
  /** 速さの倍率（B4 は 2.0） */
  speedScale: number;
  /** 間（秒）。null なら PreyCatalog の初めの値（D） */
  intervalSec: number | null;
  /** ばらつき（秒）。null なら PreyCatalog の初めの値（D） */
  varianceSec: number | null;
};

// 測りのビルドを作るときだけ、手元で値を入れる（例は cicd-pipeline.md の 4.7）。git に記録する値は null。
export const MEASURE_CONDITION: MeasureCondition | null = null;

/** 測りの条件から、世界に渡す出し方を作る（一覧の順。0 匹の種類と、一覧にない種類は入れない）。 */
export function measureSpecs(condition: MeasureCondition): PreySpawnSpec[] {
  return PREY_KINDS.flatMap((kind) => {
    const count = condition.counts[kind.id];
    if (typeof count !== 'number' || !(count > 0)) return [];
    return [
      {
        kindId: kind.id,
        count,
        intervalSec: condition.intervalSec ?? kind.defaultIntervalSec,
        spreadSec: condition.varianceSec ?? kind.defaultSpreadSec,
        sizeScale: condition.sizeScale,
        speedScale: condition.speedScale,
      },
    ];
  });
}

/** 世界が受け取った値（種類ごとの数・間・ばらつき・大きさ・速さ）の 1 行の文（NFR2.5 の 6）。測りの記録に写す。 */
export function measureLine(specs: readonly PreySpawnSpec[]): string {
  const body = specs.map((s) => `${s.kindId}×${s.count}(間${s.intervalSec}±${s.spreadSec}秒・大きさ${s.sizeScale}・速さ${s.speedScale})`).join(' ');
  return `[measure] 世界が受け取った値: ${body}`;
}
