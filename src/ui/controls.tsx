/**
 * 飼い主の画面で使う、共通の小さな部品（UiKit の土台。NFR6・NFR7。UT-26）。
 * 見出し（Heading）・アプリ名（AppName）・ボタン（Button）・まちがいの文（ErrorMessage）・待つ間の文（StatusText）・知らせの帯（NoticeBanner）・
 * 戻る（BackHeader）・画面の枠（Screen）。決めた高さ・`numberOfLines` で文字を切る形は使わない（端末の文字を最大にしても切れない。NFR6.8）。
 * 読み上げは、`useAnnounce`（`announcer.ts`）が 1 か所で行う。ここの部品は `accessibilityLiveRegion` を付けない（同じ文が 2 度読まれないように。TS5）。
 */
import React from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useLayout } from './layout';
import { APP_NAME, colors, fontSize, MIN_TOUCH, PLAY_BUTTON_HEIGHT, spacing } from './theme';

/** 画面の見出し（h1）。画面ごとに 1 つ。S9 は小見出し（`SubHeading`）を足して 5 つ */
export function Heading({
  children,
  testID,
  headingRef,
}: {
  children: React.ReactNode;
  testID?: string;
  /** フォーカスを移す先にするとき（`useFocusOn`）の ref */
  headingRef?: React.RefObject<unknown>;
}) {
  return (
    <Text ref={headingRef as never} accessible accessibilityRole="header" style={styles.heading} testID={testID}>
      {children}
    </Text>
  );
}

/** 小見出し（h2）。S9 のまとまりごと */
export function SubHeading({ children, testID }: { children: React.ReactNode; testID?: string }) {
  return (
    <Text accessibilityRole="header" style={styles.subHeading} testID={testID}>
      {children}
    </Text>
  );
}

/** アプリ名（S0 の見出し・S2 の上。「ネコあそび」。FR12.1）。見出しとして読む */
export function AppName({ testID, headingRef }: { testID?: string; headingRef?: React.RefObject<unknown> }) {
  return (
    <Text ref={headingRef as never} accessible accessibilityRole="header" style={styles.appName} testID={testID}>
      {APP_NAME}
    </Text>
  );
}

export type ButtonVariant = 'primary' | 'secondary' | 'link' | 'danger' | 'dangerOutline';

type ButtonProps = {
  label: string;
  onPress: () => void;
  testID: string;
  disabled?: boolean;
  loading?: boolean;
  /** 読み込み中のボタンの文字（例：「準備しています…」）。待つ間は、この文を名前にする */
  loadingLabel?: string;
  /**
   * primary＝黒地／secondary＝白地に枠／link＝文字だけ（押せる範囲は 44 pt）／danger＝赤い地に白（S9a の「消す」・Apple でサインインして消す）／
   * dangerOutline＝赤い文字と枠（S9 の「記録とアカウントを消す」。言葉でも消すことが分かる）
   */
  variant?: ButtonVariant;
  /** large＝高さ 96 pt（「ネコを遊ばせる」） */
  size?: 'normal' | 'large';
  style?: StyleProp<ViewStyle>;
  accessibilityHint?: string;
  /** フォーカスを戻す先にするとき（`useFocusOn`。S9a を閉じたあと「記録とアカウントを消す」へ）の ref */
  buttonRef?: React.RefObject<unknown>;
};

export function Button({
  label,
  onPress,
  testID,
  disabled = false,
  loading = false,
  loadingLabel,
  variant = 'primary',
  size = 'normal',
  style,
  accessibilityHint,
  buttonRef,
}: ButtonProps) {
  const inactive = disabled || loading;
  const shown = loading && loadingLabel ? loadingLabel : label;
  const filled = variant === 'primary' || variant === 'danger';
  return (
    <Pressable
      ref={buttonRef as never}
      accessibilityRole="button"
      accessibilityLabel={shown}
      accessibilityHint={inactive ? '押せません' : accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      testID={testID}
      style={({ pressed }) => [
        styles.button,
        size === 'large' && styles.large,
        variant === 'primary' && styles.primary,
        variant === 'secondary' && styles.secondary,
        variant === 'link' && styles.link,
        variant === 'danger' && styles.danger,
        variant === 'dangerOutline' && styles.dangerOutline,
        inactive && filled && styles.inactiveFilled,
        inactive && (variant === 'secondary' || variant === 'dangerOutline') && styles.inactiveSecondary,
        pressed && !inactive && styles.pressed,
        style,
      ]}
    >
      <View style={styles.buttonInner}>
        {loading ? <ActivityIndicator color={inactive ? colors.disabledText : filled ? colors.onPrimary : colors.primary} /> : null}
        <Text
          style={[
            styles.buttonText,
            filled ? styles.filledText : styles.secondaryText,
            variant === 'link' && styles.linkText,
            variant === 'dangerOutline' && styles.dangerOutlineText,
            inactive && styles.inactiveText,
          ]}
        >
          {shown}
        </Text>
      </View>
    </Pressable>
  );
}

/**
 * まちがいの文。色だけでなく、印（!）と文章で示す。読み上げは `useAnnounce`（出たとき 1 回）。
 * `accessibilityLiveRegion` は付けない（同じ文を 2 度読まない。TS5）。
 */
export function ErrorMessage({ message, testID }: { message: string; testID?: string }) {
  return (
    <View style={styles.errorRow} accessibilityRole="alert" testID={testID}>
      <Text style={styles.errorMark} accessibilityElementsHidden importantForAccessibility="no">
        !
      </Text>
      <Text style={styles.errorText} accessibilityLabel={`エラー：${message}`}>
        {message}
      </Text>
    </View>
  );
}

/** 待つ間の文（M1・M3・M4・M24・M45 など）。出たとき 1 回、`useAnnounce` が読む。ふつうの色 */
export function StatusText({ text, testID }: { text: string; testID?: string }) {
  return (
    <Text style={styles.status} testID={testID}>
      {text}
    </Text>
  );
}

/**
 * 知らせの帯（M12・M26・M27・M32・M35・M36）。見出しのすぐあとに読む順で置く。
 * `muted`＝説明の文（M43。帯でなく、`textMuted` の文。読み上げの関数も生きた範囲も使わない。NFR6.15）。
 */
export function NoticeBanner({ text, muted = false, testID }: { text: string; muted?: boolean; testID?: string }) {
  return (
    <View style={muted ? undefined : styles.banner} testID={testID}>
      <Text style={muted ? styles.mutedText : styles.bannerText}>{text}</Text>
    </View>
  );
}

/** 「< ○○」。待つ間は押せず、「押せません」と読む。押せる範囲は 44 pt 以上 */
export function BackHeader({
  label,
  onPress,
  disabled = false,
  testID,
  buttonRef,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  testID?: string;
  /** 初めのフォーカスを移す先にするとき（`useFocusOn`。S6・S7・S9 は「< ホーム」から始まる）の ref */
  buttonRef?: React.RefObject<unknown>;
}) {
  return (
    <Pressable
      ref={buttonRef as never}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={disabled ? '押せません' : undefined}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      testID={testID}
      style={[styles.back, disabled && styles.backDisabled]}
    >
      <Text style={[styles.backText, disabled && styles.inactiveText]}>{`< ${label}`}</Text>
    </Pressable>
  );
}

/**
 * 画面の枠。中身の幅は 560 pt までで、タブレットでは真ん中に寄せる（NFR7.2）。高さは決めない（文字を最大にしても切れない）。
 * 幅・向き・端末の種類は `useLayout`（`layout.ts`）だけが読む。
 */
export function Screen({ children, testID, style }: { children: React.ReactNode; testID?: string; style?: StyleProp<ViewStyle> }) {
  const { contentWidth, tablet } = useLayout();
  return (
    <SafeAreaView style={styles.screen} testID={testID}>
      <View style={[styles.screenInner, tablet && { width: contentWidth }, style]}>{children}</View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  heading: { fontSize: fontSize.title, fontWeight: '700', color: colors.text, marginBottom: spacing.md },
  subHeading: { fontSize: fontSize.body, fontWeight: '700', color: colors.text, marginTop: spacing.md, marginBottom: spacing.sm },
  appName: { fontSize: fontSize.appName, fontWeight: '700', color: colors.text, marginBottom: spacing.md },
  button: {
    minHeight: MIN_TOUCH,
    minWidth: MIN_TOUCH,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
  },
  large: { minHeight: PLAY_BUTTON_HEIGHT },
  buttonInner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  primary: { backgroundColor: colors.primary },
  secondary: { borderWidth: 1.5, borderColor: colors.border, backgroundColor: colors.surface },
  link: { backgroundColor: 'transparent' },
  danger: { backgroundColor: colors.error },
  dangerOutline: { borderWidth: 1.5, borderColor: colors.error, backgroundColor: colors.surface },
  dangerOutlineText: { color: colors.error },
  inactiveFilled: { backgroundColor: colors.disabledSurface },
  inactiveSecondary: { borderColor: colors.disabledText, backgroundColor: colors.disabledSurface },
  pressed: { opacity: 0.8 },
  buttonText: { fontSize: fontSize.body, fontWeight: '600', textAlign: 'center' },
  filledText: { color: colors.onPrimary },
  secondaryText: { color: colors.primary },
  linkText: { textDecorationLine: 'underline' },
  inactiveText: { color: colors.disabledText },
  errorRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, marginTop: spacing.xs },
  errorMark: {
    color: colors.surface,
    backgroundColor: colors.error,
    fontWeight: '700',
    width: 20,
    height: 20,
    borderRadius: 10,
    textAlign: 'center',
    fontSize: fontSize.caption,
    lineHeight: 20,
    overflow: 'hidden',
  },
  errorText: { flex: 1, color: colors.error, fontSize: fontSize.caption + 1 },
  status: { color: colors.text, fontSize: fontSize.body, marginTop: spacing.xs },
  banner: { backgroundColor: colors.surfaceAlt, borderRadius: 8, padding: spacing.md, marginBottom: spacing.md },
  bannerText: { color: colors.text, fontSize: fontSize.body },
  mutedText: { color: colors.textMuted, fontSize: fontSize.caption },
  back: { minHeight: MIN_TOUCH, minWidth: MIN_TOUCH, justifyContent: 'center', alignSelf: 'flex-start' },
  backDisabled: {},
  backText: { color: colors.primary, fontSize: fontSize.body, fontWeight: '600' },
  screen: { flex: 1, backgroundColor: colors.surface, alignItems: 'center' },
  screenInner: { flex: 1, width: '100%', padding: spacing.md },
});
