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
