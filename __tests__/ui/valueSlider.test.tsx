/**
 * ValueSlider（PD3。PT-07・PT-08・PT-13a〜k・PT-14・PT-15）。
 * 1 回の動かし方の流れ（`sliderDrag.ts`）を、React に依存せずに確かめる。ValueSlider の部品（PanResponder の受け口）は、下の別の describe。
 * 0.5〜2 を 0.1 刻みにすると、index は 0〜15 の 16 通り。幅 150 pt なら、index 1 つぶんが 10 pt。
 */
import { createFakeAppState } from '../helpers/u7/fakePorts';
import { createSliderDrag, type SliderDrag } from '../../src/ui/sliderDrag';
import { decimalsOf, fitSlider, indexFromX, stepCount, valueAt } from '../../src/ui/sliderMath';

const SPEC = { min: 0.5, max: 2, step: 0.1 };
const X = (index: number) => index * 10; // 幅 150 pt

function rig(options: { value?: number; onSliding?: (v: number) => void; onChange?: (v: number) => void; onThrow?: (k: string) => void } = {}) {
  const app = createFakeAppState();
  const log = { sliding: [] as number[], change: [] as number[], shown: [] as (number | undefined)[], thrown: [] as string[] };
  const state = { value: options.value ?? 0.5 };
  const drag: SliderDrag = createSliderDrag(() => ({
    spec: SPEC,
    getValue: () => state.value,
    getWidth: () => 150,
    onSliding: (v) => {
      log.sliding.push(v);
      options.onSliding?.(v);
    },
    onChange: (v) => {
      log.change.push(v);
      state.value = v; // 使う画面が、onChange の値を設定の値にする
      options.onChange?.(v);
    },
    show: (i) => void log.shown.push(i),
    onThrow: (k) => {
      log.thrown.push(k);
      options.onThrow?.(k);
    },
    subscribeAppState: (l) => app.addEventListener('change', l as never).remove,
  }));
  return { drag, app, log, state };
}

describe('sliderMath：数の決まり', () => {
  it('index の数と値：0.5〜2 を 0.1 刻みは 16 通り。値は刻みの桁に丸める（0.30000000000000004 が出ない）', () => {
    expect(stepCount(SPEC)).toBe(15);
    expect(valueAt(0, SPEC)).toBe(0.5);
    expect(valueAt(15, SPEC)).toBe(2);
    expect(valueAt(3, { min: 0, max: 1, step: 0.1 })).toBe(0.3);
    expect(decimalsOf(0.1)).toBe(1);
    expect(decimalsOf(0.25)).toBe(2);
    expect(decimalsOf(1)).toBe(0);
    expect(decimalsOf(1e-7)).toBe(7);
  });
  it('fitSlider：範囲の外・刻みに合わない・数でない値を、収めて刻みに合わせる。数でないときは min', () => {
    expect(fitSlider(9, SPEC)).toEqual({ index: 15, value: 2 });
    expect(fitSlider(-3, SPEC)).toEqual({ index: 0, value: 0.5 });
    expect(fitSlider(0.74, SPEC)).toEqual({ index: 2, value: 0.7 });
    for (const bad of [NaN, '1', null, undefined, Infinity]) expect(fitSlider(bad, SPEC)).toEqual({ index: 0, value: 0.5 });
  });
  it('使えない範囲・刻み（0・負・min が max より大きい・数でない）でも投げない。動かさない', () => {
    for (const spec of [
      { min: 0, max: 1, step: 0 },
      { min: 0, max: 1, step: -1 },
      { min: 2, max: 1, step: 0.1 },
      { min: NaN, max: 1, step: 0.1 },
    ]) {
      expect(stepCount(spec)).toBe(0);
      expect(indexFromX(50, 100, spec)).toBeNull();
      expect(() => fitSlider(0.5, spec)).not.toThrow();
    }
  });
  it('indexFromX：端は 0 と最後。幅が 0・数でない位置は null', () => {
    expect(indexFromX(-20, 150, SPEC)).toBe(0);
    expect(indexFromX(9999, 150, SPEC)).toBe(15);
    expect(indexFromX(75, 150, SPEC)).toBe(8);
    expect(indexFromX(10, 0, SPEC)).toBeNull();
    expect(indexFromX('10', 150, SPEC)).toBeNull();
    expect(indexFromX(NaN, 150, SPEC)).toBeNull();
  });
});

describe('PT-07: ・PT-08: onSliding は刻みが変わったときだけ', () => {
  it('PT-07: 端から端まで指の動きを 100 回送ると、onSliding は 15 回（0.6 から 2.0 まで 1 つずつ）。onChange は 0 回。離すと 1 回で、値は 2', () => {
    const { drag, log } = rig();
    drag.grant(X(0));
    for (let i = 1; i <= 100; i += 1) drag.move((i / 100) * 150);
    expect(log.sliding).toEqual([0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2]);
    expect(log.change).toEqual([]);
    drag.finish('release');
    expect(log.change).toEqual([2]);
  });

  it('PT-08: 同じ index のままの動きを 20 回送ると、onSliding 0 回・onChange 0 回・表示の変更 0 回', () => {
    const { drag, log } = rig({ value: 1 });
    drag.grant(X(5));
    for (let i = 0; i < 20; i += 1) drag.move(X(5) + (i % 3)); // 同じ index（5）の中
    expect(log.sliding).toEqual([]);
    expect(log.shown).toEqual([]);
    drag.finish('release');
    expect(log.change).toEqual([]);
  });
});

describe('PT-13: 終わり方（a〜k）。変わったドラッグは、どれも onChange が 1 回で、値は最後の onSliding の値と同じ', () => {
  const lastSliding = (log: { sliding: number[] }) => log.sliding[log.sliding.length - 1];

  it('PT-13a: 離す', () => {
    const { drag, log } = rig();
    drag.grant(X(0));
    drag.move(X(4));
    drag.finish('release');
    expect(log.change).toEqual([0.9]);
    expect(log.change[0]).toBe(lastSliding(log));
  });

  it('PT-13b: 取り消し（terminate）だけ', () => {
    const { drag, log } = rig();
    drag.grant(X(0));
    drag.move(X(7));
    drag.finish('terminate');
    expect(log.change).toEqual([1.2]);
    expect(log.change[0]).toBe(lastSliding(log));
  });

  it('PT-13c: 取り消しのあとに離す。2 つ目は何もしない', () => {
    const { drag, log } = rig();
    drag.grant(X(0));
    drag.move(X(7));
    drag.finish('terminate');
    drag.finish('release');
    expect(log.change).toEqual([1.2]);
  });

  it('PT-13d: 離したあとに取り消し。2 つ目は何もしない', () => {
    const { drag, log } = rig();
    drag.grant(X(0));
    drag.move(X(7));
    drag.finish('release');
    drag.finish('terminate');
    expect(log.change).toEqual([1.2]);
  });

  it('PT-13e: 動かしている間に AppState が background', () => {
    const { drag, app, log } = rig();
    drag.grant(X(0));
    drag.move(X(6));
    expect(drag.listening()).toBe(true);
    app.emit('background');
    expect(log.change).toEqual([1.1]);
    expect(log.change[0]).toBe(lastSliding(log));
    expect(drag.listening()).toBe(false);
  });

  it('PT-13f: 背景のあとに取り消し。2 つ目は何もしない', () => {
    const { drag, app, log } = rig();
    drag.grant(X(0));
    drag.move(X(6));
    app.emit('background');
    drag.finish('terminate');
    expect(log.change).toEqual([1.1]);
  });

  it('PT-13g: 動かしている間に unmount', () => {
    const { drag, log } = rig();
    drag.grant(X(0));
    drag.move(X(3));
    drag.finish('unmount');
    expect(log.change).toEqual([0.8]);
    expect(drag.listening()).toBe(false);
  });

  it('PT-13h: 動かして元の値に戻す → onChange は 0 回。最後の onSliding が startValue を渡している（見本・画面・保存が同じ値）', () => {
    const { drag, log } = rig({ value: 1 });
    drag.grant(X(5));
    drag.move(X(9));
    drag.move(X(5));
    drag.finish('release');
    expect(log.change).toEqual([]);
    expect(lastSliding(log)).toBe(1);
  });

  it('PT-13i: 触っただけ → onChange 0 回・onSliding 0 回', () => {
    const { drag, log } = rig({ value: 1 });
    drag.grant(X(5));
    drag.finish('release');
    expect(log.change).toEqual([]);
    expect(log.sliding).toEqual([]);
  });

  it('PT-13: 次のドラッグは、前の終わり方によらず、また動く（active が戻る）。聞き耳は、動かしていないとき 0 個', () => {
    for (const how of ['release', 'terminate', 'unmount', 'app'] as const) {
      const { drag, app, log } = rig();
      expect(app.listenerCount()).toBe(0);
      drag.grant(X(0));
      drag.move(X(2));
      expect(app.listenerCount()).toBe(1);
      if (how === 'app') app.emit('inactive');
      else drag.finish(how);
      expect(app.listenerCount()).toBe(0);
      drag.grant(X(2));
      drag.move(X(8));
      drag.finish('release');
      expect(log.change).toEqual([0.7, 1.3]);
    }
  });

  it('PT-13j: 動かしている途中に disabled にして、そのあと move と離す → それ以上 onSliding が来ない。onChange は 1 回で、値は finish のときの値', () => {
    const { drag, log } = rig();
    drag.grant(X(0));
    drag.move(X(4)); // 0.9
    drag.setDisabled(true); // finish を呼ぶ → onChange(0.9)
    expect(log.change).toEqual([0.9]);
    drag.move(X(9)); // finish のあとに来た move は捨てる
    drag.move(X(12));
    drag.finish('release'); // 離しても、2 つ目の onChange は来ない
    expect(log.sliding).toEqual([0.9]); // disabled にしたあとの move（1.4・1.7）が混ざらない
    expect(log.change).toEqual([0.9]);
    expect(log.change[0]).toBe(0.9);
  });

  it('PT-13k: AppState が background になったあとに、move と離す → それ以上 onSliding が来ない。onChange は 1 回で、値は finish のときの値', () => {
    const { drag, app, log } = rig();
    drag.grant(X(0));
    drag.move(X(4)); // 0.9
    app.emit('background'); // finish → onChange(0.9)
    expect(log.change).toEqual([0.9]);
    drag.move(X(9));
    drag.move(X(13));
    drag.finish('release');
    expect(log.sliding).toEqual([0.9]); // background のあとの move（1.4・1.8）が混ざらない
    expect(log.change).toEqual([0.9]);
  });
});

describe('PT-14: コールバックが投げても、動きは止めない', () => {
  it('onSliding が投げても、次の動きと finish が続き、onChange が 1 回呼ばれる。警告の印は種類ごと', () => {
    const { drag, log } = rig({
      onSliding: () => {
        throw new Error('sliding down');
      },
    });
    drag.grant(X(0));
    expect(() => {
      drag.move(X(3));
      drag.move(X(6));
    }).not.toThrow();
    drag.finish('release');
    expect(log.change).toEqual([1.1]);
    // 投げるたびに印が来る（同じ種類を 1 回にするのは、出し口 `LogSink` の「1 回だけ」）
    expect(log.thrown).toEqual(['onSliding', 'onSliding']);
  });

  it('onChange が投げても、finish は何も投げず、次のドラッグがまた動く', () => {
    let first = true;
    const { drag, log } = rig({
      onChange: () => {
        if (first) {
          first = false;
          throw new Error('change down');
        }
      },
    });
    drag.grant(X(0));
    drag.move(X(3));
    expect(() => drag.finish('release')).not.toThrow();
    expect(log.thrown).toEqual(['onChange']);
    drag.grant(X(3));
    drag.move(X(6));
    drag.finish('release');
    expect(log.change).toHaveLength(2);
  });

  it('ログの出し口（onThrow）が投げても、結果は変わらない', () => {
    const { drag, log } = rig({
      onSliding: () => {
        throw new Error('sliding down');
      },
      onThrow: () => {
        throw new Error('log down');
      },
    });
    drag.grant(X(0));
    expect(() => drag.move(X(4))).not.toThrow();
    drag.finish('release');
    expect(log.change).toEqual([0.9]);
  });
});

describe('PT-15: 読み上げの 1 段（increment・decrement・矢印キー）', () => {
  it('onChange が 1 回、onSliding は 0 回。max で increment しても、min で decrement しても変わらない', () => {
    const { drag, log } = rig({ value: 1 });
    drag.stepBy(1);
    expect(log.change).toEqual([1.1]);
    expect(log.sliding).toEqual([]);
    drag.stepBy(-1);
    drag.stepBy(-1);
    expect(log.change).toEqual([1.1, 1, 0.9]);
    const atMax = rig({ value: 2 });
    atMax.drag.stepBy(1);
    expect(atMax.log.change).toEqual([]);
    const atMin = rig({ value: 0.5 });
    atMin.drag.stepBy(-1);
    expect(atMin.log.change).toEqual([]);
  });

  it('押せないときは両方 0 回。動かしている途中に来たときも何もしない', () => {
    const { drag, log } = rig({ value: 1 });
    drag.setDisabled(true);
    drag.stepBy(1);
    expect(log.change).toEqual([]);
    expect(log.sliding).toEqual([]);
    drag.setDisabled(false);
    drag.grant(X(5));
    drag.stepBy(1);
    expect(log.change).toEqual([]);
  });

  it('onSliding を渡さなくても動く', () => {
    const changes: number[] = [];
    const app = createFakeAppState();
    const drag = createSliderDrag(() => ({
      spec: SPEC,
      getValue: () => 1,
      getWidth: () => 150,
      onChange: (v) => void changes.push(v),
      show: () => undefined,
      subscribeAppState: (l) => app.addEventListener('change', l as never).remove,
    }));
    drag.grant(X(5));
    drag.move(X(9));
    drag.finish('release');
    drag.stepBy(1);
    expect(changes).toEqual([1.4, 1.1]);
  });
});

describe('押せない：disabled のとき、grant しない', () => {
  it('disabled のあいだの grant と move は、何も起こさない（聞き耳も持たない）', () => {
    const { drag, app, log } = rig();
    drag.setDisabled(true);
    drag.grant(X(0));
    drag.move(X(5));
    drag.finish('release');
    expect(log.sliding).toEqual([]);
    expect(log.change).toEqual([]);
    expect(app.listenerCount()).toBe(0);
  });
});
