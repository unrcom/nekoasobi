/**
 * 種類の一覧（`src/ui/PreyKindPicker.tsx`。U3。BR1.4・BR1.8・BR4.2・NFR7.3）：7 種類を出す・同じ種類も選べる・いまの種類に印・選ぶと閉じる（親が閉じる）・
 * 閉じるボタンと戻る操作で閉じる・開いたとき読み上げる。`drawStill` は本物（Skia の部品は `__tests__/setup.ts` の置き換え）。
 */
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import React, { useState } from 'react';

import { PREY_KINDS } from '../../src/prey/kinds';
import { AnnouncerProvider, createAnnouncer } from '../../src/ui/announcer';
import { PreyKindPicker, type PreyKindPickerProps } from '../../src/ui/PreyKindPicker';
import { clearStillCache } from '../../src/ui/PreyStill';

beforeEach(() => clearStillCache());

function setup() {
  const spoken: string[] = [];
  const announcer = createAnnouncer({ speak: (t) => void spoken.push(t) });
  const onSelect = jest.fn();
  const onClose = jest.fn();
  const base: PreyKindPickerProps = { visible: true, currentKindId: null, background: 'dark', onSelect, onClose, testID: 'picker' };
  const tree = (p: Partial<PreyKindPickerProps> = {}) => (
    <AnnouncerProvider announcer={announcer}>
      <PreyKindPicker {...base} {...p} />
    </AnnouncerProvider>
  );
  return { spoken, onSelect, onClose, tree };
}

describe('V4U3-BR1.4: 7 種類を、PREY_KINDS の順に、絵と名前で出す', () => {
  it('V4U3-BR1.4: 行が 7 つ。並びは PREY_KINDS の順。名前が出ている', async () => {
    const t = setup();
    await render(t.tree());
    expect(PREY_KINDS).toHaveLength(7);
    const rows = screen.getAllByTestId(/^picker-row-/);
    expect(rows.map((r) => r.props.testID)).toEqual(PREY_KINDS.map((k) => `picker-row-${k.id}`));
    for (const kind of PREY_KINDS) expect(screen.getByText(kind.name)).toBeTruthy();
  });

  it('V4U3-BR1.5: どの行にも、止まった絵が出る（本物の drawStill が絵を返す。頭の文字の代わりになっていない）。絵は読み上げから外れている', async () => {
    const t = setup();
    await render(t.tree());
    for (const kind of PREY_KINDS) {
      expect(screen.getByTestId(`picker-still-${kind.id}-canvas`, { includeHiddenElements: true })).toBeTruthy();
      expect(screen.queryByTestId(`picker-still-${kind.id}-letter`, { includeHiddenElements: true })).toBeNull();
      expect(screen.getByTestId(`picker-still-${kind.id}`, { includeHiddenElements: true }).props.accessibilityElementsHidden).toBe(true);
    }
  });

  it('V4U3-BR1.4: すでに入っている種類（いまの種類）も省かない。印を付けても 7 つのまま', async () => {
    const t = setup();
    await render(t.tree({ currentKindId: 'mouse' }));
    expect(screen.getAllByTestId(/^picker-row-/)).toHaveLength(7);
  });

  it('V4U3-BR4.2: 見出しは「種類を選んでください」（見出しとして読む）。閉じるボタンがある', async () => {
    const t = setup();
    await render(t.tree());
    expect(screen.getByTestId('picker-title').props.accessibilityRole).toBe('header');
    expect(screen.getByText('種類を選んでください')).toBeTruthy();
    expect(screen.getByTestId('picker-close').props.accessibilityLabel).toBe('閉じる');
  });

  it('V4U3-BR1.8: 開いていない（visible が偽）ときは、何も出さない', async () => {
    const t = setup();
    await render(t.tree({ visible: false }));
    expect(screen.queryAllByTestId(/^picker-row-/)).toHaveLength(0);
    expect(screen.queryByTestId('picker-close')).toBeNull();
  });
});

describe('V4U3-BR1.4: いまの種類に印を付ける・同じ種類も選べる', () => {
  it('V4U3-BR1.4: いまの種類の行だけに、「いまの種類」の文字・selected の印・読み上げの「、いまの種類」が付く', async () => {
    const t = setup();
    await render(t.tree({ currentKindId: 'bird' }));
    const current = screen.getByTestId('picker-row-bird');
    expect(current.props.accessibilityState).toEqual({ selected: true });
    expect(current.props.accessibilityLabel).toBe('小鳥、いまの種類');
    expect(screen.getAllByTestId('picker-current')).toHaveLength(1);
    for (const kind of PREY_KINDS.filter((k) => k.id !== 'bird')) {
      const row = screen.getByTestId(`picker-row-${kind.id}`);
      expect(row.props.accessibilityState).toEqual({ selected: false });
      expect(row.props.accessibilityLabel).toBe(kind.name);
    }
  });

  it('V4U3-BR1.8: 「段を足す」から開いたとき（currentKindId が null）は、どの行にも印が付かない', async () => {
    const t = setup();
    await render(t.tree({ currentKindId: null }));
    expect(screen.queryByTestId('picker-current')).toBeNull();
    for (const kind of PREY_KINDS) expect(screen.getByTestId(`picker-row-${kind.id}`).props.accessibilityState).toEqual({ selected: false });
  });

  it('V4U3-BR1.4: いまの種類と同じ種類を選んでも、onSelect が呼ばれる（同じ種類を 2 回入れられる。保存するかは親が決める）', async () => {
    const t = setup();
    await render(t.tree({ currentKindId: 'mouse' }));
    await fireEvent.press(screen.getByTestId('picker-row-mouse'));
    expect(t.onSelect).toHaveBeenCalledTimes(1);
    expect(t.onSelect).toHaveBeenCalledWith('mouse');
    expect(t.onClose).not.toHaveBeenCalled();
  });

  it('V4U3-BR1.8: 違う種類を選ぶと、その種類の id で onSelect が呼ばれる（7 種類のどれでも）', async () => {
    for (const kind of PREY_KINDS) {
      const t = setup();
      const view = await render(t.tree({ currentKindId: 'mouse' }));
      await fireEvent.press(screen.getByTestId(`picker-row-${kind.id}`));
      expect({ id: kind.id, calls: t.onSelect.mock.calls }).toEqual({ id: kind.id, calls: [[kind.id]] });
      await view.unmount();
    }
  });
});

describe('V4U3-BR1.8: 選ぶと閉じる・閉じるボタン・戻る操作の 3 つの道', () => {
  /** 親の役：選んだら閉じる（visible を偽にする）。閉じる道の 2 つでも閉じる */
  function Host({ onSelect, onClose }: { onSelect: (id: string) => void; onClose: () => void }) {
    const [visible, setVisible] = useState(true);
    return (
      <PreyKindPicker
        visible={visible}
        currentKindId={null}
        background="dark"
        onSelect={(id) => {
          onSelect(id);
          setVisible(false);
        }}
        onClose={() => {
          onClose();
          setVisible(false);
        }}
        testID="picker"
      />
    );
  }

  it('V4U3-BR1.8: 道 1「選ぶ」：onSelect が 1 回。親が閉じて、一覧が消える。onClose は呼ばれない', async () => {
    const onSelect = jest.fn();
    const onClose = jest.fn();
    await render(<Host onSelect={onSelect} onClose={onClose} />);
    await fireEvent.press(screen.getByTestId('picker-row-ball'));
    expect(onSelect).toHaveBeenCalledWith('ball');
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.queryAllByTestId(/^picker-row-/)).toHaveLength(0);
  });

  it('V4U3-BR1.8: 道 2「閉じるボタン」：onClose が 1 回。何も選ばれない。一覧が消える', async () => {
    const onSelect = jest.fn();
    const onClose = jest.fn();
    await render(<Host onSelect={onSelect} onClose={onClose} />);
    await fireEvent.press(screen.getByTestId('picker-close'));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.queryAllByTestId(/^picker-row-/)).toHaveLength(0);
  });

  it('V4U3-BR1.8: 道 3「端末の戻る操作」（Modal の onRequestClose）：onClose が 1 回。何も選ばれない。一覧が消える', async () => {
    const onSelect = jest.fn();
    const onClose = jest.fn();
    await render(<Host onSelect={onSelect} onClose={onClose} />);
    const modal = screen.getByTestId('picker', { includeHiddenElements: true });
    expect(typeof modal.props.onRequestClose).toBe('function');
    await act(async () => {
      modal.props.onRequestClose();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.queryAllByTestId(/^picker-row-/)).toHaveLength(0);
  });

  it('V4U3-BR1.8: 続けて 2 回押されても、onSelect は 1 回だけ（段が 2 つ足されない）。開き直すと、また選べる', async () => {
    const t = setup();
    const view = await render(t.tree());
    await fireEvent.press(screen.getByTestId('picker-row-mouse'));
    await fireEvent.press(screen.getByTestId('picker-row-bird'));
    expect(t.onSelect).toHaveBeenCalledTimes(1);
    expect(t.onSelect).toHaveBeenCalledWith('mouse');
    await view.rerender(t.tree({ visible: false }));
    await view.rerender(t.tree({ visible: true }));
    await fireEvent.press(screen.getByTestId('picker-row-bird'));
    expect(t.onSelect).toHaveBeenCalledTimes(2);
    expect(t.onSelect).toHaveBeenLastCalledWith('bird');
  });
});

describe('V4U3-NFR7.3: 開いたとき「種類を選んでください」を読み上げる', () => {
  it('V4U3-NFR7.3: 開いたとき 1 回。再描画（印が変わるだけ）では読み直さない', async () => {
    const t = setup();
    const view = await render(t.tree());
    expect(t.spoken).toEqual(['種類を選んでください']);
    await view.rerender(t.tree({ currentKindId: 'mouse' }));
    expect(t.spoken).toEqual(['種類を選んでください']);
  });

  it('V4U3-NFR7.3: 開いていないときは読まない。閉じてまた開くと、もう 1 回読む', async () => {
    const t = setup();
    const view = await render(t.tree({ visible: false }));
    expect(t.spoken).toEqual([]);
    await view.rerender(t.tree({ visible: true }));
    expect(t.spoken).toEqual(['種類を選んでください']);
    await view.rerender(t.tree({ visible: false }));
    await view.rerender(t.tree({ visible: true }));
    expect(t.spoken).toEqual(['種類を選んでください', '種類を選んでください']);
  });
});
