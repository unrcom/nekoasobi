/**
 * 試しの種類（テストだけで使う。N1〜N6 のテストの道具）。create で受けた ctx.notes を状態に入れ、動きの操作で noteOnce を呼ぶ。
 * - installNotesProbe：種類の一覧（PREY_KINDS と、世界が使う表）に、試しの種類を足す。戻す関数を返す（afterEach で呼ぶ）
 * - notes を持つ状態（kind: 'plain'）・持たない状態（'bare'）・部品を 2 つ重ねた形（'stacked'。部品の own にも notes を持つ）を作れる
 * 本物の種類（今の 5 種類）は変えない。U2 の本物の状態は、U2 のテストで確かめる。
 */
import { createProbe } from '../../src/prey/behaviors/modifiers';
import { noteOnce } from '../../src/prey/behaviors/notes';
import { PREY_BASE_BEHAVIORS, PREY_BASE_RENDERERS, PREY_BEHAVIORS, PREY_COLORS, PREY_KINDS, PREY_RENDERERS } from '../../src/prey/kinds';
import { definePreyKind } from '../../src/prey/kinds/define';
import { defaultMainSound } from '../../src/prey/sounds';
import type { Behavior, ModifiedState, MotionModifier, NoteSlots, PreyKind } from '../../src/prey/types';

/** 試しの種類の動きが、操作のたびに記録する値（テストが書きかえる） */
export const probeControl: { fire: boolean; code: number; got: number } = { fire: false, code: 1, got: Number.NaN };

export type NotesState = { notes: NoteSlots | null };

const fire = (state: NotesState): void => {
  'worklet';
  if (probeControl.fire) noteOnce(state.notes, probeControl.code, probeControl.got);
};

/** notes を持つ状態の動き。 */
function plainBehavior(): Behavior<NotesState> {
  return {
    create(ctx) {
      'worklet';
      return { notes: ctx.notes ?? null };
    },
    appear(state) {
      'worklet';
      fire(state);
    },
    step(state) {
      'worklet';
      fire(state);
      return { cue: null, done: false };
    },
    startle(state) {
      'worklet';
      fire(state);
      return null;
    },
    isOnScreen: () => true,
    isVisible: () => true,
    touchArea: () => ({ points: [{ x: 100, y: 100 }], radius: 10 }),
    distanceTo: () => 0,
    hitRadius: () => 10,
  };
}

/** notes を持たない状態の動き（今の 5 種類と同じ形）。 */
function bareBehavior(): Behavior<{ bare: true }> {
  const base = plainBehavior();
  return {
    ...base,
    create: () => {
      'worklet';
      return { bare: true };
    },
    appear: () => undefined,
    step: () => ({ cue: null, done: false }),
    startle: () => null,
  } as unknown as Behavior<{ bare: true }>;
}

/** 部品：own に notes を持つ。内側をそのまま呼ぶ。 */
export function notesModifier(id: string): MotionModifier {
  const base = createProbe(id);
  return {
    ...base,
    wrap(inner, params) {
      const wrapped = base.wrap(inner, params);
      const create = wrapped.create;
      wrapped.create = (ctx) => {
        'worklet';
        const state = create(ctx) as ModifiedState;
        (state.own as { notes?: NoteSlots | null }).notes = ctx.notes ?? null;
        return state;
      };
      return wrapped;
    },
  };
}

const noop = () => undefined;

export type ProbeShape = 'plain' | 'bare' | 'stacked';

/**
 * 試しの種類を、種類の一覧に足す。shape：'plain'（notes を持つ状態）・'bare'（持たない）・'stacked'（部品を 2 つ重ね、
 * いちばん中の状態と 2 つの own の 3 か所に notes を持つ）。戻す関数を返す。
 */
export function installNotesProbe(id = 'notes-probe', shape: ProbeShape = 'plain'): { kind: PreyKind; uninstall: () => void } {
  const registry = { ma: notesModifier('ma'), mb: notesModifier('mb') };
  const base = (shape === 'bare' ? bareBehavior() : plainBehavior()) as unknown as Behavior<unknown>;
  const kind = definePreyKind<unknown>(
    {
      id,
      name: '試し',
      baseMotion: base,
      baseRender: noop,
      stillPose: () => ({ notes: null }),
      // 0.4.0 U10：種類の定義は、主な音の枠（mainCue・defaultSoundId）を持つ決まり。試しの種類は、いちばん短い音を 1 つ持つだけ（鳴らす試験では使わない）
      sounds: { move: defaultMainSound('bird-hop', 1000) },
      mainCue: 'move',
      defaultSoundId: 'bird-hop',
      size: { tablet: 1, phone: 1 },
      color: 0,
      defaultCount: 1,
      defaultIntervalSec: 0,
      defaultSpreadSec: 0,
      modifiers:
        shape === 'stacked'
          ? [
              { id: 'ma', params: {} },
              { id: 'mb', params: {} },
            ]
          : [],
    },
    registry,
  );
  const before = { behavior: PREY_BEHAVIORS[id], render: PREY_RENDERERS[id], baseBehavior: PREY_BASE_BEHAVIORS[id], baseRender: PREY_BASE_RENDERERS[id], color: PREY_COLORS[id] };
  (PREY_KINDS as PreyKind[]).push(kind);
  PREY_BEHAVIORS[id] = kind.motion;
  PREY_RENDERERS[id] = kind.render;
  PREY_BASE_BEHAVIORS[id] = kind.baseMotion;
  PREY_BASE_RENDERERS[id] = kind.baseRender;
  PREY_COLORS[id] = kind.color;
  return {
    kind,
    uninstall() {
      const index = (PREY_KINDS as PreyKind[]).indexOf(kind);
      if (index >= 0) (PREY_KINDS as PreyKind[]).splice(index, 1);
      for (const [table, value] of [
        [PREY_BEHAVIORS, before.behavior],
        [PREY_RENDERERS, before.render],
        [PREY_BASE_BEHAVIORS, before.baseBehavior],
        [PREY_BASE_RENDERERS, before.baseRender],
        [PREY_COLORS, before.color],
      ] as [Record<string, unknown>, unknown][]) {
        if (value === undefined) delete table[id];
        else table[id] = value;
      }
      probeControl.fire = false;
    },
  };
}
