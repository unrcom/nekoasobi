/**
 * ホーム画面の版表示（appVersionLabel）を3秒以内に7回タップすると、確かめ用の表示
 * （コマ数・カメラの状態）のオン・オフが切り替わる隠し操作（v0.2 ループバック1）。
 * これまでのビルド時の環境変数（EXPO_PUBLIC_CAMERA_PROBE・EXPO_PUBLIC_FPS_METER）に代わる。
 * タップの見た目は変えない（版表示は普通のテキストのまま。誤操作で切り替わっても実害がない
 * 開発者向けの表示なので、確認のダイアログは出さない）。
 */
import React, { useRef } from 'react';
import { Pressable, Text, type StyleProp, type TextStyle } from 'react-native';

/** この回数、3秒以内にタップすると切り替わる。 */
export const HIDDEN_TOGGLE_TAP_COUNT = 7;
/** タップの間隔がこれを超えたら、回数を数え直す。 */
export const HIDDEN_TOGGLE_WINDOW_MS = 3000;

type Props = {
  label: string;
  onToggle: () => void;
  style?: StyleProp<TextStyle>;
  testID: string;
};

export function HiddenDebugToggle({ label, onToggle, style, testID }: Props) {
  const tapCountRef = useRef(0);
  const firstTapAtRef = useRef(0);

  function handlePress() {
    const now = Date.now();
    if (now - firstTapAtRef.current > HIDDEN_TOGGLE_WINDOW_MS) {
      tapCountRef.current = 0;
      firstTapAtRef.current = now;
    }
    tapCountRef.current += 1;
    if (tapCountRef.current >= HIDDEN_TOGGLE_TAP_COUNT) {
      tapCountRef.current = 0;
      onToggle();
    }
  }

  return (
    <Pressable onPress={handlePress} testID={testID} accessibilityLabel={label}>
      <Text style={style}>{label}</Text>
    </Pressable>
  );
}
