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
import { PREY_BASE_BEHAVIORS, PREY_BEHAVIORS, PREY_COLORS, PREY_KIND_IDS, PREY_KINDS } from '../kinds';
import {
  NO_BORED_MULTIPLIER,
  type Agent,
  type Behavior,
  type Field,
  type MotionVariant,
  type PreyKind,
  type PreySpawnSpec,
  type PreviewSpec,
  type Rand,
  type SoundCue,
  type TouchArea,
  type TouchResult,
  type Vec,
  type VisibleRect,
  type World,
} from '../types';
import { INTERVAL_MAX } from '../../settings/constants';
import { createWarned, finiteOr, isUsableSize, show, warnedOf, warnOnce } from './guards';
import { bindNotes, drainNotes } from './notes';
import { RIPPLE_LIFE_MS } from './ripple';

/** 1 フレームで進める時間の上限（秒）。止まっていたあとに大きく飛ばないように */
const MAX_DT = 0.05;

/** 範囲（BR2.1〜BR2.3） */
const COUNT_MAX = 20;
const INTERVAL_MAX_SEC = INTERVAL_MAX;
const SCALE_MIN = 0.5;
const SCALE_MAX = 2;

export type CreateWorldOptions = {
  /** 種類ごとの出し方（FR5.1〜FR5.6）。範囲の外の値は収め、知らない種類と重なりは飛ばす（BR2.1〜BR2.5） */
  specs: readonly PreySpawnSpec[];
  field: Field;
  isTablet: boolean;
  now: number;
  rand?: Rand;
  /** 動きの選び方（BR6.5）。遊びの世界はいつも full。base が来たら full にして警告を残す。見本は preview の motionVariant を使う */
  motionVariant?: MotionVariant;
  /**
   * 見本の指定（BR6.4・BR6.5）。渡すと見本の世界になる：広さ・タブレットかは使わず、見本の四角（短い辺 320 点）から世界の広さと縮める割合を決め、
   * スマートフォンの基準の大きさで作る。最初も、出きったあとも、待たずに出す（BR6.1）
   */
  preview?: PreviewSpec;
};

/** 見本の世界の短い辺（点）。今の動きの数（端からの余白 40 点など）は遊びの画面の広さを前提にしているので、この広さで動かして縮めて描く */
export const PREVIEW_SHORT_SIDE = 320;

/** 警告を端末のログに残す（値は show で文字にする。投げない）。 */
function warnFixed(kind: string, name: string, got: unknown, fixed: string): void {
  'worklet';
  console.warn(`[prey] ${kind} ${name}: 受け取った値=${show(got)} → ${fixed}`);
}

/**
 * 数を、使える数にして、min〜max に収める。数でない値（ない・NaN・無限）は fallback にする（BR2.4）。
 * 値を変えたときは、直した値ごとに警告を残す（BR2.1〜BR2.4）。
 */
function fixNumber(kind: string, name: string, got: unknown, fallback: number, min: number, max: number, integer: boolean): number {
  'worklet';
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
export function createWorld({ specs, field, isTablet, now, rand = Math.random, motionVariant = 'full', preview }: CreateWorldOptions): World {
  const isPreview = preview !== undefined;
  let worldField = field;
  let previewScale = 1;
  let tablet = isTablet;
  let variant: MotionVariant = 'full';
  let usable = true;
  if (isPreview) {
    // 見本の広さと縮める割合は、見本の四角から決める。渡された広さとタブレットかは使わない（BR6.4）
    tablet = false;
    if (isUsableSize(preview.boxWidth, preview.boxHeight)) {
      previewScale = Math.min(preview.boxWidth, preview.boxHeight) / PREVIEW_SHORT_SIDE;
      worldField = { width: preview.boxWidth / previewScale, height: preview.boxHeight / previewScale };
      variant = preview.motionVariant === 'base' ? 'base' : 'full';
    } else {
      // 使えない四角のときは、獲物のいない動かない世界（広さは 0 × 0。D6・SD5）
      warnFixed('world', 'preview', preview.boxWidth, '獲物のいない動かない見本の世界');
      worldField = { width: 0, height: 0 };
      usable = false;
    }
  } else if (motionVariant !== 'full') {
    warnFixed('world', 'motionVariant', motionVariant, 'full（遊びの世界はいつも full）');
  }
  const accepted = usable ? acceptSpecs(specs) : new Map<string, PreySpawnSpec>();
  const warned = createWarned();
  const agents: Agent[] = [];
  for (const def of PREY_KINDS) {
    const spec = accepted.get(def.id);
    if (!spec) continue;
    const fixed = fixSpec(def, spec);
    const baseSize = tablet ? def.size.tablet : def.size.phone;
    const motion = variant === 'base' ? def.baseMotion : def.motion;
    for (let i = 0; i < fixed.count; i += 1) {
      agents.push({
        id: agents.length,
        kind: def.id,
        // 体の大きさ ＝ 基準の大きさ × 大きさの倍率（BR3.1）。動きには、呼ぶたびにも渡す
        // 警告の入れ物は、この世界の warned.notes と同じ参照を渡す（JS のスレッドの上ではこれで同じ物。UI スレッドへ渡したあとは bindNotes が入れ直す）
        state: motion.create({ field: worldField, isTablet: tablet, scale: baseSize * fixed.sizeScale, now, rand, notes: warned.notes }),
        phase: 'waiting',
        // 見本は、最初のコマで出す（BR6.1）。遊びは、1 匹ずつ 0 秒から間の中（BR1.4）
        nextAppearAt: isPreview ? now : now + fixed.intervalSec * 1000 * rand(),
        intervalSec: fixed.intervalSec,
        spreadSec: fixed.spreadSec,
        baseSize,
        sizeScale: fixed.sizeScale,
        speedScale: fixed.speedScale,
        lastTouchedAt: null,
      });
    }
  }
  return {
    agents,
    ripples: [],
    lastNow: now,
    pointer: null,
    boredMultiplier: { ...NO_BORED_MULTIPLIER },
    touchBoostUntil: 0,
    field: worldField,
    previewMode: isPreview,
    previewScale,
    motionVariant: variant,
    warned,
  };
}

/** 世界の動きの表（種類 → 動き）。見本の base は、かぶせる前の動き（BR6.5）。 */
function behaviorsOf(world: World): Record<string, Behavior<unknown>> {
  'worklet';
  return world.motionVariant === 'base' ? PREY_BASE_BEHAVIORS : PREY_BEHAVIORS;
}

/**
 * この世界で使う広さ。見本の世界は、作るときに決めた広さ（渡された広さは使わない。BR6.4）。遊びの世界は、渡された広さ。
 * 使えない広さ（0 以下・数でない・ない。0 × 0 の動かない見本の世界を含む）なら null（その操作は何もしない。SD2・SD5。警告は世界ごとに 1 回）。
 * 遊びの世界で使えるときは、World.field に書く（使えないときは書きかえない）。
 */
function usableFieldOf(world: World, given: unknown): Field | null {
  'worklet';
  let field: Field | null;
  if (world.previewMode === true && world.field) field = world.field;
  else field = typeof given === 'object' && given !== null ? (given as Field) : null;
  if (field === null || !isUsableSize(field.width, field.height)) {
    warnOnce(world, 'size', () => `[prey] 使えない広さのとき、この操作は何もしない: 幅=${show(field?.width)} 高さ=${show(field?.height)}`);
    return null;
  }
  if (world.previewMode !== true) world.field = field;
  return field;
}

/** 数で、有限か（時刻・点の確かめ。SD7） */
function isFiniteNumber(v: unknown): boolean {
  'worklet';
  return typeof v === 'number' && Number.isFinite(v);
}

/** 点が使えるか（x・y とも有限の数）。 */
function isUsablePoint(p: unknown): p is Vec {
  'worklet';
  return typeof p === 'object' && p !== null && isFiniteNumber((p as Vec).x) && isFiniteNumber((p as Vec).y);
}

/** 使えない時刻・点を見つけたときの警告（世界ごとに 1 回。SD7） */
function warnInput(world: World, name: string, got: unknown): void {
  'worklet';
  warnOnce(world, 'input', () => `[prey] 使えない値のとき、この操作は何もしない: ${name}=${show(got)}`);
}

/** 各操作の最初：入れ直し済みでなければ、入れ直す（D11）。 */
export function enterOperation(world: World): void {
  'worklet';
  const warned = warnedOf(world);
  if (warned.boundTo !== warned.notes) bindNotes(world);
}

/** 各操作の最後：記録があれば、端末のログに出す。 */
export function leaveOperation(world: World): void {
  'worklet';
  if (warnedOf(world).notes.count !== 0) drainNotes(world);
}

/** 画面に見えている獲物がいるか（待っている獲物は見えない）。 */
export function isAnythingOnScreen(world: World, field: Field): boolean {
  'worklet';
  const behaviors = behaviorsOf(world);
  return world.agents.some((a) => a.phase === 'out' && behaviors[a.kind].isOnScreen(a.state, field));
}

/**
 * 警告の頭（kind の欄）に出す種類の名前（NFR11.2）。種類の一覧にある id ならその id、それ以外（長い文字・記号を含む文字・数・undefined）は 'unknown'。
 * 呼び出し側から来た値を、一覧と照らさずにログに出さない（U1 のレビュー R-07。U2 の持ち越し）。一覧は PREY_KIND_IDS を直接見る（id を二重に持たない）
 */
export function previewKindLabel(kindId: unknown): string {
  'worklet';
  return typeof kindId === 'string' && PREY_KIND_IDS.includes(kindId) ? kindId : 'unknown';
}

/**
 * 見本の世界で、種類の大きさと速さの倍率を変える（WF6。BR2.3・BR2.4・BR6.3）。その種類の獲物すべてに入れる。
 * 獲物は今いる所から続けて動き、次のコマから、新しい大きさで描き・当たり、新しい速さで動く（入り直さない）。
 * 数でない値は 1 にし、0.5〜2 に収める（直したら警告）。遊びの世界では、受け付けず、警告を残す（BR2.6）。
 */
export function setPreviewScales(world: World, kindId: string, sizeScale: number, speedScale: number): void {
  'worklet';
  enterOperation(world);
  const label = previewKindLabel(kindId);
  if (world.previewMode !== true) {
    warnFixed(label, 'setPreviewScales', sizeScale, '遊びの世界では倍率を変えられない（見本の世界だけ）');
  } else {
    const size = fixNumber(label, 'sizeScale', sizeScale, 1, SCALE_MIN, SCALE_MAX, false);
    const speed = fixNumber(label, 'speedScale', speedScale, 1, SCALE_MIN, SCALE_MAX, false);
    for (const a of world.agents) {
      if (a.kind !== kindId) continue;
      a.sizeScale = size;
      a.speedScale = speed;
    }
  }
  leaveOperation(world);
}

/**
 * 飽きてきたときの倍率を書く（WF7・SD6）。速さと大きさのそれぞれについて、数でない値（ない・NaN・無限・文字）と、
 * 1 より小さい値（0・負を含む）を 1 にする。1 以上の有限の値はそのまま書く。直したときは、原因 bored の警告を世界ごとに 1 回残す。
 * 見本の世界では、書かれても 1・1 のまま変えない。
 */
export function setBoredMultiplier(world: World, speed: number, size: number): void {
  'worklet';
  enterOperation(world);
  if (world.previewMode !== true) {
    const s = finiteOr(speed, 1) < 1 ? 1 : finiteOr(speed, 1);
    const z = finiteOr(size, 1) < 1 ? 1 : finiteOr(size, 1);
    if (s !== speed || z !== size) {
      warnOnce(world, 'bored', () => `[prey] 飽きの倍率を 1 以上の数にした: 速さ=${show(speed)} 大きさ=${show(size)} → ${s}・${z}`);
    }
    const current = world.boredMultiplier;
    if (Object.isFrozen(current)) {
      world.boredMultiplier = { speed: s, size: z };
    } else {
      current.speed = s;
      current.size = z;
    }
  }
  leaveOperation(world);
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
function stepCore(world: World, givenField: Field, now: number, rand: Rand): SoundCue[] {
  'worklet';
  const cues: SoundCue[] = [];
  // 使えない時刻・広さなら、何もしない。世界の広さ・前のコマの時刻も書きかえない（SD2・SD5・SD7）
  if (!isFiniteNumber(now)) {
    warnInput(world, 'now', now);
    return cues;
  }
  // 見本の世界は、作るときに決めた広さを使い、渡された広さは使わない（BR6.4）
  const field = usableFieldOf(world, givenField);
  if (field === null) return cues;
  const touchBoost = now < world.touchBoostUntil ? TOUCH_SPEED_BOOST : 1;
  const realDt = Math.max(0, Math.min(MAX_DT, (now - world.lastNow) / 1000));
  const worldScale = world.boredMultiplier.speed * touchBoost;
  world.lastNow = now;
  const preview = world.previewMode === true;
  const behaviors = behaviorsOf(world);
  const visible = visibleRectOf(field, world.boredMultiplier.size);
  for (const a of world.agents) {
    const b = behaviors[a.kind];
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
      // 見本は、出きったら次のコマでまた出す（BR6.1）。遊びは、間 ± ばらつき（BR1.3）
      a.nextAppearAt = preview ? now : now + nextWaitMs(a, rand);
    }
  }
  if (world.ripples.length > 0) world.ripples = world.ripples.filter((r) => now - r.start < RIPPLE_LIFE_MS);
  return cues;
}

export function stepWorld(world: World, givenField: Field, now: number, rand: Rand = Math.random): SoundCue[] {
  'worklet';
  enterOperation(world);
  const cues = stepCore(world, givenField, now, rand);
  leaveOperation(world);
  return cues;
}

/** 点が、獲物の今触れる所の中か。点の並びが空なら、いつも当たらない。いちばん近い点までが半径以下なら当たり（BR5.1）。 */
function isTouching(area: TouchArea, p: Vec): boolean {
  'worklet';
  const points = area.points;
  for (let i = 0; i < points.length; i += 1) {
    if (Math.hypot(points[i].x - p.x, points[i].y - p.y) <= area.radius) return true;
  }
  return false;
}

/**
 * 触った（FR4.2・FR4.3）。当たり範囲の中の獲物は「捕まえた」（0.4 秒止まる）あと逃げる・引っ込む。
 * 当たったら、最初に当たった獲物の色の波紋を当てた場所に広げる。何もない所に触っても何も起きない。
 * 待っている獲物には当たらない（BR5.1）。
 * 当たっていない獲物のうち、近くの指に気づく部品（react）を持つものには知らせる。
 * 触ったので、TOUCH_SPEED_BOOST_MS の間、逃げる速さを TOUCH_SPEED_BOOST 倍にする（FR6.3）。
 */
function touchCore(world: World, touched: Vec, givenField: Field, now: number, rand: Rand): TouchResult {
  'worklet';
  // 見本の世界は、触っても何も変えない（当たりなし・合図なし・種類なし・波紋なし・指の位置なし・触ったあとの倍率なし。BR6.2）
  if (world.previewMode === true) return { hit: false, cues: [], hitKinds: [] };
  // 使えない点・時刻・広さなら、何もしない。指の位置と触ったあとの期限も変えない（SD2・SD7）
  if (!isUsablePoint(touched)) {
    warnInput(world, 'point', touched);
    return { hit: false, cues: [], hitKinds: [] };
  }
  if (!isFiniteNumber(now)) {
    warnInput(world, 'now', now);
    return { hit: false, cues: [], hitKinds: [] };
  }
  const field = usableFieldOf(world, givenField);
  if (field === null) return { hit: false, cues: [], hitKinds: [] };
  // 絵が拡大されているときは、触った点を拡大の前の位置に戻して、当たりを調べる（BR3.5）。波紋も、その位置に置く
  const p = toWorldPoint(touched, field, world.boredMultiplier.size);
  world.pointer = { x: p.x, y: p.y, at: now };
  world.touchBoostUntil = now + TOUCH_SPEED_BOOST_MS;
  const cues: SoundCue[] = [];
  const hitKinds: string[] = [];
  let hitKind: string | null = null;
  const behaviors = behaviorsOf(world);
  for (const a of world.agents) {
    if (a.phase === 'waiting') continue;
    const b = behaviors[a.kind];
    const bodySize = a.baseSize * a.sizeScale;
    let cue: string | null = null;
    if (isTouching(b.touchArea(a.state, bodySize), p)) {
      hitKind = hitKind ?? a.kind;
      hitKinds.push(a.kind); // 同じタッチで複数匹に当たったら、それぞれの種類を残す（FR5.3）
      a.lastTouchedAt = now; // 止まっている間に当たっても、新しくする。気づいて逃げただけの獲物には残さない（BR5.3）
      cue = b.startle(a.state, p, field, now, rand, bodySize);
    } else if (b.react) {
      cue = b.react(a.state, p, field, now, rand, bodySize);
    }
    if (cue) cues.push({ kind: a.kind, cue });
  }
  if (hitKind !== null) world.ripples.push({ x: p.x, y: p.y, start: now, color: PREY_COLORS[hitKind] });
  return { hit: hitKind !== null, cues, hitKinds };
}

export function touchWorld(world: World, touched: Vec, givenField: Field, now: number, rand: Rand = Math.random): TouchResult {
  'worklet';
  enterOperation(world);
  const result = touchCore(world, touched, givenField, now, rand);
  leaveOperation(world);
  return result;
}

/**
 * 指を動かした（FR なし。指の方を見る獲物のために、いちばん新しい指の位置だけを覚える）。
 * field を渡すと、絵が拡大されているとき、触ったときと同じく、拡大の前の位置に戻して覚える（BR3.5）。
 */
function pointCore(world: World, touched: Vec, now: number, field: Field | undefined): void {
  'worklet';
  // 使えない点・時刻なら、何もしない（SD2・SD7）。広さが使えなければ、拡大を戻さず、そのまま覚える
  if (!isUsablePoint(touched)) {
    warnInput(world, 'point', touched);
    return;
  }
  if (!isFiniteNumber(now)) {
    warnInput(world, 'now', now);
    return;
  }
  const p = field && isUsableSize(field.width, field.height) ? toWorldPoint(touched, field, world.boredMultiplier.size) : touched;
  world.pointer = { x: p.x, y: p.y, at: now };
}

export function pointWorld(world: World, touched: Vec, now: number, field?: Field): void {
  'worklet';
  enterOperation(world);
  if (world.previewMode !== true) pointCore(world, touched, now, field); // 見本の世界は、指の位置を覚えない（BR6.2）
  leaveOperation(world);
}
