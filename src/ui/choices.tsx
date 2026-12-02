/**
 * Segmented（選択肢）と SwitchRow（オン・オフ）。今の `PlaySettings.tsx` から移した。S9。
 * 選んでいるものは、黒い地に白い文字と「✓」（色だけに頼らない）。役割は radiogroup と radio／switch。押せないときは押せない色で、「押せません」と読む。
 */
import React from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import { colors, fontSize, MIN_TOUCH, spacing } from './theme';

export type SegmentedProps<T extends string | number> = {
  label: string;
  options: readonly T[];
  value: T;
  optionLabel: (v: T) => string;
  onSelect: (v: T) => void;
  disabled?: boolean;
  testIDPrefix: string;
};

export function Segmented<T extends string | number>({
  label,
  options,
  value,
  optionLabel,
  onSelect,
  disabled = false,
  testIDPrefix,
}: SegmentedProps<T>) {
  return (
    <View style={styles.group}>
      <Text style={styles.label}>{label}</Text>
      <View style={styles.segments} accessibilityRole="radiogroup" accessibilityLabel={label} testID={`${testIDPrefix}-group`}>
        {options.map((option) => {
          const selected = option === value;
          return (
            <Pressable
              key={String(option)}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected, disabled }}
              accessibilityHint={disabled ? '押せません' : undefined}
              accessibilityLabel={`${label} ${optionLabel(option)}`}
              disabled={disabled}
              onPress={() => onSelect(option)}
              testID={`${testIDPrefix}-${option}`}
              style={[styles.segment, selected && styles.segmentSelected, disabled && styles.segmentDisabled]}
            >
              <Text style={[styles.segmentText, selected && styles.segmentTextSelected, disabled && styles.segmentTextDisabled]}>
                {selected ? '✓ ' : ''}
                {optionLabel(option)}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export type SwitchRowProps = {
  label: string;
  value: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  testID: string;
};

export function SwitchRow({ label, value, onChange, disabled = false, testID }: SwitchRowProps) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: value, disabled }}
      accessibilityHint={disabled ? '押せません' : undefined}
      disabled={disabled}
      onPress={() => onChange(!value)}
      testID={testID}
      style={styles.switchRow}
    >
      <Text style={[styles.switchLabel, disabled && styles.segmentTextDisabled]}>{label}</Text>
      <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Switch value={value} disabled={disabled} trackColor={{ true: colors.primary, false: colors.border }} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  group: { marginVertical: spacing.sm },
  label: { fontSize: fontSize.body, color: colors.text, marginBottom: spacing.xs },
  segments: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  segment: {
    minHeight: MIN_TOUCH,
    minWidth: MIN_TOUCH,
    paddingHorizontal: spacing.md,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    justifyContent: 'center',
    alignItems: 'center',
  },
  segmentSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  segmentDisabled: { backgroundColor: colors.disabledSurface, borderColor: colors.disabledText },
  segmentText: { fontSize: fontSize.body, color: colors.text },
  segmentTextSelected: { color: colors.onPrimary, fontWeight: '700' },
  segmentTextDisabled: { color: colors.disabledText },
  switchRow: { minHeight: MIN_TOUCH, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  switchLabel: { flex: 1, fontSize: fontSize.body, color: colors.text },
});
