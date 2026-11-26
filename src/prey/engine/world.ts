/**
 * 獲物の世界（FR1.1・FR3.4・FR4.2・FR4.3・FR5.2・FR5.3）。遊び画面のすべての獲物（エージェント）と波紋を 1 つの値にまとめる。
 * - createWorld：種類ごとの出し方（PreySpawnSpec）・画面の大きさ・タブレットかどうかから作る（JS スレッド）。値は確かめて収める
 * - stepWorld：全部を 1 フレーム進め、鳴らす音の合図を返す（UI スレッド）。出る時刻は世界が決める（BR1.1〜BR1.7）
 * - touchWorld：触った所の当たりを調べ、「捕まえた」（0.4 秒止まる）・逃げる・波紋を起こす（UI スレッド）
 * - 何も見えない時間が長くても、呼び戻さない（BR1.1）。待っている獲物は、決めた出る時刻まで出さない
 *
 * 獲物ごとの違いは、種類の動きの部品（kinds/index.ts の PREY_BEHAVIORS）に任せる。ここには種類ごとの分岐を書かない。
 * UI スレッドで動かす関数は 'worklet'。worklet は定義した時点で使う関数を取り込むので、使う関数より後ろに置く。
 */
import { PREY_BEHAVIORS, PREY_COLORS, PREY_KINDS } from '../kinds';
import {
  NO_BORED_MULTIPLIER,
  type Agent,
  type Field,
  type MotionVariant,
  type PreyKind,
  type PreySpawnSpec,
  type Rand,
  type SoundCue,
  type TouchResult,
  type Vec,
  type VisibleRect,
  type World,
} from '../types';
import { show } from './guards';
import { RIPPLE_LIFE_MS } from './ripple';

/** 1 フレームで進める時間の上限（秒）。止まっていたあとに大きく飛ばないように */
const MAX_DT = 0.05;

/** 範囲（BR2.1〜BR2.3） */
const COUNT_MAX = 20;
const INTERVAL_MAX_SEC = 60;
const SCALE_MIN = 0.5;
const SCALE_MAX = 2;

export type CreateWorldOptions = {
  /** 種類ごとの出し方（FR5.1〜FR5.6）。範囲の外の値は収め、知らない種類と重なりは飛ばす（BR2.1〜BR2.5） */
  specs: readonly PreySpawnSpec[];
  field: Field;
  isTablet: boolean;
  now: number;
  rand?: Rand;
  /** 動きの選び方（BR6.5）。遊びの世界はいつも full。base が来たら full にして警告を残す */
  motionVariant?: MotionVariant;
};

/** 警告を端末のログに残す（値は show で文字にする。投げない）。 */
function warnFixed(kind: string, name: string, got: unknown, fixed: string): void {
  console.warn(`[prey] ${kind} ${name}: 受け取った値=${show(got)} → ${fixed}`);
}

/**
 * 数を、使える数にして、min〜max に収める。数でない値（ない・NaN・無限）は fallback にする（BR2.4）。
 * 値を変えたときは、直した値ごとに警告を残す（BR2.1〜BR2.4）。
 */
function fixNumber(kind: string, name: string, got: unknown, fallback: number, min: number, max: number, integer: boolean): number {
  const usable = typeof got === 'number' && Number.isFinite(got);
  const picked = usable ? (integer ? Math.floor(got) : got) : fallback;
  const value = Math.min(max, Math.max(min, picked));
  if (!usable) warnFixed(kind, name, got, `初めの値 ${value} にした`);
  else if (value !== got) warnFixed(kind, name, got, `${value} に収めた`);
  return value;
}

type FixedSpec = { count: number; intervalSec: number; spreadSec: number; sizeScale: number; speedScale: number };

/** 1 つの出し方の値を確かめて収める（BR2.1〜BR2.4）。 */
function fixSpec(def: PreyKind, spec: PreySpawnSpec): FixedSpec {
  const id = def.id;
  const count = fixNumber(id, 'count', spec.count, def.defaultCount, 0, COUNT_MAX, true);
  const intervalSec = fixNumber(id, 'intervalSec', spec.intervalSec, def.defaultIntervalSec, 0, INTERVAL_MAX_SEC, false);
  const spreadSec = fixNumber(id, 'spreadSec', spec.spreadSec, Math.min(def.defaultSpreadSec, intervalSec), 0, intervalSec, false);
  const sizeScale = fixNumber(id, 'sizeScale', spec.sizeScale, 1, SCALE_MIN, SCALE_MAX, false);
  const speedScale = fixNumber(id, 'speedScale', spec.speedScale, 1, SCALE_MIN, SCALE_MAX, false);
  return { count, intervalSec, spreadSec, sizeScale, speedScale };
}

/** 出し方の並びから、使うものだけを選ぶ。知らない種類と、同じ種類の重なりは飛ばす（BR2.5）。 */
function acceptSpecs(specs: unknown): Map<string, PreySpawnSpec> {
  const accepted = new Map<string, PreySpawnSpec>();
  if (!Array.isArray(specs)) {
    if (specs !== undefined) warnFixed('world', 'specs', specs, '獲物のいない世界');
    return accepted;
  }
  for (const spec of specs as unknown[]) {
    const kindId = (spec as { kindId?: unknown } | null)?.kindId;
    if (typeof kindId !== 'string' || !PREY_KINDS.some((k) => k.id === kindId)) {
      warnFixed('world', 'kindId', kindId, '知らない種類なので飛ばした');
    } else if (accepted.has(kindId)) {
      warnFixed(kindId, 'kindId', kindId, '同じ種類が重なったので、あとのものを飛ばした');
    } else {
      accepted.set(kindId, spec as PreySpawnSpec);
    }
  }
  return accepted;
}

/**
 * 獲物の世界を作る（JS スレッドで呼ぶ）。出し方を確かめて収め、種類の一覧の順に、数だけ作る。
 * 獲物は、画面の外で待っている形から始める。出る時刻は、1 匹ずつ「今の時刻 ＋ 0 秒から間の中」で決める（BR1.4・BR1.5）。
 */
export function createWorld({ specs, field, isTablet, now, rand = Math.random, motionVariant = 'full' }: CreateWorldOptions): World {
  if (motionVariant !== 'full') warnFixed('world', 'motionVariant', motionVariant, 'full（遊びの世界はいつも full）');
  const accepted = acceptSpecs(specs);
  const agents: Agent[] = [];
  for (const def of PREY_KINDS) {
    const spec = accepted.get(def.id);
    if (!spec) continue;
    const fixed = fixSpec(def, spec);
    const baseSize = isTablet ? def.size.tablet : def.size.phone;
    for (let i = 0; i < fixed.count; i += 1) {
      agents.push({
        id: agents.length,
        kind: def.id,
        // 体の大きさ ＝ 基準の大きさ × 大きさの倍率（BR3.1）。動きには、呼ぶたびにも渡す
        state: def.behavior.create({ field, isTablet, scale: baseSize * fixed.sizeScale, now, rand }),
        phase: 'waiting',
        nextAppearAt: now + fixed.intervalSec * 1000 * rand(),
        intervalSec: fixed.intervalSec,
        spreadSec: fixed.spreadSec,
        baseSize,
        sizeScale: fixed.sizeScale,
        speedScale: fixed.speedScale,
        lastTouchedAt: null,
      });
    }
  }
  return { agents, ripples: [], lastNow: now, pointer: null, boredMultiplier: { ...NO_BORED_MULTIPLIER }, speedBoostUntil: 0 };
}

/** 画面に見えている獲物がいるか（待っている獲物は見えない）。 */
export function isAnythingOnScreen(world: World, field: Field): boolean {
  'worklet';
  return world.agents.some((a) => a.phase === 'out' && PREY_BEHAVIORS[a.kind].isOnScreen(a.state, field));
}

/** 触ってから逃げる速さを 1.5 倍にする倍率とその長さ（FR6.3）。カメラは使わない。 */
export const TOUCH_SPEED_BOOST = 1.5;
export const TOUCH_SPEED_BOOST_MS = 3_000;

/** 出きったあと、次に出てくるまでの待ち（ミリ秒）。「間 ＋ ばらつき ×（2 × 乱数 − 1）」。実際の時間で数え、倍率は掛けない（BR1.3・BR1.5・BR1.7） */
function nextWaitMs(a: Agent, rand: Rand): number {
  'worklet';
  return (a.intervalSec + a.spreadSec * (2 * rand() - 1)) * 1000;
}

/**
 * 見えている広さ（BR4.5）。飽きてきたときの大きさの倍率 s が 1 なら世界の広さそのもの。
 * 1 より大きければ、画面の中心を真ん中に、幅 ÷ s・高さ ÷ s の四角（拡大して画面に見える世界の範囲）。
 */
export function visibleRectOf(field: Field, sizeMultiplier: number): VisibleRect {
  'worklet';
  const width = field.width / sizeMultiplier;
  const height = field.height / sizeMultiplier;
  return { left: (field.width - width) / 2, top: (field.height - height) / 2, width, height };
}

/**
 * 画面で触った点を、世界の点に直す（BR3.5）。飽きてきたときの大きさの倍率 s が 1 でなければ、
 * 絵が画面の中心から拡大されているので、「中心 ＋（触った点 − 中心）÷ s」にする。s が 1 なら、触った点のまま。
 */
export function toWorldPoint(p: Vec, field: Field, sizeMultiplier: number): Vec {
  'worklet';
  if (sizeMultiplier === 1) return { x: p.x, y: p.y };
  const cx = field.width / 2;
  const cy = field.height / 2;
  return { x: cx + (p.x - cx) / sizeMultiplier, y: cy + (p.y - cy) / sizeMultiplier };
}

/**
 * 全部を 1 フレーム進める。鳴らす音の合図を返す。
 * 待っている獲物は、出る時刻になった最初のコマで「出る」を伝える（そのコマは進めない。BR1.6）。出る時刻の前は何もしない（BR1.1）。
 * 出ている獲物は進め、出きったら待ちに戻して、次の出る時刻を決める（BR1.2・BR1.3）。
 * ネコが「映っている」だけの状態が続いたとき（FR6.1）は、world.boredMultiplier.speed を
 * dt に掛けて、1 フレームぶんの進み方を速くする（呼び出し側が、見たらまた 1 に戻す）。
 * 動く幅の倍率（size）は、描画（drawWorld）と当たり判定の半径に使う。
 * 触ってから TOUCH_SPEED_BOOST_MS の間は、さらに TOUCH_SPEED_BOOST 倍にする（FR6.3）。
 * 進める時間 ＝ 実際の時間（0〜0.05 秒）× 獲物の速さの倍率 × 飽きてきたときの速さ × 触ったあとの倍率（BR4.1）。
 * 体の大きさ（基準 × 大きさの倍率。BR3.1）と、見えている広さ（BR4.5）を、動きに毎回渡す。
 * 両方が重なっていれば、掛け合わせる。
 */
export function stepWorld(world: World, field: Field, now: number, rand: Rand = Math.random): SoundCue[] {
  'worklet';
  const touchBoost = now < world.speedBoostUntil ? TOUCH_SPEED_BOOST : 1;
  const realDt = Math.max(0, Math.min(MAX_DT, (now - world.lastNow) / 1000));
  const worldScale = world.boredMultiplier.speed * touchBoost;
  world.lastNow = now;
  const visible = visibleRectOf(field, world.boredMultiplier.size);
  const cues: SoundCue[] = [];
  for (const a of world.agents) {
    const b = PREY_BEHAVIORS[a.kind];
    const bodySize = a.baseSize * a.sizeScale;
    if (a.phase === 'waiting') {
      if (a.nextAppearAt !== null && now >= a.nextAppearAt) {
        b.appear(a.state, field, now, rand, bodySize, visible);
        a.phase = 'out';
        a.nextAppearAt = null;
      }
      continue;
    }
    if (b.watch) b.watch(a.state, world.pointer, now);
    const timeScale = a.speedScale * worldScale;
    const result = b.step(a.state, field, now, realDt * timeScale, rand, bodySize, visible, timeScale);
    if (result.cue) cues.push({ kind: a.kind, cue: result.cue });
    if (result.done) {
      a.phase = 'waiting';
      a.nextAppearAt = now + nextWaitMs(a, rand);
    }
  }
  if (world.ripples.length > 0) world.ripples = world.ripples.filter((r) => now - r.start < RIPPLE_LIFE_MS);
  return cues;
}

/**
 * 触った（FR4.2・FR4.3）。当たり範囲の中の獲物は「捕まえた」（0.4 秒止まる）あと逃げる・引っ込む。
 * 当たったら、最初に当たった獲物の色の波紋を当てた場所に広げる。何もない所に触っても何も起きない。
 * 待っている獲物には当たらない（BR5.1）。
 * 当たっていない獲物のうち、近くの指に気づく部品（react）を持つものには知らせる。
 * 触ったので、TOUCH_SPEED_BOOST_MS の間、逃げる速さを TOUCH_SPEED_BOOST 倍にする（FR6.3）。
 */
export function touchWorld(world: World, touched: Vec, field: Field, now: number, rand: Rand = Math.random): TouchResult {
  'worklet';
  // 絵が拡大されているときは、触った点を拡大の前の位置に戻して、当たりを調べる（BR3.5）。波紋も、その位置に置く
  const p = toWorldPoint(touched, field, world.boredMultiplier.size);
  world.pointer = { x: p.x, y: p.y, at: now };
  world.speedBoostUntil = now + TOUCH_SPEED_BOOST_MS;
  const cues: SoundCue[] = [];
  const hitKinds: string[] = [];
  let hitKind: string | null = null;
  for (const a of world.agents) {
    if (a.phase === 'waiting') continue;
    const b = PREY_BEHAVIORS[a.kind];
    const bodySize = a.baseSize * a.sizeScale;
    let cue: string | null = null;
    if (b.distanceTo(a.state, p) <= b.hitRadius(a.state, bodySize)) {
      hitKind = hitKind ?? a.kind;
      hitKinds.push(a.kind); // 同じタッチで複数匹に当たったら、それぞれの種類を残す（FR5.3）
      cue = b.startle(a.state, p, field, now, rand, bodySize);
    } else if (b.react) {
      cue = b.react(a.state, p, field, now, rand, bodySize);
    }
    if (cue) cues.push({ kind: a.kind, cue });
  }
  if (hitKind !== null) world.ripples.push({ x: p.x, y: p.y, start: now, color: PREY_COLORS[hitKind] });
  return { hit: hitKind !== null, cues, hitKinds };
}

/**
 * 指を動かした（FR なし。指の方を見る獲物のために、いちばん新しい指の位置だけを覚える）。
 * field を渡すと、絵が拡大されているとき、触ったときと同じく、拡大の前の位置に戻して覚える（BR3.5）。
 */
export function pointWorld(world: World, touched: Vec, now: number, field?: Field): void {
  'worklet';
  const p = field ? toWorldPoint(touched, field, world.boredMultiplier.size) : touched;
  world.pointer = { x: p.x, y: p.y, at: now };
}
