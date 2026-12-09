/**
 * 滑らかさを測るときの条件（NFR2.5・U2-LD6。B4 の測りの一時の道）。1 つの値 MEASURE_CONDITION にまとめる。
 * - ふだん（git に記録する値）は null。測りのビルドを作るときだけ、手元で値を入れ、測り終えたら null に戻す。
 *   測りのビルドは `bash scripts/ios-build.sh device --probe` で作る。`archive` と `--probe` なしの `device` は、
 *   作る前に `scripts/check-no-measure.mjs` が、値が入っていたら止める（U2 BR4.5・NFR1.6）。
 * - 使うのは、遊びの画面が世界を作る所の 1 行だけ（今は ui/PlayField.tsx）。確かめ用の表示がオンで、値が null でないときだけ、
 *   値を、世界のふつうの入口から渡す。動き・描き方の中に、測りのための分かれ道を作らない。
 *   - `steps` がないとき：今のとおり、種類ごとの数・間・ばらつき・大きさの倍率・速さの倍率（measureSpecs）を古い入口へ渡す
 *   - `steps` があるとき（U2）：段の並び（種類・匹数・見せる時間）から、順番の入口（PlaySequence）の写しを作って渡す（measureEntranceOf）。
 *     種類ごとの間・ばらつきは、条件の値があればそれ、なければ種類の初めの値。大きさ・速さの倍率は、条件の値を全部の種類に当てる
 * - 飽きの倍率は、この道では作らない。「出す」の測りは、本物のカメラの結果だけで出す（PD3・project.md の Corrections）。
 * - 配るビルドの前に、npm test が通り、MEASURE_CONDITION が null であることを確かめる（U10 へ。G10）。
 */
import { PREY_KINDS } from './kinds';
import type { PlaySequence, PlayStep } from '../settings/types';
import type { PreySpawnSpec } from './types';

/** 測りの 1 段（種類・匹数・見せる時間）。U1 の PlayStep のうち、人が決める 3 つの値 */
export type MeasureStep = {
  kindId: string;
  count: number;
  /** その段を見せる長さ（秒） */
  displaySeconds: number;
};

export type MeasureCondition = {
  /** 種類の id → 匹数（古い入口の測り。`steps` があるときは使わない） */
  counts: Record<string, number>;
  /** 大きさの倍率（B4 は 2.0） */
  sizeScale: number;
  /** 速さの倍率（B4 は 2.0） */
  speedScale: number;
  /** 間（秒）。null なら PreyCatalog の初めの値（D） */
  intervalSec: number | null;
  /** ばらつき（秒）。null なら PreyCatalog の初めの値（D） */
  varianceSec: number | null;
  /**
   * 段の並び（U2。省略できる。省略すれば、今の形のまま）。あれば順番の入口で測る。
   * 例（NFR1 の条件）：7 種類 × 5 匹 × 30 秒・大きさ 2.0・速さ 2.0（`counts` は `{}` でよい）
   */
  steps?: readonly MeasureStep[];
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

/**
 * 測りの条件の段の並びから、順番の入口へ渡す写しを作る（U2。BR4.5）。並びの順のまま、位置は 0 から振り直す。
 * 一覧にない種類の段は入れない（measureSpecs と同じ）。匹数・見せる時間は、そのまま渡す
 * （使えない値は、世界の順番の決めが飛ばす。5 を超える匹数は、世界が 5 に収めて警告を 1 回残す）。
 * 種類ごとの間・ばらつきは、条件の値（null なら種類の初めの値）。大きさ・速さの倍率は、条件の値を全部の種類に当てる
 */
export function measureSequence(condition: MeasureCondition): PlaySequence {
  const steps: PlayStep[] = [];
  for (const step of condition.steps ?? []) {
    const kind = PREY_KINDS.find((k) => k.id === step.kindId);
    if (kind === undefined) continue;
    steps.push({
      position: steps.length,
      kindId: kind.id,
      count: step.count,
      displaySeconds: step.displaySeconds,
      intervalSec: condition.intervalSec ?? kind.defaultIntervalSec,
      spreadSec: condition.varianceSec ?? kind.defaultSpreadSec,
      sizeScale: condition.sizeScale,
      speedScale: condition.speedScale,
    });
  }
  return { steps };
}

/** 測りの条件が世界に渡す入口：順番の入口（`sequence`。`steps` があるとき）か、古い入口の出し方（`specs`） */
export type MeasureEntrance = { sequence: PlaySequence; specs: null } | { sequence: null; specs: PreySpawnSpec[] };

/** 測りの条件から、世界に渡す入口を 1 つ選ぶ。`steps` がある（配列）なら順番の入口、なければ今の出し方 */
export function measureEntranceOf(condition: MeasureCondition): MeasureEntrance {
  if (Array.isArray(condition.steps)) return { sequence: measureSequence(condition), specs: null };
  return { sequence: null, specs: measureSpecs(condition) };
}

/** 段の並びの 1 行の文（NFR1 の測りの記録に写す。段ごとに 種類×匹数×見せる秒（間・ばらつき・大きさ・速さ）） */
function stepsLine(sequence: PlaySequence): string {
  const body = sequence.steps
    .map((s) => `${s.kindId}×${s.count}・${s.displaySeconds}秒(間${s.intervalSec}±${s.spreadSec}秒・大きさ${s.sizeScale}・速さ${s.speedScale})`)
    .join(' → ');
  return `[measure] 世界が受け取った値（順番 ${sequence.steps.length} 段）: ${body}`;
}

/**
 * 世界が受け取った値の 1 行の文（NFR2.5 の 6）。測りの記録に写す。
 * 古い入口の出し方（種類ごとの数・間・ばらつき・大きさ・速さ）か、順番の入口の写し（段の並び）のどちらも受け取る
 */
export function measureLine(input: readonly PreySpawnSpec[] | PlaySequence): string {
  if (!Array.isArray(input)) return stepsLine(input as PlaySequence);
  const body = (input as readonly PreySpawnSpec[]).map((s) => `${s.kindId}×${s.count}(間${s.intervalSec}±${s.spreadSec}秒・大きさ${s.sizeScale}・速さ${s.speedScale})`).join(' ');
  return `[measure] 世界が受け取った値: ${body}`;
}
