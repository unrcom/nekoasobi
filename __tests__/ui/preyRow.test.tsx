/**
 * S7 の行（`src/ui/PreyRow.tsx`。LC3）：役割・読み上げ・読み込み中・文字を大きくしたとき・押したときの呼び出し。props だけを受ける（AppState を読まない）。
 */
import { fireEvent, render, screen } from '@testing-library/react-native';
import React from 'react';
import { useWindowDimensions } from 'react-native';

import { createSetupLog } from '../../src/preySetup/setupLog';
import { PreyRow, type PreyRowProps } from '../../src/ui/PreyRow';
import { resetRig } from '../helpers/u9/previewRig';

jest.mock('react-native-reanimated', () => require('../helpers/u9/previewRig').reanimatedMock());
jest.mock('react-native-worklets', () => require('../helpers/u9/previewRig').workletsMock());
jest.mock('../../src/prey/engine/world', () => require('../helpers/u9/previewRig').worldModuleMock());
jest.mock('../../src/prey/engine/drawWorld', () => require('../helpers/u9/previewRig').drawWorldModuleMock());
jest.mock('../../src/prey/engine/drawStill', () => require('../helpers/u9/previewRig').drawStillModuleMock());

beforeEach(() => resetRig());
afterEach(() => jest.restoreAllMocks());

const props = (over: Partial<PreyRowProps> = {}): PreyRowProps => ({
  kindId: 'mouse',
  name: 'ネズミ',
  selected: true,
  count: 3,
  intervalSec: 12,
  spreadSec: 5,
  sizeScale: 1,
  speedScale: 1,
  background: 'dark',
  loading: false,
  token: 0,
  visible: false,
  reduceMotion: false,
  log: createSetupLog({ warn: () => undefined, error: () => undefined }),
  onToggle: jest.fn(),
  onOpenSettings: jest.fn(),
  ...over,
});

describe('U9 FT-ROW: S7 の行（PreyRow）', () => {
  it('U9 FT-ROW-1: 左は checkbox（checked）・「設定」は button。読み上げは「ネズミ、選んでいます、3 匹、12 秒 ± 5 秒」・「ネズミの設定」', async () => {
    await render(<PreyRow {...props()} />);
    const toggle = screen.getByTestId('prey-row-mouse-toggle');
    expect(toggle.props.accessibilityRole).toBe('checkbox');
    expect(toggle.props.accessibilityState).toMatchObject({ checked: true, disabled: false });
    expect(toggle.props.accessibilityLabel).toBe('ネズミ、選んでいます、3 匹、12 秒 ± 5 秒');
    const settings = screen.getByTestId('prey-row-mouse-settings');
    expect(settings.props.accessibilityRole).toBe('button');
    expect(settings.props.accessibilityLabel).toBe('ネズミの設定');
  });

  it('U9 FT-ROW-2: 選んでいない行は「ネズミ、選んでいません」。数と間は出さない', async () => {
    await render(<PreyRow {...props({ selected: false })} />);
    expect(screen.getByTestId('prey-row-mouse-toggle').props.accessibilityLabel).toBe('ネズミ、選んでいません');
    expect(screen.queryByTestId('prey-row-mouse-summary')).toBeNull();
  });

  it('U9 FT-ROW-3: 読み込み中は、名前だけ。チェックボックスと「設定」を押せない', async () => {
    const p = props({ loading: true });
    await render(<PreyRow {...p} />);
    expect(screen.getByTestId('prey-row-mouse-toggle').props.accessibilityLabel).toBe('ネズミ');
    expect(screen.getByTestId('prey-row-mouse-toggle').props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(screen.getByTestId('prey-row-mouse-toggle'));
    await fireEvent.press(screen.getByTestId('prey-row-mouse-settings'));
    expect(p.onToggle).not.toHaveBeenCalled();
    expect(p.onOpenSettings).not.toHaveBeenCalled();
  });

  it('U9 FT-ROW-4: 行の左を押すと onToggle、「設定」を押すと onOpenSettings（それぞれ 1 回）', async () => {
    const p = props();
    await render(<PreyRow {...p} />);
    await fireEvent.press(screen.getByTestId('prey-row-mouse-toggle'));
    expect(p.onToggle).toHaveBeenCalledTimes(1);
    expect(p.onOpenSettings).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('prey-row-mouse-settings'));
    expect(p.onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it('U9 FT-ROW-5: 見本は 44 pt 四方で、読み上げから外れる。行の高さは 56 pt 以上', async () => {
    await render(<PreyRow {...props()} />);
    const preview = screen.getByTestId('prey-row-mouse-preview-canvas', { includeHiddenElements: true });
    expect(preview.props.style).toEqual(expect.arrayContaining([expect.objectContaining({ width: 44, height: 44 })]));
    expect(screen.getByTestId('prey-row-mouse-preview', { includeHiddenElements: true }).props.accessibilityElementsHidden).toBe(true);
    expect(screen.getByTestId('prey-row-mouse').props.style).toMatchObject({ minHeight: 56 });
  });

  it('U9 FT-ROW-6: 文字を大きくしているとき（fontScale 1.5）は、数と間を名前の下に回す（横並びの行にしない）', async () => {
    const dims = jest.requireActual('react-native').useWindowDimensions;
    expect(typeof dims).toBe('function');
    jest.spyOn(require('react-native'), 'useWindowDimensions').mockReturnValue({ width: 390, height: 844, scale: 3, fontScale: 1.5 });
    await render(<PreyRow {...props()} />);
    const texts = screen.getByTestId('prey-row-mouse-summary').parent!;
    const style = JSON.stringify(texts.props.style);
    expect(style).not.toContain('"flexDirection":"row"');
    void useWindowDimensions;
  });
});
