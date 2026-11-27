/**
 * 見分けの 1 回（LookSession）の状態の移り方（SM1・T1〜T9・W1〜W5。U4）。純粋な関数だけで、時刻は引数で受け取る。
 * カメラ・許可・見分けの部品を呼ぶのは、この外（`src/ui/LookDetection.tsx`）。ここは「結果が来たら状態をどう変えるか」だけを決める。
 *
 * 状態（status）は 7 つ：off 使わない・checking 部品を調べている・unsupported 部品がない・ready 許可の頼みを待つ・
 * asking 許可を確かめている・denied 許可を断られた・running 見分けている。
 * 「見分けなし」は状態ではなく、running の中で今の結果が空のとき（BR2.4）。
 * unsupported と denied は、その回の間は変わらない（BR2.5）。次の回は、新しい LookSession を T1 から作る。
 *
 * 映像・位置・点数・顔や体の特徴の値は、どの型にも持たない（NFR1）。誤りは、名前の一覧のどれか 1 つだけ（SD3）。
 */
import {
  INITIAL_LOOK_DEBUG,
  LOOK_TUNING,
  capabilityFor,
  nextObservedAt,
  observationOrNull,
  toLookErrorCode,
  toObservation,
  type LookCapability,
  type LookDebug,
  type LookObservation,
  type LookPlatform,
  type LookTuning,
  type UnsupportedReason,
} from './lookDetection';

export type LookStatus = 'off' | 'checking' | 'unsupported' | 'ready' | 'asking' | 'denied' | 'running';

/** 見分けの部品に頼んで、まだ返事が来ていない 1 回の頼み（BR3.3）。 */
export type InFlightRequest = Readonly<{
  /** 頼みの番号。返事の番号がこれと違えば、その返事は捨てる */
  seq: number;
  requestedAt: number;
}>;

export type LookSession = Readonly<{
  startedAt: number;
  platform: LookPlatform;
  status: LookStatus;
  unsupportedReason: UnsupportedReason | null;
  capability: LookCapability | null;
  /** checking の間に「許可を聞いて」と頼まれたか（ready になったらすぐ聞くため。BR2.6） */
  permissionRequested: boolean;
  /** true にできるのは確かめ画面だけ（BR5.2） */
  previewVisible: boolean;
  lastFrameTakenAt: number;
  inFlight: InFlightRequest | null;
  nextRequestSeq: number;
  latestObservation: LookObservation | null;
  debug: LookDebug;
}>;

/** U8（遊び）と確かめ画面に渡すもの。LookSession の写しで、変わるたびに新しいものを渡す（BR2.4）。 */
export type LookFeed = Readonly<{
  status: LookStatus;
  capability: LookCapability | null;
  /** 今の結果。空は「見分けなし」。status が running でないときは、いつも空 */
  observation: LookObservation | null;
  /** 確かめ用。遊びの側は、わけで扱いを分けない */
  unsupportedReason: UnsupportedReason | null;
  /** 確かめ用の数（映像の値は入らない） */
  debug: LookDebug;
}>;

/**
 * 調べた結果（W1 の 2〜4）。部品が読めたか・見分けの部品の答え・前のカメラ。
 * `native` は、見分けの部品の `capability()` の答え（iOS 17 未満は os_too_old、Android の部品が読めなければ detector_load_failed）。
 */
export type CheckInput = Readonly<{
  cameraLibrary: boolean;
  nativeModule: boolean;
  native: Readonly<{ ok: true; capability: LookCapability }> | Readonly<{ ok: false; reason: UnsupportedReason }> | null;
  frontCamera: boolean;
}>;

/** 許可の確かめの答え（W2）。error は、確かめそのものが誤りで終わったとき。 */
export type PermissionResult = 'granted' | 'denied' | 'error';

/**
 * T1：新しい LookSession を作り、checking にする。
 * Android で、ネコの部品が none（どれも合格の目安に届かなかった。BR4.9）なら、checking の初めに
 * android_cat_unavailable で unsupported にする（部品を読まず、許可も聞かず、カメラも開かない。BR2.2）。
 */
export function startSession(
  now: number,
  platform: LookPlatform,
  previewVisible = false,
  tuning: LookTuning = LOOK_TUNING,
): LookSession {
  const base: LookSession = {
    startedAt: now,
    platform,
    status: 'checking',
    unsupportedReason: null,
    capability: null,
    permissionRequested: false,
    previewVisible,
    lastFrameTakenAt: 0,
    inFlight: null,
    nextRequestSeq: 1,
    latestObservation: null,
    debug: INITIAL_LOOK_DEBUG,
  };
  if (platform === 'android' && tuning.androidCatDetector === 'none') {
    return { ...base, status: 'unsupported', unsupportedReason: 'android_cat_unavailable' };
  }
  return base;
}

function unsupported(s: LookSession, reason: UnsupportedReason): LookSession {
  return { ...s, status: 'unsupported', unsupportedReason: reason, capability: null, latestObservation: null, inFlight: null };
}

/**
 * T2・T3：調べた結果を受け取る。checking のときだけ働く（BR2.5。ほかの状態では何もしない）。
 * 確かめる順は、カメラの部品 → 見分けの部品 → 端末の力 → 前のカメラ。前で止まったら、あとは見ない（BR2.1）。
 * 全部そろえば ready にして、見分けの力を決める。checking の間に許可を頼まれていたら、すぐ asking にする（T4。BR2.6）。
 */
export function onCheckResult(s: LookSession, input: CheckInput): LookSession {
  if (s.status !== 'checking') return s;
  if (!input.cameraLibrary) return unsupported(s, 'no_camera_library');
  if (!input.nativeModule) return unsupported(s, 'no_native_module');
  if (input.native === null) return unsupported(s, 'no_native_module');
  if (!input.native.ok) return unsupported(s, input.native.reason);
  if (!input.frontCamera) return unsupported(s, 'no_front_camera');
  const ready: LookSession = {
    ...s,
    status: 'ready',
    capability: input.native.capability,
    debug: { ...s.debug, deviceFound: true },
  };
  return ready.permissionRequested ? { ...ready, status: 'asking' } : ready;
}

/** T2：調べるのに 5 秒（`checkTimeoutMs`）以上かかったら unsupported（check_timeout。D11）。まだなら何も変えない。 */
export function onCheckTimeout(s: LookSession, now: number, tuning: LookTuning = LOOK_TUNING): LookSession {
  if (s.status !== 'checking') return s;
  if (now - s.startedAt < tuning.checkTimeoutMs) return s;
  return unsupported(s, 'check_timeout');
}

/**
 * 「許可を聞いて」の頼み（T4・BR2.6）。ready なら asking にする。checking の間なら、頼まれたことを覚えて、
 * ready になったらすぐ聞く。unsupported・denied・asking・running・off では何もしない。
 */
export function requestPermission(s: LookSession): LookSession {
  if (s.status === 'ready') return { ...s, status: 'asking' };
  if (s.status === 'checking' && !s.permissionRequested) return { ...s, permissionRequested: true };
  return s;
}

/**
 * T5〜T7：許可の確かめの答え。asking のときだけ働く（確かめている間に回が終わっていれば off なので、使わない。BR2.6）。
 * granted → running（結果はまだ空）。denied → denied（カメラを開かない）。
 * error（確かめそのものが誤り）→ denied にせず、unsupported（permission_check_failed。BR2.3）。
 */
export function onPermissionResult(s: LookSession, result: PermissionResult): LookSession {
  if (s.status !== 'asking') return s;
  if (result === 'granted') return { ...s, status: 'running', latestObservation: null, inFlight: null };
  if (result === 'denied') return { ...s, status: 'denied', latestObservation: null, inFlight: null };
  return unsupported(s, 'permission_check_failed');
}

/**
 * 見分けを頼んだことを残す（W3 の 4）。頼みの番号を付けて返す。running のときだけ働く。
 * コマを取るかどうかは、カメラの側の worklet が `canTakeFrame` で決める。
 */
export function beginDetect(s: LookSession, now: number): { session: LookSession; seq: number | null } {
  if (s.status !== 'running') return { session: s, seq: null };
  const seq = s.nextRequestSeq;
  return {
    session: { ...s, lastFrameTakenAt: now, inFlight: { seq, requestedAt: now }, nextRequestSeq: seq + 1 },
    seq,
  };
}

/**
 * 返事の番号の確かめ（BR3.3）。使ってよい返事なら true。
 * 回が終わっている・running でない・番号が今の頼みと違う・頼んでから 5 秒（`inFlightTimeoutMs`）以上たっている返事は、使わない。
 */
function isCurrentReply(s: LookSession, now: number, seq: number, tuning: LookTuning): boolean {
  if (s.status !== 'running' || s.inFlight === null) return false;
  if (s.inFlight.seq !== seq) return false;
  return now - s.inFlight.requestedAt < tuning.inFlightTimeoutMs;
}

/** 遅れた返事を捨てる。running の間だけ数える（終わった回の返事は、数にも入れず、何も変えない）。 */
function dropLate(s: LookSession, seq: number): LookSession {
  if (s.status !== 'running') return s;
  const stuck = s.inFlight !== null && s.inFlight.seq === seq;
  return { ...s, inFlight: stuck ? null : s.inFlight, debug: { ...s.debug, lateResultCount: s.debug.lateResultCount + 1 } };
}

/**
 * T8：見分けの部品の答えを受け取る（W3 の 6〜9）。
 * 遅れた返事は捨てて lateResultCount に足す（BR3.3）。形が合わない答えは、結果を作らず、errorCount に足す（BR1.1・BR1.5）。
 * 答えなら、状態に直して今の結果にし（BR1.2・BR1.3）、detectCount・かかった時間を残す。待っている頼みは空にする。
 */
export function onDetectResult(
  s: LookSession,
  now: number,
  seq: number,
  answer: unknown,
  tuning: LookTuning = LOOK_TUNING,
): LookSession {
  if (!isCurrentReply(s, now, seq, tuning)) return dropLate(s, seq);
  const capability = s.capability ?? capabilityFor(s.platform);
  const observedAt = nextObservedAt(s.latestObservation === null ? null : s.latestObservation.observedAt, now, s.startedAt);
  const converted = toObservation(answer, observedAt, capability);
  if (!converted.ok) {
    return {
      ...s,
      inFlight: null,
      debug: { ...s.debug, errorCount: s.debug.errorCount + 1, lastError: converted.error },
    };
  }
  return {
    ...s,
    inFlight: null,
    latestObservation: converted.observation,
    debug: {
      ...s.debug,
      detectCount: s.debug.detectCount + 1,
      lastDetectMs: converted.ms ?? s.debug.lastDetectMs,
      lastError: converted.notes.length > 0 ? converted.notes[0] : s.debug.lastError,
    },
  };
}

/**
 * T8：見分けの部品が誤りで終わった（BR1.5）。結果は作らず（「いない」にしない）、errorCount と lastError（名前だけ）を残す。
 * status は running のまま。誤りが続けば、5 秒で見分けなしになる（BR1.4）。遅れた返事の誤りは、数えずに捨てる。
 */
export function onDetectError(
  s: LookSession,
  now: number,
  seq: number,
  error: unknown,
  tuning: LookTuning = LOOK_TUNING,
): LookSession {
  if (!isCurrentReply(s, now, seq, tuning)) return dropLate(s, seq);
  return {
    ...s,
    inFlight: null,
    debug: { ...s.debug, errorCount: s.debug.errorCount + 1, lastError: toLookErrorCode(error) },
  };
}

/**
 * 見分けなしの見張り（W4・BR1.4）。500 ms 以下ごとに呼ぶ。今の結果が 5 秒以上古ければ空にする。
 * 変わらないときは、同じ LookSession をそのまま返す（見張りのたびに画面を作り直さないため）。
 */
export function onTick(s: LookSession, now: number): LookSession {
  if (s.status !== 'running' || s.latestObservation === null) return s;
  if (observationOrNull(s.latestObservation, now) !== null) return s;
  return { ...s, latestObservation: null };
}

/** T9：終える（W5）。待っている頼みの返事は、あとで来ても捨てる（status が off なので使われない）。 */
export function endSession(s: LookSession): LookSession {
  if (s.status === 'off') return s;
  return { ...s, status: 'off', inFlight: null, latestObservation: null };
}

/** 確かめ用の数のうち、カメラの側が持つもの（前のカメラ・届いたコマの数）を写す。 */
export function withCameraDebug(s: LookSession, patch: Partial<Pick<LookDebug, 'deviceFound' | 'framesSeen'>>): LookSession {
  const next = { ...s.debug, ...patch };
  if (next.deviceFound === s.debug.deviceFound && next.framesSeen === s.debug.framesSeen) return s;
  return { ...s, debug: next };
}

/** LookFeed を作る（BR2.4）。running でないときは、今の結果は空。 */
export function toFeed(s: LookSession): LookFeed {
  return {
    status: s.status,
    capability: s.capability,
    observation: s.status === 'running' ? s.latestObservation : null,
    unsupportedReason: s.status === 'unsupported' ? s.unsupportedReason : null,
    debug: s.debug,
  };
}

/** 回が始まっていないとき（使わない）の LookFeed。 */
export const OFF_FEED: LookFeed = {
  status: 'off',
  capability: null,
  observation: null,
  unsupportedReason: null,
  debug: INITIAL_LOOK_DEBUG,
};

/**
 * カメラの側の worklet が、このコマを取るかを決める（BR3.1・BR3.2・BR3.3）。UI スレッドで動く。
 * 'worklet' の関数なので、閉じ込みの変数を読まない（引数だけで決める。U1 のビルド 13 の落ちから）。
 * 取らないのは、前に取ってから 500 ms（`intervalMs`）たっていない・見分けの返事を待っていて頼んでから 5 秒（`timeoutMs`）
 * たっていない・箱がない・見分けの部品がまだ使えない、のどれか。5 秒たっていれば、詰まりとみなして取る。
 */
export function canTakeFrame(
  nowMs: number,
  lastFrameAt: number,
  inFlightSince: number,
  hasNativeBuffer: boolean,
  detectorReady: boolean,
  intervalMs: number,
  timeoutMs: number,
): boolean {
  'worklet';
  if (!detectorReady || !hasNativeBuffer) return false;
  const busy = inFlightSince !== 0 && nowMs - inFlightSince < timeoutMs;
  if (busy) return false;
  return nowMs - lastFrameAt >= intervalMs;
}
