/**
 * Apple の公式のボタン（`expo-apple-authentication` の `AppleAuthenticationButton`。NFR8.2。本人の決め：メッセージ 2e58c9c1）。
 * `kind` が `link` のときは `CONTINUE`、`restore` のときは `SIGN_IN`（0.3.1：S0・S9 とも `restore`。`link` は今は使わない）。**文（ボタンの文字）は自分で書かない**（システムが端末の言葉で出す）。
 * 変えるのは、角の丸みと大きさだけ（Google のボタンと同じ高さ・同じ幅・同じ角の丸み。`PROVIDER_BUTTON_*`）。色の種類は、白地に合う `BLACK`。
 * 公式のボタンは「押せない」状態を持たない。押せないとき（pending・待つ間）は、薄く表示し、指を受けず（`pointerEvents="none"`）、
 * 押されても何もしない（`onPress` の中でも見る）。iOS 以外では出さない（呼び手が providers で決める）。
 * 端末の部品は、使うときまで読み込む（Jest・Android で読み込まない）。
 */
import React from 'react';
import { StyleSheet, View } from 'react-native';

import { PROVIDER_BUTTON_HEIGHT, PROVIDER_BUTTON_RADIUS } from './theme';

export type AppleButtonKind = 'link' | 'restore';

type AppleModule = typeof import('expo-apple-authentication');

export type AppleButtonProps = {
  kind: AppleButtonKind;
  disabled?: boolean;
  onPress: () => void;
  testID: string;
};

export function AppleButton({ kind, disabled = false, onPress, testID }: AppleButtonProps) {
  const Apple = require('expo-apple-authentication') as AppleModule;
  return (
    <View
      testID={testID}
      style={[styles.box, disabled && styles.boxDisabled]}
      pointerEvents={disabled ? 'none' : 'auto'}
      accessibilityState={{ disabled }}
    >
      <Apple.AppleAuthenticationButton
        buttonType={kind === 'link' ? Apple.AppleAuthenticationButtonType.CONTINUE : Apple.AppleAuthenticationButtonType.SIGN_IN}
        buttonStyle={Apple.AppleAuthenticationButtonStyle.BLACK}
        cornerRadius={PROVIDER_BUTTON_RADIUS}
        style={styles.button}
        onPress={() => {
          if (!disabled) onPress();
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  box: { width: '100%' },
  boxDisabled: { opacity: 0.4 },
  button: { width: '100%', height: PROVIDER_BUTTON_HEIGHT },
});
