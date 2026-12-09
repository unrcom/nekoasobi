/**
 * 押せない理由を読むボタン（ReasonButton。U3。BR1.3・BR1.8・BR1.10・BR4.2・NFR7.1）。
 * 今の `Button` は、`disabled` だと押しても何も起きない。この部品は、押せないときも押せる（Pressable は止めない）ままにして、
 * 押すと「理由の文」を読み上げる（`useAnnounceEach`。押すたびに読む）。見た目は押せない色、読み上げは「押せません」の補いと
 * `accessibilityState.disabled`（押せない状態を伝える）。押せるときは、ふつうのボタン（`onPress` を呼ぶ）。
 * 押せるか（`allowed`）と理由の文（`reason`）は、親から受け取る。ここでは計算しない（BR1.7）。`reason` が空の文字のときは、何も読まない。
 * 押せる大きさは 44 pt 以上（`MIN_TOUCH`）。文字は切らない（折り返す。NFR7.2）。`Button`（`controls.tsx`）は変えていない。
 */
import React from 'react';
import { Pressable, StyleSheet, Text, type StyleProp, type ViewStyle } from 'react-native';

import { ORDER_TEXT } from '../preySetup/orderTexts';
import { useAnnounceEach } from './announcer';
import { colors, fontSize, MIN_TOUCH, spacing } from './theme';

export type ReasonButtonVariant = 'primary' | 'secondary' | 'dangerOutline';

export type ReasonButtonProps = {
  /** ボタンの文字 */
  label: string;
  /** 読み上げの名前（なければ `label`）。同じ文字のボタンが並ぶとき、段の番号を頭に付けるため */
  accessibilityLabel?: string;
  /** 押せるとき押したら呼ぶ */
  onPress: () => void;
  /** 押せるか（親が U1 の `check` などの答えで決めて渡す） */
  allowed: boolean;
  /** 押せないとき、押したら読み上げる理由の文。空なら読まない（読み込み中など、理由がないとき） */
  reason: string;
  testID: string;
  /** primary＝黒地／secondary＝白地に枠／dangerOutline＝赤い文字と枠（「消す」） */
  variant?: ReasonButtonVariant;
  style?: StyleProp<ViewStyle>;
  /** フォーカスを移す先にするとき（`useFocusOn`）の ref */
  buttonRef?: React.RefObject<unknown>;
};

export function ReasonButton({
  label,
  accessibilityLabel,
  onPress,
  allowed,
  reason,
  testID,
  variant = 'secondary',
  style,
  buttonRef,
}: ReasonButtonProps) {
  const sayEach = useAnnounceEach();
  const handlePress = () => {
    if (allowed) {
      onPress();
      return;
    }
    // 押せない：何も変えず、理由を読む（読み上げの関数が投げても、ここでは投げない。`sayEach` が受け止める）
    if (reason) sayEach(reason);
  };
  const filled = variant === 'primary';
  return (
    <Pressable
      ref={buttonRef as never}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={allowed ? undefined : ORDER_TEXT.blockedHint}
      accessibilityState={{ disabled: !allowed }}
      onPress={handlePress}
      testID={testID}
      style={({ pressed }) => [
        styles.button,
        variant === 'primary' && styles.primary,
        variant === 'secondary' && styles.secondary,
        variant === 'dangerOutline' && styles.dangerOutline,
        !allowed && (filled ? styles.inactiveFilled : styles.inactiveOutline),
        pressed && allowed && styles.pressed,
        style,
      ]}
    >
      <Text
        style={[
          styles.text,
          filled ? styles.filledText : styles.outlineText,
          variant === 'dangerOutline' && styles.dangerText,
          !allowed && styles.inactiveText,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    minHeight: MIN_TOUCH,
    minWidth: MIN_TOUCH,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  primary: { backgroundColor: colors.primary },
  secondary: { borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.surface },
  dangerOutline: { borderWidth: 1.5, borderColor: colors.error, backgroundColor: colors.surface },
  inactiveFilled: { backgroundColor: colors.disabledSurface },
  inactiveOutline: { borderColor: colors.disabledText, backgroundColor: colors.disabledSurface },
  pressed: { opacity: 0.8 },
  text: { fontSize: fontSize.body, fontWeight: '600', textAlign: 'center' },
  filledText: { color: colors.onPrimary },
  outlineText: { color: colors.primary },
  dangerText: { color: colors.error },
  inactiveText: { color: colors.disabledText },
});
