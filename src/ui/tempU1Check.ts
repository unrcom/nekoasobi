/**
 * TEMP-U1-CHECK：実機の確かめ用の一時のコード（ビルド A だけ。U1 の Step 28 で入れ、Step 30 で全部消す）。
 * 配るビルドには残さない。消し忘れは、`grep -rn "TEMP-U1-CHECK" src app __tests__` が 0 件になるかで見つける。
 *
 * 確かめること（U1 の cicd-pipeline.md の G6・計画の Step 29）：UI スレッドの console.warn の行が、端末のログに出る。
 * - ①知らない背景（'sepia'）を 1 回渡す → 「知らない背景の設定を暗い色にした」の行が 1 回
 * - ②試しの獲物が、1 回目のタッチで範囲の外の値（NaN。code 1）を出す → 行が 1 行。2 回目のタッチで同じ値をもう 1 回 → 行は増えない
 * - ③3 回目のタッチの前に、JS のスレッドで世界を 1 回読んで書き戻す（U2 の GR13-d と同じ形）。そのあと別の code（2）の値を出す → もう 1 行
 *   （入れ直しが効いていなければ、③の行は出ない。U1 の boundTo が実機で効くことを見る）
 * 試しの獲物は、種類の一覧（PREY_KINDS）には入れない（設定の画面に出ないように）。動きの表にだけ入れ、世界へは addTempAgent で足す。
 * 見えず（描かれない）・触っても当たらず、ふつうの獲物の動きには影響しない。
 */
import { noteOnce } from '../prey/behaviors/notes';
import { PREY_BEHAVIORS } from '../prey/kinds'; // TEMP-U1-CHECK
import { NOTE_LABELS } from '../prey/kinds/noteLabels'; // TEMP-U1-CHECK
import type { Agent, Behavior, NoteSlots, World } from '../prey/types';

export const TEMP_KIND_ID = 'temp-u1-check'; // TEMP-U1-CHECK

type TempState = { notes: NoteSlots | null; touches: number };

/** TEMP-U1-CHECK：notes を状態に入れ、触られる（当たらない所を触られる）たびに、範囲の外の値（NaN）を noteOnce で出す試しの動き */
const tempBehavior: Behavior<TempState> = {
  create(ctx) {
    'worklet';
    return { notes: ctx.notes ?? null, touches: 0 };
  },
  appear() {
    'worklet';
  },
  step() {
    'worklet';
    return { cue: null, done: false };
  },
  startle() {
    'worklet';
    return null;
  },
  // 当たらない所を触られたとき：1・2 回目は code 1、3 回目は code 2（NaN を出す）
  react(state) {
    'worklet';
    state.touches += 1;
    noteOnce(state.notes, state.touches === 3 ? 2 : 1, Number.NaN);
    return null;
  },
  isOnScreen() {
    'worklet';
    return false;
  },
  isVisible() {
    'worklet';
    return false;
  },
  touchArea() {
    'worklet';
    return { points: [], radius: 0 };
  },
  distanceTo() {
    'worklet';
    return Number.POSITIVE_INFINITY;
  },
  hitRadius() {
    'worklet';
    return 0;
  },
};

// TEMP-U1-CHECK：動きの表に足す（この一時のコードは、PlayField.tsx から最初に読まれ、世界の関数が UI スレッドへ渡る前に実行される）
(PREY_BEHAVIORS as Record<string, unknown>)[TEMP_KIND_ID] = tempBehavior;
// TEMP-U1-CHECK：端末のログで見分けやすいよう、警告の文の頭に目印を付ける（drainNotes の文は `${名前} 受け取った値=…`）
(NOTE_LABELS as unknown as string[])[1] = '[prey] TEMP-U1-CHECK 範囲の外の値 code1';
(NOTE_LABELS as unknown as string[])[2] = '[prey] TEMP-U1-CHECK 範囲の外の値 code2（読み戻したあと）';

/**
 * TEMP-U1-CHECK 診断 3（ビルド 15。ビルド 14 で `[prey]` の行が 0 行だった切り分け）：
 * 触ったあとの世界（UI スレッド）の状態を、1 行の文にして返す。UI スレッドの console.warn を使わず、
 * 共有の値に入れて、JS のスレッドが読んで出す（UI スレッドから JS への送りが効いていなくても読めるように）。
 * 見るもの：入れ直し済みか（boundTo === notes）・試しの獲物の notes が世界の notes と同じ物か・記録の数・出した印。
 */
export function tempDiagText(world: World, touchNo: number): string {
  'worklet';
  const warned = world.warned;
  if (!warned) return `[prey] TEMP-U1-CHECK 診断3 タッチ=${touchNo} warned なし`;
  let own: unknown = null;
  let found = false;
  for (let i = 0; i < world.agents.length; i += 1) {
    if (world.agents[i].kind === TEMP_KIND_ID) {
      found = true;
      own = (world.agents[i].state as { notes?: unknown }).notes;
    }
  }
  const sameAsWorld = own === warned.notes;
  const bound = warned.boundTo === warned.notes;
  return (
    `[prey] TEMP-U1-CHECK 診断3 タッチ=${touchNo} 獲物の数=${world.agents.length} 試しの獲物=${found ? 'あり' : 'なし'} ` +
    `背景の警告の印=${warned.background} boundTo===notes:${bound} 獲物の notes===世界の notes:${sameAsWorld} 記録の数=${warned.notes.count} 出した印=${warned.notes.seen.join(',')}`
  );
}

/**
 * TEMP-U1-CHECK：試しの獲物を 1 匹足した世界を返す（JS のスレッドで、世界を作った直後に呼ぶ）。
 * 作った世界は書きかえず、獲物の並びだけを足した写しを返す（今のテストが、createWorld の返した世界の獲物の並びを見るため）。
 */
export function withTempAgent(world: World): World {
  const notes = world.warned!.notes;
  const agent: Agent = {
    id: world.agents.length,
    // TEMP-U1-CHECK
    kind: TEMP_KIND_ID,
    state: { notes, touches: 0 } satisfies TempState,
    phase: 'out',
    nextAppearAt: null,
    intervalSec: 0,
    spreadSec: 0,
    baseSize: 1,
    sizeScale: 1,
    speedScale: 1,
    lastTouchedAt: null,
  };
  return { ...world, agents: [...world.agents, agent] };
}
