import { clampObservedAt, OBSERVED_AHEAD_MS } from '../../src/play/clampObservedAt';

const START = 1_700_000_000_000;
const NOW = START + 60_000;

describe('clampObservedAt（SD8・NFR5.5・R-06）', () => {
  it('U8-UT-19: 範囲の中の時刻は、そのまま返す（整えていない）', () => {
    expect(clampObservedAt(NOW - 100, START, NOW)).toEqual({ at: NOW - 100, clamped: false });
  });

  it('U8-UT-19: 境目：startedAt ちょうど・今 ＋ 1,000 ミリ秒ちょうどは範囲の中。1 ミリ秒外れると今にする', () => {
    expect(clampObservedAt(START, START, NOW).clamped).toBe(false);
    expect(clampObservedAt(NOW + OBSERVED_AHEAD_MS, START, NOW).clamped).toBe(false);
    expect(clampObservedAt(START - 1, START, NOW)).toEqual({ at: NOW, clamped: true });
    expect(clampObservedAt(NOW + OBSERVED_AHEAD_MS + 1, START, NOW)).toEqual({ at: NOW, clamped: true });
  });

  it('U8-UT-19: 別の起点の時計（端末を起動してからのミリ秒）は、今にする', () => {
    expect(clampObservedAt(123_456, START, NOW)).toEqual({ at: NOW, clamped: true });
  });

  it('U8-UT-19: 数でない値（NaN・Infinity）は、今にする', () => {
    expect(clampObservedAt(Number.NaN, START, NOW)).toEqual({ at: NOW, clamped: true });
    expect(clampObservedAt(Number.POSITIVE_INFINITY, START, NOW)).toEqual({ at: NOW, clamped: true });
    expect(clampObservedAt(Number.NEGATIVE_INFINITY, START, NOW)).toEqual({ at: NOW, clamped: true });
  });
});
