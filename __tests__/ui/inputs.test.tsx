/**
 * Stepper・Segmented・SwitchRow（UT-26・UT-27 の分）。Stepper は、今の `PlaySettings.tsx` の StepButton と同じ長押し（初めの遅れ 450 ミリ秒・だんだん短い間）。
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';

import { AnnouncerProvider, createAnnouncer } from '../../src/ui/announcer';
import { Segmented, SwitchRow } from '../../src/ui/choices';
import { LONG_PRESS_INITIAL_DELAY_MS, LONG_PRESS_INTERVALS_MS, Stepper, type StepperProps } from '../../src/ui/Stepper';
import { colors, MIN_TOUCH } from '../../src/ui/theme';

/** 時計を進める（この版の RNTL では、act も await する。同期の act は、あとのテストの効果を止める） */
const tick = (ms: number) =>
  act(async () => {
    jest.advanceTimersByTime(ms);
  });

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

function setup(props: Partial<StepperProps> = {}) {
  const spoken: string[] = [];
  const announcer = createAnnouncer({ speak: (t) => void spoken.push(t) });
  const calls = { dec: 0, inc: 0 };
  const base: StepperProps = {
    label: '遊びの長さの上限',
    valueText: '5 分',
    canDecrease: true,
    canIncrease: true,
    decreaseBlockedText: '1 分より短くできません',
    increaseBlockedText: '上限なしになっています',
    onDecrease: () => void (calls.dec += 1),
    onIncrease: () => void (calls.inc += 1),
    testID: 'cap',
  };
  const tree = (p: Partial<StepperProps>) => (
    <AnnouncerProvider announcer={announcer}>
      <Stepper {...base} {...props} {...p} />
    </AnnouncerProvider>
  );
  return { spoken, calls, tree, initial: tree(props) };
}

describe('Stepper', () => {
  it('「−」「＋」は button。名前に減らす・増やす。押せる範囲は 44 pt 以上。値の文が出る', async () => {
    const { initial } = setup();
    await render(initial);
    expect(screen.getByTestId('cap-dec')).toHaveStyle({ minWidth: MIN_TOUCH, minHeight: MIN_TOUCH });
    expect(screen.getByRole('button', { name: '遊びの長さの上限 減らす' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '遊びの長さの上限 増やす' })).toBeTruthy();
    expect(screen.getByTestId('cap-value')).toHaveTextContent('5 分');
  });

  it('タップは 1 段だけ変える', async () => {
    const { initial, calls } = setup();
    await render(initial);
    await fireEvent.press(screen.getByTestId('cap-dec'));
    await fireEvent.press(screen.getByTestId('cap-inc'));
    await fireEvent.press(screen.getByTestId('cap-inc'));
    expect(calls).toEqual({ dec: 1, inc: 2 });
  });

  it('押せない側を押すと、わけの文を読み上げる（押すたび）。値は変えない。押せない色と「押せません」', async () => {
    const { initial, calls, spoken } = setup({ canDecrease: false });
    await render(initial);
    const dec = screen.getByTestId('cap-dec');
    expect(dec.props.accessibilityState).toMatchObject({ disabled: true });
    expect(dec.props.accessibilityHint).toBe('押せません');
    expect(dec).toHaveStyle({ backgroundColor: colors.disabledSurface });
    await fireEvent.press(dec);
    await fireEvent.press(dec);
    expect(spoken).toEqual(['1 分より短くできません', '1 分より短くできません']);
    expect(calls.dec).toBe(0);
  });

  it('全体を押せなくしたときは、わけの文も読まず、値も変えない', async () => {
    const { initial, calls, spoken } = setup({ disabled: true });
    await render(initial);
    await fireEvent.press(screen.getByTestId('cap-inc'));
    expect(calls.inc).toBe(0);
    expect(spoken).toEqual([]);
  });

  it('長押し：初めの遅れのあと 1 段進み、220 ミリ秒ごとに繰り返し、4 回ごとに間が短くなる（今と同じ）', async () => {
    expect(LONG_PRESS_INITIAL_DELAY_MS).toBe(450);
    expect(LONG_PRESS_INTERVALS_MS).toEqual([220, 160, 110, 70]);
    const { initial, calls } = setup();
    await render(initial);
    expect(screen.getByTestId('cap-inc').props.delayLongPress ?? LONG_PRESS_INITIAL_DELAY_MS).toBe(450);
    await fireEvent(screen.getByTestId('cap-inc'), 'longPress');
    expect(calls.inc).toBe(1);
    await tick((219));
    expect(calls.inc).toBe(1);
    await tick((1)); // 220
    expect(calls.inc).toBe(2);
    await tick((440)); // 660：4 段
    expect(calls.inc).toBe(4);
    await tick((159)); // 次の間は 160（短くなった）
    expect(calls.inc).toBe(4);
    await tick((1));
    expect(calls.inc).toBe(5);
  });

  it('長押しは、離す（pressOut）と止まる。長押しの時計が残らない', async () => {
    const { initial, calls } = setup();
    await render(initial);
    const baseline = jest.getTimerCount(); // Pressable 自身の時計（長押しの判定）は、この数に入っている
    await fireEvent(screen.getByTestId('cap-inc'), 'longPress');
    await tick((220));
    await fireEvent(screen.getByTestId('cap-inc'), 'pressOut');
    const before = calls.inc;
    await tick((5000));
    expect(calls.inc).toBe(before);
    expect(jest.getTimerCount()).toBeLessThanOrEqual(baseline);
  });

  it('範囲の端に達して押せなくなったら、押しっぱなしでも止まる', async () => {
    const { tree, initial, calls } = setup();
    const view = await render(initial);
    const baseline = jest.getTimerCount();
    await fireEvent(screen.getByTestId('cap-inc'), 'longPress');
    await tick((220));
    const reached = calls.inc;
    await view.rerender(tree({ canIncrease: false }));
    await tick((5000));
    expect(calls.inc).toBe(reached);
    expect(jest.getTimerCount()).toBeLessThanOrEqual(baseline);
  });

  it('部品が消えたら、長押しの時計も消える。長押しの途中で関数が新しくなっても、最新の関数を呼ぶ', async () => {
    const { tree, initial, calls } = setup();
    const view = await render(initial);
    await fireEvent(screen.getByTestId('cap-inc'), 'longPress');
    let newer = 0;
    await view.rerender(tree({ onIncrease: () => void (newer += 1) }));
    await tick((220));
    expect(newer).toBe(1);
    expect(calls.inc).toBe(1);
    await view.unmount();
    await tick((5000));
    expect(newer).toBe(1); // 消えたあとは、もう呼ばれない
  });
});

describe('Segmented', () => {
  const options = ['dark', 'light'] as const;
  const labelOf = (v: (typeof options)[number]) => (v === 'dark' ? '暗い' : '明るい');

  it('役割は radiogroup と radio。選んでいるものは「✓」と選んでいる状態、黒い地に白い文字', async () => {
    const onSelect = jest.fn();
    await render(
      <Segmented label="背景" options={options} value="dark" optionLabel={labelOf} onSelect={onSelect} testIDPrefix="bg" />,
    );
    expect(screen.getByTestId('bg-group').props.accessibilityRole).toBe('radiogroup');
    const dark = screen.getByTestId('bg-dark');
    expect(dark.props.accessibilityRole).toBe('radio');
    expect(dark.props.accessibilityState).toMatchObject({ checked: true });
    expect(dark).toHaveStyle({ backgroundColor: colors.primary, minHeight: MIN_TOUCH });
    expect(screen.getByText('✓ 暗い')).toHaveStyle({ color: colors.onPrimary });
    expect(screen.getByTestId('bg-light').props.accessibilityState).toMatchObject({ checked: false });
    expect(screen.queryByText('✓ 明るい')).toBeNull();
    await fireEvent.press(screen.getByTestId('bg-light'));
    expect(onSelect).toHaveBeenCalledWith('light');
  });

  it('押せないとき：押せない色で「押せません」。押しても onSelect は呼ばれない', async () => {
    const onSelect = jest.fn();
    await render(
      <Segmented label="背景" options={options} value="dark" optionLabel={labelOf} onSelect={onSelect} disabled testIDPrefix="bg" />,
    );
    const light = screen.getByTestId('bg-light');
    expect(light.props.accessibilityState).toMatchObject({ disabled: true });
    expect(light.props.accessibilityHint).toBe('押せません');
    await fireEvent.press(light);
    expect(onSelect).not.toHaveBeenCalled();
  });
});

describe('SwitchRow', () => {
  it('役割は switch。押すと反対の値を onChange に渡す。押せる範囲は 44 pt 以上', async () => {
    const onChange = jest.fn();
    await render(<SwitchRow label="音" value onChange={onChange} testID="sound" />);
    const row = screen.getByTestId('sound');
    expect(row.props.accessibilityRole).toBe('switch');
    expect(row.props.accessibilityState).toMatchObject({ checked: true, disabled: false });
    expect(row).toHaveStyle({ minHeight: MIN_TOUCH });
    await fireEvent.press(row);
    expect(onChange).toHaveBeenCalledWith(false);
  });

  it('押せないとき：押しても呼ばれない。「押せません」と読む', async () => {
    const onChange = jest.fn();
    await render(<SwitchRow label="音" value={false} onChange={onChange} disabled testID="sound" />);
    const row = screen.getByTestId('sound');
    expect(row.props.accessibilityHint).toBe('押せません');
    await fireEvent.press(row);
    expect(onChange).not.toHaveBeenCalled();
  });
});
