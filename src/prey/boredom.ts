/**
 * ネコが「映っている」だけ（見ていない）の状態が続いたときに、獲物を速く大きく
 * 動かす判定（FR6.1・FR6.2）。カメラ・見分けの部品には依存しない純粋関数だけを置く。
 *
 * - ネコが「映っている」だけの状態が、選んだ長さ（boredSeconds）続いたら、速さ・動く幅の
 *   倍率を返す（FR6.1：初期値は速さ 2 倍、動く幅 1.5 倍）
 * - 「見ているか」が分からない端末（Android や、FR1.2 で「見ている」に下げた端末）では、
 *   この判定自体を行わない（FR6.2）。呼び出し側が `catLookCapable=false` を渡す
 */
import { NO_BORED_MULTIPLIER, type BoredMultiplier } from './types';

/** FR6.1 の初期値：速さ 2 倍、動く幅 1.5 倍。 */
export const BORED_MULTIPLIER: BoredMultiplier = Object.freeze({ speed: 2, size: 1.5 });

export type BoredomState = Readonly<{
  /** ネコが「映っている」だけの状態になった時刻。その状態でなければ null。 */
  visibleOnlySince: number | null;
}>;

export const INITIAL_BOREDOM_STATE: BoredomState = Object.freeze({ visibleOnlySince: null });

/**
 * ネコの現在の状態（見ている・映っている・いない・見分けなし=null）を受け取り、
 * 「映っている」だけの継続時間を追跡する。
 */
export function observeBoredom(state: BoredomState, now: number, catVisibleOnly: boolean): BoredomState {
  if (!catVisibleOnly) return state.visibleOnlySince === null ? state : INITIAL_BOREDOM_STATE;
  if (state.visibleOnlySince !== null) return state;
  return { visibleOnlySince: now };
}

/**
 * 今かけるべき倍率（FR6.1・FR6.2）。
 * - catLookCapable が false（「見ているか」が分からない端末）なら、常に倍率なし（FR6.2）
 * - 映っているだけの継続時間が boredSeconds 未満なら、倍率なし
 * - boredSeconds 以上なら、BORED_MULTIPLIER
 */
export function boredMultiplierOf(
  state: BoredomState,
  now: number,
  boredSeconds: number,
  catLookCapable: boolean,
): BoredMultiplier {
  // PlayField.tsx の useFrameCallback（UI スレッド）から毎フレーム呼ぶので、worklet にする。
  // 付け忘れると、遊びの画面を開いた直後にアプリが落ちる（build 4 の実機で起きた）
  'worklet';
  if (!catLookCapable || state.visibleOnlySince === null) return NO_BORED_MULTIPLIER;
  const elapsedMs = now - state.visibleOnlySince;
  return elapsedMs >= boredSeconds * 1000 ? BORED_MULTIPLIER : NO_BORED_MULTIPLIER;
}
