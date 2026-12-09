/**
 * 順番の 1 段の枠（`src/ui/PreyStepCard.tsx`。U3。BR1.1〜BR1.3・BR1.5・BR1.9・BR1.10・BR4.1・BR4.2・NFR1.3・NFR7）：
 * 見出しの番号・種類・匹数・時間の表示・各ボタンの押せる・押せない（端）・理由の読み上げ・ボタンの大きさ 44 pt 以上・props が同じなら描き直さない（描き直しを数える）。
 * 枠は props だけを受ける（押せるかと理由の文は親が渡す）。`Stepper` の呼び数で、描き直しを数える。
 */
import { fireEvent, render, screen } from '@testing-library/react-native';
import { readFileSync } from 'fs';
import { join } from 'path';
import React, { useState } from 'react';
import { StyleSheet } from 'react-native';

import { ORDER_TEXT } from '../../src/preySetup/orderTexts';
import { AnnouncerProvider, createAnnouncer } from '../../src/ui/announcer';
import { clearStillCache } from '../../src/ui/PreyStill';
import { PreyStepCard, type PreyStepCardProps } from '../../src/ui/PreyStepCard';
import { MIN_TOUCH } from '../../src/ui/theme';

/** `Stepper` の描かれた数（testID ごと）。1 枚の枠が描き直されると、中の 2 つの Stepper が描かれる */
const mockStepperRenders: Record<string, number> = {};
jest.mock('../../src/ui/Stepper', () => {
  const actual = jest.requireActual('../../src/ui/Stepper');
  return {
    ...actual,
    Stepper: (p: { testID: string }) => {
      mockStepperRenders[p.testID] = (mockStepperRenders[p.testID] ?? 0) + 1;
      return actual.Stepper(p);
    },
  };
});

beforeEach(() => {
  clearStillCache();
  for (const key of Object.keys(mockStepperRenders)) delete mockStepperRenders[key];
});

type HandlerKey = 'onOpenKind' | 'onCountStep' | 'onSecondsStep' | 'onOpenSettings' | 'onMoveUp' | 'onMoveDown' | 'onRemove';
type Handlers = Record<HandlerKey, jest.Mock>;

const handlers = (): Handlers => ({
  onOpenKind: jest.fn(),
  onCountStep: jest.fn(),
  onSecondsStep: jest.fn(),
  onOpenSettings: jest.fn(),
  onMoveUp: jest.fn(),
  onMoveDown: jest.fn(),
  onRemove: jest.fn(),
});

const baseProps = (over: Partial<PreyStepCardProps> = {}): PreyStepCardProps & Handlers => ({
  position: 1,
  kindId: 'mouse',
  kindName: 'ネズミ',
  count: 3,
  displaySeconds: 30,
  background: 'dark',
  canCountDecrease: true,
  canCountIncrease: true,
  canSecondsDecrease: true,
  canSecondsIncrease: true,
  canMoveUp: true,
  canMoveDown: true,
  countDecreaseReason: ORDER_TEXT.countAtMin,
  countIncreaseReason: ORDER_TEXT.countAtMax,
  secondsDecreaseReason: ORDER_TEXT.secondsAtMin,
  secondsIncreaseReason: ORDER_TEXT.secondsAtMax,
  moveUpReason: ORDER_TEXT.atTop,
  moveDownReason: ORDER_TEXT.atBottom,
  ...handlers(),
  ...over,
  // 渡した関数も、呼び数を見られる形（jest.fn）として返す（試験が `over` に渡すのは jest.fn だけ）
}) as PreyStepCardProps & Handlers;

function setup(over: Partial<PreyStepCardProps> = {}) {
  const spoken: string[] = [];
  const announcer = createAnnouncer({ speak: (t) => void spoken.push(t) });
  const props = baseProps(over);
  const tree = (p: Partial<PreyStepCardProps> = {}) => (
    <AnnouncerProvider announcer={announcer}>
      <PreyStepCard {...props} {...p} />
    </AnnouncerProvider>
  );
  return { spoken, props, tree };
}

const sizeOf = (testID: string) => {
  const style = StyleSheet.flatten(screen.getByTestId(testID).props.style as never) as { minHeight?: number; minWidth?: number };
  return { minHeight: style.minHeight ?? 0, minWidth: style.minWidth ?? 0 };
};

describe('V4U3-BR1.1: 段の枠の見出し・種類・匹数・時間', () => {
  it('V4U3-BR1.1: 見出しは「位置 + 1 の番号 + 番目」で、見出しとして読む（位置 0 → 1 番目、位置 13 → 14 番目）', async () => {
    const t = setup({ position: 0 });
    const view = await render(t.tree());
    expect(screen.getByText('1 番目')).toBeTruthy();
    expect(screen.getByTestId('prey-step-0-heading').props.accessibilityRole).toBe('header');
    await view.rerender(t.tree({ position: 13 }));
    expect(screen.getByText('14 番目')).toBeTruthy();
    expect(screen.getByTestId('prey-step-13-heading').props.accessibilityRole).toBe('header');
  });

  it('V4U3-BR1.2: 種類の名前・匹数・見せる時間が出る（「種類：ネズミ」「3 匹」「30 秒」）。種類の行の読み上げは段の番号つき', async () => {
    const t = setup();
    await render(t.tree());
    expect(screen.getByText('種類：ネズミ')).toBeTruthy();
    expect(screen.getByTestId('prey-step-1-count-value').props.children).toBe('3 匹');
    expect(screen.getByTestId('prey-step-1-seconds-value').props.children).toBe('30 秒');
    const kind = screen.getByTestId('prey-step-1-kind');
    expect(kind.props.accessibilityRole).toBe('button');
    expect(kind.props.accessibilityLabel).toBe('2 番目の段、種類、ネズミ');
  });

  it('V4U3-BR1.5: 段の止まった絵が出る（絵は読み上げから外れている）。同じ種類を 2 段並べても、それぞれの枠に絵が出る', async () => {
    const t = setup();
    await render(
      <>
        {t.tree({ position: 0 })}
        {t.tree({ position: 1 })}
      </>,
    );
    for (const id of ['prey-step-0-still', 'prey-step-1-still']) {
      expect(screen.getByTestId(`${id}-canvas`, { includeHiddenElements: true })).toBeTruthy();
      expect(screen.getByTestId(id, { includeHiddenElements: true }).props.accessibilityElementsHidden).toBe(true);
    }
  });

  it('V4U3-BR1.2: 値が変わると、枠の表示も変わる（匹数 5・時間 120 秒・別の種類）', async () => {
    const t = setup();
    const view = await render(t.tree());
    await view.rerender(t.tree({ count: 5, displaySeconds: 120, kindId: 'bird', kindName: '小鳥' }));
    expect(screen.getByTestId('prey-step-1-count-value').props.children).toBe('5 匹');
    expect(screen.getByTestId('prey-step-1-seconds-value').props.children).toBe('120 秒');
    expect(screen.getByText('種類：小鳥')).toBeTruthy();
  });
});

describe('V4U3-BR1.2: 押せるとき、各操作が、この段の位置つきで呼ばれる', () => {
  it('V4U3-BR1.2: 種類の行 → onOpenKind(1)。「設定」→ onOpenSettings(1)。「消す」→ onRemove(1)（確認なし）', async () => {
    const t = setup();
    await render(t.tree());
    await fireEvent.press(screen.getByTestId('prey-step-1-kind'));
    await fireEvent.press(screen.getByTestId('prey-step-1-settings'));
    await fireEvent.press(screen.getByTestId('prey-step-1-remove'));
    expect(t.props.onOpenKind).toHaveBeenCalledWith(1);
    expect(t.props.onOpenSettings).toHaveBeenCalledWith(1);
    expect(t.props.onRemove).toHaveBeenCalledWith(1);
    expect(t.spoken).toEqual([]);
  });

  it('V4U3-BR1.10: 「上へ」→ onMoveUp(1)・「下へ」→ onMoveDown(1)。それぞれ 1 回', async () => {
    const t = setup();
    await render(t.tree());
    await fireEvent.press(screen.getByTestId('prey-step-1-up'));
    await fireEvent.press(screen.getByTestId('prey-step-1-down'));
    expect(t.props.onMoveUp).toHaveBeenCalledTimes(1);
    expect(t.props.onMoveUp).toHaveBeenCalledWith(1);
    expect(t.props.onMoveDown).toHaveBeenCalledTimes(1);
    expect(t.props.onMoveDown).toHaveBeenCalledWith(1);
  });

  it('V4U3-BR1.3: 匹数の「＋」→ onCountStep(1, 1)・「−」→ onCountStep(1, -1)。時間の「＋」→ onSecondsStep(1, 1)・「−」→ onSecondsStep(1, -1)', async () => {
    const t = setup();
    await render(t.tree());
    await fireEvent.press(screen.getByTestId('prey-step-1-count-inc'));
    await fireEvent.press(screen.getByTestId('prey-step-1-count-dec'));
    await fireEvent.press(screen.getByTestId('prey-step-1-seconds-inc'));
    await fireEvent.press(screen.getByTestId('prey-step-1-seconds-dec'));
    expect(t.props.onCountStep.mock.calls).toEqual([
      [1, 1],
      [1, -1],
    ]);
    expect(t.props.onSecondsStep.mock.calls).toEqual([
      [1, 1],
      [1, -1],
    ]);
  });
});

describe('V4U3-BR1.3: 端のボタンは押せず、理由を読む（親が渡した答えと文のとおり）', () => {
  it('V4U3-BR1.3: 匹数の端：「−」が押せない（1 匹）→ 理由を読み、onCountStep は呼ばれない。「＋」は押せる', async () => {
    const t = setup({ count: 1, canCountDecrease: false });
    await render(t.tree());
    await fireEvent.press(screen.getByTestId('prey-step-1-count-dec'));
    expect(t.spoken).toEqual([ORDER_TEXT.countAtMin]);
    expect(t.props.onCountStep).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('prey-step-1-count-inc'));
    expect(t.props.onCountStep).toHaveBeenCalledWith(1, 1);
  });

  it('V4U3-BR1.3: 匹数の端：「＋」が押せない（5 匹）→ 理由を読み、呼ばれない', async () => {
    const t = setup({ count: 5, canCountIncrease: false });
    await render(t.tree());
    await fireEvent.press(screen.getByTestId('prey-step-1-count-inc'));
    expect(t.spoken).toEqual([ORDER_TEXT.countAtMax]);
    expect(t.props.onCountStep).not.toHaveBeenCalled();
  });

  it('V4U3-BR1.3: 時間の端：下の端は「−」、上の端は「＋」が押せず、それぞれの理由を読む', async () => {
    const t = setup({ displaySeconds: 5, canSecondsDecrease: false });
    const view = await render(t.tree());
    await fireEvent.press(screen.getByTestId('prey-step-1-seconds-dec'));
    expect(t.spoken).toEqual([ORDER_TEXT.secondsAtMin]);
    await view.rerender(t.tree({ displaySeconds: 120, canSecondsDecrease: true, canSecondsIncrease: false }));
    await fireEvent.press(screen.getByTestId('prey-step-1-seconds-inc'));
    expect(t.spoken).toEqual([ORDER_TEXT.secondsAtMin, ORDER_TEXT.secondsAtMax]);
    expect(t.props.onSecondsStep).not.toHaveBeenCalled();
  });

  it('V4U3-BR1.10: 1 番目の「上へ」・最後の「下へ」が押せず、押すと理由を読む。onMoveUp・onMoveDown は呼ばれない。押せない状態も伝える', async () => {
    const t = setup({ canMoveUp: false, canMoveDown: false });
    await render(t.tree());
    for (const id of ['prey-step-1-up', 'prey-step-1-down']) {
      const button = screen.getByTestId(id);
      expect(button.props.accessibilityState).toEqual({ disabled: true });
      expect(button.props.accessibilityHint).toBe('押せません');
      await fireEvent.press(button);
    }
    expect(t.spoken).toEqual([ORDER_TEXT.atTop, ORDER_TEXT.atBottom]);
    expect(t.props.onMoveUp).not.toHaveBeenCalled();
    expect(t.props.onMoveDown).not.toHaveBeenCalled();
  });

  it('V4U3-BR1.10: 段が 1 つだけ（上へも下へも押せない）でも、「消す」と「設定」は押せる（消すと 0 段になる）', async () => {
    const t = setup({ position: 0, canMoveUp: false, canMoveDown: false });
    await render(t.tree());
    expect(screen.getByTestId('prey-step-0-remove').props.accessibilityState).toEqual({ disabled: false });
    expect(screen.getByTestId('prey-step-0-settings').props.accessibilityState).toEqual({ disabled: false });
    await fireEvent.press(screen.getByTestId('prey-step-0-remove'));
    expect(t.props.onRemove).toHaveBeenCalledWith(0);
  });

  it('V4U3-BR1.7: 枠は押せるかを自分で決めない：端の値（1 匹・5 匹・5 秒・120 秒）でも、親が「押せる」と言えば押せる', async () => {
    const t = setup({ count: 1, displaySeconds: 5, canCountDecrease: true, canSecondsDecrease: true });
    await render(t.tree());
    await fireEvent.press(screen.getByTestId('prey-step-1-count-dec'));
    await fireEvent.press(screen.getByTestId('prey-step-1-seconds-dec'));
    expect(t.props.onCountStep).toHaveBeenCalledWith(1, -1);
    expect(t.props.onSecondsStep).toHaveBeenCalledWith(1, -1);
    expect(t.spoken).toEqual([]);
  });
});

describe('V4U3-BR4.1・NFR7.1: 読み込み中・保存の失敗の文・読み上げの名前', () => {
  it('V4U3-NFR7.1: disabled（読み込み中など）のとき、どの操作も押せず、何も呼ばれず、何も読まない', async () => {
    const t = setup({ disabled: true });
    await render(t.tree());
    const ids = [
      'prey-step-1-kind',
      'prey-step-1-count-dec',
      'prey-step-1-count-inc',
      'prey-step-1-seconds-dec',
      'prey-step-1-seconds-inc',
      'prey-step-1-settings',
      'prey-step-1-up',
      'prey-step-1-down',
      'prey-step-1-remove',
    ];
    for (const id of ids) {
      expect({ id, disabled: screen.getByTestId(id).props.accessibilityState.disabled }).toEqual({ id, disabled: true });
      await fireEvent.press(screen.getByTestId(id));
    }
    for (const fn of Object.values(handlers())) expect(fn).not.toHaveBeenCalled();
    for (const key of ['onOpenKind', 'onCountStep', 'onSecondsStep', 'onOpenSettings', 'onMoveUp', 'onMoveDown', 'onRemove'] as const) {
      expect({ key, calls: t.props[key].mock.calls.length }).toEqual({ key, calls: 0 });
    }
    expect(t.spoken).toEqual([]);
  });

  it('V4U3-BR4.1: errorText があるとき、この段の下（枠の中）に失敗の文が出る。なければ出ない', async () => {
    const t = setup({ errorText: '設定を保存できませんでした。もう一度お試しください' });
    const view = await render(t.tree());
    expect(screen.getByTestId('prey-step-1-error')).toBeTruthy();
    expect(screen.getByText('設定を保存できませんでした。もう一度お試しください')).toBeTruthy();
    await view.rerender(t.tree({ errorText: undefined }));
    expect(screen.queryByTestId('prey-step-1-error')).toBeNull();
    await view.rerender(t.tree({ errorText: '' }));
    expect(screen.queryByTestId('prey-step-1-error')).toBeNull();
  });

  it('V4U3-BR4.2: 同じ名前のボタンが段の数だけ並ぶので、読み上げの名前に段の番号が付く（2 番目の段、上へ など）', async () => {
    const t = setup();
    await render(t.tree());
    expect(screen.getByTestId('prey-step-1-settings').props.accessibilityLabel).toBe('2 番目の段、設定');
    expect(screen.getByTestId('prey-step-1-up').props.accessibilityLabel).toBe('2 番目の段、上へ');
    expect(screen.getByTestId('prey-step-1-down').props.accessibilityLabel).toBe('2 番目の段、下へ');
    expect(screen.getByTestId('prey-step-1-remove').props.accessibilityLabel).toBe('2 番目の段、消す');
    expect(screen.getByTestId('prey-step-1-count').props.accessibilityLabel).toBe('2 番目の段、匹数 3 匹');
    expect(screen.getByTestId('prey-step-1-seconds').props.accessibilityLabel).toBe('2 番目の段、見せる時間 30 秒');
  });
});

describe('V4U3-NFR7.2: 押せる範囲は 44 pt 以上・文字を切らない', () => {
  it('V4U3-NFR7.2: 種類の行・設定・上へ・下へ・消す・「−」「＋」の 4 つが、高さ・幅 44 pt（MIN_TOUCH）以上（押せないときも）', async () => {
    const t = setup();
    const view = await render(t.tree());
    const ids = [
      'prey-step-1-kind',
      'prey-step-1-settings',
      'prey-step-1-up',
      'prey-step-1-down',
      'prey-step-1-remove',
      'prey-step-1-count-dec',
      'prey-step-1-count-inc',
      'prey-step-1-seconds-dec',
      'prey-step-1-seconds-inc',
    ];
    for (const blocked of [false, true]) {
      await view.rerender(
        t.tree(blocked ? { canMoveUp: false, canMoveDown: false, canCountDecrease: false, canSecondsIncrease: false } : {}),
      );
      for (const id of ids) {
        const size = sizeOf(id);
        expect({ blocked, id, high: size.minHeight >= MIN_TOUCH }).toEqual({ blocked, id, high: true });
        // 種類の行は、横に伸びる（幅は、画面の幅いっぱい）。ほかは最小の幅を持つ
        if (id !== 'prey-step-1-kind') expect({ blocked, id, wide: size.minWidth >= MIN_TOUCH }).toEqual({ blocked, id, wide: true });
      }
    }
  });

  it('V4U3-NFR7.2: 長い名前でも、文字を切る指定（numberOfLines）がない。4 つの部品のコードにも、文字を切る指定がない', async () => {
    const t = setup({ kindName: 'とても長い種類の名前がここに入っても切れない' });
    await render(t.tree());
    expect(screen.getByText('種類：とても長い種類の名前がここに入っても切れない').props.numberOfLines).toBeUndefined();
    const ROOT = join(__dirname, '../..');
    for (const file of ['ReasonButton', 'PreyStill', 'PreyKindPicker', 'PreyStepCard']) {
      const source = readFileSync(join(ROOT, `src/ui/${file}.tsx`), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
      expect({ file, hit: /numberOfLines/.test(source) }).toEqual({ file, hit: false });
    }
  });
});

describe('V4U3-NFR1.3: props が同じ枠は、描き直さない（描き直しを数える）', () => {
  /** 親の役：段の並びを持つ。関数は 1 組を作り直さずに渡す。外から `change` で 1 つの段だけ変える */
  const stable = handlers();
  let change: (position: number, patch: Partial<PreyStepCardProps>) => void = () => undefined;
  let bump: () => void = () => undefined;

  function List({ length, fresh = false }: { length: number; fresh?: boolean }) {
    const [patches, setPatches] = useState<Record<number, Partial<PreyStepCardProps>>>({});
    const [, setTick] = useState(0);
    change = (position, patch) => setPatches((p) => ({ ...p, [position]: { ...p[position], ...patch } }));
    bump = () => setTick((n) => n + 1);
    return (
      <>
        {Array.from({ length }, (_, i) => (
          <PreyStepCard
            key={i}
            {...baseProps({ position: i, ...stable, ...patches[i] })}
            // 対照：関数を毎回作り直すと、描き直される（描き直しを数える仕掛けが動いていることを見る）
            onRemove={fresh ? (p: number) => stable.onRemove(p) : stable.onRemove}
          />
        ))}
      </>
    );
  }

  const rendersOf = (position: number) => (mockStepperRenders[`prey-step-${position}-count`] ?? 0) + (mockStepperRenders[`prey-step-${position}-seconds`] ?? 0);

  it('V4U3-NFR1.3: 14 段のとき、1 つの段の匹数を変えても、ほかの 13 段は描き直されない（描き直しの数が 0）。変えた段だけ描き直される', async () => {
    await render(<List length={14} />);
    const before = Array.from({ length: 14 }, (_, i) => rendersOf(i));
    expect(before.every((n) => n === 2)).toBe(true); // 1 枚の枠につき Stepper が 2 つ
    await React.act(async () => change(6, { count: 4 }));
    const after = Array.from({ length: 14 }, (_, i) => rendersOf(i));
    expect(after[6]).toBe(before[6] + 2);
    for (let i = 0; i < 14; i += 1) if (i !== 6) expect({ position: i, renders: after[i] }).toEqual({ position: i, renders: before[i] });
    expect(screen.getByTestId('prey-step-6-count-value').props.children).toBe('4 匹');
  });

  it('V4U3-NFR1.3: 親が描き直されても（props が同じ）、どの枠も描き直されない', async () => {
    await render(<List length={3} />);
    const before = [0, 1, 2].map(rendersOf);
    await React.act(async () => bump());
    await React.act(async () => bump());
    expect([0, 1, 2].map(rendersOf)).toEqual(before);
  });

  it('V4U3-NFR1.3: 対照：関数を毎回作り直す親だと、親の描き直しで枠も描き直される（数える仕掛けが本当に数えている）', async () => {
    await render(<List length={2} fresh />);
    const before = [0, 1].map(rendersOf);
    await React.act(async () => bump());
    expect([0, 1].map(rendersOf)).toEqual(before.map((n) => n + 2));
  });

  it('V4U3-NFR1.3: 押せるかの答えだけが変わった枠は描き直される（上へが押せなくなる）。ほかの枠は描き直されない', async () => {
    await render(<List length={3} />);
    const before = [0, 1, 2].map(rendersOf);
    await React.act(async () => change(0, { canMoveUp: false }));
    const after = [0, 1, 2].map(rendersOf);
    expect(after).toEqual([before[0] + 2, before[1], before[2]]);
    expect(screen.getByTestId('prey-step-0-up').props.accessibilityState).toEqual({ disabled: true });
  });
});

describe('V4U3-NFR8.3: 部品のコードに、端の数（5・120・14）を直に書かない', () => {
  it('V4U3-NFR8.3: ReasonButton・PreyStill・PreyKindPicker・PreyStepCard のコードに、5・14・120 の数がない（文は文の表から読む）', () => {
    const ROOT = join(__dirname, '../..');
    for (const file of ['ReasonButton', 'PreyStill', 'PreyKindPicker', 'PreyStepCard']) {
      const source = readFileSync(join(ROOT, `src/ui/${file}.tsx`), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
      // 小数の一部（枠の太さ 1.5 の 5）は、端の数ではない
      expect({ file, hit: /(?<![\w.])(5|14|120)(?![\w.])/.test(source) }).toEqual({ file, hit: false });
    }
  });

  it('V4U3-NFR8.3: この確かめ自体が、数を直に書いたコードを見つける。小数の一部（1.5）は見つけない（見落とし防止）', () => {
    const pattern = /(?<![\w.])(5|14|120)(?![\w.])/;
    expect(pattern.test('const max = 120;')).toBe(true);
    expect(pattern.test('if (count > 5) return;')).toBe(true);
    expect(pattern.test('borderWidth: 1.5,')).toBe(false);
    expect(pattern.test('const max = STEP_COUNT_MAX;')).toBe(false);
  });
});
