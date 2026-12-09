/**
 * 動きの部品をかぶせる受け口（PreyMotions。H1・BR7.4・BR7.5）。
 * - applyModifiers：ふだんの動きに、種類の modifiers の順で部品をかぶせて、同じ約束の動きを返す。
 *   かぶせる前に、部品が求める追加の働き（requires）が内側にあるかを確かめ、足りなければ、種類・部品・働きの名前入りのまちがいを投げる
 *   （種類の定義を作るとき＝アプリを作るときのテストで見つかる。配るビルドには残さない）。
 *   部品が作りかえなかった追加の働きは、state.inner を渡して内側へ通す
 * - innermostState：かぶせた状態の鎖（inner）をたどって、いちばん中の状態を取り出す
 * - createProbe・probe：テストだけで使う試しの部品。内側をそのまま呼び、own に呼ばれた回数を残す
 *
 * UI スレッドで動かす関数は 'worklet'。世界は、かぶせたかどうかを知らない（motion・render だけを使う）。
 */
import type {
  BehaviorWithExtras,
  CreateContext,
  Field,
  ModifiedState,
  ModifierUse,
  MotionModifier,
  Pointer,
  Rand,
  VisibleRect,
  Vec,
} from '../types';

/**
 * 動きの約束そのものの操作の名前。これ以外の名前の働きが、「追加の働き」。
 * leave（順番の「去る動き」。BR3.4）は、ここに入れない：追加の働きとして、部品が作りかえない限り、内側へそのまま通す（peek・dash は自分で作りかえる）
 */
const STANDARD_OPERATIONS: ReadonlySet<string> = new Set([
  'create',
  'appear',
  'step',
  'startle',
  'react',
  'isOnScreen',
  'isVisible',
  'touchArea',
  'distanceTo',
  'hitRadius',
  'watch',
]);

/** かぶせた状態か（modifierId を持つ入れ子の形）。 */
export function isModifiedState(state: unknown): state is ModifiedState {
  'worklet';
  return typeof state === 'object' && state !== null && typeof (state as { modifierId?: unknown }).modifierId === 'string';
}

/** いちばん中の状態を取り出す（かぶせていない状態は、そのまま返す）。 */
export function innermostState(state: unknown): unknown {
  'worklet';
  let s = state;
  while (isModifiedState(s)) s = s.inner;
  return s;
}

/** 追加の働き fn を、かぶせた状態の inner を渡して、内側へ通す働きにする。 */
function passThrough(fn: (...args: unknown[]) => unknown): (state: ModifiedState, ...args: unknown[]) => unknown {
  return (state, ...args) => {
    'worklet';
    return fn(state.inner, ...args);
  };
}

/**
 * ふだんの動き base に、uses の順（先のものが内側）で部品をかぶせる。
 * registry は、部品の名前 → 部品。使う部品がなければ、種類の名前入りのまちがいを投げる。
 */
export function applyModifiers(
  base: BehaviorWithExtras,
  uses: readonly ModifierUse[],
  registry: Readonly<Record<string, MotionModifier>>,
  kindId = '?',
): BehaviorWithExtras {
  let current = base;
  for (const use of uses) {
    const modifier = registry[use.id];
    if (!modifier) throw new Error(`[prey] ${kindId}: 動きの部品 "${use.id}" がありません`);
    for (const need of modifier.requires) {
      if (typeof current[need] !== 'function') {
        throw new Error(`[prey] ${kindId}: 動きの部品 "${modifier.id}" は、内側の動きに "${need}" の働きを求めますが、ありません`);
      }
    }
    const inner = current;
    const wrapped: BehaviorWithExtras = modifier.wrap(inner, use.params) as BehaviorWithExtras;
    // 部品が作りかえなかった追加の働きは、内側へ通す
    for (const key of Object.keys(inner)) {
      if (STANDARD_OPERATIONS.has(key) || key in wrapped) continue;
      wrapped[key] = passThrough(inner[key] as (...args: unknown[]) => unknown);
    }
    current = wrapped;
  }
  return current;
}

// ---------------------------------------------------------------- 試しの部品（テストだけで使う）

/** 試しの部品の own：呼ばれた回数（操作の名前ごと）。 */
export type ProbeOwn = { calls: number };

/**
 * 試しの部品を作る。内側の動きの操作を、そのまま呼ぶ。own に、呼ばれた回数（calls）を残す。
 * timeOffset を渡すと、その長さ（ミリ秒）を、描き方に渡す時刻から引く部品になる。requires は、内側に求める追加の働きの名前。
 */
export function createProbe(id = 'probe', options: { timeOffset?: number; requires?: readonly string[] } = {}): MotionModifier {
  const offset = options.timeOffset;
  return {
    id,
    requires: options.requires ?? [],
    ...(offset === undefined
      ? {}
      : {
          timeOffset: () => {
            'worklet';
            return offset;
          },
        }),
    wrap(inner) {
      const count = (state: ModifiedState): void => {
        'worklet';
        (state.own as ProbeOwn).calls += 1;
      };
      const wrapped: BehaviorWithExtras<ModifiedState> = {
        create(ctx: CreateContext): ModifiedState {
          'worklet';
          return { modifierId: id, inner: inner.create(ctx), own: { calls: 0 } satisfies ProbeOwn };
        },
        appear(state: ModifiedState, field: Field, now: number, rand: Rand, bodySize?: number, visible?: VisibleRect) {
          'worklet';
          count(state);
          inner.appear(state.inner, field, now, rand, bodySize, visible);
        },
        step(state: ModifiedState, field: Field, now: number, dt: number, rand: Rand, bodySize?: number, visible?: VisibleRect, timeScale?: number) {
          'worklet';
          count(state);
          return inner.step(state.inner, field, now, dt, rand, bodySize, visible, timeScale);
        },
        startle(state: ModifiedState, from: Vec, field: Field, now: number, rand: Rand, bodySize?: number) {
          'worklet';
          count(state);
          return inner.startle(state.inner, from, field, now, rand, bodySize);
        },
        isOnScreen(state: ModifiedState, field: Field) {
          'worklet';
          count(state);
          return inner.isOnScreen(state.inner, field);
        },
        isVisible(state: ModifiedState) {
          'worklet';
          count(state);
          return inner.isVisible(state.inner);
        },
        touchArea(state: ModifiedState, bodySize?: number) {
          'worklet';
          count(state);
          return inner.touchArea(state.inner, bodySize);
        },
        distanceTo(state: ModifiedState, p: Vec) {
          'worklet';
          return inner.distanceTo(state.inner, p);
        },
        hitRadius(state: ModifiedState, bodySize?: number) {
          'worklet';
          return inner.hitRadius(state.inner, bodySize);
        },
      };
      // 内側が持つときだけ、持つ（世界は「持つか」で分けるので、なければ作らない）
      if (inner.react) {
        const react = inner.react;
        wrapped.react = (state: ModifiedState, from: Vec, field: Field, now: number, rand: Rand, bodySize?: number) => {
          'worklet';
          count(state);
          return react(state.inner, from, field, now, rand, bodySize);
        };
      }
      if (inner.watch) {
        const watch = inner.watch;
        wrapped.watch = (state: ModifiedState, pointer: Pointer | null, now: number) => {
          'worklet';
          count(state);
          watch(state.inner, pointer, now);
        };
      }
      return wrapped;
    },
  };
}

/** 試しの部品（名前は probe）。 */
export const probe: MotionModifier = createProbe('probe');
