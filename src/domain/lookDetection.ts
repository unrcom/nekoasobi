/**
 * カメラの見分け結果から、ネコ・人間それぞれの状態を決める純粋関数（FR13.1・FR13.2。U4）。
 * カメラ・見分けの部品（react-native-vision-camera など）の出力そのものには依存しない。
 * 見分けの部品が返した答え（`unknown`）を、この中の許可リスト方式の出口（`toObservation`）で
 * 新しい小さなオブジェクトに直してから、アプリの中で使う（SD2）。
 *
 * 状態（LookState。BR1.1）：
 *   looking         … 見えていて、見ていると分かる
 *   visible         … 見えているが、見ていない
 *   visible_unknown … 見えているが、見ているかは分からない（Android のネコだけ。BR1.3）
 *   absent          … 見えていない
 *
 * 見分けなし（BR1.4）：結果が 5 秒（`noDetectionAfterMs`）来なければ、今の結果を空（null）にして表す。
 *
 * 映像・位置・点数・顔や体の特徴の値は、どの型にも持たない（NFR1・BR1.1）。
 * 時刻は、すべて引数で受け取る（`Date.now()` を直に読まない）。
 */

export type LookState = 'looking' | 'visible' | 'visible_unknown' | 'absent';

/** 見ているかの答え。「分からない」は unknown（BR1.2）。 */
export type LookingAnswer = 'yes' | 'no' | 'unknown';

export type LookPlatform = 'ios' | 'android';

/**
 * 見分けの誤りの名前の一覧（SD3）。誤りは、この名前のどれか 1 つだけを持ち、部品の誤りの文は持たない。
 * `cat_state_corrected` は、誤りではなく「見分けの力に合わせて状態を直した」という印（BR1.3）。
 */
export const LOOK_ERROR_CODES = [
  'detector_failed',
  'bad_answer',
  'busy',
  'frame_failed',
  'cat_state_corrected',
  'unknown',
] as const;
export type LookErrorCode = (typeof LOOK_ERROR_CODES)[number];

/** 部品がない（unsupported）のわけ（BR2.2）。初めに当たったものを 1 つだけ持つ。 */
export const UNSUPPORTED_REASONS = [
  'no_camera_library',
  'no_native_module',
  'os_too_old',
  'detector_load_failed',
  'no_front_camera',
  'permission_check_failed',
  'check_timeout',
  'android_cat_unavailable',
] as const;
export type UnsupportedReason = (typeof UNSUPPORTED_REASONS)[number];

/** 見分けの決まりの値（LookTuning。コードの中の決まった値で、飼い主は変えない）。 */
export type LookTuning = Readonly<{
  /** コマを取る間（iOS・Android 同じ。BR3.1） */
  detectionIntervalMs: number;
  /** 頼んでから、これだけ返らなければ詰まりとみなす（BR3.3） */
  inFlightTimeoutMs: number;
  /** 結果がこれだけ来なければ見分けなし（BR1.4） */
  noDetectionAfterMs: number;
  /** 見分けなしの見張りの間（BR1.4。500 以下） */
  noDetectionCheckMs: number;
  /** 調べる（checking）の上限（BR2.2 の check_timeout） */
  checkTimeoutMs: number;
  iosCatKeypointMinConfidence: number;
  iosCatEyeDistanceMin: number;
  iosHumanYawLimitRad: number;
  androidHumanYawLimitDeg: number;
  /** Android のネコの部品（BR4.5・BR4.9）。none なら Android はカメラを使わない */
  androidCatDetector: 'mediapipe_object_detector' | 'mlkit_image_labeling' | 'none';
  androidCatLabel: string;
  androidCatMinScore: number;
  androidCatInputLongSide: number;
}>;

/**
 * 決まった値。Android のネコの部品は、本人が選んだ ML Kit の画像のラベル付け（点数 0.5・長辺 640。
 * 実機の早い確かめ R1 のあとも直していない。delivery-record.md の Step 9）。
 */
export const LOOK_TUNING: LookTuning = {
  detectionIntervalMs: 500,
  inFlightTimeoutMs: 5_000,
  noDetectionAfterMs: 5_000,
  noDetectionCheckMs: 500,
  checkTimeoutMs: 5_000,
  iosCatKeypointMinConfidence: 0.3,
  iosCatEyeDistanceMin: 0.02,
  iosHumanYawLimitRad: 0.52,
  androidHumanYawLimitDeg: 30,
  androidCatDetector: 'mlkit_image_labeling',
  androidCatLabel: 'Cat',
  androidCatMinScore: 0.5,
  androidCatInputLongSide: 640,
};

/**
 * カメラの流す量を軽くする設定（ビルド 25。Android の遊びで、使わないコマまで 30 コマ・720p で流れて、
 * カメラの部品と描く側が重なって固まるのを、減らすため）。見分けは 0.5 秒に 1 回（2 コマ／秒）なので、
 * 1 秒に 10 コマ・480×640（ネコの見分けの入力の長辺 640 と同じ）で足りる。
 * 元（ビルド 24 まで）の流し方に戻すときは `enabled` を false にする（すると、コマ数も大きさも既定のまま）。
 * iOS には掛けない（iOS は今のまま）。
 */
export const LOOK_CAMERA_LIGHT = Object.freeze({
  enabled: true,
  fps: 10,
  targetResolution: Object.freeze({ width: 480, height: 640 }),
});

/** 見分けの結果が来なくなってから「見分けなし」とするまでの長さ（BR1.4）。 */
export const LOOK_DETECTION_TIMEOUT_MS = LOOK_TUNING.noDetectionAfterMs;

/**
 * 1 コマ・1 つの対象（ネコか人間）の、見分けの部品の答え。この型の値は、LookDetection の外には出さない。
 * `present` が false のとき、`looking` は使わない。
 */
export type SubjectFrame = Readonly<{
  present: boolean;
  looking: LookingAnswer;
}>;

/** 1 コマの見分けの部品の答え（ネコ・人間）。 */
export type LookDetectionFrame = Readonly<{
  cat: SubjectFrame;
  human: SubjectFrame;
}>;

/**
 * この端末で、ネコと人間をどこまで見分けられるか（BR1.3）。見分けを始める前に決まり、その回の間は変わらない。
 * iOS（17 以上）は 4 つとも true。Android は、ネコの「見ている」だけ false。
 */
export type LookCapability = Readonly<{
  platform: LookPlatform;
  catPresence: boolean;
  catLooking: boolean;
  humanPresence: boolean;
  humanLooking: boolean;
}>;

export function capabilityFor(platform: LookPlatform): LookCapability {
  return {
    platform,
    catPresence: true,
    catLooking: platform === 'ios',
    humanPresence: true,
    humanLooking: true,
  };
}

/** 1 コマの見分けの結果。持つのは、時刻とネコ・人間の状態だけ（BR1.1）。 */
export type LookObservation = Readonly<{
  /** 結果がアプリの側に届いた時刻（ミリ秒）。1 つの見分けの回の中で重ならない（R-09） */
  observedAt: number;
  cat: LookState;
  human: LookState;
}>;

/** 確かめ用の数（映像・位置・点数・顔や体の特徴の値は入れない。NFR1）。 */
export type LookDebug = Readonly<{
  deviceFound: boolean;
  framesSeen: number;
  detectCount: number;
  errorCount: number;
  /** 詰まりとみなしたあとに返って、捨てた数（BR3.3） */
  lateResultCount: number;
  /** 最後の誤りの名前だけ（SD3）。部品の誤りの文は持たない */
  lastError: LookErrorCode | null;
  /** 直近の 1 回の見分けにかかった時間（Android は顔とネコの合計。ミリ秒） */
  lastDetectMs: number | null;
}>;

export const INITIAL_LOOK_DEBUG: LookDebug = {
  deviceFound: false,
  framesSeen: 0,
  detectCount: 0,
  errorCount: 0,
  lateResultCount: 0,
  lastError: null,
  lastDetectMs: null,
};

/**
 * 1 対象ぶんの見分け結果を、4 値の状態にする（BR1.2）。
 * - 見えていなければ absent
 * - 見えていて、見ていると分かれば looking、見ていなければ visible、分からなければ visible_unknown
 */
export function subjectLookState(frame: SubjectFrame): LookState {
  if (!frame.present) return 'absent';
  if (frame.looking === 'yes') return 'looking';
  if (frame.looking === 'no') return 'visible';
  return 'visible_unknown';
}

/** 1 コマぶんの見分け結果を、ネコ・人間それぞれの状態にする（BR1.2）。 */
export type LookDetectionResult = Readonly<{
  cat: LookState;
  human: LookState;
}>;

export function lookDetectionStateOf(frame: LookDetectionFrame): LookDetectionResult {
  return {
    cat: subjectLookState(frame.cat),
    human: subjectLookState(frame.human),
  };
}

/**
 * 見分けの結果が来なくなってから `LOOK_DETECTION_TIMEOUT_MS` 以上たったか（BR1.4）。
 * `lastResultAt` は、最後に見分けの結果が得られた時刻（ミリ秒）。一度も来ていなければ、見分けなし。
 */
export function isLookDetectionStale(lastResultAt: number | null, now: number): boolean {
  if (lastResultAt === null) return true;
  return now - lastResultAt >= LOOK_DETECTION_TIMEOUT_MS;
}

/**
 * 今の結果を返す。5 秒（`noDetectionAfterMs`）以上たっていれば空（見分けなし）。まだ結果がなければ空（BR1.4）。
 */
export function observationOrNull(latest: LookObservation | null, now: number): LookObservation | null {
  if (latest === null) return null;
  return isLookDetectionStale(latest.observedAt, now) ? null : latest;
}

/**
 * 結果の時刻（`observedAt`）を決める（R-09）。結果が届いた時刻は JS の `Date.now()`（`now`）。
 * 端末の時計が戻っても、前の結果の時刻（`prev`）より必ず 1 つ以上大きく、
 * 見分けの回が始まった時刻（`startedAt`）以上にする。これで、1 つの回の中で時刻が重ならない。
 */
export function nextObservedAt(prev: number | null, now: number, startedAt = 0): number {
  const floor = prev === null ? startedAt : Math.max(startedAt, prev + 1);
  return Math.max(now, floor);
}

/** `toObservation` の戻り。誤りは名前だけ（SD3）。 */
export type ToObservationResult =
  | Readonly<{
      ok: true;
      observation: LookObservation;
      /** 1 回の見分けにかかった時間（ミリ秒）。取れなければ null */
      ms: number | null;
      /** 状態を直したときの印（cat_state_corrected）。直さなければ空 */
      notes: readonly LookErrorCode[];
    }>
  | Readonly<{ ok: false; error: 'bad_answer' }>;

const BAD_ANSWER: ToObservationResult = { ok: false, error: 'bad_answer' };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** 許可リスト方式：`present` と `looking` の 2 つだけを読む。余分な項目は読まない（SD2）。 */
function readSubject(value: unknown): SubjectFrame | null {
  if (!isRecord(value)) return null;
  const present = value.present;
  const looking = value.looking;
  if (typeof present !== 'boolean') return null;
  if (looking !== 'yes' && looking !== 'no' && looking !== 'unknown') return null;
  return { present, looking };
}

/** 許可リスト方式で読んだ、見分けの部品の答え。`present` と `looking` と、かかった時間だけ（SD2）。 */
export type LookAnswer = Readonly<{
  cat: SubjectFrame;
  human: SubjectFrame;
  /** 1 回の見分けにかかった時間（ミリ秒）。取れなければ null */
  ms: number | null;
}>;

/**
 * 見分けの部品の答え（何が来るか分からない値）を、許可リスト方式で読む（SD2）。
 * `cat`・`human` の `present`・`looking` と、`ms` だけを読み、新しいオブジェクトに入れる。
 * 点数・位置など、余分な項目は読まない。形が合わなければ null。
 */
export function readAnswer(answer: unknown): LookAnswer | null {
  if (!isRecord(answer)) return null;
  const cat = readSubject(answer.cat);
  const human = readSubject(answer.human);
  if (cat === null || human === null) return null;
  const rawMs = answer.ms;
  const ms = typeof rawMs === 'number' && Number.isFinite(rawMs) && rawMs >= 0 ? Math.round(rawMs) : null;
  return { cat, human, ms };
}

/**
 * 見分けの部品の答えを、結果（LookObservation）にする。
 * 読み方は `readAnswer`（許可リスト方式）。点数・位置など、余分な項目は結果に入らない（BR1.1・SD2）。
 * 形が合わなければ `bad_answer`（BR1.2）。
 *
 * 見分けの力に合わせる（BR1.3）：
 *   - ネコの「見ている」を見分けない端末（catLooking が false）で、ネコが looking・visible で来たら、
 *     visible_unknown に直し、`cat_state_corrected` の印を付ける
 *   - 「見ている」を見分ける対象（ネコの catLooking が true・人間）が unknown で来たら、形が合わない（bad_answer）
 *
 * `observedAt` は、呼び出し側が `nextObservedAt` で決めた時刻を渡す。
 */
export function toObservation(answer: unknown, observedAt: number, capability: LookCapability): ToObservationResult {
  const read = readAnswer(answer);
  if (read === null) return BAD_ANSWER;
  const { cat, human, ms } = read;

  const notes: LookErrorCode[] = [];
  let catState: LookState;
  if (capability.catLooking) {
    if (cat.present && cat.looking === 'unknown') return BAD_ANSWER;
    catState = subjectLookState(cat);
  } else {
    catState = cat.present ? 'visible_unknown' : 'absent';
    if (cat.present && cat.looking !== 'unknown') notes.push('cat_state_corrected');
  }

  if (human.present && human.looking === 'unknown') return BAD_ANSWER;
  const humanState = subjectLookState(human);

  return { ok: true, observation: { observedAt, cat: catState, human: humanState }, ms, notes };
}

/**
 * 見分けの部品の誤りを、名前の一覧のどれか 1 つにする（SD3）。部品の誤りの文は、名前を探すためだけに読み、
 * 返さない。どれにも当たらなければ `unknown`。
 */
export function toLookErrorCode(error: unknown): LookErrorCode {
  const text = isRecord(error) && typeof error.message === 'string' ? error.message : typeof error === 'string' ? error : '';
  for (const code of LOOK_ERROR_CODES) {
    if (code === 'unknown' || code === 'cat_state_corrected') continue;
    if (new RegExp(`(^|[^a-z_])${code}($|[^a-z_])`).test(text)) return code;
  }
  return 'unknown';
}

// ───────────────────────── 表示の続き（確かめ用。U1 の Step 31 の見つけ） ─────────────────────────

/** 表示の続きを数える状態。見分けなし（結果が空）も 1 つの状態として数える。 */
export type RunState = LookState | 'none';

export const RUN_STATES: readonly RunState[] = ['looking', 'visible', 'visible_unknown', 'absent', 'none'];

/** 1 つの対象（ネコか人間）の、表示の続き。 */
export type SubjectRuns = Readonly<{
  /** 今の状態。まだ 1 回も数えていなければ null */
  state: RunState | null;
  /** 今の状態になった時刻 */
  since: number;
  /** 今の状態が続いている長さ（ミリ秒） */
  currentMs: number;
  /** 状態ごとの、続いた最長の長さ（ミリ秒。今の続きも含む） */
  longestMs: Readonly<Record<RunState, number>>;
  /** 状態が切りかわった回数 */
  switches: number;
}>;

export type RunTracker = Readonly<{ cat: SubjectRuns; human: SubjectRuns }>;

const EMPTY_LONGEST: Readonly<Record<RunState, number>> = {
  looking: 0,
  visible: 0,
  visible_unknown: 0,
  absent: 0,
  none: 0,
};

const EMPTY_SUBJECT_RUNS: SubjectRuns = { state: null, since: 0, currentMs: 0, longestMs: EMPTY_LONGEST, switches: 0 };

export const EMPTY_RUN_TRACKER: RunTracker = { cat: EMPTY_SUBJECT_RUNS, human: EMPTY_SUBJECT_RUNS };

function advanceSubject(prev: SubjectRuns, next: RunState, now: number): SubjectRuns {
  if (prev.state === null) {
    return { state: next, since: now, currentMs: 0, longestMs: prev.longestMs, switches: 0 };
  }
  const lasted = Math.max(0, now - prev.since);
  if (prev.state === next) {
    return {
      ...prev,
      currentMs: lasted,
      longestMs: { ...prev.longestMs, [next]: Math.max(prev.longestMs[next], lasted) },
    };
  }
  return {
    state: next,
    since: now,
    currentMs: 0,
    longestMs: { ...prev.longestMs, [prev.state]: Math.max(prev.longestMs[prev.state], lasted) },
    switches: prev.switches + 1,
  };
}

/**
 * 確かめ画面の「表示の続き」を数える純粋な関数（確かめ用。結果に入れず、記録にも保存しない。NFR1）。
 * ネコ・人間それぞれ、今の状態が続いた長さ・状態ごとの最長の続き・切りかわった回数を返す。
 * `observation` が空（見分けなし）のときは、状態 `none` として数える（今の続きを終えて、切りかわりに数える）。
 * 同じ状態のまま呼んでも、切りかわりの数は増えない（長さだけが増える）。時計が戻っても長さは 0 より小さくならない。
 */
export function trackRuns(prev: RunTracker, observation: LookObservation | null, now: number): RunTracker {
  return {
    cat: advanceSubject(prev.cat, observation === null ? 'none' : observation.cat, now),
    human: advanceSubject(prev.human, observation === null ? 'none' : observation.human, now),
  };
}

/** 見分けにかかった時間の、まとめ（確かめ用。NFR2.5）。 */
export type DurationSummary = Readonly<{ count: number; medianMs: number | null; maxMs: number | null }>;

/** 時間（ミリ秒）の一覧から、数・中央値・最長を出す。空なら中央値も最長も null。 */
export function summarizeDurations(values: readonly number[]): DurationSummary {
  if (values.length === 0) return { count: 0, medianMs: null, maxMs: null };
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  return { count: sorted.length, medianMs: Math.round(median), maxMs: sorted[sorted.length - 1] };
}
