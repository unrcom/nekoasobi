/**
 * 毎コマの組み合わせ（U2。BR1.14・BR4.3・NFR8.3）：順番の決め → 頼みを世界へ → 世界を進める。
 * PlayField の毎コマの呼び出し（UI スレッド）が、名前のない関数に書かず、この stepFrame を呼ぶ（試験からも呼べる worklet の関数）。
 * 描く（drawWorld）と、飽きの倍率を書く（setBoredMultiplier）は、これまでどおり PlayField が呼ぶ（順番は、飽きの倍率に左右されない。NFR5.1・NFR6.2）。
 *
 * U4 が使う入口は、PlayField の `sequence`（写し。U1 の PlaySequence）。渡すと、遊びの画面が出たときの 1 回だけ createSequenceWorld で世界を作り、
 * 毎コマ stepFrame を呼ぶ。順番の状態（world.sequenceCursor）・世界の様子（world.sequenceView）・写しの段の並び（world.sequenceSteps）は、
 * すべて世界の中にある（共有の値の閉じ込みにしない。TD3）。
 *
 * 1 コマの中の順：
 *   1. 世界の様子を書く（sequenceViewOf）→ 順番の決め（decideSequence）。コマをまたいで頼みを持ち越さない
 *   2. 飛ばした段があれば、警告を世界ごとに 1 回（順番の決めは純粋なので、ここで出す。BR1.12・NFR5.2）
 *   3. 頼みを世界へ：activate → activateStep／leave → leaveStep（去る動きが返した音の合図を受け取る）
 *   4. 世界を進める（stepWorld）。音の合図は、頼みが返した分と世界を進めた分を、1 つの並びにして返す
 * 順番を持たない世界（createWorld・見本）に呼ばれたら、stepWorld と同じに動く。
 */
import { STEP_COUNT_MAX } from '../../settings/constants';
import type { Field, Rand, SoundCue, World } from '../types';
import { show, warnOnce } from './guards';
import { decideSequence } from './sequence';
import { activateStep, leaveStep, sequenceViewOf, stepWorld } from './world';

/**
 * いまの段の匹数（測りの画面の「○匹」の表示用。NFR3.1）。順番を持たない世界・まだ段を始めていない（idle）・使えない段は 0。
 * 世界が出す匹数の上（STEP_COUNT_MAX）に収めた値。毎コマ呼んでも、読むだけで何も作らない
 */
export function currentStepCount(world: World): number {
  'worklet';
  const cursor = world.sequenceCursor;
  const steps = world.sequenceSteps;
  if (cursor === undefined || steps === undefined || cursor.phase === 'idle') return 0;
  const step = steps[cursor.position];
  const count = typeof step === 'object' && step !== null ? step.count : undefined;
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 1) return 0;
  return Math.min(count, STEP_COUNT_MAX);
}

/**
 * いま始めている段の位置（音の用意の知らせ用。遊びの画面が、位置が変わるたびに、今の種類と次の種類の再生器を用意する）。
 * 順番を持たない世界・まだ段を始めていない（idle）ときは -1。毎コマ呼んでも、読むだけで何も作らない
 */
export function currentStepPosition(world: World): number {
  'worklet';
  const cursor = world.sequenceCursor;
  if (cursor === undefined || world.sequenceSteps === undefined || cursor.phase === 'idle') return -1;
  return cursor.position;
}

export function stepFrame(world: World, givenField: Field, now: number, rand: Rand = Math.random): SoundCue[] {
  'worklet';
  const cursor = world.sequenceCursor;
  const steps = world.sequenceSteps;
  if (cursor === undefined || steps === undefined) return stepWorld(world, givenField, now, rand);
  const decision = decideSequence(cursor, steps, now, sequenceViewOf(world));
  // 状態は、変わるときだけ新しい物で置き換える（その場では書きかえない。TD3）
  if (decision.state !== cursor) world.sequenceCursor = decision.state;
  const skipped = decision.skipped;
  if (skipped > 0) warnOnce(world, 'skipped', () => `[prey] 使えない段を飛ばした: 飛ばした数=${show(skipped)} 段の数=${show(steps.length)}`);
  const request = decision.request;
  let requested: SoundCue[] | null = null;
  if (request !== null) {
    if (request.type === 'activate') activateStep(world, request.step, now, rand);
    else requested = leaveStep(world, request.kindId, givenField, now, rand);
  }
  const cues = stepWorld(world, givenField, now, rand);
  return requested === null || requested.length === 0 ? cues : requested.concat(cues);
}
