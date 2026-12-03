/**
 * 測りの線の表（LC11。本人の決め：Q-A=B。メッセージ ec33edf9）。**線は、ここ 1 か所に置く**。判定の関数（`classifyRun`・`nextHand`）は、線を引数で受ける。
 * - 床（コマ数）：全端末 30（本人の決め。2026-11-27。U1 の `FpsMeter` の `FPS_FLOOR`）
 * - 平均の線・下回ってよい秒の数・有効な窓の長さ：**仮の値**。Build and Test で、測りの値の意味の表を本人に見せてから決める
 */
import { FPS_FLOOR } from '../prey/FpsMeter';

export type MeasureLines = {
  /** 1 秒ごとのコマ数が、これを下回った秒を数える（床ちょうどは数えない） */
  floorFps: number;
  /** 窓の平均のコマ数の線（タブレット・それ以外）。仮 */
  avgLineTablet: number;
  avgLineOther: number;
  /** 下回ってよい秒の数（これを超えたら `miss`）。仮 */
  lowSecondsAllowed: number;
  /** 窓の長さがこれに届かないと有効でない（ミリ秒）。仮 */
  minWindowMs: number;
};

export const MEASURE_LINES: MeasureLines = {
  floorFps: FPS_FLOOR,
  avgLineTablet: 58,
  avgLineOther: 30,
  lowSecondsAllowed: 1,
  minWindowMs: 5_000,
};

export function avgLineOf(lines: MeasureLines, isTablet: boolean): number {
  return isTablet ? lines.avgLineTablet : lines.avgLineOther;
}
