/**
 * 押せない理由を読むボタン（`src/ui/ReasonButton.tsx`。U3。BR1.3・BR1.8・BR1.10・BR4.2・NFR7.1・NFR7.2）：
 * 押せるとき関数が呼ばれる・押せないとき理由が読まれ関数は呼ばれない・押せない状態を伝える・ボタンの大きさ・押せなくなったあとの動き。
 */
import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { StyleSheet } from 'react-native';

import { AnnouncerProvider, createAnnouncer } from '../../src/ui/announcer';
import { ReasonButton, type ReasonButtonProps } from '../../src/ui/ReasonButton';
import { MIN_TOUCH } from '../../src/ui/theme';

function setup(over: Partial<ReasonButtonProps> = {}, active = true) {
  const spoken: string[] = [];
  const announcer = createAnnouncer({ speak: (t) => void spoken.push(t), initialActive: active });
  const onPress = jest.fn();
  const base: ReasonButtonProps = {
    label: '上へ',
    onPress,
    allowed: true,
    reason: '1 番目なので、上へ動かせません',
    testID: 'btn',
    ...over,
  };
  const tree = (p: Partial<ReasonButtonProps> = {}) => (
    <AnnouncerProvider announcer={announcer}>
      <ReasonButton {...base} {...p} />
    </AnnouncerProvider>
  );
  return { spoken, onPress, tree, announcer };
}

describe('V4U3-BR1.10: 押せる・押せないで、押したときの動きが変わる', () => {
  it('V4U3-BR1.10: 押せるとき、押すと onPress が 1 回呼ばれ、何も読まれない', async () => {
    const t = setup();
    await render(t.tree());
    await fireEvent.press(screen.getByTestId('btn'));
    expect(t.onPress).toHaveBeenCalledTimes(1);
    expect(t.spoken).toEqual([]);
  });

  it('V4U3-BR1.10: 押せないとき、押すと理由が読まれ、onPress は呼ばれない。押すたびに読む（2 回押すと 2 回）', async () => {
    const t = setup({ allowed: false });
    await render(t.tree());
    await fireEvent.press(screen.getByTestId('btn'));
    await fireEvent.press(screen.getByTestId('btn'));
    expect(t.onPress).not.toHaveBeenCalled();
    expect(t.spoken).toEqual(['1 番目なので、上へ動かせません', '1 番目なので、上へ動かせません']);
  });

  it('V4U3-BR1.8: 押せないとき、押せないボタンも押せる形のまま（Pressable が止まっていない）。「段を足す」の理由もこの道で読まれる', async () => {
    const t = setup({ label: '段を足す', allowed: false, reason: '順番は 14 段までです' });
    await render(t.tree());
    const button = screen.getByTestId('btn');
    expect(button.props.accessibilityState.disabled).toBe(true);
    // Pressable の `disabled` を付けると、押しても何も起きない（今の Button と同じ）。付けていないので、押すと理由が読まれる
    await fireEvent.press(button);
    expect(t.spoken).toEqual(['順番は 14 段までです']);
  });

  it('V4U3-BR1.10: 理由が空の文字のときは、何も読まない（読み込み中など、理由がないとき）。onPress も呼ばれない', async () => {
    const t = setup({ allowed: false, reason: '' });
    await render(t.tree());
    await fireEvent.press(screen.getByTestId('btn'));
    expect(t.spoken).toEqual([]);
    expect(t.onPress).not.toHaveBeenCalled();
  });
});

describe('V4U3-NFR7.1: 押せない状態を、読み上げに伝える', () => {
  it('V4U3-NFR7.1: 押せるとき：役割は button・disabled は false・「押せません」の補いはない。名前は label', async () => {
    const t = setup();
    await render(t.tree());
    const button = screen.getByTestId('btn');
    expect(button.props.accessibilityRole).toBe('button');
    expect(button.props.accessibilityState).toEqual({ disabled: false });
    expect(button.props.accessibilityHint).toBeUndefined();
    expect(button.props.accessibilityLabel).toBe('上へ');
  });

  it('V4U3-NFR7.1: 押せないとき：disabled は true・補いは「押せません」。読み上げの名前は渡した accessibilityLabel（段の番号つき）', async () => {
    const t = setup({ allowed: false, accessibilityLabel: '1 番目の段、上へ' });
    await render(t.tree());
    const button = screen.getByTestId('btn');
    expect(button.props.accessibilityState).toEqual({ disabled: true });
    expect(button.props.accessibilityHint).toBe('押せません');
    expect(button.props.accessibilityLabel).toBe('1 番目の段、上へ');
  });

  it('V4U3-NFR7.1: 押せなくなったあとの動き：押せる → 押せない に変わると、同じボタンのまま、押すと理由を読む（古い onPress を呼ばない）', async () => {
    const t = setup();
    const view = await render(t.tree());
    await fireEvent.press(screen.getByTestId('btn'));
    expect(t.onPress).toHaveBeenCalledTimes(1);
    await view.rerender(t.tree({ allowed: false }));
    await fireEvent.press(screen.getByTestId('btn'));
    expect(t.onPress).toHaveBeenCalledTimes(1);
    expect(t.spoken).toEqual(['1 番目なので、上へ動かせません']);
    await view.rerender(t.tree({ allowed: true }));
    await fireEvent.press(screen.getByTestId('btn'));
    expect(t.onPress).toHaveBeenCalledTimes(2);
  });

  it('V4U3-NFR7.1: アプリが前面でないとき、押せないボタンの理由は読まずに捨てる（押した本人は前面にいるので、ためない）', async () => {
    const t = setup({ allowed: false }, false);
    await render(t.tree());
    await fireEvent.press(screen.getByTestId('btn'));
    expect(t.spoken).toEqual([]);
  });
});

describe('V4U3-NFR7.2: 押せる大きさ・文字を切らない', () => {
  it('V4U3-NFR7.2: 押せるときも押せないときも、高さ・幅が 44 pt（MIN_TOUCH）以上', async () => {
    const t = setup();
    const view = await render(t.tree());
    for (const allowed of [true, false]) {
      await view.rerender(t.tree({ allowed }));
      const style = StyleSheet.flatten(screen.getByTestId('btn').props.style as never) as { minHeight: number; minWidth: number };
      expect({ allowed, minHeight: style.minHeight >= MIN_TOUCH, minWidth: style.minWidth >= MIN_TOUCH }).toEqual({
        allowed,
        minHeight: true,
        minWidth: true,
      });
    }
  });

  it('V4U3-NFR7.2: 長い名前でも、文字を切る指定（numberOfLines）を付けない', async () => {
    const t = setup({ label: 'とても長い名前のボタンの文字がここに入っても切れない' });
    await render(t.tree());
    const text = screen.getByText('とても長い名前のボタンの文字がここに入っても切れない');
    expect(text.props.numberOfLines).toBeUndefined();
  });
});
