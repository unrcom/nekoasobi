/**
 * 毎フレームの処理（PlayField.tsx の useFrameCallback）とタッチの処理（scheduleOnUI）から
 * 呼ぶ関数は、すべて 'worklet' でなければならない。付け忘れると、Node の単体テストは通るのに、
 * 実機では UI スレッドで誤りになってアプリが落ちる（v0.2 build 4 で boredMultiplierOf が落ちた）。
 *
 * Jest でも worklets の Babel プラグインが動くので、'worklet' の付いた関数には __workletHash が付く。
 * それを見て、付け忘れを見つける。
 */
import { boredMultiplierOf } from '../../src/prey/boredom';
import { drawWorld } from '../../src/prey/engine/drawWorld';
import { stepWorld, touchWorld } from '../../src/prey/engine/world';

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
