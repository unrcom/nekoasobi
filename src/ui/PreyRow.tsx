/**
 * S7 の行（PreyRow。LC3。`interaction-spec.md` の PreyRow）。受け取った値を描くだけ（AppState を読まない。描き直しを増やさない）。
 * 左の 3 分の 2（チェックボックス・見本・名前・数と間）が checkbox。「設定」は button。高さは 56 pt 以上。
 * 読み込み中は、名前だけを出し、チェックボックスと「設定」を押せなくする。文字を大きくしているときは、数と間を名前の下へ。
 */
import React from 'react';
import { Pressable, StyleSheet, Text, useWindowDimensions, View, type LayoutChangeEvent } from 'react-native';

import { rowLabel, rowSummary } from '../preySetup/rowText';
import type { SetupLog } from '../preySetup/setupLog';
import { SETUP_TEXT } from '../preySetup/setupTexts';
import type { Background } from '../settings';
import { PreyPreview } from './PreyPreview';
import { colors, fontSize, MIN_TOUCH, spacing } from './theme';
import type { SharedValue } from 'react-native-reanimated';

export const ROW_PREVIEW_SIZE = 44;
export const ROW_MIN_HEIGHT = 56;
/** これ以上に文字を大きくしているとき、数と間を名前の下に回す */
const LARGE_FONT_SCALE = 1.3;

export type PreyRowProps = {
  kindId: string;
  name: string;
  selected: boolean;
  count: number;
  intervalSec: number;
  spreadSec: number;
  sizeScale: number;
  speedScale: number;
  background: Background;
  loading: boolean;
  /** 見本の「また出た」の合図の数 */
  token: number;
  /** 画面が前に出ている ∧ アプリが前面 ∧ この行が画面の中 */
  visible: boolean;
  reduceMotion: boolean | null;
  log: SetupLog;
  runningCount?: SharedValue<number>;
  onToggle: () => void;
  onOpenSettings: () => void;
  onLayout?: (event: LayoutChangeEvent) => void;
  /** 「設定」へフォーカスを戻すとき（S8 から戻ったとき）の ref */
  settingsRef?: React.RefObject<unknown>;
};

export const PreyRow = React.memo(function PreyRow(props: PreyRowProps) {
  const { kindId, name, selected, count, intervalSec, spreadSec, loading } = props;
  const { fontScale } = useWindowDimensions();
  const stacked = fontScale >= LARGE_FONT_SCALE;
  const summary = selected && !loading ? rowSummary(count, intervalSec, spreadSec) : undefined;
  return (
    <View style={styles.row} onLayout={props.onLayout} testID={`prey-row-${kindId}`}>
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel={loading ? name : rowLabel(name, selected, count, intervalSec, spreadSec)}
        accessibilityState={{ checked: selected, disabled: loading }}
        disabled={loading}
        onPress={props.onToggle}
        style={styles.left}
        testID={`prey-row-${kindId}-toggle`}
      >
        <View style={[styles.box, selected && styles.boxOn]} accessibilityElementsHidden importantForAccessibility="no">
          <Text style={[styles.mark, selected && styles.markOn]}>{selected ? '✓' : ''}</Text>
        </View>
        <PreyPreview
          kindId={kindId}
          name={name}
          boxWidth={ROW_PREVIEW_SIZE}
          boxHeight={ROW_PREVIEW_SIZE}
          sizeScale={props.sizeScale}
          speedScale={props.speedScale}
          background={props.background}
          stopAfterSec={5}
          toggleable={false}
          motionVariant="base"
          token={props.token}
          visible={props.visible}
          reduceMotion={props.reduceMotion}
          log={props.log}
          runningCount={props.runningCount}
          testID={`prey-row-${kindId}-preview`}
        />
        <View style={[styles.texts, !stacked && styles.textsInline]}>
          <Text style={styles.name}>{name}</Text>
          {summary ? (
            <Text style={styles.summary} testID={`prey-row-${kindId}-summary`}>
              {summary}
            </Text>
          ) : null}
        </View>
      </Pressable>
      <Pressable
        ref={props.settingsRef as never}
        accessibilityRole="button"
        accessibilityLabel={`${name}の設定`}
        accessibilityState={{ disabled: loading }}
        disabled={loading}
        onPress={props.onOpenSettings}
        style={styles.settings}
        testID={`prey-row-${kindId}-settings`}
      >
        <Text style={styles.settingsText}>{SETUP_TEXT.settingsButton}</Text>
      </Pressable>
    </View>
  );
});

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: ROW_MIN_HEIGHT,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  left: { flex: 2, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: ROW_MIN_HEIGHT },
  box: {
    width: 28,
    height: 28,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
  boxOn: { backgroundColor: colors.primary, borderColor: colors.primary },
  mark: { fontSize: fontSize.body, color: colors.text },
  markOn: { color: colors.onPrimary },
  texts: { flex: 1, flexShrink: 1 },
  textsInline: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', columnGap: spacing.sm },
  name: { fontSize: fontSize.body, color: colors.text, fontWeight: '600' },
  summary: { fontSize: fontSize.caption, color: colors.textMuted },
  settings: { minWidth: MIN_TOUCH, minHeight: MIN_TOUCH, paddingHorizontal: spacing.sm, alignItems: 'center', justifyContent: 'center' },
  settingsText: { fontSize: fontSize.body, color: colors.primary, fontWeight: '600' },
});
