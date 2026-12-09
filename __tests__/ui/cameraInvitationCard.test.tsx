/**
 * U4 カメラの案内の枠（`src/ui/CameraInvitationCard.tsx`）。名前の頭の `V4U4-BR<番号>:` は、どの決まりの試験かを示す。
 * 見出し・iOS と Android の文・端末の設定の文・2 つのボタンの押し方・読み上げの名前と見出しの役・ボタンの大きさ・文を切らない。
 * 実機の読み上げ（VoiceOver・TalkBack）・文字を最大にしたときの見え方は、ここでは確かめられない（Build and Test の実機）。
 */
import { fireEvent, render, screen } from '@testing-library/react-native';
import { readFileSync } from 'fs';
import React from 'react';
import { join } from 'path';

import { CAMERA_INVITATION_TEXT } from '../../src/shell/screenTexts';
import { CameraInvitationCard, type CameraInvitationCardProps } from '../../src/ui/CameraInvitationCard';
import { MIN_TOUCH } from '../../src/ui/theme';

function setup(over: Partial<CameraInvitationCardProps> = {}) {
  const onUse = jest.fn();
  const onSkip = jest.fn();
  const props: CameraInvitationCardProps = { variant: 'ios', osHint: false, onUse, onSkip, ...over };
  return { onUse, onSkip, props };
}

describe('V4U4-BR5.1: 案内の枠の見せ方', () => {
  it('V4U4-BR5.1: 見出し「カメラのご案内」・説明・2 つのボタン（「カメラを使う」「今回は使わない」）が出る', async () => {
    const t = setup();
    await render(<CameraInvitationCard {...t.props} />);
    expect(screen.getByTestId('invitation-card')).toBeOnTheScreen();
    expect(screen.getByTestId('invitation-card-heading')).toHaveTextContent('カメラのご案内');
    expect(screen.getByTestId('invitation-card-body')).toBeOnTheScreen();
    expect(screen.getByTestId('invitation-card-use')).toHaveTextContent('カメラを使う');
    expect(screen.getByTestId('invitation-card-skip')).toHaveTextContent('今回は使わない');
  });

  it('V4U4-BR5.1: iOS の文と Android の文を分ける（見出しとボタンは同じ）', async () => {
    const ios = setup({ variant: 'ios' });
    const view = await render(<CameraInvitationCard {...ios.props} />);
    expect(screen.getByTestId('invitation-card-body')).toHaveTextContent(CAMERA_INVITATION_TEXT.bodyIos);
    await view.unmount();
    const android = setup({ variant: 'android' });
    await render(<CameraInvitationCard {...android.props} />);
    expect(screen.getByTestId('invitation-card-body')).toHaveTextContent(CAMERA_INVITATION_TEXT.bodyAndroid);
    expect(screen.getByTestId('invitation-card-heading')).toHaveTextContent('カメラのご案内');
    expect(screen.getByTestId('invitation-card-use')).toHaveTextContent('カメラを使う');
    expect(CAMERA_INVITATION_TEXT.bodyIos).not.toBe(CAMERA_INVITATION_TEXT.bodyAndroid);
  });

  it('V4U4-BR6.2: 端末の設定の文は、osHint が真のときだけ出る（偽のとき・既定では出ない）', async () => {
    const off = setup({ osHint: false });
    const view = await render(<CameraInvitationCard {...off.props} />);
    expect(screen.queryByTestId('invitation-card-os-hint')).toBeNull();
    await view.unmount();
    const on = setup({ osHint: true });
    await render(<CameraInvitationCard {...on.props} />);
    expect(screen.getByTestId('invitation-card-os-hint')).toHaveTextContent(/端末の設定で、カメラを許可してください/);
    // ボタンは変わらない（2 つのまま）
    expect(screen.getAllByRole('button')).toHaveLength(2);
  });
});

describe('V4U4-BR5.2: 2 つのボタンの押し方', () => {
  it('V4U4-BR5.2: 「カメラを使う」で onUse が 1 回（onSkip は呼ばれない）', async () => {
    const t = setup();
    await render(<CameraInvitationCard {...t.props} />);
    await fireEvent.press(screen.getByTestId('invitation-card-use'));
    expect(t.onUse).toHaveBeenCalledTimes(1);
    expect(t.onSkip).not.toHaveBeenCalled();
  });

  it('V4U4-BR5.3: 「今回は使わない」で onSkip が 1 回（onUse は呼ばれない）', async () => {
    const t = setup();
    await render(<CameraInvitationCard {...t.props} />);
    await fireEvent.press(screen.getByTestId('invitation-card-skip'));
    expect(t.onSkip).toHaveBeenCalledTimes(1);
    expect(t.onUse).not.toHaveBeenCalled();
  });
});

describe('V4U4-BR11.1: 読み上げ・大きさ・文を切らない', () => {
  it('V4U4-BR11.1: 見出しは「見出し」の役で読まれる。2 つのボタンは、ボタンの役で、ボタンの文字が読み上げの名前', async () => {
    const t = setup({ osHint: true });
    await render(<CameraInvitationCard {...t.props} />);
    expect(screen.getByRole('header', { name: 'カメラのご案内' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'カメラを使う' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: '今回は使わない' })).toBeOnTheScreen();
  });

  it('V4U4-BR11.1: 2 つのボタンは、押せる範囲が 44 pt 以上', async () => {
    const t = setup();
    await render(<CameraInvitationCard {...t.props} />);
    for (const id of ['invitation-card-use', 'invitation-card-skip']) {
      expect(screen.getByTestId(id)).toHaveStyle({ minHeight: MIN_TOUCH, minWidth: MIN_TOUCH });
    }
  });

  it('V4U4-BR11.1: 文を切る指定（numberOfLines）がない（文字を最大にしても切れない）。ファイルにも書かれていない', async () => {
    const t = setup({ osHint: true });
    await render(<CameraInvitationCard {...t.props} />);
    for (const id of ['invitation-card-heading', 'invitation-card-body', 'invitation-card-os-hint']) {
      expect(screen.getByTestId(id).props.numberOfLines).toBeUndefined();
    }
    const source = readFileSync(join(__dirname, '../../src/ui/CameraInvitationCard.tsx'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    expect(source).not.toMatch(/numberOfLines/);
  });

  it('V4U4-BR11.2: 映像・コマ・許可を頼む関数を扱わない（props は variant・osHint・onUse・onSkip だけ）', () => {
    const source = readFileSync(join(__dirname, '../../src/ui/CameraInvitationCard.tsx'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    for (const word of ['requestCameraPermission', 'vision-camera', 'useFrameOutput', 'getNativeBuffer']) expect(source).not.toContain(word);
  });
});
