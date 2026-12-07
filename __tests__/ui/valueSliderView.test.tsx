/**
 * ValueSlider の部品（PanResponder の受け口・見た目・読み上げ）。流れそのもの（PT-07・PT-13 など）は `valueSlider.test.tsx`。
 * 指の動きは、PanResponder が付ける受け口（onResponderGrant など）を、本物の形の入力（touchHistory つき）で直接呼んで送る。
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { AppState } from 'react-native';

import { ValueSlider, type ValueSliderProps } from '../../src/ui/ValueSlider';
import { MIN_TOUCH } from '../../src/ui/theme';
import { createFakeAppState, createRecordingLogSink } from '../helpers/u7/fakePorts';

/** PanResponder が読む形の入力（1 本の指。locationX はトラックの左端から） */
function touch(x: number, t = 1) {
  return {
    nativeEvent: { locationX: x, locationY: 5, pageX: x, pageY: 5, identifier: 1, touches: [], changedTouches: [], timestamp: t },
    touchHistory: {
      indexOfSingleActiveTouch: 0,
      mostRecentTimeStamp: t,
      numberActiveTouches: 1,
      touchBank: [
        {
          touchActive: true,
          startPageX: x,
          startPageY: 5,
          startTimeStamp: t,
          currentPageX: x,
          currentPageY: 5,
          currentTimeStamp: t,
          previousPageX: x,
          previousPageY: 5,
          previousTimeStamp: t,
        },
      ],
    },
  };
}

const X = (index: number) => index * 10; // 幅 150 pt・0.5〜2 を 0.1 刻み（index 0〜15）

type Harness = { sliding: number[]; change: number[]; renders: { count: number } };

function setup(props: Partial<ValueSliderProps> = {}) {
  const h: Harness = { sliding: [], change: [], renders: { count: 0 } };
  function Parent({ value, disabled }: { value: number; disabled?: boolean }) {
    h.renders.count += 1;
    return (
      <ValueSlider
        min={0.5}
        max={2}
        step={0.1}
        value={value}
        disabled={disabled}
        accessibilityLabel="ねずみの大きさ"
        valueText={(v) => `${v} 倍`}
        onSliding={(v) => void h.sliding.push(v)}
        onChange={(v) => void h.change.push(v)}
        testID="slider"
        {...props}
      />
    );
  }
  return { h, Parent };
}

async function mount(value = 1, disabledProp = false, props: Partial<ValueSliderProps> = {}) {
  const { h, Parent } = setup(props);
  const view = await render(<Parent value={value} disabled={disabledProp} />);
  const slider = () => screen.getByTestId('slider');
  await fireEvent(slider(), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 150, height: 44 } } });
  return { h, view, Parent, slider };
}

describe('ValueSlider：読み上げと見た目', () => {
  it('役割は adjustable。今の値の文・min・max・increment と decrement の操作を持つ。押せる範囲は 44 pt 以上', async () => {
    const { slider } = await mount(1.5);
    const s = slider();
    expect(s.props.accessibilityRole).toBe('adjustable');
    expect(s.props.accessibilityLabel).toBe('ねずみの大きさ');
    expect(s.props.accessibilityValue).toEqual({ min: 0.5, max: 2, now: 1.5, text: '1.5 倍' });
    expect(s.props.accessibilityActions).toEqual([{ name: 'increment' }, { name: 'decrement' }]);
    expect(s).toHaveStyle({ minHeight: MIN_TOUCH });
  });

  it('範囲の外・刻みに合わない・数でない value は、見た目と読み上げを収めた値にし、onChange・onSliding は呼ばない（NFR5.7）', async () => {
    for (const [given, shown] of [
      [9, 2],
      [-3, 0.5],
      [0.74, 0.7],
      [NaN, 0.5],
    ] as const) {
      const { h, slider, view } = await mount(given);
      expect(slider().props.accessibilityValue.now).toBe(shown);
      expect(h.change).toEqual([]);
      expect(h.sliding).toEqual([]);
      await view.unmount();
    }
  });

  it('つまみは、index が変わったときだけ動く。同じ index の中の動きでは、動かない', async () => {
    const { slider } = await mount(1);
    const thumbLeft = () => screen.getByTestId('slider-thumb').props.style.flat().find((s: { left?: number }) => s?.left !== undefined).left;
    const before = thumbLeft();
    await act(async () => {
      slider().props.onResponderGrant(touch(X(5)));
      slider().props.onResponderMove(touch(X(5) + 2, 2));
    });
    expect(thumbLeft()).toBe(before);
    await act(async () => slider().props.onResponderMove(touch(X(9), 3)));
    expect(thumbLeft()).toBe((9 / 15) * 150 - 14);
    await act(async () => slider().props.onResponderRelease(touch(X(9), 4)));
  });
});

describe('ValueSlider：指の動き', () => {
  it('動かして離す：onSliding は刻みごと、離すと onChange が 1 回で、最後の onSliding と同じ値', async () => {
    const { h, slider } = await mount(1);
    await act(async () => {
      slider().props.onResponderGrant(touch(X(5)));
      for (const i of [6, 7, 8, 9]) slider().props.onResponderMove(touch(X(i), i));
    });
    expect(h.sliding).toEqual([1.1, 1.2, 1.3, 1.4]);
    expect(h.change).toEqual([]);
    await act(async () => slider().props.onResponderRelease(touch(X(9), 20)));
    expect(h.change).toEqual([1.4]);
  });

  it('PT-08: 同じ index の中の動きを 20 回送っても、onSliding・onChange 0 回・使う画面の描き直し 0 回', async () => {
    const { h, slider } = await mount(1);
    const rendersBefore = h.renders.count;
    await act(async () => {
      slider().props.onResponderGrant(touch(X(5)));
      for (let i = 0; i < 20; i += 1) slider().props.onResponderMove(touch(X(5) + (i % 4), i + 1));
      slider().props.onResponderRelease(touch(X(5), 30));
    });
    expect(h.sliding).toEqual([]);
    expect(h.change).toEqual([]);
    expect(h.renders.count).toBe(rendersBefore);
  });

  it('動かしている間、使う画面は描き直されない（描き直しは onChange のあと）。取り消し（terminate）でも onChange が 1 回', async () => {
    const { h, slider } = await mount(1);
    const rendersBefore = h.renders.count;
    await act(async () => {
      slider().props.onResponderGrant(touch(X(5)));
      slider().props.onResponderMove(touch(X(10), 2));
      slider().props.onResponderMove(touch(X(12), 3));
    });
    expect(h.renders.count).toBe(rendersBefore);
    await act(async () => slider().props.onResponderTerminate(touch(X(12), 4)));
    expect(h.change).toEqual([1.7]);
    await act(async () => slider().props.onResponderRelease(touch(X(12), 5))); // 取り消しのあとの離しは、何もしない
    expect(h.change).toEqual([1.7]);
  });

  it('動かしている間は、応答者を取られない（取り合い）。動かしていないときは取られてよい', async () => {
    const { slider } = await mount(1);
    expect(slider().props.onResponderTerminationRequest()).toBe(true);
    await act(async () => slider().props.onResponderGrant(touch(X(5))));
    expect(slider().props.onResponderTerminationRequest()).toBe(false);
    await act(async () => slider().props.onResponderRelease(touch(X(5), 2)));
    expect(slider().props.onResponderTerminationRequest()).toBe(true);
  });

  it('縦の動きが大きいとき、縦のスクロールより先に応答者にならない（横の動きが縦より大きいときだけ）', async () => {
    const { slider } = await mount(1);
    const capture = slider().props.onMoveShouldSetResponderCapture;
    // 新しく触れるたびに、縦か横かの決めを消す（0.3.1：最初の区間で 1 回だけ決める。触れ方は `touches` が 1 本のとき）
    const startAgain = () => slider().props.onStartShouldSetResponderCapture({ ...touch(X(5), 0), nativeEvent: { ...touch(X(5), 0).nativeEvent, touches: [{}] } });
    // PanResponder は touchHistory から dx・dy を出す。横だけ動いた入力と、縦だけ動いた入力で見る
    startAgain();
    const horizontal = touch(X(5), 1);
    const m = horizontal.touchHistory.touchBank[0];
    m.currentPageX = m.startPageX + 30;
    expect(capture(horizontal)).toBe(true);
    startAgain();
    const vertical = touch(X(5), 2);
    const v = vertical.touchHistory.touchBank[0];
    v.currentPageY = v.startPageY + 30;
    expect(capture(vertical)).toBe(false);
  });

  it('AppState の聞き耳は、動かしている間だけ 1 つ。動かしていないとき 0 個。background で終わる', async () => {
    const fake = createFakeAppState();
    const spy = jest.spyOn(AppState, 'addEventListener').mockImplementation(fake.addEventListener as never);
    try {
      const { h, slider } = await mount(1);
      expect(fake.listenerCount()).toBe(0);
      await act(async () => {
        slider().props.onResponderGrant(touch(X(5)));
        slider().props.onResponderMove(touch(X(8), 2));
      });
      expect(fake.listenerCount()).toBe(1);
      await act(async () => fake.emit('background'));
      expect(h.change).toEqual([1.3]);
      expect(fake.listenerCount()).toBe(0);
      await act(async () => {
        slider().props.onResponderMove(touch(X(12), 3));
        slider().props.onResponderRelease(touch(X(12), 4));
      });
      expect(h.sliding).toEqual([1.3]); // background のあとの move は混ざらない
      expect(h.change).toEqual([1.3]);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('ValueSlider：押せない・消える', () => {
  it('disabled：状態は disabled。指を受けない（応答者にならない）。つまみ・埋めは押せない色', async () => {
    const { h, slider } = await mount(1, true);
    expect(slider().props.accessibilityState).toMatchObject({ disabled: true });
    // 0.3.1：触れただけ・動いたあとの「取る」受け口は、押せるときも付けない（縦のスクロールを邪魔しない）。取るのは、横と決まったときの先取りだけで、disabled では取らない
    expect(slider().props.onStartShouldSetResponder).toBeUndefined();
    expect(slider().props.onMoveShouldSetResponder).toBeUndefined();
    const sideways = touch(X(5), 1);
    sideways.touchHistory.touchBank[0].currentPageX += 30;
    expect(slider().props.onMoveShouldSetResponderCapture(sideways)).toBe(false);
    await act(async () => {
      slider().props.onResponderGrant(touch(X(5)));
      slider().props.onResponderMove(touch(X(9), 2));
      slider().props.onResponderRelease(touch(X(9), 3));
    });
    // grant しない（disabled）ので、何も呼ばれない
    expect(h.sliding).toEqual([]);
    expect(h.change).toEqual([]);
  });

  it('PT-13j: 動かしている途中に disabled にすると、onChange が 1 回（変わっていれば）。そのあとの move は捨てる', async () => {
    const { h, view, Parent, slider } = await mount(1);
    await act(async () => {
      slider().props.onResponderGrant(touch(X(5)));
      slider().props.onResponderMove(touch(X(8), 2));
    });
    await view.rerender(<Parent value={1} disabled />);
    expect(h.change).toEqual([1.3]);
    await act(async () => {
      slider().props.onResponderMove(touch(X(13), 3));
      slider().props.onResponderRelease(touch(X(13), 4));
    });
    expect(h.sliding).toEqual([1.3]); // disabled にしたあとの move（1.8）が混ざらない
    expect(h.change).toEqual([1.3]);
  });

  it('動かしている途中に部品が消えると、onChange が 1 回', async () => {
    const { h, view, slider } = await mount(1);
    await act(async () => {
      slider().props.onResponderGrant(touch(X(5)));
      slider().props.onResponderMove(touch(X(2), 2));
    });
    await view.unmount();
    expect(h.change).toEqual([0.7]);
  });
});

describe('PT-15: ・PT-14: ValueSlider：読み上げの 1 段と、コールバックが投げるとき', () => {
  it('increment・decrement の操作：onChange が 1 回ずつ、onSliding は 0 回。max・min では変わらない。矢印キーも同じ', async () => {
    const { h, view, Parent, slider } = await mount(1);
    await fireEvent(slider(), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    await fireEvent(slider(), 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    expect(h.change).toEqual([1.1, 0.9]);
    expect(h.sliding).toEqual([]);
    await act(async () => slider().props.onKeyDown({ nativeEvent: { key: 'ArrowRight' } }));
    await act(async () => slider().props.onKeyDown({ nativeEvent: { key: 'ArrowDown' } }));
    expect(h.change).toEqual([1.1, 0.9, 1.1, 0.9]);
    await view.rerender(<Parent value={2} />);
    await fireEvent(slider(), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    expect(h.change).toHaveLength(4);
  });

  it('押せないときは、操作も矢印キーも何もしない', async () => {
    const { h, slider } = await mount(1, true);
    await fireEvent(slider(), 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    await act(async () => slider().props.onKeyDown({ nativeEvent: { key: 'ArrowRight' } }));
    expect(h.change).toEqual([]);
  });

  it('onSliding が投げても、動きは続き、onChange が 1 回呼ばれる。出し口に slider_callback_threw が kind つきで出る', async () => {
    const log = createRecordingLogSink();
    const changes: number[] = [];
    const { slider } = await mount(1, false, {
      log,
      onSliding: () => {
        throw new Error('sliding down');
      },
      onChange: (v) => void changes.push(v),
    });
    await act(async () => {
      slider().props.onResponderGrant(touch(X(5)));
      slider().props.onResponderMove(touch(X(8), 2));
      slider().props.onResponderMove(touch(X(10), 3));
      slider().props.onResponderRelease(touch(X(10), 4));
    });
    expect(changes).toEqual([1.5]);
    expect(log.reports.map((r) => [r.event, r.fields])).toEqual([
      ['slider_callback_threw', { kind: 'onSliding' }],
      ['slider_callback_threw', { kind: 'onSliding' }],
    ]);
  });

  it('onSliding を渡さなくても動く', async () => {
    const changes: number[] = [];
    const { slider } = await mount(1, false, { onSliding: undefined, onChange: (v) => void changes.push(v) });
    await act(async () => {
      slider().props.onResponderGrant(touch(X(5)));
      slider().props.onResponderMove(touch(X(8), 2));
      slider().props.onResponderRelease(touch(X(8), 3));
    });
    expect(changes).toEqual([1.3]);
  });
});
