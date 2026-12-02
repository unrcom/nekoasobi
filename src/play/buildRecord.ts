/**
 * 遊びの結果（`outcomeOf`）から、U6 に渡す記録の値を作る純粋な関数（U8 の WF5・SD7）。
 * キーは WF5 の表のものだけを 1 つずつ書く（`...x` で写さない）。userId・鍵・見分けの値・clientId 以外の識別の値は持たない（NFR1.2・NFR3.1）。
 * clientId は呼び手が作って渡す（遊び 1 回につき 1 回だけ。R-05）。
 */
import type { SessionOutcome } from '../domain/playSession';
import type { HitCounts, NewRecord } from '../domain/records';

type RecordedOutcome = Extract<SessionOutcome, { recorded: true }>;

export function buildRecord(outcome: RecordedOutcome, clientId: string, tapCount: number, hitCounts: HitCounts): NewRecord {
  const record: NewRecord = {
    clientId,
    playedAt: outcome.playedAt,
    // 大きい数字は、始めてから終わるまでの実時間にそろえる（FR4.1・FR9.1）。duration_ms 列も互換のため同じ値を入れる
    durationMs: outcome.durationMs,
    elapsedMs: outcome.durationMs,
    cameraUsed: outcome.cameraUsed,
    catDurationMs: outcome.catDurationMs,
    humanDurationMs: outcome.humanDurationMs,
    tapCount,
    hitCounts,
  };
  if (outcome.cappedAtMinutes !== undefined) record.cappedAtMinutes = outcome.cappedAtMinutes;
  return record;
}
