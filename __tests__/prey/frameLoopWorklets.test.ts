/**
 * 毎フレームの処理（PlayField.tsx の useFrameCallback）とタッチの処理（scheduleOnUI）から
 * 呼ぶ関数は、すべて 'worklet' でなければならない。付け忘れると、Node の単体テストは通るのに、
 * 実機では UI スレッドで誤りになってアプリが落ちる（v0.2 build 4 で boredMultiplierOf が落ちた）。
 *
 * Jest でも worklets の Babel プラグインが動くので、'worklet' の付いた関数には __workletHash が付く。
 * それを見て、付け忘れを見つける。
 */
import { boredMultiplierOf } from '../../src/prey/boredom';
import { innermostState, isModifiedState } from '../../src/prey/behaviors/modifiers';
import { mouseStillPose } from '../../src/prey/behaviors/mouse';
import { noteOnce } from '../../src/prey/behaviors/notes';
import { teaserStillPose } from '../../src/prey/behaviors/strand';
import { appearMouse, appearToy, setToyBodySize } from '../../src/prey/behaviors/toyMotion';
import { colorOf, drawWorld, paintGroundAndClip } from '../../src/prey/engine/drawWorld';
import { drawStill } from '../../src/prey/engine/drawStill';
import { createNoteSlots, createWarned, finiteOr, isUsableSize, pickPalette, show, warnedOf, warnOnce } from '../../src/prey/engine/guards';
import { bindNotes, drainNotes } from '../../src/prey/engine/notes';
import {
  enterOperation,
  leaveOperation,
  pointWorld,
  setBoredMultiplier,
  setPreviewScales,
  stepWorld,
  toWorldPoint,
  touchWorld,
  visibleRectOf,
} from '../../src/prey/engine/world';
import { PREY_KINDS } from '../../src/prey/kinds';
import { ballBehavior, ballStillPose } from '../../src/prey/behaviors/ball';
import { dashModifier } from '../../src/prey/behaviors/dash';
import { kedamaBehavior, kedamaStillPose } from '../../src/prey/behaviors/kedama';
import * as peekGeometry from '../../src/prey/behaviors/peekGeometry';
import * as safe from '../../src/prey/behaviors/safe';
import { releaseTraveler } from '../../src/prey/behaviors/toyMotion';
import { previewKindLabel } from '../../src/prey/engine/world';
import { HAIR_COS, HAIR_SIN } from '../../src/prey/render/kedama';

type Fn = (...args: never[]) => unknown;

function isWorklet(fn: Fn): boolean {
  return typeof (fn as unknown as { __workletHash?: unknown }).__workletHash === 'number';
}

describe('毎フレーム・タッチの処理から呼ぶ関数は worklet', () => {
  const called: Record<string, Fn> = { boredMultiplierOf, stepWorld, drawWorld, touchWorld };

  it.each(Object.keys(called))('%s は worklet', (name) => {
    expect(isWorklet(called[name])).toBe(true);
  });

  it('worklet でない関数は、worklet ではないと見分けられる', () => {
    function plain() {
      return 1;
    }
    expect(isWorklet(plain)).toBe(false);
  });
});

// 新しい操作と、守り・警告の小道具・動きの受け口も、UI スレッドで呼ぶので worklet（付け忘れは、実機でだけ落ちる）
describe('N-h: T-S5: 新しい操作と守りの小道具は worklet', () => {
  const added: Record<string, Fn> = {
    // 世界の操作
    pointWorld,
    setBoredMultiplier,
    setPreviewScales,
    drawStill,
    visibleRectOf,
    toWorldPoint,
    enterOperation,
    leaveOperation,
    // 守りの小道具（SD2〜SD7）
    warnOnce,
    isUsableSize,
    finiteOr,
    pickPalette,
    show,
    createWarned,
    createNoteSlots,
    warnedOf,
    // 警告の受け渡し（N3・N4）
    noteOnce,
    drainNotes,
    bindNotes,
    // 動きの部品の受け口（BR7.5）
    innermostState,
    isModifiedState,
    // 動き・描き方の道具
    setToyBodySize,
    appearToy,
    appearMouse,
    colorOf,
    paintGroundAndClip,
    teaserStillPose,
    mouseStillPose,
  };

  it.each(Object.keys(added))('N-h: %s は worklet', (name) => {
    expect(isWorklet(added[name])).toBe(true);
  });

  it('N-h: 種類の動きと描き方の操作（appear・step・touchArea など）も worklet', () => {
    for (const kind of PREY_KINDS) {
      for (const name of ['create', 'appear', 'step', 'startle', 'isOnScreen', 'isVisible', 'touchArea', 'distanceTo', 'hitRadius'] as const) {
        expect(isWorklet(kind.motion[name] as unknown as Fn)).toBe(true);
      }
      expect(isWorklet(kind.render as unknown as Fn)).toBe(true);
      expect(isWorklet(kind.stillPose as unknown as Fn)).toBe(true);
    }
  });
});

// U2（T-N13・BR3.8・U2-SD10）：ボール・けだま・2 つの部品・守りの小道具・端の計算・元の動きに足した働きも、UI スレッドで毎コマ呼ぶので worklet
describe('T-N13: U2 の毎コマの関数は worklet（持ち物を数え上げて見張る）', () => {
  const fns = (mod: Record<string, unknown>): Record<string, Fn> =>
    Object.fromEntries(Object.entries(mod).filter(([, v]) => typeof v === 'function')) as Record<string, Fn>;

  it.each(Object.keys(fns(safe)))('T-N13: 守りの小道具 %s は worklet', (name) => {
    expect(isWorklet(fns(safe)[name])).toBe(true);
  });

  it.each(Object.keys(fns(peekGeometry)))('T-N13: 端の計算 %s は worklet', (name) => {
    expect(isWorklet(fns(peekGeometry)[name])).toBe(true);
  });

  it('T-N13: ボールとけだまの動きの操作・止まった形・部品の timeOffset・世界とトイの足しの関数は worklet', () => {
    const extra: Record<string, Fn> = {
      ballStillPose: ballStillPose as unknown as Fn,
      kedamaStillPose: kedamaStillPose as unknown as Fn,
      dashTimeOffset: dashModifier.timeOffset as unknown as Fn,
      releaseTraveler: releaseTraveler as unknown as Fn,
      previewKindLabel: previewKindLabel as unknown as Fn,
    };
    for (const [name, fn] of Object.entries(extra)) expect([name, isWorklet(fn)]).toEqual([name, true]);
    for (const behavior of [ballBehavior, kedamaBehavior] as unknown as Record<string, unknown>[]) {
      for (const [name, fn] of Object.entries(behavior)) {
        if (typeof fn === 'function') expect([name, isWorklet(fn as Fn)]).toEqual([name, true]);
      }
    }
  });

  it('T-N13: 元の動きに足した働き（roaming・stopPoint・bodyAnchor・peekDepth・placePeek・release）も worklet', () => {
    const extras = ['roaming', 'stopPoint', 'bodyAnchor', 'peekDepth', 'placePeek', 'release'];
    let seen = 0;
    for (const kind of PREY_KINDS) {
      const base = kind.baseMotion as unknown as Record<string, unknown>;
      for (const name of extras) {
        if (typeof base[name] !== 'function') continue;
        seen += 1;
        expect([kind.id, name, isWorklet(base[name] as Fn)]).toEqual([kind.id, name, true]);
      }
    }
    expect(seen).toBe(2 + 4 + 6 + 2 + 6); // 紐 2・しっぽ 4・ネズミ 6・ボール 2・けだま 6
  });

  it('T-N13: かぶせた動きの各操作（部品の中身）も worklet。部品をかぶせた種類すべてで見る', () => {
    for (const kind of PREY_KINDS) {
      if (kind.modifiers.length === 0) continue;
      for (const name of ['create', 'appear', 'step', 'startle', 'isOnScreen', 'isVisible', 'touchArea', 'distanceTo', 'hitRadius']) {
        expect([kind.id, name, isWorklet((kind.motion as unknown as Record<string, Fn>)[name])]).toEqual([kind.id, name, true]);
      }
    }
  });

  it('T-N13: けだまの毛の向きの表は、読み込んだときに 1 回だけ作った 12 組の数', () => {
    expect(HAIR_COS).toHaveLength(12);
    expect(HAIR_SIN).toHaveLength(12);
    for (let i = 0; i < 12; i += 1) expect(Math.hypot(HAIR_COS[i], HAIR_SIN[i])).toBeCloseTo(1, 9);
  });

  it('T-N13: 印のない関数を 1 つ入れると、見張りが見つける（偽の持ち物）', () => {
    const fake: Record<string, Fn> = { ...fns(safe), plain: (() => 1) as unknown as Fn };
    const missing = Object.entries(fake)
      .filter(([, fn]) => !isWorklet(fn))
      .map(([name]) => name);
    expect(missing).toEqual(['plain']);
  });
});
