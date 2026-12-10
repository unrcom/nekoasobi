/**
 * 触らない遊びの記録（0.4.0 の B-75。U6）：記録にした「触らなかった遊び」から、保存の入口（`buildRecord`）が作る値。
 * `buildRecord` のコードは変えていない。触った回数 0・当たった数が空の記録が、いまの項目だけで作られることを確かめる（NFR5.1）。
 */
import { buildRecord } from '../../src/play/buildRecord';
import { endByOwner, outcomeOf, startSession, tick } from '../../src/domain/playSession';

const S = 1000;
const T0 = 1_000_000;
const CLIENT_ID = 'client-untouched-1';

const EXISTING_KEYS = ['cameraUsed', 'catDurationMs', 'clientId', 'durationMs', 'elapsedMs', 'hitCounts', 'humanDurationMs', 'playedAt', 'tapCount'];

/** 触らず 25 秒で飼い主が終えた遊び（カメラなし）の、記録にした結果 */
const untouchedOutcome = () => {
  const outcome = outcomeOf(endByOwner(startSession(T0, { playCapMinutes: 5, absentEndSeconds: 30 }), T0 + 25 * S));
  if (!outcome.recorded) throw new Error('触らなくても 10 秒以上なら記録になるはず');
  return outcome;
};

describe('buildRecord：触らなかった遊び（B-75）', () => {
  it('触った回数 0・当たった数が空・日時は始めた時刻・遊んだ時間と elapsedMs が同じ・カメラなしの内わけ 0', () => {
    const record = buildRecord(untouchedOutcome(), CLIENT_ID, 0, {});
    expect(record).toEqual({
      clientId: CLIENT_ID,
      playedAt: new Date(T0).toISOString(),
      durationMs: 25 * S,
      elapsedMs: 25 * S,
      cameraUsed: false,
      catDurationMs: 0,
      humanDurationMs: 0,
      tapCount: 0,
      hitCounts: {},
    });
    expect(record.durationMs).toBe(record.elapsedMs);
  });

  it('記録の値に、いまの項目以外の項目がない（キーの一覧を比べる）。上限のないときは cappedAtMinutes のキーもない', () => {
    const record = buildRecord(untouchedOutcome(), CLIENT_ID, 0, {});
    expect(Object.keys(record).sort()).toEqual(EXISTING_KEYS);
  });

  it('上限で終わった触らない遊びは、上限の分（cappedAtMinutes）だけが増える。ほかの項目は同じ', () => {
    const capped = outcomeOf(tick(startSession(T0, { playCapMinutes: 1, absentEndSeconds: 30 }), T0 + 60 * S));
    if (!capped.recorded) throw new Error('上限で終わった触らない遊びは記録になるはず');
    const record = buildRecord(capped, CLIENT_ID, 0, {});
    expect(Object.keys(record).sort()).toEqual([...EXISTING_KEYS, 'cappedAtMinutes'].sort());
    expect(record).toMatchObject({ tapCount: 0, hitCounts: {}, cappedAtMinutes: 1, durationMs: 60 * S, elapsedMs: 60 * S, cameraUsed: false });
  });
});
