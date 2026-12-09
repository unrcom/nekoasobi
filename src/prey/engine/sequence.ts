/**
 * 獲物の順番の決め（U2。PreySequence。ADR-001・BR1.1〜BR1.14）。
 * - decideSequence：順番の状態・写しの段の並び・いま・世界の様子（SequenceView）から、新しい状態と、世界への頼み（なし か 1 つ）を決める
 * - createSequenceCursor：遊び 1 回の初めの状態（位置 0・idle。BR1.2）
 *
 * 純粋な部品：時計・乱数・タイマー・保存・通信を使わない（時刻は引数。出る時刻の乱数は、世界が activateStep で使う。BR1.13）。
 * UI スレッドで毎コマ 1 回呼ぶので、関数はすべて 'worklet'（BR1.14）。警告も出さず、飛ばした段の数を答えに添えて、呼ぶ側（stepFrame）が出す（BR1.12）。
 *
 * 毎コマの割り当てを抑える（NFR1.3）：局面も頼みも変わらないコマは、渡された状態と同じ物を返し、頼みは null（共用の「なし」）。
 * 状態は、変わるときだけ新しい物にする。1 コマで進む局面は 1 つだけ（NFR6.3）。段を探す繰り返しは、段を始めるときだけ走り、段の数（1 周）までしか見ない（NFR1.2）。
 *
 * 呼び出し（U4 が使う入口は PlayField の `sequence`。ここは中の部品）：
 *   stepFrame（engine/frame.ts）が、毎コマ「decideSequence → 頼みを世界へ（activateStep・leaveStep）→ stepWorld」の順に動かす。
 *
 * 局面の移り（functional-spec.md の手順 2。表のとおり）：
 *   idle → starting（段を始める頼み）／starting → counting（最初の 1 匹が出た時刻 ＋ 見せる時間）／
 *   counting → draining（いま ≥ 時間切れの時刻。去らせる頼みを 1 回）／draining → starting（出ている数が 0。次の位置。最後のあとは 0）
 */
import type { PlayStep } from '../../settings/types';
import type { SequenceCursor, SequenceDecision, SequenceView } from '../types';

/** 遊び 1 回の初めの順番の状態（BR1.2）。前の遊びの位置は持ち越さない（遊びごとに新しく作る） */
export function createSequenceCursor(): SequenceCursor {
  'worklet';
  return { position: 0, phase: 'idle', deadlineAt: null };
}

/** 数で、有限か（使えない時刻の見分け。BR1.13） */
function isFiniteNumber(value: unknown): value is number {
  'worklet';
  return typeof value === 'number' && Number.isFinite(value);
}

/**
 * 始められる段か（BR1.12）。種類が入れ物のある種類で、匹数が 1 以上の整数で、見せる時間が 0 より大きい有限の数。
 * 匹数の上の 5 は、ここでは見ない（世界が収める。NFR1.5）
 */
function isUsableStep(step: unknown, pooledKinds: readonly string[]): step is PlayStep {
  'worklet';
  if (typeof step !== 'object' || step === null) return false;
  const s = step as { kindId?: unknown; count?: unknown; displaySeconds?: unknown };
  if (typeof s.kindId !== 'string' || pooledKinds.indexOf(s.kindId) < 0) return false;
  if (typeof s.count !== 'number' || !Number.isInteger(s.count) || s.count < 1) return false;
  return isFiniteNumber(s.displaySeconds) && s.displaySeconds > 0;
}

/**
 * from の位置から、始められる段を探して、その段を始める答えを作る（starting へ。activate の頼み）。
 * 見るのは段の数まで（1 周。from から数えて、最後に from の 1 つ前。同じ段に戻ることもある＝段が 1 つのとき。BR1.10）。
 * 始められる段がなければ、状態を変えず、頼みも出さず、飛ばした数に段の数を入れて返す（BR1.12）
 */
function beginFrom(state: SequenceCursor, steps: readonly PlayStep[], from: number, view: SequenceView): SequenceDecision {
  'worklet';
  const n = steps.length;
  for (let i = 0; i < n; i += 1) {
    const position = (from + i) % n;
    const step = steps[position];
    if (isUsableStep(step, view.pooledKinds)) {
      return { state: { position, phase: 'starting', deadlineAt: null }, request: { type: 'activate', step }, skipped: i };
    }
  }
  return { state, request: null, skipped: n };
}

/**
 * 順番の決め（BR1.1〜BR1.14）。毎コマ 1 回。入力：状態・段の並び・いま・世界の様子。答え：新しい状態・頼み・飛ばした段の数。
 * 使えない時刻（数でない・NaN・無限）と、段が 0（空・並びでない）は、何もせず、状態も変えない（BR1.11・BR1.13）。
 */
export function decideSequence(state: SequenceCursor, steps: readonly PlayStep[], now: number, view: SequenceView): SequenceDecision {
  'worklet';
  const unchanged: SequenceDecision = { state, request: null, skipped: 0 };
  if (!isFiniteNumber(now) || !Array.isArray(steps) || steps.length === 0) return unchanged;
  const n = steps.length;
  const phase = state.phase;
  if (phase === 'idle') return beginFrom(state, steps, 0, view);
  if (phase === 'starting') {
    // 最初の 1 匹が出たコマから、見せる時間を数え始める。出るまでは数えない（BR1.4）
    const shownAt = view.firstShownAt;
    const step = steps[state.position];
    if (!isFiniteNumber(shownAt) || !isUsableStep(step, view.pooledKinds)) return unchanged;
    return { state: { position: state.position, phase: 'counting', deadlineAt: shownAt + step.displaySeconds * 1000 }, request: null, skipped: 0 };
  }
  if (phase === 'counting') {
    // いま ≥ 時間切れの時刻で時間切れ（ちょうどの時刻も切れる。戻る時刻では切れが遅くなるだけ）。去らせる頼みは、この 1 回だけ（BR1.6）
    const deadlineAt = state.deadlineAt;
    const step = steps[state.position];
    if (!isFiniteNumber(deadlineAt) || now < deadlineAt || typeof step !== 'object' || step === null) return unchanged;
    return { state: { position: state.position, phase: 'draining', deadlineAt: null }, request: { type: 'leave', kindId: step.kindId }, skipped: 0 };
  }
  if (phase === 'draining') {
    // 出ている獲物が 0 匹になったら、次の段（最後のあとは最初。BR1.8・BR1.9）
    if (view.outCount > 0) return unchanged;
    return beginFrom(state, steps, (state.position + 1) % n, view);
  }
  return unchanged;
}
