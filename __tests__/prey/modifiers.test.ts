import { applyModifiers, createProbe, innermostState, isModifiedState, probe, type ProbeOwn } from '../../src/prey/behaviors/modifiers';
import { mouseBehavior, type MouseAgentState } from '../../src/prey/behaviors/mouse';
import { definePreyKind } from '../../src/prey/kinds/define';
import { mouseKind } from '../../src/prey/kinds/mouse';
import { teaserKind } from '../../src/prey/kinds/teaser';
import type { BehaviorWithExtras, DrawContext, ModifiedState, MotionModifier, Render } from '../../src/prey/types';

const tablet = { width: 1024, height: 768 };
const half = () => 0.5;
const ctxFor = (over: Partial<DrawContext> = {}): DrawContext =>
  ({ color: '#fff', outline: null, contrast: '#111', now: 5_000, stroke: {}, fill: {}, touchedAt: 4_000, bodySize: 1.5, ...over }) as DrawContext;

/** 追加の働き（extra）を持つ、ふだんの動き。ネズミの動きに足す。 */
function baseWithExtra(): BehaviorWithExtras<MouseAgentState> {
  return {
    ...mouseBehavior,
    extra(state: MouseAgentState, x: number) {
      'worklet';
      return { seen: state, x };
    },
  };
}

const ownOf = (s: ModifiedState) => s.own as ProbeOwn;

describe('動きの部品をかぶせる受け口 (BR7.4, BR7.5)', () => {
  it('BR7.4: one probe passes every operation to the inside, and keeps the number of calls in own', () => {
    const wrapped = applyModifiers(mouseBehavior as BehaviorWithExtras, [{ id: 'probe', params: {} }], { probe }, 'mouse');
    const state = wrapped.create({ field: tablet, isTablet: true, scale: 2, now: 0, rand: half }) as ModifiedState;
    expect(state).toMatchObject({ modifierId: 'probe', own: { calls: 0 } });
    expect(isModifiedState(state.inner)).toBe(false);

    // 同じ状態を、かぶせない動きでも作って、同じ結果になることを見る
    const twin = mouseBehavior.create({ field: tablet, isTablet: true, scale: 2, now: 0, rand: half });
    wrapped.appear(state, tablet, 16, half);
    mouseBehavior.appear(twin, tablet, 16, half);
    expect(state.inner).toEqual(twin);
    const result = wrapped.step(state, tablet, 32, 0.016, half);
    expect(result).toEqual(mouseBehavior.step(twin, tablet, 32, 0.016, half));
    expect(wrapped.touchArea(state)).toEqual(mouseBehavior.touchArea(twin));
    expect(wrapped.isVisible(state)).toBe(mouseBehavior.isVisible(twin));
    expect(wrapped.isOnScreen(state, tablet)).toBe(mouseBehavior.isOnScreen(twin, tablet));
    expect(wrapped.startle(state, { x: 0, y: 0 }, tablet, 40, half)).toBe(mouseBehavior.startle(twin, { x: 0, y: 0 }, tablet, 40, half));
    expect(ownOf(state).calls).toBe(6); // appear・step・touchArea・isVisible・isOnScreen・startle
  });

  it('BR7.5: the render of a kind with a probe gets the innermost state', () => {
    const rendered: unknown[] = [];
    const baseRender: Render<MouseAgentState> = (_canvas, state) => {
      rendered.push(state);
    };
    const kind = definePreyKind<MouseAgentState>({ ...mouseKind, id: 'mouse', baseRender, modifiers: [{ id: 'probe', params: {} }] }, { probe });
    const state = kind.motion.create({ field: tablet, isTablet: true, scale: 2, now: 0, rand: half }) as unknown as ModifiedState;
    kind.render({} as never, state as never, ctxFor());
    expect(rendered).toHaveLength(1);
    expect(rendered[0]).toBe(state.inner);
    expect(isModifiedState(rendered[0])).toBe(false);
    // かぶせていない種類（じゃらし。U2 のあと、ネズミは部品がつく）の状態は、ModifiedState にならない
    expect(isModifiedState(teaserKind.motion.create({ field: tablet, isTablet: true, scale: 2, now: 0, rand: half }))).toBe(false);
  });

  it('BR7.5: two probes still hand back the innermost state, and each keeps its own count', () => {
    const wrapped = applyModifiers(
      mouseBehavior as BehaviorWithExtras,
      [
        { id: 'a', params: {} },
        { id: 'b', params: {} },
      ],
      { a: createProbe('a'), b: createProbe('b') },
      'mouse',
    );
    const state = wrapped.create({ field: tablet, isTablet: true, scale: 2, now: 0, rand: half }) as ModifiedState;
    expect(state.modifierId).toBe('b'); // あとのものが外側
    expect((state.inner as ModifiedState).modifierId).toBe('a');
    const core = innermostState(state);
    expect(isModifiedState(core)).toBe(false);
    expect((core as MouseAgentState).mouse).toBeDefined();
    wrapped.appear(state, tablet, 16, half);
    wrapped.step(state, tablet, 32, 0.016, half);
    expect(ownOf(state).calls).toBe(2);
    expect(ownOf(state.inner as ModifiedState).calls).toBe(2); // 外側が呼べば、内側にも伝わる
  });

  it('BR7.5: an extra operation that only the base motion has can be called from the outer probe, and gets the innermost state', () => {
    const base = baseWithExtra();
    const one = applyModifiers(base as unknown as BehaviorWithExtras, [{ id: 'probe', params: {} }], { probe }, 'mouse');
    const s1 = one.create({ field: tablet, isTablet: true, scale: 2, now: 0, rand: half }) as ModifiedState;
    const r1 = (one.extra as (s: unknown, x: number) => { seen: unknown; x: number })(s1, 7);
    expect(r1.x).toBe(7);
    expect(r1.seen).toBe(s1.inner);

    // 2 つ重ねても、外側から呼べて、いちばん中の状態が渡る
    const two = applyModifiers(
      base as unknown as BehaviorWithExtras,
      [
        { id: 'a', params: {} },
        { id: 'b', params: {} },
      ],
      { a: createProbe('a'), b: createProbe('b') },
      'mouse',
    );
    const s2 = two.create({ field: tablet, isTablet: true, scale: 2, now: 0, rand: half }) as ModifiedState;
    const r2 = (two.extra as (s: unknown, x: number) => { seen: unknown; x: number })(s2, 9);
    expect(r2.x).toBe(9);
    expect(r2.seen).toBe(innermostState(s2));
  });

  it('BR7.5: two probes with a time offset take the sum from the time and the touched time handed to the render', () => {
    const seen: { now: number; touchedAt: number | null }[] = [];
    const baseRender: Render<MouseAgentState> = (_canvas, _state, ctx) => {
      seen.push({ now: ctx.now, touchedAt: ctx.touchedAt });
    };
    const registry = { a: createProbe('a', { timeOffset: 100 }), b: createProbe('b', { timeOffset: 50 }) };
    const kind = definePreyKind<MouseAgentState>(
      {
        ...mouseKind,
        baseRender,
        modifiers: [
          { id: 'a', params: {} },
          { id: 'b', params: {} },
        ],
      },
      registry,
    );
    const state = kind.motion.create({ field: tablet, isTablet: true, scale: 2, now: 0, rand: half });
    kind.render({} as never, state as never, ctxFor({ now: 5_000, touchedAt: 4_000 }));
    kind.render({} as never, state as never, ctxFor({ now: 5_000, touchedAt: null }));
    expect(seen).toEqual([
      { now: 4_850, touchedAt: 3_850 },
      { now: 4_850, touchedAt: null },
    ]);
  });

  it('BR7.5: a modifier that needs an operation the inside does not have makes a mistake when the kind is defined, with the names', () => {
    const needy = createProbe('needy', { requires: ['extra'] });
    expect(() => applyModifiers(mouseBehavior as BehaviorWithExtras, [{ id: 'needy', params: {} }], { needy }, 'mouse')).toThrow(
      /mouse.*needy.*extra/,
    );
    expect(() => definePreyKind<MouseAgentState>({ ...mouseKind, id: 'mouse-x', modifiers: [{ id: 'needy', params: {} }] }, { needy })).toThrow(
      /mouse-x.*needy.*extra/,
    );
    // 内側に働きがあれば、投げない
    expect(() => applyModifiers(baseWithExtra() as unknown as BehaviorWithExtras, [{ id: 'needy', params: {} }], { needy }, 'mouse')).not.toThrow();
    // 外側の部品が求める働きは、内側の部品が内側へ通した働きで足りる
    expect(() =>
      applyModifiers(
        baseWithExtra() as unknown as BehaviorWithExtras,
        [
          { id: 'a', params: {} },
          { id: 'needy', params: {} },
        ],
        { a: createProbe('a'), needy },
        'mouse',
      ),
    ).not.toThrow();
  });

  it('BR7.4: an unknown modifier makes a mistake with the kind and the modifier names', () => {
    expect(() => applyModifiers(mouseBehavior as BehaviorWithExtras, [{ id: 'nothing', params: {} }], {}, 'mouse')).toThrow(/mouse.*nothing/);
  });

  it('BR7.4: the modifier gets the params of the kind, and a kind with no modifier is not wrapped', () => {
    let got: Record<string, unknown> | null = null;
    const spy: MotionModifier = {
      id: 'spy',
      requires: [],
      wrap(inner, params) {
        got = params;
        return createProbe('spy').wrap(inner, params);
      },
    };
    applyModifiers(mouseBehavior as BehaviorWithExtras, [{ id: 'spy', params: { amount: 3 } }], { spy }, 'mouse');
    expect(got).toEqual({ amount: 3 });
    // かぶせなければ、同じ物
    expect(applyModifiers(mouseBehavior as BehaviorWithExtras, [], {}, 'mouse')).toBe(mouseBehavior);
    expect(isModifiedState(innermostState({ mouse: {}, lastStepCount: 0 }))).toBe(false);
  });

  it('BR7.5: a modifier does not touch the state inside except through the operations of the inside (own only)', () => {
    const wrapped = applyModifiers(mouseBehavior as BehaviorWithExtras, [{ id: 'probe', params: {} }], { probe }, 'mouse');
    const state = wrapped.create({ field: tablet, isTablet: true, scale: 2, now: 0, rand: half }) as ModifiedState;
    const innerBefore = JSON.stringify(state.inner);
    wrapped.isVisible(state);
    wrapped.touchArea(state);
    expect(JSON.stringify(state.inner)).toBe(innerBefore);
    expect(ownOf(state).calls).toBe(2);
  });
});

describe('V4-BR3.4: 去る動き（leave）は、追加の働きとして、かぶせた動きの内側へ通る', () => {
  /** leave の呼ばれ方を残す、ネズミの動き */
  function leavingBase() {
    const calls: unknown[][] = [];
    const base = {
      ...mouseBehavior,
      leave(...args: unknown[]) {
        'worklet';
        calls.push(args);
        return 'bye';
      },
    } as unknown as BehaviorWithExtras<MouseAgentState>;
    return { base, calls };
  }

  it('V4-BR3.4: a modifier that does not make its own leave passes it to the inside with the inside state, and returns what the inside returned', () => {
    const { base, calls } = leavingBase();
    const wrapped = applyModifiers(base as BehaviorWithExtras, [{ id: 'probe', params: {} }], { probe }, 'mouse');
    const state = wrapped.create({ field: tablet, isTablet: true, scale: 2, now: 0, rand: half }) as ModifiedState;
    const rand = () => 0.25;
    expect(wrapped.leave!(state, tablet, 700, rand, 1.5)).toBe('bye');
    expect(calls).toEqual([[state.inner, tablet, 700, rand, 1.5]]);
  });

  it('V4-BR3.4: it passes through two modifiers, one after the other, down to the innermost state', () => {
    const { base, calls } = leavingBase();
    const wrapped = applyModifiers(base as BehaviorWithExtras, [{ id: 'one', params: {} }, { id: 'two', params: {} }], { one: createProbe('one'), two: createProbe('two') }, 'mouse');
    const state = wrapped.create({ field: tablet, isTablet: true, scale: 2, now: 0, rand: half }) as ModifiedState;
    expect(wrapped.leave!(state, tablet, 5, half, 1)).toBe('bye');
    expect(calls).toHaveLength(1);
    expect(calls[0][0]).toBe(innermostState(state));
    expect(isModifiedState(calls[0][0])).toBe(false);
  });

  it('V4-BR3.4: leave is not one of the operations of the behavior (it is not counted by the probe), and a modifier that makes its own leave is not overwritten', () => {
    const { base, calls } = leavingBase();
    const own: MotionModifier = {
      id: 'own',
      requires: [],
      wrap(inner, params) {
        const wrapped = createProbe('own').wrap(inner, params);
        wrapped.leave = (_state: ModifiedState) => {
          'worklet';
          return 'mine';
        };
        return wrapped;
      },
    };
    const w = applyModifiers(base as BehaviorWithExtras, [{ id: 'own', params: {} }], { own }, 'mouse');
    const state = w.create({ field: tablet, isTablet: true, scale: 2, now: 0, rand: half }) as ModifiedState;
    expect(w.leave!(state, tablet, 5, half, 1)).toBe('mine');
    expect(calls).toHaveLength(0);
    expect(ownOf(state).calls).toBe(0);
    // 追加の働きを通したときも、試しの部品の呼び数には入らない
    const passed = applyModifiers(base as BehaviorWithExtras, [{ id: 'probe', params: {} }], { probe }, 'mouse');
    const s2 = passed.create({ field: tablet, isTablet: true, scale: 2, now: 0, rand: half }) as ModifiedState;
    passed.leave!(s2, tablet, 5, half, 1);
    expect(ownOf(s2).calls).toBe(0);
  });

  it('V4-BR3.4: an inside with no leave gives a wrapped behavior with no leave (the world skips it and does not fail)', () => {
    const { leave: _unused, ...bare } = mouseBehavior;
    const wrapped = applyModifiers(bare as unknown as BehaviorWithExtras, [{ id: 'probe', params: {} }], { probe }, 'mouse');
    expect('leave' in wrapped).toBe(false);
    // 持つ内側なら、持つ
    expect(typeof applyModifiers(mouseBehavior as BehaviorWithExtras, [{ id: 'probe', params: {} }], { probe }, 'mouse').leave).toBe('function');
  });
});
