/**
 * ValueSlider の指の位置の出し方（`src/ui/sliderTouch.ts`。0.4.0。REDMI の実機：指が左端を通り過ぎると元の位置に戻った）。
 * Android の `locationX` は、動くたびに、指の下の部品の左端からの位置になる（つまみの外へ出ると、つまみの左端からの位置ではなくなる）。
 * 偽の入力で、「locationX が狂っても、pageX の動きで正しい位置が出る」ことと、iOS は今のまま locationX を読むことを見る。
 * 本物の Android の動きは、自動テストでは見えない（実機の C21）。
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import { ValueSlider } from '../../src/ui/ValueSlider';
import { createTouchX } from '../../src/ui/sliderTouch';

describe('createTouchX：指の位置', () => {
  it('Android：触れ始めの locationX ＋ pageX の動き。途中の locationX が狂っても、読まない', () => {
    const t = createTouchX(true);
    t.start({ locationX: 60, pageX: 100 });
    expect(t.at({ locationX: 60, pageX: 100 })).toBe(60);
    expect(t.at({ locationX: 7, pageX: 40 })).toBe(0); // locationX は 7（狂った値）。pageX の動き −60 で、60 − 60 ＝ 0
    expect(t.at({ locationX: 999, pageX: 10 })).toBe(-30); // 左の外は、負の数のまま（`indexFromX` が 0 に丸める）
    expect(t.at({ locationX: -5, pageX: 400 })).toBe(360);
  });

  it('iOS ほか：いつも locationX（今のまま）', () => {
    const t = createTouchX(false);
    t.start({ locationX: 60, pageX: 100 });
    expect(t.at({ locationX: 7, pageX: 40 })).toBe(7);
  });

  it('Android：覚えるのは最初の 1 回だけ（reset まで）。reset のあとは、次の触れ始めを覚える', () => {
    const t = createTouchX(true);
    t.start({ locationX: 10, pageX: 50 });
    t.start({ locationX: 90, pageX: 500 }); // 2 回目は、無視する
    expect(t.at({ locationX: 0, pageX: 70 })).toBe(30);
    t.reset();
    t.start({ locationX: 90, pageX: 500 });
    expect(t.at({ locationX: 0, pageX: 510 })).toBe(100);
  });

  it('Android：覚える前・pageX が数でないときは、locationX。数でないものは、そのまま返す（動かさない）', () => {
    const t = createTouchX(true);
    expect(t.at({ locationX: 33, pageX: 5 })).toBe(33); // まだ覚えていない
    t.start({ locationX: undefined, pageX: 100 }); // 数でない locationX は覚えない
    expect(t.at({ locationX: 33, pageX: 105 })).toBe(33);
    t.start({ locationX: 20, pageX: 100 });
    expect(t.at({ locationX: 33, pageX: NaN })).toBe(33);
    expect(t.at({ locationX: 'x', pageX: undefined })).toBe('x');
    expect(t.at(undefined)).toBeUndefined();
    expect(() => t.start(undefined)).not.toThrow();
  });
});

describe('ValueSlider：指が左の外へ出たとき（C21）', () => {
  const RN = jest.requireActual('react-native') as { Platform: { OS: string } };
  const saved = RN.Platform.OS;
  afterEach(() => {
    RN.Platform.OS = saved;
  });

  /** 幅 150 pt・0.5〜2 を 0.1 刻み（index 0〜15。1 つが 10 pt）。つまみの左端は、画面の左から 50 pt */
  const TRACK_LEFT = 50;
  const event = (pageX: number, locationX: number, t = 1, touches: unknown[] = [{}]) => ({
    nativeEvent: { locationX, locationY: 5, pageX, pageY: 5, identifier: 1, touches, changedTouches: [], timestamp: t },
    touchHistory: {
      indexOfSingleActiveTouch: 0,
      mostRecentTimeStamp: t,
      numberActiveTouches: 1,
      touchBank: [
        { touchActive: true, startPageX: pageX, startPageY: 5, startTimeStamp: t, currentPageX: pageX, currentPageY: 5, currentTimeStamp: t, previousPageX: pageX, previousPageY: 5, previousTimeStamp: t },
      ],
    },
  });

  async function drag(os: 'android' | 'ios') {
    RN.Platform.OS = os;
    const sliding: number[] = [];
    const change: number[] = [];
    await render(
      <ValueSlider min={0.5} max={2} step={0.1} value={1} accessibilityLabel="大きさ" onSliding={(v) => void sliding.push(v)} onChange={(v) => void change.push(v)} testID="slider" />,
    );
    const slider = () => screen.getByTestId('slider');
    await fireEvent(slider(), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 150, height: 44 } } });
    // 触れ始め：index 5（x ＝ 50 pt）。画面の左から 100 pt
    const down = event(TRACK_LEFT + 50, 50);
    await act(async () => {
      slider().props.onStartShouldSetResponderCapture(down);
      slider().props.onResponderGrant(event(TRACK_LEFT + 50, 50, 2));
    });
    // 左へ動かして、つまみの左端の外（画面の左から 20 pt ＝ 左端より 30 pt 外）へ出る。そこでは、locationX が狂って、別の部品からの位置（20 pt）になる
    await act(async () => {
      slider().props.onResponderMove(event(TRACK_LEFT + 20, 20, 3)); // 範囲の中：正しい
      slider().props.onResponderMove(event(TRACK_LEFT - 30, 20, 4)); // 外：locationX は 20（狂い）。正しくは −30
    });
    const last = sliding[sliding.length - 1];
    await act(async () => slider().props.onResponderRelease(event(TRACK_LEFT - 30, 20, 5)));
    return { sliding, change, last };
  }

  it('Android：左端の外へ出ると、いちばん左（0.5）になる。離すと 0.5 が保存される（元の位置に戻らない）', async () => {
    const { sliding, change, last } = await drag('android');
    expect(last).toBe(0.5);
    expect(sliding).toEqual([0.7, 0.5]); // 範囲の中（index 2）→ 外（0 に丸める）
    expect(change).toEqual([0.5]);
  });

  it('iOS：今のまま locationX を読む（動かさない）。locationX が 20 なら、index 2（0.7）', async () => {
    const { last, change } = await drag('ios');
    expect(last).toBe(0.7);
    expect(change).toEqual([0.7]);
  });

  it('Android：位置の元は、触れ始め（動かし始めの 1 コマ目ではない）。動かし始めの locationX が狂っていても、触れ始めの位置から出る', async () => {
    RN.Platform.OS = 'android';
    const sliding: number[] = [];
    await render(<ValueSlider min={0.5} max={2} step={0.1} value={1} accessibilityLabel="大きさ" onSliding={(v) => void sliding.push(v)} onChange={() => undefined} testID="slider" />);
    const slider = () => screen.getByTestId('slider');
    await fireEvent(slider(), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 150, height: 44 } } });
    await act(async () => {
      slider().props.onStartShouldSetResponderCapture(event(100, 50, 1));
      slider().props.onResponderGrant(event(106, 5, 2)); // 動かし始め：6 pt 動いた。locationX は狂っている（5）
      slider().props.onResponderMove(event(130, 5, 3)); // 触れ始めから 30 pt 右 → 50 + 30 ＝ 80 pt → index 8
    });
    expect(sliding[sliding.length - 1]).toBe(1.3);
    await act(async () => slider().props.onResponderRelease(event(130, 5, 4)));
  });

  it('Android：2 本目の指が触れても、触れ始めの位置は変えない', async () => {
    RN.Platform.OS = 'android';
    const sliding: number[] = [];
    await render(<ValueSlider min={0.5} max={2} step={0.1} value={1} accessibilityLabel="大きさ" onSliding={(v) => void sliding.push(v)} onChange={() => undefined} testID="slider" />);
    const slider = () => screen.getByTestId('slider');
    await fireEvent(slider(), 'layout', { nativeEvent: { layout: { x: 0, y: 0, width: 150, height: 44 } } });
    await act(async () => {
      slider().props.onStartShouldSetResponderCapture(event(100, 50, 1, [{}])); // 1 本目
      slider().props.onStartShouldSetResponderCapture(event(300, 140, 2, [{}, {}])); // 2 本目
      slider().props.onResponderGrant(event(100, 50, 3));
      slider().props.onResponderMove(event(130, 80, 4)); // 1 本目が 30 pt 右へ → index 8
    });
    expect(sliding[sliding.length - 1]).toBe(1.3);
    await act(async () => slider().props.onResponderRelease(event(130, 80, 5)));
  });
});
