import {
  EMPTY_RUN_TRACKER,
  LOOK_CAMERA_LIGHT,
  LOOK_DETECTION_TIMEOUT_MS,
  LOOK_TUNING,
  LOOK_ERROR_CODES,
  capabilityFor,
  isLookDetectionStale,
  lookDetectionStateOf,
  nextObservedAt,
  summarizeDurations,
  observationOrNull,
  subjectLookState,
  toLookErrorCode,
  toObservation,
  trackRuns,
  type LookObservation,
  type RunTracker,
  type SubjectFrame,
} from '../../src/domain/lookDetection';

const IOS = capabilityFor('ios');
const ANDROID = capabilityFor('android');

describe('subjectLookState（BR1.2）', () => {
  it('見えていて、見ていると分かる結果は looking になる', () => {
    const frame: SubjectFrame = { present: true, looking: 'yes' };
    expect(subjectLookState(frame)).toBe('looking');
  });

  it('見えているが、見ていない結果は visible になる', () => {
    expect(subjectLookState({ present: true, looking: 'no' })).toBe('visible');
  });

  it('見えているが、見ているかは分からない結果は visible_unknown になる', () => {
    expect(subjectLookState({ present: true, looking: 'unknown' })).toBe('visible_unknown');
  });

  it('見えていない結果は、looking の値に関わらず absent になる', () => {
    expect(subjectLookState({ present: false, looking: 'yes' })).toBe('absent');
  });
});

describe('lookDetectionStateOf（BR1.2）', () => {
  it('ネコと人間それぞれの状態をまとめて返す', () => {
    const result = lookDetectionStateOf({
      cat: { present: true, looking: 'yes' },
      human: { present: false, looking: 'no' },
    });
    expect(result).toEqual({ cat: 'looking', human: 'absent' });
  });
});

describe('capabilityFor（BR1.3）', () => {
  it('iOS はネコも人間も「見ている」まで見分け、Android はネコの「見ている」だけ見分けない', () => {
    expect(IOS).toEqual({ platform: 'ios', catPresence: true, catLooking: true, humanPresence: true, humanLooking: true });
    expect(ANDROID).toEqual({ platform: 'android', catPresence: true, catLooking: false, humanPresence: true, humanLooking: true });
  });
});

describe('toObservation：iOS の答え（BR1.1・BR1.2）', () => {
  it('ネコが見ている・人間がいない', () => {
    const result = toObservation({ cat: { present: true, looking: 'yes' }, human: { present: false, looking: 'no' } }, 1_000, IOS);
    expect(result).toEqual({ ok: true, observation: { observedAt: 1_000, cat: 'looking', human: 'absent' }, ms: null, notes: [] });
  });

  it('ネコが映っているだけ・人間が見ている', () => {
    const result = toObservation({ cat: { present: true, looking: 'no' }, human: { present: true, looking: 'yes' } }, 2_000, IOS);
    expect(result).toMatchObject({ ok: true, observation: { cat: 'visible', human: 'looking' } });
  });

  it('どちらもいない', () => {
    const result = toObservation({ cat: { present: false, looking: 'no' }, human: { present: false, looking: 'no' } }, 3_000, IOS);
    expect(result).toMatchObject({ ok: true, observation: { cat: 'absent', human: 'absent' } });
  });
});

describe('toObservation：Android の答え（BR1.3・BR4.3・BR4.4）', () => {
  const catAbsent = { present: false, looking: 'unknown' };

  it.each([
    ['yes', 'looking'],
    ['no', 'visible'],
  ] as const)('人間が %s なら %s（ネコはいない）', (looking, state) => {
    const result = toObservation({ cat: catAbsent, human: { present: true, looking }, ms: 210 }, 1_000, ANDROID);
    expect(result).toMatchObject({ ok: true, observation: { cat: 'absent', human: state }, ms: 210, notes: [] });
  });

  it('人間がいない', () => {
    const result = toObservation({ cat: catAbsent, human: { present: false, looking: 'no' } }, 1_000, ANDROID);
    expect(result).toMatchObject({ ok: true, observation: { human: 'absent' } });
  });

  it('ネコが映っているときは visible_unknown（見ているかは分からない）', () => {
    const result = toObservation({ cat: { present: true, looking: 'unknown' }, human: { present: false, looking: 'no' } }, 1_000, ANDROID);
    expect(result).toMatchObject({ ok: true, observation: { cat: 'visible_unknown' }, notes: [] });
  });

  it('ネコがいないときは absent', () => {
    const result = toObservation({ cat: catAbsent, human: { present: false, looking: 'no' } }, 1_000, ANDROID);
    expect(result).toMatchObject({ ok: true, observation: { cat: 'absent' } });
  });

  it.each(['yes', 'no'] as const)('ネコが looking: %s で来ても visible_unknown に直し、cat_state_corrected の印を付ける', (looking) => {
    const result = toObservation({ cat: { present: true, looking }, human: { present: false, looking: 'no' } }, 1_000, ANDROID);
    expect(result).toMatchObject({ ok: true, observation: { cat: 'visible_unknown' }, notes: ['cat_state_corrected'] });
  });
});

describe('toObservation：形が合わない答え（BR1.2・SD2）', () => {
  const ok = { present: true, looking: 'yes' };

  it.each([
    ['null', null],
    ['文字', 'abc'],
    ['ネコがない', { human: ok }],
    ['人間がない', { cat: ok }],
    ['present が真偽でない', { cat: { present: 'yes', looking: 'yes' }, human: ok }],
    ['looking の値が知らない値', { cat: { present: true, looking: 'maybe' }, human: ok }],
    ['looking がない', { cat: { present: true }, human: ok }],
    ['古い形（looking が真偽）', { cat: { present: true, looking: true }, human: ok }],
  ])('%s は bad_answer', (_name, answer) => {
    expect(toObservation(answer, 1_000, IOS)).toEqual({ ok: false, error: 'bad_answer' });
  });

  it('「見ている」を見分ける対象（iOS のネコ・人間）が unknown なら bad_answer', () => {
    expect(toObservation({ cat: { present: true, looking: 'unknown' }, human: ok }, 1, IOS)).toEqual({ ok: false, error: 'bad_answer' });
    expect(toObservation({ cat: { present: false, looking: 'no' }, human: { present: true, looking: 'unknown' } }, 1, ANDROID)).toEqual({
      ok: false,
      error: 'bad_answer',
    });
  });

  it('余分な項目（点数・位置など）つきの答えは、結果に入らない', () => {
    const answer = {
      cat: { present: true, looking: 'no', score: 0.93, box: [1, 2, 3, 4] },
      human: { present: true, looking: 'yes', yaw: 12.5, landmarks: [1, 2] },
      ms: 200,
      secret: 'x',
    };
    const result = toObservation(answer, 1_000, IOS);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(Object.keys(result.observation).sort()).toEqual(['cat', 'human', 'observedAt']);
    const text = JSON.stringify(result);
    for (const leaked of ['score', 'box', 'yaw', 'landmarks', 'secret', '0.93']) {
      expect(text).not.toContain(leaked);
    }
  });

  it('かかった時間 ms は、0 以上の数だけ受け取り、ほかは null にする', () => {
    const base = { cat: { present: false, looking: 'no' }, human: { present: false, looking: 'no' } };
    expect(toObservation({ ...base, ms: 215.6 }, 1, IOS)).toMatchObject({ ms: 216 });
    expect(toObservation({ ...base, ms: -3 }, 1, IOS)).toMatchObject({ ms: null });
    expect(toObservation({ ...base, ms: 'fast' }, 1, IOS)).toMatchObject({ ms: null });
    expect(toObservation({ ...base, ms: Number.NaN }, 1, IOS)).toMatchObject({ ms: null });
  });
});

describe('toLookErrorCode（SD3）', () => {
  it('部品の長い誤りの文でも、名前の一覧のどれか 1 つだけを返す', () => {
    const long = new Error(`Call to function 'LookDetector.detect' has been rejected. → Caused by: frame_failed ${'x'.repeat(500)} at /Users/someone/secret/path`);
    const code = toLookErrorCode(long);
    expect(code).toBe('frame_failed');
    expect(LOOK_ERROR_CODES).toContain(code);
  });

  it('名前そのものの文字列も受け取る', () => {
    expect(toLookErrorCode('busy')).toBe('busy');
    expect(toLookErrorCode(new Error('detector_failed'))).toBe('detector_failed');
  });

  it('どの名前にも当たらなければ unknown。誤りでない印（cat_state_corrected）は誤りとして返さない', () => {
    expect(toLookErrorCode(new Error('何かが起きた'))).toBe('unknown');
    expect(toLookErrorCode(undefined)).toBe('unknown');
    expect(toLookErrorCode(new Error('cat_state_corrected'))).toBe('unknown');
  });
});

describe('見分けなし（BR1.4）', () => {
  const observation: LookObservation = { observedAt: 1_000, cat: 'visible_unknown', human: 'absent' };

  it('結果が来てから 4.9 秒は、今の結果のまま', () => {
    expect(observationOrNull(observation, 1_000 + LOOK_DETECTION_TIMEOUT_MS - 100)).toBe(observation);
    expect(isLookDetectionStale(1_000, 1_000 + LOOK_DETECTION_TIMEOUT_MS - 1)).toBe(false);
  });

  it('5.0 秒たつと空（見分けなし）になる', () => {
    expect(observationOrNull(observation, 1_000 + LOOK_DETECTION_TIMEOUT_MS)).toBeNull();
    expect(isLookDetectionStale(1_000, 1_000 + LOOK_DETECTION_TIMEOUT_MS)).toBe(true);
  });

  it('まだ結果がないときは空（はじめから見分けなし）', () => {
    expect(observationOrNull(null, 0)).toBeNull();
    expect(isLookDetectionStale(null, 0)).toBe(true);
  });
});

describe('nextObservedAt（R-09）', () => {
  it('はじめの結果は、今の時刻', () => {
    expect(nextObservedAt(null, 5_000, 1_000)).toBe(5_000);
  });

  it('端末の時計が戻っても、前の結果より 1 つ以上大きくなる', () => {
    expect(nextObservedAt(5_000, 4_000)).toBe(5_001);
    expect(nextObservedAt(5_000, 5_000)).toBe(5_001);
  });

  it('時計が進んでいれば、今の時刻のまま', () => {
    expect(nextObservedAt(5_000, 5_500)).toBe(5_500);
  });

  it('時計が回の始まりより前に戻っても、始まりの時刻以上になる', () => {
    expect(nextObservedAt(null, 500, 1_000)).toBe(1_000);
  });
});

describe('trackRuns（表示の続き。確かめ用）', () => {
  const obs = (cat: LookObservation['cat'], human: LookObservation['human'], at = 0): LookObservation => ({ observedAt: at, cat, human });
  const run = (steps: Array<[LookObservation | null, number]>): RunTracker =>
    steps.reduce((tracker, [observation, now]) => trackRuns(tracker, observation, now), EMPTY_RUN_TRACKER);

  it('同じ状態が続くと、続いた長さが増え、切りかわりの数は 0 のまま', () => {
    const tracker = run([
      [obs('visible_unknown', 'absent'), 1_000],
      [obs('visible_unknown', 'absent'), 4_000],
      [obs('visible_unknown', 'absent'), 12_000],
    ]);
    expect(tracker.cat).toMatchObject({ state: 'visible_unknown', currentMs: 11_000, switches: 0 });
    expect(tracker.cat.longestMs.visible_unknown).toBe(11_000);
    expect(tracker.human).toMatchObject({ state: 'absent', currentMs: 11_000, switches: 0 });
  });

  it('切りかわると数が増え、前の状態の最長が残る', () => {
    const tracker = run([
      [obs('visible', 'absent'), 0],
      [obs('visible', 'absent'), 5_000],
      [obs('looking', 'absent'), 6_000],
      [obs('visible', 'absent'), 7_000],
      [obs('visible', 'absent'), 8_000],
    ]);
    expect(tracker.cat.switches).toBe(2);
    expect(tracker.cat.longestMs.visible).toBe(6_000 - 0);
    expect(tracker.cat.longestMs.looking).toBe(1_000);
    expect(tracker.cat.currentMs).toBe(1_000);
    expect(tracker.human.switches).toBe(0);
  });

  it('見分けなし（空の結果）は 1 つの状態として数え、切りかわりにも入る', () => {
    const tracker = run([
      [obs('visible', 'looking'), 0],
      [null, 3_000],
      [null, 4_000],
      [obs('visible', 'looking'), 6_000],
    ]);
    expect(tracker.cat.switches).toBe(2);
    expect(tracker.cat.longestMs.none).toBe(3_000);
    expect(tracker.human.longestMs.looking).toBe(3_000);
  });

  it('同じ時刻で呼んでも、数は増えない', () => {
    const once = run([[obs('visible', 'absent'), 1_000]]);
    const twice = trackRuns(once, obs('visible', 'absent'), 1_000);
    expect(twice.cat).toEqual(once.cat);
    expect(twice.human).toEqual(once.human);
  });

  it('時計が戻っても、続いた長さは 0 より小さくならない', () => {
    const tracker = run([
      [obs('visible', 'absent'), 5_000],
      [obs('visible', 'absent'), 4_000],
    ]);
    expect(tracker.cat.currentMs).toBe(0);
  });

  it('まだ 1 回も数えていない状態では、状態は null', () => {
    expect(EMPTY_RUN_TRACKER.cat.state).toBeNull();
    expect(EMPTY_RUN_TRACKER.cat.switches).toBe(0);
  });
});

describe('summarizeDurations（確かめ用。NFR2.5）', () => {
  it('空なら、数 0・中央値と最長は null', () => {
    expect(summarizeDurations([])).toEqual({ count: 0, medianMs: null, maxMs: null });
  });

  it('奇数個は真ん中、偶数個は真ん中 2 つの平均（四捨五入）を中央値にし、最長も返す', () => {
    expect(summarizeDurations([300, 100, 200])).toEqual({ count: 3, medianMs: 200, maxMs: 300 });
    expect(summarizeDurations([100, 201, 400, 50])).toEqual({ count: 4, medianMs: 151, maxMs: 400 });
  });

  it('元の一覧を並べかえない', () => {
    const values = [3, 1, 2];
    summarizeDurations(values);
    expect(values).toEqual([3, 1, 2]);
  });
});

describe('LOOK_CAMERA_LIGHT（カメラの流れを軽くする設定。ビルド 25）', () => {
  it('見分けの間隔（0.5 秒に 1 回）より細かく流れ、かつ 30 コマ／秒よりずっと少ない', () => {
    const detectionsPerSec = 1000 / LOOK_TUNING.detectionIntervalMs;
    expect(LOOK_CAMERA_LIGHT.fps).toBeGreaterThanOrEqual(detectionsPerSec * 2);
    expect(LOOK_CAMERA_LIGHT.fps).toBeLessThanOrEqual(15);
  });

  it('大きさの長辺は、ネコの見分けの入力の長辺（640）と同じ。顔の見分けに足りる 480 以上', () => {
    const { width, height } = LOOK_CAMERA_LIGHT.targetResolution;
    expect(Math.max(width, height)).toBe(LOOK_TUNING.androidCatInputLongSide);
    expect(Math.min(width, height)).toBeGreaterThanOrEqual(480);
  });
});
