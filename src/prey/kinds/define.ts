/**
 * 種類の定義を作る（PreyCatalog）。かぶせる前のふだんの動き・描き方（baseMotion・baseRender）と、種類に付ける動きの部品
 * （modifiers）から、世界が使う motion・render を組み立てる（H1・BR7.4・BR7.5）。
 * - motion：ふだんの動きに、modifiers の順で部品をかぶせたもの（applyModifiers。部品が求める働きが足りなければ、ここで投げる）
 * - render：かぶせた状態から、いちばん中の状態を取り出して baseRender に渡す形に包んだもの。
 *   今の時刻と触られた時刻は、外の部品から内へ順に、部品の timeOffset の分だけ引いて渡す
 * U1 の 5 種類は modifiers が空なので、motion は baseMotion、render は baseRender と同じ物になる。
 */
import { applyModifiers, isModifiedState } from '../behaviors/modifiers';
import { soundEntryOf } from '../sounds';
import type { BehaviorWithExtras, ModifierUse, MotionModifier, PreyKind, Render } from '../types';
import { MODIFIERS } from './modifierRegistry';

/** 種類の定義の入力。motion・render・behavior は、ここで組み立てる。 */
export type PreyKindInput<S> = Omit<PreyKind<S>, 'motion' | 'behavior' | 'render' | 'modifiers'> & {
  modifiers?: readonly ModifierUse[];
};

/**
 * かぶせた状態から、いちばん中の状態を取り出して baseRender に渡す描き方。
 * 部品が 1 つもなければ、baseRender をそのまま返す。
 */
export function wrapRender<S>(
  baseRender: Render<S>,
  uses: readonly ModifierUse[],
  registry: Readonly<Record<string, MotionModifier>>,
): Render<S> {
  if (uses.length === 0) return baseRender;
  // UI スレッドへ持ち込むのは、時刻のずれを返す働きだけ（部品そのものの wrap は持ち込まない）
  const offsets: Record<string, (own: unknown, now: number) => number> = {};
  for (const use of uses) {
    const offset = registry[use.id]?.timeOffset;
    if (offset) offsets[use.id] = offset; // this を使わない働き（bind すると worklet でなくなる）
  }
  return (canvas, state, ctx) => {
    'worklet';
    let now = ctx.now;
    let touchedAt = ctx.touchedAt;
    let s: unknown = state;
    while (isModifiedState(s)) {
      const offset = offsets[s.modifierId];
      if (offset) {
        const delay = offset(s.own, now);
        now -= delay;
        if (touchedAt !== null) touchedAt -= delay;
      }
      s = s.inner;
    }
    baseRender(canvas, s as S, now === ctx.now ? ctx : { ...ctx, now, touchedAt });
  };
}

/**
 * 部品の数のまちがい（見込みが 0〜1 の外・長さが負・倍率が 1 より小さい）を、まとめて集める（U2-SD6・NFR11.3）。
 * まちがいがあれば、種類の id と値の名前入りの行を 1 つの例外にまとめて投げる（定義を作るとき＝アプリを起こしたとき。遊びの途中には起きない）。
 */
export function validateModifierUses(kindId: string, uses: readonly ModifierUse[], registry: Readonly<Record<string, MotionModifier>>): void {
  const lines: string[] = [];
  for (const use of uses) {
    const modifier = registry[use.id];
    if (!modifier?.validate) continue;
    for (const message of modifier.validate(use.params)) lines.push(`[prey] ${kindId}: ${message}`);
  }
  if (lines.length > 0) throw new Error(lines.join('\n'));
}

/**
 * 選べる音の枠のまちがい（0.4.0 U10。BR2.1・BR2.2）を、種類の定義を作るときに確かめる：
 * 主な音の名前（mainCue）が、sounds の自分の名前にあるか／初めの音の id（defaultSoundId）が、用意した音の一覧にあるか。
 * まちがいは投げる（アプリを起こしたときに分かる。遊びの途中には起きない）。
 */
export function validateMainSound(input: Pick<PreyKind, 'id' | 'sounds' | 'mainCue' | 'defaultSoundId'>): void {
  if (!Object.prototype.hasOwnProperty.call(input.sounds, input.mainCue)) {
    throw new Error(`[prey] ${input.id}: mainCue "${input.mainCue}" is not one of the sounds`);
  }
  if (soundEntryOf(input.defaultSoundId) === undefined) {
    throw new Error(`[prey] ${input.id}: defaultSoundId "${String(input.defaultSoundId)}" is not in the sound catalog`);
  }
}

export function definePreyKind<S>(input: PreyKindInput<S>, registry: Readonly<Record<string, MotionModifier>> = MODIFIERS): PreyKind<S> {
  const modifiers = input.modifiers ?? [];
  validateMainSound(input);
  validateModifierUses(input.id, modifiers, registry);
  const motion = applyModifiers(input.baseMotion as BehaviorWithExtras, modifiers, registry, input.id) as unknown as PreyKind<S>['motion'];
  const render = wrapRender(input.baseRender, modifiers, registry);
  return { ...input, modifiers, motion, behavior: motion, render };
}
