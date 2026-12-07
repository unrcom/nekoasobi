/**
 * S7 獲物選択（PreySelectScreen。LC1。`functional-spec.md` の WF1〜WF3・4.1・4.4・D3・D4）。route が home のとき、`app/prey/index.tsx` が返す。
 * 並び（フォーカスの順）：「< ホーム」→ 見出し → M32 の帯 → 説明 → 7 つの行 → 合計の行 → 合計の行の下の知らせ（1 つだけ）→ 確かめ用のまとめて選ぶ。
 * 押せるか・合計・まとめて選ぶは、U3 の決まりの関数（`check`・`apply`・`totalOf`・`applyPreset`）。画面では計算しない。保存は `updateSettings` を通す。
 * 見本の入力（前に出ているか・アプリが前面か・動きを減らすか・「また出た」の合図）は、この画面が 1 組だけ決めて、7 つの行に配る（PD4・PD5）。
 */
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';

import { PREY_KINDS } from '../prey/kinds';
import { isRowInView } from '../preySetup/isRowInView';
import { usePreviewEnv } from '../preySetup/previewEnv';
import { createSetupLog } from '../preySetup/setupLog';
import { SETUP_TEXT, totalLine } from '../preySetup/setupTexts';
import { apply, applyPreset, check, totalOf } from '../settings';
import type { CountPresetId } from '../settings/types';
import { SCREEN_TEXT } from '../shell/screenTexts';
import { usePlay, useScreen } from '../state/AppStateProvider';
import { useAnnounceEach } from '../ui/announcer';
import { BackHeader, Button, ErrorMessage, Heading, NoticeBanner, Screen, StatusText } from '../ui/controls';
import { useFocusOn, useScreenPresence } from '../ui/hooks';
import { PreviewFpsMeter } from '../ui/PreviewFpsMeter';
import { PreyRow } from '../ui/PreyRow';
import { useLayout } from '../ui/layout';
import { colors, fontSize, spacing } from '../ui/theme';

export type PreySelectScreenProps = {
  /** フォーカスを移すとき、端末の取っ手を取る関数（初めは `findNodeHandle`。端末の部品のないテストが差しかえる） */
  focusHandleOf?: (node: unknown) => number | null | undefined;
};

type Shown = 'M15' | 'M16' | 'M22' | null;
type Geometry = { top: number; height: number };

const PRESETS: ReadonlyArray<{ id: CountPresetId; label: string }> = [
  { id: 'v0', label: SETUP_TEXT.presetV0 },
  { id: 'each6', label: SETUP_TEXT.presetEach6 },
  { id: 'each10', label: SETUP_TEXT.presetEach10 },
];

export function PreySelectScreen({ focusHandleOf }: PreySelectScreenProps) {
  const router = useRouter();
  const { settings, updateSettings, debugFlags } = usePlay();
  const { ready, notices, saveError } = useScreen();
  const sayEach = useAnnounceEach();
  useScreenPresence('S7');

  const log = useMemo(() => createSetupLog(), []);
  const env = usePreviewEnv(log, 'S7');
  // 確かめ用の表示がオンのときだけ、動いている見本の数を数える（オフでは何も付かない）
  const runningCount = useSharedValue(0);
  const debugOn = debugFlags.cameraDebugOn === true;
  const layout = useLayout();

  const backRef = useRef<unknown>(null);
  const focusRef = useRef<unknown>(null);
  /** 「設定」を押して S8 を開いた獲物（S8 から戻ったときだけ、その行の「設定」へフォーカスを戻すため） */
  const openedKind = useRef<string | null>(null);
  const [focusBack, setFocusBack] = useState(0);
  const settingsRefs = useRef<Record<string, React.RefObject<unknown>>>({});
  const refOf = (kindId: string): React.RefObject<unknown> => (settingsRefs.current[kindId] ??= React.createRef<unknown>());
  useFocusOn(backRef, true, focusHandleOf);
  // S8 から戻ったら、その獲物の行の「設定」へフォーカスを戻す。「また出た」の合図は、アプリを後ろに回して戻したときも進むので、S8 を開いたときだけ戻す
  useEffect(() => {
    if (env.token === 0 || openedKind.current === null) return;
    focusRef.current = refOf(openedKind.current).current;
    openedKind.current = null;
    setFocusBack((n) => n + 1);
    // 合図が進んだときだけ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [env.token]);
  useFocusOn(focusRef, focusBack, focusHandleOf);

  // 合計の行の下の知らせ：いつも 1 つだけ（D4）。M15・M16 は画面が持ち、M22 は AppState の saveError(S7) を読む
  const [local, setLocal] = useState<'M15' | 'M16' | null>(null);
  const saveFailed = saveError.S7 !== undefined;
  useEffect(() => {
    if (saveFailed) setLocal(null); // 新しい保存の失敗が出たら、前の知らせは入れかわる
  }, [saveFailed]);
  useEffect(() => {
    if (!env.focused) setLocal(null); // S7 を離れたら、知らせは消える（D4）
  }, [env.focused]);
  const shown: Shown = local ?? (saveFailed ? 'M22' : null);
  const shownText = shown === 'M15' ? SETUP_TEXT.M15 : shown === 'M16' ? SETUP_TEXT.M16 : shown === 'M22' ? SCREEN_TEXT.M22 : undefined;

  // 行の見えているか：行の位置と、スクロールの位置・見える高さ
  const [geoms, setGeoms] = useState<Record<string, Geometry>>({});
  const [scroll, setScroll] = useState<{ y: number | undefined; viewHeight: number | undefined }>({ y: 0, viewHeight: undefined });
  const onRowLayout = useCallback((kindId: string, event: LayoutChangeEvent) => {
    const { y, height } = event.nativeEvent.layout;
    setGeoms((g) => (g[kindId]?.top === y && g[kindId]?.height === height ? g : { ...g, [kindId]: { top: y, height } }));
  }, []);
  const onScrollLayout = useCallback((event: LayoutChangeEvent) => {
    const viewHeight = event.nativeEvent.layout.height;
    setScroll((s) => (s.viewHeight === viewHeight ? s : { ...s, viewHeight }));
  }, []);
  const onScroll = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = event.nativeEvent.contentOffset.y;
    setScroll((s) => (s.y === y ? s : { ...s, y }));
  }, []);

  const total = totalOf(settings);
  const selectedKinds = settings.preySetups.filter((s) => s.selected).length;
  const totalText = ready ? totalLine(selectedKinds, total) : SETUP_TEXT.totalLoading;
  const firstTotal = useRef(true);
  useEffect(() => {
    if (firstTotal.current) {
      firstTotal.current = false;
      return;
    }
    sayEach(totalText);
    // 合計の行が変わったときだけ読む
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totalText]);

  const toggle = (kindId: string) => {
    const change = { type: 'toggleSelected', kindId } as const;
    const verdict = check(settings, change);
    if (!verdict.allowed) {
      const next = verdict.reason === 'last_one' ? 'M15' : verdict.reason === 'total_over' ? 'M16' : null;
      if (next !== null) {
        setLocal(next);
        sayEach(next === 'M15' ? SETUP_TEXT.M15 : SETUP_TEXT.M16);
      }
      return;
    }
    setLocal(null);
    updateSettings(apply(settings, change), 'S7', 'selected');
  };

  const preset = (id: CountPresetId) => {
    setLocal(null);
    updateSettings(applyPreset(settings, id), 'S7', 'preset');
  };

  const openSettings = (kindId: string) => {
    openedKind.current = kindId;
    router.push(`/prey/${kindId}`);
  };

  return (
    <Screen testID="prey-select">
      {debugOn ? <PreviewFpsMeter screen="S7" label="previews" runningCount={runningCount} preyCount={PREY_KINDS.length} isTablet={layout.tablet} windowMs={null} /> : null}
      <ScrollView showsVerticalScrollIndicator={false} scrollEventThrottle={100} onScroll={onScroll} onLayout={onScrollLayout} contentContainerStyle={styles.scroll} testID="prey-select-scroll">
        <BackHeader label={SETUP_TEXT.s7Back} onPress={() => router.back()} buttonRef={backRef} testID="prey-select-back" />
        <Heading testID="prey-select-heading">{SETUP_TEXT.s7Heading}</Heading>
        {notices.S7 ? <NoticeBanner text={SCREEN_TEXT.M32} testID="prey-select-notice" /> : null}
        <Text style={styles.intro}>{SETUP_TEXT.s7Intro}</Text>
        {PREY_KINDS.map((kind) => {
          const setup = settings.preySetups.find((s) => s.kindId === kind.id);
          if (!setup) return null;
          const g = geoms[kind.id];
          const inView = isRowInView({ top: g?.top, height: g?.height, scrollY: scroll.y, viewHeight: scroll.viewHeight });
          return (
            <PreyRow
              key={kind.id}
              kindId={kind.id}
              name={kind.name}
              selected={setup.selected}
              count={setup.count}
              intervalSec={setup.intervalSec}
              spreadSec={setup.spreadSec}
              sizeScale={setup.sizeScale}
              speedScale={setup.speedScale}
              background={settings.playPreferences.background}
              loading={!ready}
              token={env.token}
              visible={env.screenVisible && inView}
              reduceMotion={env.reduceMotion}
              log={log}
              runningCount={debugOn ? runningCount : undefined}
              onToggle={() => toggle(kind.id)}
              onOpenSettings={() => openSettings(kind.id)}
              onLayout={(e) => onRowLayout(kind.id, e)}
              settingsRef={refOf(kind.id)}
            />
          );
        })}
        <Text style={styles.total} accessibilityLiveRegion="none" testID="prey-select-total">
          {totalText}
        </Text>
        {shownText ? <ErrorMessage message={shownText} testID="prey-select-error" /> : null}
        {debugOn ? (
          <View style={styles.debug} testID="prey-select-debug">
            <StatusText text={SETUP_TEXT.debugHeading} />
            {PRESETS.map((p) => (
              <Button key={p.id} label={p.label} variant="secondary" onPress={() => preset(p.id)} testID={`prey-select-preset-${p.id}`} />
            ))}
          </View>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingBottom: spacing.xl },
  intro: { fontSize: fontSize.body, color: colors.text, marginBottom: spacing.sm },
  total: { fontSize: fontSize.body, color: colors.text, fontWeight: '600', marginTop: spacing.md },
  debug: { marginTop: spacing.lg, gap: spacing.sm },
});
