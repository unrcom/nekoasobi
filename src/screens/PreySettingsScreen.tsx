/**
 * S8 獲物個別設定（PreySettingsScreen。LC2。`functional-spec.md` の WF4〜WF7・4.2〜4.4・D5・D6、`security-design.md` の SD3〜SD5）。
 * 道の引数（`/prey/<種類>`）は、`parseKindParam` で確かめる。知らない種類は、何も出さず（見出しも出さない）、S7 に置きかえる（`replace`。記録を 1 回）。
 * 押せるか・範囲・初めの値は、U3 の決まりの関数。画面では計算しない。保存は `updateSettings(次の設定, 'S8', '<種類>.<項目>')` だけ。
 * スライダーは、動かしている間は値と見本だけを変え（下書き）、指を離したとき（`onChange`）に保存を頼む。「−」「＋」は 1 段ごとに頼む。
 * 色と形・動きを変える部品は置かない（FR5.7）。M22 は、`saveError(S8)` が返した項目が今の獲物のときだけ、その項目の下に出す。
 * 0.4.0 U10：スライダーの下に「音」の行（用意した音 8 つと「音なし」を、1 つずつ押せる形で並べる。`Segmented`）を足した。選ぶと、`setSound` で保存を頼み、
 * 1 回鳴らす（`useSoundPreview`。全体の音がオフ・「音なし」では鳴らさない）。「初めの値に戻す」は、音も初めの音に戻す（U3 の `resetKind`）。
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, Text, View, type LayoutChangeEvent, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';

import { PREY_KINDS } from '../prey/kinds';
import {
  fieldKey,
  intervalChange,
  parseKindParam,
  parseSaveField,
  repairedScales,
  setupOf,
  SLIDER_SPECS,
  snappedScale,
  spreadSpec,
  type PreyItem,
} from '../preySetup/boundary';
import { clearedDraft, nextDraft, shownValue, type Draft } from '../preySetup/draftValue';
import { isRowInView } from '../preySetup/isRowInView';
import { usePreviewEnv } from '../preySetup/previewEnv';
import { intervalValueText, reappearText, scaleValueText, spreadValueText } from '../preySetup/rowText';
import { createSetupLog, type SetupLog } from '../preySetup/setupLog';
import { SETUP_TEXT, soundChosenText, soundOptionText, spreadEnds } from '../preySetup/setupTexts';
import { apply, check, NO_SOUND, resetKind, SOUND_IDS } from '../settings';
import type { Change } from '../settings/types';
import { SCREEN_TEXT } from '../shell/screenTexts';
import { usePlay, useScreen } from '../state/AppStateProvider';
import { useAnnounceEach } from '../ui/announcer';
import { Segmented } from '../ui/choices';
import { BackHeader, Button, ErrorMessage, Heading, NoticeBanner, Screen } from '../ui/controls';
import { useFocusOn, useScreenPresence } from '../ui/hooks';
import { useLayout } from '../ui/layout';
import { PreviewFpsMeter } from '../ui/PreviewFpsMeter';
import { PreyPreview } from '../ui/PreyPreview';
import { colors, fontSize, spacing } from '../ui/theme';
import { useSoundPreview } from '../ui/useSoundPreview';
import { ValueSlider } from '../ui/ValueSlider';

export type PreySettingsScreenProps = {
  focusHandleOf?: (node: unknown) => number | null | undefined;
};

const LOADING_TEXT = '…';
const PREVIEW_HEIGHT_PHONE = 160;
const PREVIEW_HEIGHT_TABLET = 200;
/** 「音」の行で選べるもの：用意した音の全部と、いちばん最後に「音なし」（BR1.3・BR1.4。並びの順が、画面に出る順） */
const SOUND_OPTIONS: readonly string[] = [...SOUND_IDS, NO_SOUND];

/** 外側：種類を確かめる。知らない種類のときは、世界も設定の操作も作らず、S7 に置きかえる */
export function PreySettingsScreen({ focusHandleOf }: PreySettingsScreenProps) {
  const router = useRouter();
  const params = useLocalSearchParams<{ kind?: string | string[] }>();
  const log = useMemo(() => createSetupLog(), []);
  const kindId = parseKindParam(params.kind);
  useEffect(() => {
    if (kindId !== null) return;
    log.report('unknown_kind', { place: 'S8', received: params.kind });
    router.replace('/prey');
    // 種類が決まっていない間だけ
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kindId]);
  if (kindId === null) return null; // 置きかえが済むまでの 1 描画は、何も出さない
  return <PreySettingsBody kindId={kindId} log={log} focusHandleOf={focusHandleOf} />;
}

function PreySettingsBody({ kindId, log, focusHandleOf }: { kindId: string; log: SetupLog; focusHandleOf?: PreySettingsScreenProps['focusHandleOf'] }) {
  const router = useRouter();
  const { settings, updateSettings, debugFlags } = usePlay();
  const { ready, notices, saveError } = useScreen();
  const debugOn = debugFlags.cameraDebugOn === true;
  const runningCount = useSharedValue(0);
  const sayEach = useAnnounceEach();
  // 音の試し鳴らし（0.4.0 U10。BR5.2）：全体の音がオフのときは鳴らさない。再生器は、S8 が開いている間だけ
  const previewSound = useSoundPreview(settings.playPreferences.soundOn);
  useScreenPresence('S8');
  const env = usePreviewEnv(log, 'S8');
  const layout = useLayout();
  const backRef = useRef<unknown>(null);
  useFocusOn(backRef, true, focusHandleOf);

  const kind = PREY_KINDS.find((k) => k.id === kindId);
  const setup = setupOf(settings, kindId);

  // 読み込んだ値を U3 の決まりに通して直す（保存は頼まない。直したら、その項目について 1 回だけ記録）
  const repaired = useMemo(() => repairedScales(settings, kindId, PREY_KINDS), [settings, kindId]);
  useEffect(() => {
    for (const item of repaired.repaired) log.report('value_repaired', { place: 'S8', kind: kindId, item });
  }, [repaired, log, kindId]);

  const [sizeDraft, setSizeDraft] = useState<Draft>(null);
  const [speedDraft, setSpeedDraft] = useState<Draft>(null);
  const [intervalDraft, setIntervalDraft] = useState<Draft>(null);
  const [spreadDraft, setSpreadDraft] = useState<Draft>(null);

  // 見本が画面の中に見えているか（PD4。S7 の行と同じ決め）：見本の位置と、スクロールの位置・見える高さ
  const [previewGeom, setPreviewGeom] = useState<{ top: number; height: number } | undefined>(undefined);
  const [scroll, setScroll] = useState<{ y: number | undefined; viewHeight: number | undefined }>({ y: 0, viewHeight: undefined });
  const onPreviewLayout = (event: LayoutChangeEvent) => {
    const { y, height } = event.nativeEvent.layout;
    setPreviewGeom((g) => (g?.top === y && g?.height === height ? g : { top: y, height }));
  };
  const onScrollLayout = (event: LayoutChangeEvent) => {
    const viewHeight = event.nativeEvent.layout.height;
    setScroll((s) => (s.viewHeight === viewHeight ? s : { ...s, viewHeight }));
  };
  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = event.nativeEvent.contentOffset.y;
    setScroll((s) => (s.y === y ? s : { ...s, y }));
  };

  // M22 を出す項目（今の獲物のものだけ）
  const parsed = parseSaveField(saveError.S8, kindId);
  useEffect(() => {
    if (parsed.tag === 'malformed') log.report('save_field_malformed', { place: 'S8', kind: kindId, received: saveError.S8 });
  }, [parsed.tag, saveError.S8, log, kindId]);
  const failedItem: PreyItem | undefined = parsed.tag === 'item' ? parsed.item : undefined;
  const m22 = (item: PreyItem) => (failedItem === item ? <ErrorMessage message={SCREEN_TEXT.M22} testID={`prey-settings-error-${item}`} /> : null);

  if (!kind || !setup) return null;

  const loading = !ready;
  const interval = shownValue(setup.intervalSec, intervalDraft);
  const spreadValue = shownValue(setup.spreadSec, spreadDraft);
  const sizeShown = shownValue(repaired.sizeScale, sizeDraft);
  const speedShown = shownValue(repaired.speedScale, speedDraft);
  // 見本へ渡す大きさ・速さ：途中の値も、U3 の決まりに通して、刻みと範囲を合わせる
  const previewSize = snappedScale(settings, kindId, 'setSize', sizeShown, repaired.sizeScale);
  const previewSpeed = snappedScale(settings, kindId, 'setSpeed', speedShown, repaired.speedScale);

  const request = (change: Change, field: PreyItem): boolean => {
    const verdict = check(settings, change);
    if (!verdict.allowed) return false;
    updateSettings(apply(settings, change), 'S8', fieldKey(kindId, field));
    return true;
  };

  const spreadBlocked = check(settings, { type: 'setSpread', kindId, value: 0 }).reason === 'interval_zero';

  // 音を選ぶ：保存を頼み（U3 の決まり。一覧にない値は通らない）、通ったら 1 回鳴らして、選んだ名前を読み上げる（BR5.2・BR5.3）
  const chooseSound = (soundId: string) => {
    if (!request({ type: 'setSound', kindId, value: soundId }, 'sound')) return;
    previewSound(soundId);
    sayEach(soundChosenText(soundId));
  };

  const reset = () => {
    setSizeDraft(clearedDraft());
    setSpeedDraft(clearedDraft());
    setIntervalDraft(clearedDraft());
    setSpreadDraft(clearedDraft());
    updateSettings(resetKind(settings, kindId, PREY_KINDS), 'S8', fieldKey(kindId, 'reset'));
    sayEach(SETUP_TEXT.M19);
  };

  const previewWidth = Math.max(160, layout.contentWidth - spacing.md * 2);
  const previewHeight = layout.tablet ? PREVIEW_HEIGHT_TABLET : PREVIEW_HEIGHT_PHONE;

  return (
    <Screen testID="prey-settings">
      {debugOn ? <PreviewFpsMeter screen="S8" label={kindId} runningCount={runningCount} preyCount={1} isTablet={layout.tablet} windowMs={10_000} /> : null}
      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false} scrollEventThrottle={100} onScroll={onScroll} onLayout={onScrollLayout} testID="prey-settings-scroll">
        <BackHeader label={SETUP_TEXT.s8BackToOrder} onPress={() => router.back()} buttonRef={backRef} testID="prey-settings-back" />
        <Heading testID="prey-settings-heading">{kind.name}</Heading>
        {notices.S8 ? <NoticeBanner text={SCREEN_TEXT.M32} testID="prey-settings-notice" /> : null}
        <View onLayout={onPreviewLayout} testID="prey-settings-preview-box">
        <PreyPreview
          kindId={kindId}
          name={kind.name}
          boxWidth={previewWidth}
          boxHeight={previewHeight}
          sizeScale={previewSize}
          speedScale={previewSpeed}
          background={settings.playPreferences.background}
          stopAfterSec={null}
          toggleable
          motionVariant="full"
          token={0}
          visible={env.screenVisible && isRowInView({ top: previewGeom?.top, height: previewGeom?.height, scrollY: scroll.y, viewHeight: scroll.viewHeight })}
          reduceMotion={env.reduceMotion}
          log={log}
          runningCount={debugOn ? runningCount : undefined}
          testID="prey-settings-preview"
        />
        </View>
        <Text style={styles.m18} testID="prey-settings-m18">
          {SETUP_TEXT.M18}
        </Text>

        <Text style={styles.reappear} testID="prey-settings-reappear">
          {reappearText(interval, interval <= 0 ? 0 : Math.min(spreadValue, interval))}
        </Text>

        <ValueSlider
          {...SLIDER_SPECS.interval}
          value={interval}
          disabled={loading}
          accessibilityLabel={SETUP_TEXT.intervalLabel}
          label={SETUP_TEXT.intervalLabel}
          ends={SETUP_TEXT.ends.interval}
          valueText={(v) => (loading ? LOADING_TEXT : intervalValueText(v))}
          onSliding={(v) => setIntervalDraft((d) => nextDraft(d, setup.intervalSec, v))}
          onChange={(v) => {
            setIntervalDraft(clearedDraft());
            request(intervalChange(kindId, v), 'interval');
          }}
          testID="prey-settings-interval"
        />
        {m22('interval')}

        <ValueSlider
          {...spreadSpec(setup.intervalSec)}
          value={spreadBlocked ? 0 : spreadValue}
          disabled={loading || spreadBlocked}
          accessibilityLabel={spreadBlocked ? SETUP_TEXT.spreadBlocked : SETUP_TEXT.spreadLabel}
          label={SETUP_TEXT.spreadLabel}
          ends={spreadEnds(setup.intervalSec)}
          valueText={(v) => (loading ? LOADING_TEXT : spreadValueText(v))}
          onSliding={(v) => setSpreadDraft((d) => nextDraft(d, setup.spreadSec, v))}
          onChange={(v) => {
            setSpreadDraft(clearedDraft());
            request({ type: 'setSpread', kindId, value: v }, 'spread');
          }}
          testID="prey-settings-spread"
        />
        {spreadBlocked ? (
          <Text style={styles.m33} testID="prey-settings-m33">
            {SETUP_TEXT.M33}
          </Text>
        ) : null}
        {m22('spread')}

        <ValueSlider
          {...SLIDER_SPECS.size}
          value={sizeShown}
          disabled={loading}
          accessibilityLabel={SETUP_TEXT.sizeLabel}
          label={SETUP_TEXT.sizeLabel}
          ends={SETUP_TEXT.ends.size}
          valueText={(v) => (loading ? LOADING_TEXT : scaleValueText(v))}
          onSliding={(v) => setSizeDraft((d) => nextDraft(d, repaired.sizeScale, v))}
          onChange={(v) => {
            setSizeDraft(clearedDraft());
            request({ type: 'setSize', kindId, value: v }, 'size');
          }}
          testID="prey-settings-size"
        />
        {m22('size')}

        <ValueSlider
          {...SLIDER_SPECS.speed}
          value={speedShown}
          disabled={loading}
          accessibilityLabel={SETUP_TEXT.speedLabel}
          label={SETUP_TEXT.speedLabel}
          ends={SETUP_TEXT.ends.speed}
          valueText={(v) => (loading ? LOADING_TEXT : scaleValueText(v))}
          onSliding={(v) => setSpeedDraft((d) => nextDraft(d, repaired.speedScale, v))}
          onChange={(v) => {
            setSpeedDraft(clearedDraft());
            request({ type: 'setSpeed', kindId, value: v }, 'speed');
          }}
          testID="prey-settings-speed"
        />
        {m22('speed')}

        <Segmented
          label={SETUP_TEXT.soundLabel}
          options={SOUND_OPTIONS}
          value={setup.soundId}
          optionLabel={soundOptionText}
          onSelect={chooseSound}
          disabled={loading}
          testIDPrefix="prey-settings-sound"
        />
        {m22('sound')}

        <Button label={SETUP_TEXT.resetButton} variant="secondary" onPress={reset} disabled={loading} testID="prey-settings-reset" />
        {m22('reset')}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingBottom: spacing.xl, gap: spacing.xs },
  m18: { fontSize: fontSize.caption, color: colors.textMuted, marginVertical: spacing.sm },
  reappear: { fontSize: fontSize.body, color: colors.text, fontWeight: '600', marginTop: spacing.md },
  m33: { fontSize: fontSize.caption, color: colors.textMuted },
});
