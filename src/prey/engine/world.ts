/**
 * 獲物の世界（FR1.1・FR4.2・FR4.3・FR4.5・FR5.2）。遊び画面のすべての獲物（エージェント）と波紋を 1 つの値にまとめる。
 * - createWorld：種類ごとの数・画面の大きさ・タブレットかどうかから作る（JS スレッド）
 * - stepWorld：全部を 1 フレーム進め、鳴らす音の合図を返す（UI スレッド）
 * - touchWorld：触った所の当たりを調べ、「捕まえた」（0.4 秒止まる）・逃げる・波紋を起こす（UI スレッド）
 * - 何も見えない時間が 5 秒を超えないよう、隠れている獲物を呼び戻す（v0.0.0 の keepSomethingOnScreen と
 *   同じ数え方を、何匹でも使えるようにしたもの）
 *
 * 獲物ごとの違いは、種類の動きの部品（kinds/index.ts の PREY_BEHAVIORS）に任せる。ここには種類ごとの分岐を書かない。
 * UI スレッドで動かす関数は 'worklet'。worklet は定義した時点で使う関数を取り込むので、使う関数より後ろに置く。
 */
import { MOTION } from '../behaviors/toyMotion';
import { PREY_BEHAVIORS, PREY_COLORS, PREY_KINDS } from '../kinds';
import type { PreyCounts } from '../mix';
import { NO_BORED_MULTIPLIER, type Agent, type Field, type Rand, type RecallRank, type SoundCue, type TouchResult, type Vec, type World } from '../types';
import { lineUpPrey } from './lineUp';
import { RIPPLE_LIFE_MS } from './ripple';

/** 1 フレームで進める時間の上限（秒）。止まっていたあとに大きく飛ばないように */
const MAX_DT = 0.05;

export type CreateWorldOptions = {
  /** 種類ごとの数（設定の値。FR5.2） */
  counts: PreyCounts;
  field: Field;
  isTablet: boolean;
  now: number;
  rand?: Rand;
};

/** 獲物の世界を作る（JS スレッドで呼ぶ）。種類ごとに決めた数だけ作る（範囲は設定を読むときに守る）。 */
export function createWorld({ counts, field, isTablet, now, rand = Math.random }: CreateWorldOptions): World {
  const agents: Agent[] = lineUpPrey(counts).map(({ kind, order }, id) => {
    const def = PREY_KINDS.find((k) => k.id === kind);
    if (!def) throw new Error(`[prey] unknown kind: ${kind}`);
    const scale = isTablet ? def.size.tablet : def.size.phone;
    return { id, kind, state: def.behavior.create({ field, isTablet, scale, now, rand, order }) };
  });
  return { agents, ripples: [], emptySince: null, lastNow: now, pointer: null, boredMultiplier: { ...NO_BORED_MULTIPLIER }, speedBoostUntil: 0 };
}

/** 画面に見えている獲物がいるか。 */
export function isAnythingOnScreen(world: World, field: Field): boolean {
  'worklet';
  return world.agents.some((a) => PREY_BEHAVIORS[a.kind].isOnScreen(a.state, field));
}

function isEarlier(a: RecallRank, b: RecallRank): boolean {
  'worklet';
  return a.tier < b.tier || (a.tier === b.tier && a.order < b.order);
}

/**
 * 画面に何も見えない状態が callBackAfterEmptyMs 続いたら、隠れている獲物を 1 匹呼び戻す（FR4.5）。
 * 呼び戻す順番は、動きの部品の recallRank が決める。呼び戻したら true。
 */
export function keepPreyOnScreen(world: World, field: Field, now: number): boolean {
  'worklet';
  if (isAnythingOnScreen(world, field)) {
    world.emptySince = null;
    return false;
  }
  if (world.emptySince === null) {
    world.emptySince = now;
    return false;
  }
  if (now - world.emptySince < MOTION.callBackAfterEmptyMs) return false;

  // 次に呼び戻すまで、また同じだけ待つ
  world.emptySince = now;

  let chosen: Agent | null = null;
  let chosenRank: RecallRank | null = null;
  for (const a of world.agents) {
    const rank = PREY_BEHAVIORS[a.kind].recallRank(a.state, now);
    if (rank && (!chosenRank || isEarlier(rank, chosenRank))) {
      chosen = a;
      chosenRank = rank;
    }
  }
  if (!chosen) return false;
  PREY_BEHAVIORS[chosen.kind].recall(chosen.state, field, now);
  return true;
}

/** 触ってから逃げる速さを 1.5 倍にする倍率とその長さ（FR6.3）。カメラは使わない。 */
export const TOUCH_SPEED_BOOST = 1.5;
export const TOUCH_SPEED_BOOST_MS = 3_000;

/**
 * 全部を 1 フレーム進める。鳴らす音の合図を返す。
 * ネコが「映っている」だけの状態が続いたとき（FR6.1）は、world.boredMultiplier.speed を
 * dt に掛けて、1 フレームぶんの進み方を速くする（呼び出し側が、見たらまた 1 に戻す）。
 * 動く幅の倍率（size）は、描画（drawWorld）と当たり判定の半径に使う。
 * 触ってから TOUCH_SPEED_BOOST_MS の間は、さらに TOUCH_SPEED_BOOST 倍にする（FR6.3）。
 * 両方が重なっていれば、掛け合わせる。
 */
export function stepWorld(world: World, field: Field, now: number, rand: Rand = Math.random): SoundCue[] {
  'worklet';
  const touchBoost = now < world.speedBoostUntil ? TOUCH_SPEED_BOOST : 1;
  const dt = Math.max(0, Math.min(MAX_DT, (now - world.lastNow) / 1000)) * world.boredMultiplier.speed * touchBoost;
  world.lastNow = now;
  const cues: SoundCue[] = [];
  for (const a of world.agents) {
    const b = PREY_BEHAVIORS[a.kind];
    if (b.watch) b.watch(a.state, world.pointer, now);
    const cue = b.step(a.state, field, now, dt, rand);
    if (cue) cues.push({ kind: a.kind, cue });
  }
  // 何も見えない時間が長くならないよう、隠れているものを呼び戻す
  keepPreyOnScreen(world, field, now);
  if (world.ripples.length > 0) world.ripples = world.ripples.filter((r) => now - r.start < RIPPLE_LIFE_MS);
  return cues;
}

/**
 * 触った（FR4.2・FR4.3）。当たり範囲の中の獲物は「捕まえた」（0.4 秒止まる）あと逃げる・引っ込む。
 * 当たったら、最初に当たった獲物の色の波紋を当てた場所に広げる。何もない所に触っても何も起きない。
 * 当たっていない獲物のうち、近くの指に気づく部品（react）を持つものには知らせる。
 * 触ったので、TOUCH_SPEED_BOOST_MS の間、逃げる速さを TOUCH_SPEED_BOOST 倍にする（FR6.3）。
 */
export function touchWorld(world: World, p: Vec, field: Field, now: number, rand: Rand = Math.random): TouchResult {
  'worklet';
  world.pointer = { x: p.x, y: p.y, at: now };
  world.speedBoostUntil = now + TOUCH_SPEED_BOOST_MS;
  const cues: SoundCue[] = [];
  const hitKinds: string[] = [];
  let hitKind: string | null = null;
  for (const a of world.agents) {
    const b = PREY_BEHAVIORS[a.kind];
    let cue: string | null = null;
    if (b.distanceTo(a.state, p) <= b.hitRadius(a.state)) {
      hitKind = hitKind ?? a.kind;
      hitKinds.push(a.kind); // 同じタッチで複数匹に当たったら、それぞれの種類を残す（FR5.3）
      cue = b.startle(a.state, p, field, now, rand);
    } else if (b.react) {
      cue = b.react(a.state, p, field, now, rand);
    }
    if (cue) cues.push({ kind: a.kind, cue });
  }
  if (hitKind !== null) world.ripples.push({ x: p.x, y: p.y, start: now, color: PREY_COLORS[hitKind] });
  return { hit: hitKind !== null, cues, hitKinds };
}

/** 指を動かした（FR なし。指の方を見る獲物のために、いちばん新しい指の位置だけを覚える）。 */
export function pointWorld(world: World, p: Vec, now: number): void {
  'worklet';
  world.pointer = { x: p.x, y: p.y, at: now };
}
