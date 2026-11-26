/**
 * 遊びの設定（interaction-spec.md の PlaySettings。FR2.6, FR4.2。v0.1 で獲物の数 FR5.1 を足し、
 * 範囲の変更（2026-11-07）で種類ごとの数にした。v0.2 でカメラの途切れ・飽きてきた判定の長さ
 * （FR7.1・FR7.2）を足した。ループバック1で、遊びの長さの上限（FR2.3）を足し、「−」「＋」
 * ボタンに長押しリピートを足した）。変えた時点で保存し、次の遊びから使う。
 */
import React, { useCallback, useEffect, useRef } from 'react';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

import {
  BORED_SECONDS_OPTIONS,
  canChangePreyCount,
  changePlayCapMinutes,
  changePreyCount,
  IDLE_SECONDS_OPTIONS,
  LOOK_GRACE_SECONDS_OPTIONS,
  PLAY_CAP_MINUTES,
  PREY_COUNT,
  PREY_COUNT_PRESETS,
  samePreyCounts,
  totalPrey,
  type Background,
  type BoredSeconds,
  type IdleSeconds,
  type LookGraceSeconds,
  type PlayCapMinutes,
  type PlaySettings as Settings,
  type PreyCounts,
} from '../data/settingsStore';
import { PREY_KINDS } from '../prey/kinds';
import { colors, fontSize, MIN_TOUCH, spacing } from './theme';

const IDLE_LABELS: Record<IdleSeconds, string> = { 30: '30秒', 60: '1分', 120: '2分', 300: '5分' };
const BACKGROUND_LABELS: Record<Background, string> = { dark: '暗い', light: '明るい' };
/** FR7.1：途切れを見ていた時間に入れる長さ。0 秒は「入れない」の意味。 */
const LOOK_GRACE_LABELS: Record<LookGraceSeconds, string> = { 0: '入れない', 30: '30秒', 60: '1分', 300: '5分' };
/** FR7.2：飽きてきたと決めるまでの長さ。 */
const BORED_LABELS: Record<BoredSeconds, string> = { 10: '10秒', 30: '30秒', 60: '1分', 120: '2分' };

type Props = {
  settings: Settings;
  onChange: (patch: Partial<Settings>) => void;
};

type SegmentProps<T extends string | number> = {
  label: string;
  options: readonly T[];
  value: T;
  optionLabel: (v: T) => string;
  onSelect: (v: T) => void;
  testIDPrefix: string;
};

function Segmented<T extends string | number>({ label, options, value, optionLabel, onSelect, testIDPrefix }: SegmentProps<T>) {
  return (
    <View style={styles.group}>
      <Text style={styles.label} nativeID={`${testIDPrefix}-label`}>
        {label}
      </Text>
      <View style={styles.segments} accessibilityRole="radiogroup" accessibilityLabel={label} testID={`${testIDPrefix}-group`}>
        {options.map((option) => {
          const selected = option === value;
          return (
            <Pressable
              key={String(option)}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={`${label} ${optionLabel(option)}`}
              onPress={() => onSelect(option)}
              testID={`${testIDPrefix}-${option}`}
              style={[styles.segment, selected && styles.segmentSelected]}
            >
              <Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>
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

type StepButtonProps = { sign: '−' | '＋'; label: string; enabled: boolean; disabledHint: string; onPress: () => void; testID: string };

/** 長押しリピートの最初の遅延（ミリ秒）。この長さ押し続けたら、繰り返しが始まる。 */
const LONG_PRESS_INITIAL_DELAY_MS = 450;
/** 繰り返しの間隔（ミリ秒）。押し続けるほど短くなる（加速）。 */
const LONG_PRESS_INTERVALS_MS = [220, 160, 110, 70] as const;
/** 何回繰り返したら次の間隔に進むか（インデックスは LONG_PRESS_INTERVALS_MS と対応）。 */
const LONG_PRESS_SPEEDUP_EVERY = 4;

/**
 * 獲物の数・遊びの長さの上限、どちらの「−」「＋」ボタンにも使う。タップは1段階だけ変える。
 * 長押しは、短い遅延のあと一定間隔で段階を繰り返し、押し続けるほど間隔が短くなる（加速）。
 * 範囲の端に達したとき（onPress を呼んでも値が変わらないとき）に備え、呼び出し側（PreyCountsPicker・
 * PlayCapPicker）は enabled=false にして渡す。ここでは enabled を見て繰り返しを止める。
 */
function StepButton({ sign, label, enabled, disabledHint, onPress, testID }: StepButtonProps) {
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const repeatCountRef = useRef(0);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  // 長押し中に counts/value が変わって onPress が新しい関数になっても、タイマーは常に
  // 最新の onPress を呼ぶ（ref 経由。setTimeout のコールバックが古い関数を捕まえたままにしない）。
  const onPressRef = useRef(onPress);
  onPressRef.current = onPress;

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  // enabled が false になったら（範囲の端に達したら）、押しっぱなしでも繰り返しを止める
  useEffect(() => {
    if (!enabled) clearTimer();
  }, [enabled, clearTimer]);
  useEffect(() => clearTimer, [clearTimer]);

  const scheduleNext = useCallback(() => {
    const idx = Math.min(Math.floor(repeatCountRef.current / LONG_PRESS_SPEEDUP_EVERY), LONG_PRESS_INTERVALS_MS.length - 1);
    const interval = LONG_PRESS_INTERVALS_MS[idx];
    timerRef.current = setTimeout(() => {
      if (!enabledRef.current) return;
      repeatCountRef.current += 1;
      onPressRef.current();
      scheduleNext();
    }, interval);
  }, []);

  // delayLongPress の遅延が終わってから呼ばれる（React Native）。そこから1段進め、繰り返しを始める。
  const handleLongPress = useCallback(() => {
    if (!enabledRef.current) return;
    repeatCountRef.current = 1;
    onPressRef.current();
    scheduleNext();
  }, [scheduleNext]);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={enabled ? undefined : disabledHint}
      accessibilityState={{ disabled: !enabled }}
      disabled={!enabled}
      onPress={onPress}
      onLongPress={handleLongPress}
      delayLongPress={LONG_PRESS_INITIAL_DELAY_MS}
      onPressOut={clearTimer}
      testID={testID}
      style={[styles.stepButton, !enabled && styles.stepButtonDisabled]}
    >
      <Text style={[styles.stepText, !enabled && styles.stepTextDisabled]}>{sign}</Text>
    </Pressable>
  );
}

/**
 * 獲物の種類ごとの数（FR5.1・FR5.2）。種類ごとに 0 匹から選べ、合計は 1〜50 匹。
 * 合計が上限のときは「＋」、0 匹か合計が下限のときは「−」を押せない。試験に使う組み合わせはまとめて選べる。
 */
function PreyCountsPicker({ counts, onSelect }: { counts: PreyCounts; onSelect: (counts: PreyCounts) => void }) {
  const total = totalPrey(counts);
  return (
    <View style={styles.group} testID="settings-prey-group">
      <Text style={styles.label} testID="settings-prey-total" accessibilityLiveRegion="polite">
        獲物の数（合計 {total}匹、{PREY_COUNT.totalMax}匹まで）
      </Text>
      <View style={styles.segments} accessibilityRole="radiogroup" accessibilityLabel="獲物の数をまとめて選ぶ">
        {PREY_COUNT_PRESETS.map((preset) => {
          const selected = samePreyCounts(counts, preset.counts);
          return (
            <Pressable
              key={preset.id}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
              accessibilityLabel={`獲物の数 ${preset.label}`}
              onPress={() => onSelect(preset.counts)}
              testID={`settings-prey-preset-${preset.id}`}
              style={[styles.segment, selected && styles.segmentSelected]}
            >
              <Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>
                {selected ? '✓ ' : ''}
                {preset.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {PREY_KINDS.map(({ id, name: label }) => {
        const n = counts[id] ?? 0;
        return (
          <View key={id} style={styles.kindRow} testID={`settings-prey-${id}`}>
            <Text style={styles.kindLabel}>{label}</Text>
            <View style={styles.stepper}>
              <StepButton
                sign="−"
                label={`${label}を1匹減らす`}
                enabled={canChangePreyCount(counts, id, -1)}
                disabledHint={n <= PREY_COUNT.perKindMin ? `${label}は0匹です` : `合計は${PREY_COUNT.totalMin}匹より少なくできません`}
                onPress={() => onSelect(changePreyCount(counts, id, -1))}
                testID={`settings-prey-${id}-minus`}
              />
              <Text style={styles.kindCount} accessibilityLabel={`${label} ${n}匹`} testID={`settings-prey-${id}-count`}>
                {n}匹
              </Text>
              <StepButton
                sign="＋"
                label={`${label}を1匹増やす`}
                enabled={canChangePreyCount(counts, id, 1)}
                disabledHint={`合計は${PREY_COUNT.totalMax}匹までです`}
                onPress={() => onSelect(changePreyCount(counts, id, 1))}
                testID={`settings-prey-${id}-plus`}
              />
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** 「上限なし」の表示ラベル。 */
const PLAY_CAP_LABEL_UNLIMITED = '上限なし';

function playCapLabel(value: PlayCapMinutes): string {
  return value === 'unlimited' ? PLAY_CAP_LABEL_UNLIMITED : `${value}分`;
}

/**
 * 遊びの長さの上限（FR2.3）。1〜120分を1分刻みで「−」「＋」ボタンで変える。獲物の数と
 * 同じ見た目・動き（StepButton。長押しで加速するリピートに対応）。120分で「＋」を押すと
 * 「上限なし」になり、「上限なし」で「−」を押すと120分に戻る。
 */
function PlayCapPicker({ value, onSelect }: { value: PlayCapMinutes; onSelect: (value: PlayCapMinutes) => void }) {
  const canDecrease = value !== PLAY_CAP_MINUTES.min;
  const canIncrease = true; // 「上限なし」からは「−」しか押せないが、「＋」は常に何か（上限なしへ）に進める
  return (
    <View style={styles.group} testID="settings-play-cap-group">
      <Text style={styles.label} testID="settings-play-cap-label" accessibilityLiveRegion="polite">
        遊びの長さの上限（{playCapLabel(value)}）
      </Text>
      <View style={styles.stepper}>
        <StepButton
          sign="−"
          label="遊びの長さの上限を1分短くする"
          enabled={canDecrease}
          disabledHint={`${PLAY_CAP_MINUTES.min}分より短くできません`}
          onPress={() => onSelect(changePlayCapMinutes(value, -1))}
          testID="settings-play-cap-minus"
        />
        <Text style={styles.kindCount} accessibilityLabel={`遊びの長さの上限 ${playCapLabel(value)}`} testID="settings-play-cap-value">
          {playCapLabel(value)}
        </Text>
        <StepButton
          sign="＋"
          label="遊びの長さの上限を1分長くする"
          enabled={canIncrease}
          disabledHint=""
          onPress={() => onSelect(changePlayCapMinutes(value, 1))}
          testID="settings-play-cap-plus"
        />
      </View>
    </View>
  );
}

export function PlaySettings({ settings, onChange }: Props) {
  return (
    <View testID="play-settings">
      <Text accessibilityRole="header" style={styles.sectionTitle}>
        遊びの設定
      </Text>
      {/*
        FR7.3：カメラで見分けている間は「自動で終わるまで」の意味が「いなくなってから終わるまで」
        に変わる（ネコ・人間が見ている／映っている間は終わらない。FR2 の表）。この版はカメラを
        常に試みる作りなので、ラベルをこの意味に合わせて変えている（カメラが使えない端末では、
        見分けなしの扱い＝今までどおり触らない時間で終わる。FR1.5）
      */}
      <Segmented
        label="いなくなってから終わるまで"
        options={IDLE_SECONDS_OPTIONS}
        value={settings.idleSeconds}
        optionLabel={(v) => IDLE_LABELS[v]}
        onSelect={(idleSeconds) => onChange({ idleSeconds })}
        testIDPrefix="settings-idle"
      />
      <Segmented
        label="途切れを見ていた時間に入れる長さ"
        options={LOOK_GRACE_SECONDS_OPTIONS}
        value={settings.lookGraceSeconds}
        optionLabel={(v) => LOOK_GRACE_LABELS[v]}
        onSelect={(lookGraceSeconds) => onChange({ lookGraceSeconds })}
        testIDPrefix="settings-look-grace"
      />
      <Segmented
        label="飽きてきたと決めるまでの長さ"
        options={BORED_SECONDS_OPTIONS}
        value={settings.boredSeconds}
        optionLabel={(v) => BORED_LABELS[v]}
        onSelect={(boredSeconds) => onChange({ boredSeconds })}
        testIDPrefix="settings-bored"
      />
      {/* FR2.3：遊びの長さの上限。カメラを使う・使わないに関わらず適用する */}
      <PlayCapPicker value={settings.playCapMinutes} onSelect={(playCapMinutes) => onChange({ playCapMinutes })} />
      <View style={[styles.group, styles.switchRow]}>
        <Text style={styles.label}>音</Text>
        <View style={styles.switchValue}>
          <Text style={styles.segmentText}>{settings.soundOn ? 'オン' : 'オフ'}</Text>
          <Switch
            value={settings.soundOn}
            onValueChange={(soundOn) => onChange({ soundOn })}
            accessibilityRole="switch"
            accessibilityLabel="音"
            accessibilityState={{ checked: settings.soundOn }}
            testID="settings-sound-switch"
          />
        </View>
      </View>
      <Segmented
        label="背景"
        options={['dark', 'light'] as const}
        value={settings.background}
        optionLabel={(v) => BACKGROUND_LABELS[v]}
        onSelect={(background) => onChange({ background })}
        testIDPrefix="settings-background"
      />
      <PreyCountsPicker counts={settings.preyCounts} onSelect={(preyCounts) => onChange({ preyCounts })} />
    </View>
  );
}

const styles = StyleSheet.create({
  sectionTitle: { fontSize: fontSize.body + 2, fontWeight: '700', color: colors.text, marginBottom: spacing.sm },
  group: { marginBottom: spacing.md },
  label: { fontSize: fontSize.body, color: colors.text, marginBottom: spacing.xs },
  segments: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  segment: {
    minHeight: MIN_TOUCH,
    minWidth: 64,
    paddingHorizontal: spacing.md,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.surface,
  },
  segmentSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  segmentText: { fontSize: fontSize.body, color: colors.text },
  segmentTextSelected: { color: colors.onPrimary, fontWeight: '700' },
  switchRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: MIN_TOUCH },
  switchValue: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  kindRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', minHeight: MIN_TOUCH, marginTop: spacing.xs },
  kindLabel: { fontSize: fontSize.body, color: colors.text },
  stepper: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  stepButton: {
    minHeight: MIN_TOUCH,
    minWidth: MIN_TOUCH,
    borderRadius: 8,
    borderWidth: 1.5,
    borderColor: colors.border,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.surface,
  },
  stepButtonDisabled: { opacity: 0.4 },
  stepText: { fontSize: fontSize.body + 4, color: colors.text, fontWeight: '700' },
  stepTextDisabled: { color: colors.text },
  kindCount: { minWidth: 56, textAlign: 'center', fontSize: fontSize.body, color: colors.text },
});
