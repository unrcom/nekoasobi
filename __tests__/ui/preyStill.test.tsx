/**
 * 段の止まった絵（`src/ui/PreyStill.tsx`。U3。BR1.5・NFR1.2・NFR7.1）：種類・背景ごとに 1 回だけ作る・同じ種類の 2 枚で作る回数 1・
 * 背景が変わったら作り直す（戻したら作り直さない）・作れないとき頭の文字・読み上げの対象外・描き直しで作り直さない。
 * `drawStill`（`src/prey/engine/drawStill.ts`）は、呼んだ数を数えられる差しかえ（`jest.fn`）にする。Skia の部品は、`__tests__/setup.ts` の置き換え（何も描かない）。
 */
import { render, screen } from '@testing-library/react-native';
import React from 'react';

import { drawStill } from '../../src/prey/engine/drawStill';
import { clearStillCache, PreyStill, STILL_SIZE, stillCacheSize } from '../../src/ui/PreyStill';

jest.mock('../../src/prey/engine/drawStill', () => ({ drawStill: jest.fn() }));

const drawMock = drawStill as unknown as jest.Mock;
let made = 0;

beforeEach(() => {
  clearStillCache();
  drawMock.mockReset();
  made = 0;
  drawMock.mockImplementation(() => ({ __picture: `still-${(made += 1)}` }));
});

describe('V4U3-BR1.5: 止まった絵は、種類・背景ごとに 1 回だけ作る', () => {
  it('V4U3-BR1.5: 1 枚出すと drawStill は 1 回。固定の四角（STILL_SIZE の正方形）・倍率 1 で呼ぶ', async () => {
    await render(<PreyStill kindId="mouse" name="ネズミ" background="dark" testID="s" />);
    expect(drawMock).toHaveBeenCalledTimes(1);
    expect(drawMock).toHaveBeenCalledWith({ kindId: 'mouse', boxWidth: STILL_SIZE, boxHeight: STILL_SIZE, background: 'dark', sizeScale: 1 });
    expect(screen.getByTestId('s-canvas', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByTestId('s-letter', { includeHiddenElements: true })).toBeNull();
  });

  it('V4U3-NFR1.2: 同じ種類の 2 枚（同じ背景）で、drawStill の呼び数は 1 回。別の種類を足すと 2 回', async () => {
    await render(
      <>
        <PreyStill kindId="mouse" name="ネズミ" background="dark" testID="a" />
        <PreyStill kindId="mouse" name="ネズミ" background="dark" testID="b" />
      </>,
    );
    expect(drawMock).toHaveBeenCalledTimes(1);
    await render(<PreyStill kindId="bird" name="小鳥" background="dark" testID="c" />);
    expect(drawMock).toHaveBeenCalledTimes(2);
    expect(stillCacheSize()).toBe(2);
  });

  it('V4U3-NFR1.2: 描き直し（props が変わる再描画・親の再描画）では、作り直さない。同じ絵が出続ける', async () => {
    const view = await render(<PreyStill kindId="mouse" name="ネズミ" background="dark" testID="s" />);
    for (let i = 0; i < 3; i += 1) await view.rerender(<PreyStill kindId="mouse" name={`ネズミ${i}`} background="dark" testID="s" />);
    expect(drawMock).toHaveBeenCalledTimes(1);
  });

  it('V4U3-NFR1.2: 14 段ぶん（7 種類を 2 回ずつ）出しても、絵は 7 枚。drawStill は 7 回', async () => {
    const kinds = ['string', 'tail', 'teaser', 'mouse', 'bird', 'ball', 'kedama'];
    await render(
      <>
        {[...kinds, ...kinds].map((k, i) => (
          <PreyStill key={i} kindId={k} name={k} background="light" testID={`s${i}`} />
        ))}
      </>,
    );
    expect(drawMock).toHaveBeenCalledTimes(7);
    expect(stillCacheSize()).toBe(7);
  });

  it('V4U3-BR1.5: 背景が変わったら、その背景の絵を作り直す。前の背景に戻したら、持っている絵を使う（作り直さない）', async () => {
    const view = await render(<PreyStill kindId="mouse" name="ネズミ" background="dark" testID="s" />);
    expect(drawMock).toHaveBeenCalledTimes(1);
    await view.rerender(<PreyStill kindId="mouse" name="ネズミ" background="light" testID="s" />);
    expect(drawMock).toHaveBeenCalledTimes(2);
    expect(drawMock).toHaveBeenLastCalledWith(expect.objectContaining({ kindId: 'mouse', background: 'light' }));
    await view.rerender(<PreyStill kindId="mouse" name="ネズミ" background="dark" testID="s" />);
    expect(drawMock).toHaveBeenCalledTimes(2);
  });

  it('V4U3-BR1.5: 画面を離れて（部品が消えて）また出しても、持っている絵を使う（表はモジュールの持ち物）', async () => {
    const first = await render(<PreyStill kindId="mouse" name="ネズミ" background="dark" testID="s" />);
    await first.unmount();
    await render(<PreyStill kindId="mouse" name="ネズミ" background="dark" testID="s" />);
    expect(drawMock).toHaveBeenCalledTimes(1);
  });
});

describe('V4U3-BR1.5: 絵が作れないとき、種類の名前の頭の文字を出す', () => {
  it('V4U3-BR1.5: drawStill が null を返したら、頭の文字（ネズミ → ネ）。絵の四角は出さない', async () => {
    drawMock.mockReset();
    drawMock.mockReturnValue(null);
    await render(<PreyStill kindId="mouse" name="ネズミ" background="dark" testID="s" />);
    expect(screen.getByTestId('s-letter', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByText('ネ', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByTestId('s-canvas', { includeHiddenElements: true })).toBeNull();
  });

  it('V4U3-BR1.5: drawStill が投げても、画面は落ちず、頭の文字を出す。作れなかったことも持つ（何度も作り直さない）', async () => {
    drawMock.mockReset();
    drawMock.mockImplementation(() => {
      throw new Error('drawStill failed');
    });
    const view = await render(<PreyStill kindId="mouse" name="ネズミ" background="dark" testID="s" />);
    expect(screen.getByTestId('s-letter', { includeHiddenElements: true })).toBeTruthy();
    await view.rerender(<PreyStill kindId="mouse" name="ネズミ" background="dark" testID="s2" />);
    expect(drawMock).toHaveBeenCalledTimes(1);
  });

  it('V4U3-BR1.5: 名前が空の文字のときも投げない（頭の文字は空）。作れたかどうかは、種類・背景ごとに別々に持つ', async () => {
    drawMock.mockReset();
    drawMock.mockImplementation(({ kindId }: { kindId: string }) => (kindId === 'mouse' ? null : { __picture: 'ok' }));
    await render(
      <>
        <PreyStill kindId="mouse" name="" background="dark" testID="m" />
        <PreyStill kindId="bird" name="小鳥" background="dark" testID="b" />
      </>,
    );
    expect(screen.getByTestId('m-letter', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.getByTestId('b-canvas', { includeHiddenElements: true })).toBeTruthy();
    expect(screen.queryByTestId('b-letter', { includeHiddenElements: true })).toBeNull();
  });
});

describe('V4U3-NFR7.1: 絵は飾り。読み上げの対象から外す', () => {
  it('V4U3-NFR7.1: 絵のときも頭の文字のときも、読み上げの木から外れ、触れない', async () => {
    const view = await render(<PreyStill kindId="mouse" name="ネズミ" background="dark" testID="s" />);
    const hidden = (id: string) => screen.getByTestId(id, { includeHiddenElements: true }).props;
    expect(hidden('s').accessibilityElementsHidden).toBe(true);
    expect(hidden('s').importantForAccessibility).toBe('no-hide-descendants');
    expect(hidden('s').accessible).toBe(false);
    expect(hidden('s').pointerEvents).toBe('none');
    // 通常の検索（読み上げの木）では、絵は見つからない
    expect(screen.queryByTestId('s')).toBeNull();
    drawMock.mockReset();
    drawMock.mockReturnValue(null);
    await view.rerender(<PreyStill kindId="bird" name="小鳥" background="dark" testID="t" />);
    expect(screen.queryByTestId('t')).toBeNull();
    expect(screen.getByTestId('t', { includeHiddenElements: true }).props.accessibilityElementsHidden).toBe(true);
  });
});
