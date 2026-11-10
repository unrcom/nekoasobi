/**
 * カメラの見分け結果から、ネコ・人間それぞれの状態を決める純粋関数（FR1.1〜FR1.4）。
 * カメラ・見分けの部品（react-native-vision-camera など）の出力そのものには
 * 依存しない。呼び出し側が 1 フレームぶんの結果を `SubjectFrame` の形に直してから渡す。
 *
 * 状態：
 *   looking … 見えていて、見ていると分かる（FR1.1）
 *   visible … 見えているが、見ているかは分からない／見ていない（FR1.1）
 *   absent  … 見えていない（FR1.1）
 *
 * 見分けなし（FR1.4）：
 *   見分けの結果が LOOK_DETECTION_TIMEOUT_MS（5 秒）以上来なければ、
 *   ネコ・人間とも「見分けなし」（null）として扱う。呼び出し側は
 *   `isLookDetectionStale` で判定し、null を見分けなしの印として使う。
 */

export type LookState = 'looking' | 'visible' | 'absent';

/** 見分けの結果が来なくなってから「見分けなし」とするまでの秒数（FR1.4）。 */
export const LOOK_DETECTION_TIMEOUT_MS = 5_000;

/**
 * 1 フレームぶんの、対象（ネコまたは人間）ひとつの見分け結果。
 * カメラ・見分けの部品の出力の形に関わらず、この 2 つの有無だけを渡す。
 */
export type SubjectFrame = Readonly<{
  /** カメラに映っているか */
  present: boolean;
  /** 映っている場合に、見ている（顔・体の向きなどから）と分かるか */
  looking: boolean;
}>;

/**
 * 1 フレームぶんの見分け結果（ネコ・人間）。
 * 見分けの部品が使えない／結果が取れないフレームは、呼び出し側が渡さない
 * （`isLookDetectionStale` でタイムアウトを検出させる）。
 */
export type LookDetectionFrame = Readonly<{
  cat: SubjectFrame;
  human: SubjectFrame;
}>;

/**
 * 1 対象ぶんの見分け結果を、3 値の状態にする（FR1.1）。
 * - 見えていなければ absent
 * - 見えていて、見ていると分かれば looking
 * - 見えているが、見ているかは分からない／見ていなければ visible
 */
export function subjectLookState(frame: SubjectFrame): LookState {
  if (!frame.present) return 'absent';
  return frame.looking ? 'looking' : 'visible';
}

/** 1 フレームぶんの見分け結果を、ネコ・人間それぞれの状態にする（FR1.1）。 */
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
 * 見分けの結果が来なくなってから `LOOK_DETECTION_TIMEOUT_MS` 以上たったか（FR1.4・FR1.5）。
 * `lastResultAt` は、最後に見分けの結果が得られた時刻（ミリ秒）。カメラが使えない
 * 端末（FR1.5）では、呼び出し側は見分けの結果を一度も渡さず、常にこの関数で
 * 「見分けなし」として扱わせる。
 */
export function isLookDetectionStale(lastResultAt: number | null, now: number): boolean {
  if (lastResultAt === null) return true;
  return now - lastResultAt >= LOOK_DETECTION_TIMEOUT_MS;
}
