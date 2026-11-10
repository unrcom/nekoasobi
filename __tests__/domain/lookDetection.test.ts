import {
  LOOK_DETECTION_TIMEOUT_MS,
  isLookDetectionStale,
  lookDetectionStateOf,
  subjectLookState,
  type SubjectFrame,
} from '../../src/domain/lookDetection';

describe('subjectLookState (FR1.1)', () => {
  it('見えていて、見ていると分かる結果を渡すと looking になる', () => {
    const frame: SubjectFrame = { present: true, looking: true };
    expect(subjectLookState(frame)).toBe('looking');
  });

  it('見えているが、見ているかは分からない結果を渡すと visible になる', () => {
    const frame: SubjectFrame = { present: true, looking: false };
    expect(subjectLookState(frame)).toBe('visible');
  });

  it('見えていない結果を渡すと absent になる', () => {
    const frame: SubjectFrame = { present: false, looking: false };
    expect(subjectLookState(frame)).toBe('absent');
  });
});

describe('lookDetectionStateOf (FR1.1)', () => {
  it('ネコと人間それぞれの状態をまとめて返す', () => {
    const result = lookDetectionStateOf({
      cat: { present: true, looking: true },
      human: { present: false, looking: false },
    });
    expect(result).toEqual({ cat: 'looking', human: 'absent' });
  });
});

describe('isLookDetectionStale (FR1.4)', () => {
  it('結果が来てから5秒未満なら見分けなしにならない', () => {
    const lastResultAt = 1_000;
    const now = lastResultAt + LOOK_DETECTION_TIMEOUT_MS - 1;
    expect(isLookDetectionStale(lastResultAt, now)).toBe(false);
  });

  it('結果が来なくなってから5秒たつと見分けなしになる', () => {
    const lastResultAt = 1_000;
    const now = lastResultAt + LOOK_DETECTION_TIMEOUT_MS;
    expect(isLookDetectionStale(lastResultAt, now)).toBe(true);
  });

  it('一度も結果が来ていない場合（カメラが使えない端末、FR1.5）は見分けなしになる', () => {
    expect(isLookDetectionStale(null, 0)).toBe(true);
  });
});
