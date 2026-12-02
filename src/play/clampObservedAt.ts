/**
 * 見分けの結果の時刻を、境目で整える純粋な関数（U8 の SD8・NFR5.5・R-06）。
 * 遊びの時計は `Date.now()` のミリ秒 1 つ。結果の時刻が、遊びの始め（`startedAt`）より前か、今より 1,000 ミリ秒を超えて先
 * （別の起点の時計の値・先すぎる値）か、数でないときは、今の時刻を使う。保存・時計・ログには触れない（時刻は引数で受ける）。
 */

/** 今より先に許す幅（ミリ秒） */
export const OBSERVED_AHEAD_MS = 1000;

export type ClampedTime = Readonly<{ at: number; clamped: boolean }>;

export function clampObservedAt(observedAt: number, startedAt: number, now: number): ClampedTime {
  const inRange = Number.isFinite(observedAt) && observedAt >= startedAt && observedAt <= now + OBSERVED_AHEAD_MS;
  return inRange ? { at: observedAt, clamped: false } : { at: now, clamped: true };
}
