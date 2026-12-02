/**
 * UiKit の土台の約束（UT-26）と、読み上げ・押したらすぐ・フォーカス・戻るの hook（UT-27）、画面の広さ（UT-28 の分）。
 * 部品の約束は `logical-components.md` の 3 章の表のとおり。Step 11・12 で、ValueSlider・Stepper などのテストを同じ種類で足す。
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React, { useRef } from 'react';
import { AccessibilityInfo, BackHandler, Dimensions, Text, View } from 'react-native';

import { AnnouncerProvider, createAnnouncer, useAnnounce } from '../../src/ui/announcer';
import {
  AppName,
  BackHeader,
  Button,
  ErrorMessage,
  Heading,
  NoticeBanner,
  Screen,
  StatusText,
  SubHeading,
} from '../../src/ui/controls';
import { ScreenPresenceContext, useBlockBack, useFocusOn, usePressOnce, useScreenPresence } from '../../src/ui/hooks';
import { decideLayout } from '../../src/ui/layout';
import { APP_NAME, colors, CONTENT_MAX_WIDTH, MIN_TOUCH, PLAY_BUTTON_HEIGHT } from '../../src/ui/theme';

describe('UT-26: 色と名前（design-system-mapping.md の §1）', () => {
  it('primary は黒、押せないボタンの色が足されている、アプリ名は「ネコあそび」', () => {
    expect(colors.primary).toBe('#1A1A1A');
    expect(colors.disabledSurface).toBe('#E3E6EA');
    expect(colors.disabledText).toBe('#5F6670');
    expect(APP_NAME).toBe('ネコあそび');
    expect(CONTENT_MAX_WIDTH).toBe(560);
  });
});

describe('UT-26: Button', () => {
  it('役割は button で、名前は文。押せる大きさは 44 pt 以上。「ネコを遊ばせる」の large は高さ 96 pt 以上', async () => {
    await render(
      <>
        <Button label="はじめる" onPress={() => undefined} testID="b1" />
        <Button label="ネコを遊ばせる" onPress={() => undefined} testID="b2" size="large" />
      </>,
    );
    const b1 = screen.getByRole('button', { name: 'はじめる' });
    expect(b1).toHaveStyle({ minHeight: MIN_TOUCH, minWidth: MIN_TOUCH });
    expect(screen.getByRole('button', { name: 'ネコを遊ばせる' })).toHaveStyle({ minHeight: PLAY_BUTTON_HEIGHT });
    expect(PLAY_BUTTON_HEIGHT).toBeGreaterThanOrEqual(96);
  });

  it('押すと onPress が 1 回呼ばれる', async () => {
    const onPress = jest.fn();
    await render(<Button label="はじめる" onPress={onPress} testID="b" />);
    await fireEvent.press(screen.getByTestId('b'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('押せないとき：状態は disabled、「押せません」と読み、地と文字は押せない色。押しても onPress は呼ばれない', async () => {
    const onPress = jest.fn();
    await render(<Button label="はじめる" onPress={onPress} testID="b" disabled />);
    const b = screen.getByTestId('b');
    expect(b.props.accessibilityState).toMatchObject({ disabled: true, busy: false });
    expect(b.props.accessibilityHint).toBe('押せません');
    expect(b).toHaveStyle({ backgroundColor: colors.disabledSurface });
    expect(screen.getByText('はじめる')).toHaveStyle({ color: colors.disabledText });
    await fireEvent.press(b);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('待つ間：名前は loadingLabel、状態は busy と disabled。loadingLabel がなければ、名前は変わらない', async () => {
    await render(
      <>
        <Button label="はじめる" loadingLabel="準備しています…" loading onPress={() => undefined} testID="b1" />
        <Button label="消す" loading onPress={() => undefined} testID="b2" />
      </>,
    );
    expect(screen.getByRole('button', { name: '準備しています…' }).props.accessibilityState).toMatchObject({ busy: true, disabled: true });
    expect(screen.getByTestId('b2').props.accessibilityLabel).toBe('消す');
  });

  it('4 つの種類の地：primary は黒、danger は赤い地に白い文字、secondary は白地、link は地なし', async () => {
    await render(
      <>
        <Button label="p" variant="primary" onPress={() => undefined} testID="p" />
        <Button label="d" variant="danger" onPress={() => undefined} testID="d" />
        <Button label="s" variant="secondary" onPress={() => undefined} testID="s" />
        <Button label="l" variant="link" onPress={() => undefined} testID="l" />
      </>,
    );
    expect(screen.getByTestId('p')).toHaveStyle({ backgroundColor: colors.primary });
    expect(screen.getByTestId('d')).toHaveStyle({ backgroundColor: colors.error });
    expect(screen.getByText('d')).toHaveStyle({ color: colors.onPrimary });
    expect(screen.getByTestId('s')).toHaveStyle({ backgroundColor: colors.surface });
    expect(screen.getByTestId('l')).toHaveStyle({ backgroundColor: 'transparent' });
    // link も押せる範囲は 44 pt
    expect(screen.getByTestId('l')).toHaveStyle({ minHeight: MIN_TOUCH });
  });
});

describe('UT-26: 見出し・まちがい・待つ間・帯・戻る・画面の枠', () => {
  it('Heading・SubHeading・AppName は見出しとして読む。AppName は「ネコあそび」', async () => {
    await render(
      <>
        <Heading>ホーム</Heading>
        <SubHeading>アカウント</SubHeading>
        <AppName />
      </>,
    );
    expect(screen.getAllByRole('header')).toHaveLength(3);
    expect(screen.getByText('ネコあそび')).toBeTruthy();
  });

  it('ErrorMessage：役割は alert。印（!）は読み上げから外し、文は「エラー：…」。accessibilityLiveRegion は付けない（TS5）', async () => {
    await render(<ErrorMessage message="記録を戻せませんでした" testID="e" />);
    const alert = screen.getByTestId('e');
    expect(alert.props.accessibilityRole).toBe('alert');
    expect(alert.props.accessibilityLiveRegion).toBeUndefined();
    expect(screen.getByLabelText('エラー：記録を戻せませんでした')).toBeTruthy();
    // 読み上げから外した印は、ふつうの問い合わせでは見えない（隠れている）。隠れた要素も見る
    expect(screen.queryByText('!')).toBeNull();
    expect(screen.getByText('!', { includeHiddenElements: true }).props.accessibilityElementsHidden).toBe(true);
  });

  it('StatusText と NoticeBanner：文が出る。muted（M43 の形）は帯の地を持たない。どの部品にも accessibilityLiveRegion・numberOfLines がない', async () => {
    await render(
      <>
        <StatusText text="準備しています…" testID="st" />
        <NoticeBanner text="記録はまとめてあります" testID="nb" />
        <NoticeBanner text="記録には上限があります" muted testID="nm" />
      </>,
    );
    expect(screen.getByText('準備しています…')).toBeTruthy();
    expect(screen.getByTestId('nb')).toHaveStyle({ backgroundColor: colors.surfaceAlt });
    expect(screen.getByTestId('nm').props.style).toBeUndefined();
    expect(screen.getByText('記録には上限があります')).toHaveStyle({ color: colors.textMuted });
    for (const node of [screen.getByTestId('st'), screen.getByTestId('nb'), screen.getByTestId('nm')]) {
      expect(node.props.accessibilityLiveRegion).toBeUndefined();
      expect(node.props.numberOfLines).toBeUndefined();
    }
  });

  it('BackHeader：役割は button、押せる大きさは 44 pt 以上。待つ間は押せず、「押せません」と読む', async () => {
    const onPress = jest.fn();
    const view = await render(<BackHeader label="ホーム" onPress={onPress} testID="back" />);
    expect(screen.getByRole('button', { name: 'ホーム' })).toHaveStyle({ minHeight: MIN_TOUCH, minWidth: MIN_TOUCH });
    await fireEvent.press(screen.getByTestId('back'));
    expect(onPress).toHaveBeenCalledTimes(1);
    await view.rerender(<BackHeader label="ホーム" onPress={onPress} disabled testID="back" />);
    const back = screen.getByTestId('back');
    expect(back.props.accessibilityHint).toBe('押せません');
    expect(back.props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.press(back);
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('Screen：タブレット（短い辺が 600 pt 以上）の中身は 560 pt まで。電話は幅いっぱい（幅を決めない）。高さを決めない', async () => {
    const original = Dimensions.get('window');
    try {
      Dimensions.set({ window: { ...original, width: 1024, height: 768 } });
      await render(
        <Screen testID="scr">
          <Text>中身</Text>
        </Screen>,
      );
      const inner = screen.getByTestId('scr').children[0] as unknown as { props: { style: unknown } };
      const flat = Object.assign({}, ...[inner.props.style].flat(5).filter(Boolean));
      expect(flat.width).toBe(560);
      expect(flat.height).toBeUndefined();
      expect(flat.maxHeight).toBeUndefined();
    } finally {
      Dimensions.set({ window: original });
    }
  });
});

describe('UT-28: （部分）decideLayout（画面の広さ・向き・端末の種類）', () => {
  it('タブレットの横向きは 2 列。縦は 1 列。電話は 1 列', () => {
    expect(decideLayout(1024, 768)).toEqual({ tablet: true, landscape: true, columns: 2, contentWidth: 560 });
    expect(decideLayout(768, 1024)).toEqual({ tablet: true, landscape: false, columns: 1, contentWidth: 560 });
    expect(decideLayout(844, 390)).toMatchObject({ tablet: false, landscape: true, columns: 1, contentWidth: 844 });
    expect(decideLayout(390, 844)).toMatchObject({ tablet: false, columns: 1, contentWidth: 390 });
  });
  it('短い辺がちょうど 600 pt ならタブレット。599 pt なら電話', () => {
    expect(decideLayout(900, 600).tablet).toBe(true);
    expect(decideLayout(900, 599).tablet).toBe(false);
  });
  it('560 pt より狭いタブレットは、その幅のまま', () => {
    expect(decideLayout(600, 600)).toMatchObject({ tablet: true, contentWidth: 560 });
  });
  it('数でない・負の入力でも投げず、いちばん狭い形に倒す', () => {
    for (const bad of [undefined, null, NaN, -5, '800', Infinity]) {
      expect(decideLayout(bad, bad)).toEqual({ tablet: false, landscape: false, columns: 1, contentWidth: 0 });
    }
  });
});

describe('UT-27: useAnnounce・createAnnouncer（読み上げは 1 つの仕組み）', () => {
  it('同じ「操作の番号と文の ID」の組は 1 回だけ。組が違えば読む', () => {
    const spoken: string[] = [];
    const a = createAnnouncer({ speak: (t) => void spoken.push(t) });
    a.say(1, 'M8', 'つながりませんでした');
    a.say(1, 'M8', 'つながりませんでした');
    a.say(1, 'M9', '記録を戻せませんでした');
    a.say(2, 'M8', 'つながりませんでした');
    expect(spoken).toEqual(['つながりませんでした', '記録を戻せませんでした', 'つながりませんでした']);
  });

  it('前面でない間は読まずにため、active になったとき 1 回読む。あとの結果が来たら、前のためた文は捨てる。もう一度 active にしても読み直さない', () => {
    const spoken: string[] = [];
    const a = createAnnouncer({ speak: (t) => void spoken.push(t), initialActive: false });
    a.say(1, 'M3', '記録を戻しています');
    a.say(1, 'M29', '前の記録を戻しました');
    expect(spoken).toEqual([]);
    a.setActive(true);
    expect(spoken).toEqual(['前の記録を戻しました']);
    a.setActive(false);
    a.setActive(true);
    a.setActive(false);
    a.setActive(true);
    expect(spoken).toEqual(['前の記録を戻しました']);
    // ためている間に同じ組をもう一度言っても、増えない
    a.setActive(false);
    a.say(1, 'M29', '前の記録を戻しました');
    a.setActive(true);
    expect(spoken).toHaveLength(1);
  });

  it('sayEach：押すたびに読む（組の覚えに入れない）。前面でないときは読まずに捨てる。投げても投げない', () => {
    const spoken: string[] = [];
    const a = createAnnouncer({ speak: (t) => void spoken.push(t) });
    a.sayEach('1 分より短くできません');
    a.sayEach('1 分より短くできません');
    expect(spoken).toHaveLength(2);
    expect(a.remembered()).toBe(0);
    a.setActive(false);
    a.sayEach('x');
    a.setActive(true);
    expect(spoken).toHaveLength(2);
    const bad = createAnnouncer({
      speak: () => {
        throw new Error('down');
      },
    });
    expect(() => bad.sayEach('x')).not.toThrow();
  });

  it('覚えは今の操作と 1 つ前の操作だけ（2 組より増えない）', () => {
    const a = createAnnouncer({ speak: () => undefined });
    for (let seq = 1; seq <= 6; seq += 1) a.say(seq, 'M8', 'x');
    expect(a.remembered()).toBe(2);
  });

  it('読み上げの関数が投げても、say は何も投げない。onError は 1 回呼ばれる。onError が投げても同じ', () => {
    const onError = jest.fn();
    const a = createAnnouncer({
      speak: () => {
        throw new Error('speak down');
      },
      onError,
    });
    expect(() => a.say(1, 'M8', 'x')).not.toThrow();
    expect(onError).toHaveBeenCalledTimes(1);
    const b = createAnnouncer({
      speak: () => {
        throw new Error('speak down');
      },
      onError: () => {
        throw new Error('log down');
      },
    });
    expect(() => b.say(1, 'M8', 'x')).not.toThrow();
  });

  it('useAnnounce：描き直しでは読まない。文の ID か操作の番号が変わったときだけ読む', async () => {
    const spoken: string[] = [];
    const announcer = createAnnouncer({ speak: (t) => void spoken.push(t) });
    function Probe({ seq, id, text }: { seq: number; id: string; text: string }) {
      const say = useAnnounce();
      say(seq, id, text); // 描くたびに呼ぶ（描き直しで読み直さないことを見る）
      return <Text>{text}</Text>;
    }
    const wrap = (props: { seq: number; id: string; text: string }) => (
      <AnnouncerProvider announcer={announcer}>
        <Probe {...props} />
      </AnnouncerProvider>
    );
    const view = await render(wrap({ seq: 1, id: 'M8', text: 'つながりませんでした' }));
    await view.rerender(wrap({ seq: 1, id: 'M8', text: 'つながりませんでした' }));
    await view.rerender(wrap({ seq: 1, id: 'M8', text: 'つながりませんでした' }));
    expect(spoken).toHaveLength(1);
    await view.rerender(wrap({ seq: 2, id: 'M8', text: 'つながりませんでした' }));
    expect(spoken).toHaveLength(2);
  });

  it('AnnouncerProvider がないときの初めの値は、端末の読み上げ（announceForAccessibility）へ渡す', async () => {
    const spy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility').mockImplementation(() => undefined);
    function Probe() {
      useAnnounce()(1, 'M1', '準備しています');
      return null;
    }
    await render(<Probe />);
    expect(spy).toHaveBeenCalledWith('準備しています');
    spy.mockRestore();
  });
});

describe('UT-27: usePressOnce（押したら同じ描き直しで押せなくする。PD4）', () => {
  function PressProbe({ run, onError }: { run: () => void | Promise<unknown>; onError?: (e: unknown) => void }) {
    const { press, pressing } = usePressOnce(run, { onError });
    return <Button label="はじめる" loadingLabel="準備しています…" loading={pressing} onPress={press} testID="b" />;
  }

  it('押した直後に、ボタンが押せなくなり、文が待つ間の文になる。続けて押しても fn は 1 回。終わると戻る', async () => {
    let finish: () => void = () => undefined;
    const fn = jest.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    await render(<PressProbe run={fn} />);
    await fireEvent.press(screen.getByTestId('b'));
    expect(screen.getByRole('button', { name: '準備しています…' }).props.accessibilityState).toMatchObject({ disabled: true, busy: true });
    // 押せなくなった同じ描き直しのあと、2 度目の押しは何もしない
    await fireEvent.press(screen.getByTestId('b'));
    expect(fn).toHaveBeenCalledTimes(1);
    await act(async () => finish());
    expect(screen.getByRole('button', { name: 'はじめる' }).props.accessibilityState).toMatchObject({ disabled: false, busy: false });
    await fireEvent.press(screen.getByTestId('b'));
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('同じ同期の中での 2 度目（描き直しの前）も、fn は 1 回（latch）', async () => {
    const fn = jest.fn(() => new Promise<void>(() => undefined));
    let press: () => void = () => undefined;
    function Probe() {
      press = usePressOnce(fn).press;
      return null;
    }
    await render(<Probe />);
    await act(async () => {
      press();
      press();
      press();
    });
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('fn が同期で終わる・約束がまちがいで終わる・同期で投げる、のどれでも押せる状態に戻る。onError が呼ばれる（投げない）', async () => {
    const onError = jest.fn();
    let mode: 'sync' | 'reject' | 'throw' = 'sync';
    const run = jest.fn(() => {
      if (mode === 'reject') return Promise.reject(new Error('rejected'));
      if (mode === 'throw') throw new Error('thrown');
      return undefined;
    });
    await render(<PressProbe run={run} onError={onError} />);
    for (const m of ['sync', 'reject', 'throw'] as const) {
      mode = m;
      await fireEvent.press(screen.getByTestId('b'));
      await act(async () => undefined);
      expect(screen.getByTestId('b').props.accessibilityState).toMatchObject({ disabled: false });
    }
    expect(run).toHaveBeenCalledTimes(3);
    expect(onError).toHaveBeenCalledTimes(2);
  });

  it('待っている間に部品が消えても、あとで状態を書かない（警告・エラーが出ない）', async () => {
    let finish: () => void = () => undefined;
    const errors = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const view = await render(<PressProbe run={() => new Promise<void>((resolve) => (finish = resolve))} />);
    await fireEvent.press(screen.getByTestId('b'));
    await view.unmount();
    await act(async () => finish());
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
});

describe('UT-27: useFocusOn・useBlockBack・useScreenPresence', () => {
  it('useFocusOn：when が偽から真になったとき、1 回だけフォーカスを移す。真のまま描き直しても移さない', async () => {
    const focus = jest.spyOn(AccessibilityInfo, 'setAccessibilityFocus').mockImplementation(() => undefined);
    function Probe({ when }: { when: boolean }) {
      const ref = useRef<View | null>(null);
      useFocusOn(ref, when, () => 7);
      return <View ref={ref as never} testID="target" />;
    }
    const view = await render(<Probe when={false} />);
    expect(focus).not.toHaveBeenCalled();
    await view.rerender(<Probe when />);
    await view.rerender(<Probe when />);
    expect(focus).toHaveBeenCalledTimes(1);
    focus.mockRestore();
  });

  it('useBlockBack：busy の間だけ、戻るボタンの受け手が 1 つあり、true を返す。busy が終わると外れる。スワイプの切りかえも同じ', async () => {
    const remove = jest.fn();
    let handler: (() => boolean) | undefined;
    const add = jest.spyOn(BackHandler, 'addEventListener').mockImplementation(((_: string, h: () => boolean) => {
      handler = h;
      return { remove };
    }) as never);
    const gesture = jest.fn();
    function Probe({ busy }: { busy: boolean }) {
      useBlockBack(busy, gesture);
      return null;
    }
    const view = await render(<Probe busy={false} />);
    expect(add).not.toHaveBeenCalled();
    await view.rerender(<Probe busy />);
    expect(add).toHaveBeenCalledTimes(1);
    expect(handler?.()).toBe(true);
    expect(gesture).toHaveBeenLastCalledWith(false);
    await view.rerender(<Probe busy={false} />);
    expect(remove).toHaveBeenCalledTimes(1);
    expect(gesture).toHaveBeenLastCalledWith(true);
    // 部品が消えるときも外れる
    await view.rerender(<Probe busy />);
    await view.unmount();
    expect(remove).toHaveBeenCalledTimes(2);
    add.mockRestore();
  });

  it('useBlockBack：スワイプを切る関数が投げても、戻るボタンは止める（画面は壊れない）', async () => {
    const add = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((() => ({ remove: () => undefined })) as never);
    function Probe() {
      useBlockBack(true, () => {
        throw new Error('no navigation');
      });
      return null;
    }
    await expect(render(<Probe />)).resolves.toBeDefined();
    expect(add).toHaveBeenCalledTimes(1);
    add.mockRestore();
  });

  it('useScreenPresence：出ている間だけ「出ている」と伝え、離れたら「離れた」と伝える', async () => {
    const report = jest.fn();
    function Probe() {
      useScreenPresence('S9');
      return null;
    }
    const view = await render(
      <ScreenPresenceContext.Provider value={report}>
        <Probe />
      </ScreenPresenceContext.Provider>,
    );
    expect(report.mock.calls).toEqual([['S9', true]]);
    await view.unmount();
    expect(report.mock.calls).toEqual([
      ['S9', true],
      ['S9', false],
    ]);
  });
});
