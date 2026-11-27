import { LOOK_TUNING, capabilityFor, type LookTuning } from '../../src/domain/lookDetection';
import {
  beginDetect,
  canTakeFrame,
  endSession,
  onCheckResult,
  onCheckTimeout,
  onDetectError,
  onDetectResult,
  onPermissionResult,
  onTick,
  requestPermission,
  startSession,
  toFeed,
  withCameraDebug,
  type CheckInput,
  type LookSession,
} from '../../src/domain/lookSession';

const T0 = 10_000;
const IOS_OK: CheckInput = { cameraLibrary: true, nativeModule: true, native: { ok: true, capability: capabilityFor('ios') }, frontCamera: true };
const ANDROID_OK: CheckInput = { cameraLibrary: true, nativeModule: true, native: { ok: true, capability: capabilityFor('android') }, frontCamera: true };

const catSeen = { present: true, looking: 'no' };
const humanLooking = { present: true, looking: 'yes' };
const nobody = { present: false, looking: 'no' };
const answerIos = { cat: catSeen, human: humanLooking, ms: 120 };
const answerAndroid = { cat: { present: true, looking: 'unknown' }, human: humanLooking, ms: 210 };

function running(platform: 'ios' | 'android' = 'ios'): LookSession {
  let s = startSession(T0, platform);
  s = onCheckResult(s, platform === 'ios' ? IOS_OK : ANDROID_OK);
  s = requestPermission(s);
  return onPermissionResult(s, 'granted');
}

describe('見分けの 1 回の流れ（SM1。T1〜T5）', () => {
  it('off → checking → ready → asking → running と進み、running の初めは結果が空（見分けなし）', () => {
    let s = startSession(T0, 'ios');
    expect(s.status).toBe('checking');
    s = onCheckResult(s, IOS_OK);
    expect(s.status).toBe('ready');
    expect(s.capability).toEqual(capabilityFor('ios'));
    s = requestPermission(s);
    expect(s.status).toBe('asking');
    s = onPermissionResult(s, 'granted');
    expect(s.status).toBe('running');
    expect(toFeed(s)).toMatchObject({ status: 'running', observation: null });
  });

  it('checking の間に頼まれた許可は覚えておき、ready になったらすぐ asking にする', () => {
    let s = startSession(T0, 'ios');
    s = requestPermission(s);
    expect(s.status).toBe('checking');
    expect(s.permissionRequested).toBe(true);
    s = onCheckResult(s, IOS_OK);
    expect(s.status).toBe('asking');
  });

  it('ready でない状態での頼み（unsupported・denied・asking・running）は何もしない', () => {
    const base = startSession(T0, 'ios');
    const states: LookSession[] = [
      onCheckResult(base, { ...IOS_OK, frontCamera: false }),
      onPermissionResult(requestPermission(onCheckResult(base, IOS_OK)), 'denied'),
      requestPermission(onCheckResult(base, IOS_OK)),
      running(),
    ];
    for (const s of states) expect(requestPermission(s)).toBe(s);
  });
});

describe('部品がない（BR2.1・BR2.2）', () => {
  const base = startSession(T0, 'ios');

  it.each([
    ['カメラの部品がない', { ...IOS_OK, cameraLibrary: false }, 'no_camera_library'],
    ['見分けの部品がない', { ...IOS_OK, nativeModule: false }, 'no_native_module'],
    ['iOS 17 未満', { ...IOS_OK, native: { ok: false, reason: 'os_too_old' } }, 'os_too_old'],
    ['Android の部品が読めない', { ...ANDROID_OK, native: { ok: false, reason: 'detector_load_failed' } }, 'detector_load_failed'],
    ['前のカメラがない', { ...IOS_OK, frontCamera: false }, 'no_front_camera'],
  ] as Array<[string, CheckInput, string]>)('%s なら unsupported（%s）にし、許可は聞かない', (_name, input, reason) => {
    const requested = requestPermission(base);
    const s = onCheckResult(requested, input);
    expect(s).toMatchObject({ status: 'unsupported', unsupportedReason: reason, capability: null });
    expect(requestPermission(s).status).toBe('unsupported');
  });

  it('いくつも当たるときは、確かめる順で初めに当たったわけを 1 つだけ残す', () => {
    const s = onCheckResult(base, { cameraLibrary: false, nativeModule: false, native: null, frontCamera: false });
    expect(s.unsupportedReason).toBe('no_camera_library');
  });

  it('調べるのに 5 秒かかったら check_timeout。4.9 秒ではまだ待つ', () => {
    expect(onCheckTimeout(base, T0 + LOOK_TUNING.checkTimeoutMs - 1)).toBe(base);
    expect(onCheckTimeout(base, T0 + LOOK_TUNING.checkTimeoutMs)).toMatchObject({ status: 'unsupported', unsupportedReason: 'check_timeout' });
  });

  it('Android で androidCatDetector が none なら、checking の初めに android_cat_unavailable（部品を読まず許可も聞かない）', () => {
    const none: LookTuning = { ...LOOK_TUNING, androidCatDetector: 'none' };
    const s = startSession(T0, 'android', false, none);
    expect(s).toMatchObject({ status: 'unsupported', unsupportedReason: 'android_cat_unavailable' });
    expect(requestPermission(s).status).toBe('unsupported');
    expect(startSession(T0, 'ios', false, none).status).toBe('checking');
  });

  it('許可の確かめそのものが誤りで終わったら、denied でなく unsupported（permission_check_failed）', () => {
    const asking = requestPermission(onCheckResult(base, IOS_OK));
    expect(onPermissionResult(asking, 'error')).toMatchObject({ status: 'unsupported', unsupportedReason: 'permission_check_failed' });
  });
});

describe('許可を断られた・その回の間は変わらない（BR2.3・BR2.5）', () => {
  it('断られたら denied。カメラは開かない（running にならない）', () => {
    const asking = requestPermission(onCheckResult(startSession(T0, 'ios'), IOS_OK));
    const denied = onPermissionResult(asking, 'denied');
    expect(denied.status).toBe('denied');
    expect(toFeed(denied)).toMatchObject({ status: 'denied', observation: null });
  });

  it('unsupported と denied は、あとから何が来ても変わらない', () => {
    const unsupportedSession = onCheckResult(startSession(T0, 'ios'), { ...IOS_OK, frontCamera: false });
    const deniedSession = onPermissionResult(requestPermission(onCheckResult(startSession(T0, 'ios'), IOS_OK)), 'denied');
    for (const s of [unsupportedSession, deniedSession]) {
      expect(onCheckResult(s, IOS_OK)).toBe(s);
      expect(onPermissionResult(s, 'granted')).toBe(s);
      expect(onCheckTimeout(s, T0 + 60_000)).toBe(s);
      expect(onDetectResult(s, T0 + 1, 1, answerIos)).toBe(s);
    }
  });

  it('許可を確かめている間に回が終わったら、答えが来ても使わない（running にならない）', () => {
    const asking = requestPermission(onCheckResult(startSession(T0, 'ios'), IOS_OK));
    const ended = endSession(asking);
    expect(ended.status).toBe('off');
    expect(onPermissionResult(ended, 'granted').status).toBe('off');
  });
});

describe('コマを取る決め（BR3.1・BR3.2・BR3.3。canTakeFrame）', () => {
  const take = (now: number, lastFrameAt: number, inFlightSince: number, hasBuffer = true, ready = true) =>
    canTakeFrame(now, lastFrameAt, inFlightSince, hasBuffer, ready, LOOK_TUNING.detectionIntervalMs, LOOK_TUNING.inFlightTimeoutMs);

  it('前に取ってから 499 ms では取らず、500 ms で取る', () => {
    expect(take(1_499, 1_000, 0)).toBe(false);
    expect(take(1_500, 1_000, 0)).toBe(true);
  });

  it('見分けの返事を待っている間は取らない', () => {
    expect(take(3_000, 1_000, 1_000)).toBe(false);
    expect(take(5_999, 1_000, 1_000)).toBe(false);
  });

  it('頼んでから 5 秒たてば詰まりとみなして、次を取る', () => {
    expect(take(6_000, 1_000, 1_000)).toBe(true);
  });

  it('箱のないコマ・見分けの部品が使えないときは取らない', () => {
    expect(take(9_000, 1_000, 0, false)).toBe(false);
    expect(take(9_000, 1_000, 0, true, false)).toBe(false);
  });
});

describe('結果が来る・遅れた返事（BR1.2・BR3.3）', () => {
  it('頼んでから返事が来ると、今の結果になり、見分けた数とかかった時間が残る', () => {
    const begun = beginDetect(running(), T0 + 1_000);
    expect(begun.seq).toBe(1);
    const s = onDetectResult(begun.session, T0 + 1_150, 1, answerIos);
    expect(toFeed(s).observation).toEqual({ observedAt: T0 + 1_150, cat: 'visible', human: 'looking' });
    expect(s.inFlight).toBeNull();
    expect(s.debug).toMatchObject({ detectCount: 1, lastDetectMs: 120, errorCount: 0 });
  });

  it('頼みの番号が違う返事は捨てて、lateResultCount に足す。今の結果は変えない', () => {
    const first = beginDetect(running(), T0 + 1_000);
    const stuck = beginDetect(first.session, T0 + 7_000); // 5 秒返らず、次を頼んだ
    expect(stuck.seq).toBe(2);
    const s = onDetectResult(stuck.session, T0 + 7_100, 1, answerIos);
    expect(s.debug.lateResultCount).toBe(1);
    expect(s.latestObservation).toBeNull();
    expect(s.inFlight).toEqual({ seq: 2, requestedAt: T0 + 7_000 });
  });

  it('頼んでから 5 秒たった返事は、次を頼んでいなくても捨てる（5 秒前の絵を今の結果にしない）', () => {
    const begun = beginDetect(running(), T0 + 1_000);
    const s = onDetectResult(begun.session, T0 + 1_000 + LOOK_TUNING.inFlightTimeoutMs, 1, answerIos);
    expect(s.latestObservation).toBeNull();
    expect(s.debug.lateResultCount).toBe(1);
    expect(s.inFlight).toBeNull();
  });

  it('回を終えたあとに来た返事は、使わず、何も変えない', () => {
    const begun = beginDetect(running(), T0 + 1_000);
    const ended = endSession(begun.session);
    const s = onDetectResult(ended, T0 + 1_100, 1, answerIos);
    expect(s).toBe(ended);
    expect(s.latestObservation).toBeNull();
  });

  it('形が合わない答えは、結果を作らず、誤りの数に足す（名前は bad_answer）', () => {
    const begun = beginDetect(running(), T0 + 1_000);
    const s = onDetectResult(begun.session, T0 + 1_100, 1, { cat: 'yes' });
    expect(s.latestObservation).toBeNull();
    expect(s.debug).toMatchObject({ errorCount: 1, lastError: 'bad_answer' });
    expect(s.status).toBe('running');
  });

  it('Android のネコが「見ている」で来たら visible_unknown に直し、lastError に cat_state_corrected を残す', () => {
    const begun = beginDetect(running('android'), T0 + 1_000);
    const s = onDetectResult(begun.session, T0 + 1_200, 1, { cat: { present: true, looking: 'yes' }, human: nobody });
    expect(toFeed(s).observation).toMatchObject({ cat: 'visible_unknown' });
    expect(s.debug.lastError).toBe('cat_state_corrected');
    expect(s.debug.errorCount).toBe(0);
  });

  it('端末の時計が戻っても、結果の時刻 observedAt は増え、回の始まり以上になる', () => {
    let s = running();
    s = onDetectResult(beginDetect(s, T0 + 5_000).session, T0 + 5_100, 1, answerIos);
    expect(s.latestObservation?.observedAt).toBe(T0 + 5_100);
    s = onDetectResult(beginDetect(s, T0 + 5_200).session, T0 + 4_000, 2, answerIos);
    expect(s.latestObservation?.observedAt).toBe(T0 + 5_101);
  });
});

describe('誤りが続く・見分けなし（BR1.4・BR1.5）', () => {
  it('誤りで終わったコマは、結果を作らず「いない」にもしない。running のまま、誤りの名前だけを残す', () => {
    let s = running();
    s = onDetectResult(beginDetect(s, T0 + 1_000).session, T0 + 1_100, 1, answerIos);
    const before = s.latestObservation;
    s = onDetectError(beginDetect(s, T0 + 1_500).session, T0 + 1_600, 2, new Error(`frame_failed ${'x'.repeat(300)}`));
    expect(s.status).toBe('running');
    expect(s.latestObservation).toBe(before);
    expect(s.debug).toMatchObject({ errorCount: 1, lastError: 'frame_failed' });
    expect(s.inFlight).toBeNull();
  });

  it('誤りが続いても running のまま。5 秒で見分けなしになる', () => {
    let s = running();
    s = onDetectResult(beginDetect(s, T0 + 1_000).session, T0 + 1_100, 1, answerIos);
    for (let i = 0; i < 5; i += 1) {
      const t = T0 + 1_500 + i * 500;
      const begun = beginDetect(s, t);
      s = onDetectError(begun.session, t + 50, begun.seq!, new Error('detector_failed'));
    }
    expect(s.status).toBe('running');
    s = onTick(s, T0 + 1_100 + 4_999);
    expect(toFeed(s).observation).not.toBeNull();
    s = onTick(s, T0 + 1_100 + 5_000);
    expect(toFeed(s)).toMatchObject({ status: 'running', observation: null });
  });

  it('まだ結果がないときの見張りは、同じものを返す（画面を作り直さない）', () => {
    const s = running();
    expect(onTick(s, T0 + 60_000)).toBe(s);
  });

  it('遅れた返事の誤りは、数えずに捨てる', () => {
    const begun = beginDetect(running(), T0 + 1_000);
    const s = onDetectError(begun.session, T0 + 9_000, 1, new Error('busy'));
    expect(s.debug.errorCount).toBe(0);
    expect(s.debug.lateResultCount).toBe(1);
  });
});

describe('終える（T9・W5）', () => {
  it('終えるとカメラを止める状態（off）になり、待っている頼みと今の結果は空になる', () => {
    let s = running();
    s = onDetectResult(beginDetect(s, T0 + 1_000).session, T0 + 1_100, 1, answerAndroid);
    const ended = endSession(beginDetect(s, T0 + 1_500).session);
    expect(ended).toMatchObject({ status: 'off', inFlight: null, latestObservation: null });
    expect(toFeed(ended).observation).toBeNull();
    expect(endSession(ended)).toBe(ended);
  });

  it('確かめ用の数（前のカメラ・届いたコマ）を写せる。変わらなければ同じものを返す', () => {
    const s = running();
    const next = withCameraDebug(s, { framesSeen: 12 });
    expect(next.debug.framesSeen).toBe(12);
    expect(withCameraDebug(next, { framesSeen: 12 })).toBe(next);
  });

  it('LookFeed には映像・位置・点数の値が入らない（debug の項目は数と名前だけ）', () => {
    const s = onDetectResult(beginDetect(running(), T0 + 1_000).session, T0 + 1_100, 1, { ...answerIos, cat: { ...catSeen, score: 0.91 } });
    const text = JSON.stringify(toFeed(s));
    expect(text).not.toContain('score');
    expect(text).not.toContain('0.91');
    expect(Object.keys(toFeed(s)).sort()).toEqual(['capability', 'debug', 'observation', 'status', 'unsupportedReason']);
  });
});
