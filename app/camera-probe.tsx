/**
 * 実機でのカメラ部品の確かめ専用画面（FR1.1〜FR1.4・FR13.1・FR13.2・BR6.3。U4 で、遊びの画面と同じ作りに 1 つにまとめた）。
 * 既存の画面（ホームなど）からは案内しない。Expo Router の `/camera-probe` で直接開く。ホーム画面の入口は、
 * 確かめ用の表示（debugFlags.cameraDebugOn）がオンのときだけ出る（U7 の受け持ち）。
 *
 * 目的：前のカメラの実際の映像から、ネコ・人間を本当に見分けられるかを実機で確かめる（iOS は Vision、Android は ML Kit）。
 * ネコ・人間の状態（見ている／映っている／映っている（見ているかは分からない）／いない／見分けなし）を大きく表示し、
 * 写真や動画・人を、前に置いたり取り除いたりして変化を見る。
 *
 * 見分けの作り（部品の読み込み・許可・コマの取り方・結果の分け方・見分けなし）は、遊びの画面と同じ
 * `src/ui/LookDetection.tsx` の `LookDetectionHost` を使う（BR6.1）。違うのは、映像を画面に出すこと（`previewVisible`。BR5.2）と、
 * この確かめ用の表示だけ。出すもの（BR6.3）：
 *   ① ネコ・人間の状態  ② 状態（部品がない・許可を断られたを分け、わけも）  ③ 見分けの力（ネコの「見ている」を見分けるか）
 *   ④ 確かめ用の数（前のカメラ・届いたコマ・見分けた数・誤り・捨てた数・直近の 1 回にかかった時間）
 *   ⑤ 表示の続き（U1 の Step 31 の見つけ。ネコ・人間それぞれ、今の状態が続いた秒・状態ごとの最長・切りかわった回数。確かめ用の表示だけで、保存しない）
 * 映像・位置・点数・顔や体の特徴の値は、どこにも出さない・保存しない・送らない（NFR1）。
 */
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { EMPTY_RUN_TRACKER, summarizeDurations, trackRuns, type RunState, type RunTracker, type SubjectRuns } from '../src/domain/lookDetection';
import type { LookFeed } from '../src/domain/lookSession';
import { LookDetectionHost, type LookDetectionControls } from '../src/ui/LookDetection';
import { LOOK_STATE_LABEL, LOOK_STATUS_LABEL, NO_DETECTION_LABEL, labelOfLook } from '../src/ui/lookLabels';
import { Button, Heading } from '../src/ui/controls';
import { colors, fontSize, spacing } from '../src/ui/theme';

const RUN_TICK_MS = 500;

const RUN_STATE_LABEL: Record<RunState, string> = { ...LOOK_STATE_LABEL, none: NO_DETECTION_LABEL };

function seconds(ms: number): string {
  return `${Math.round(ms / 100) / 10}`;
}

/** 表示の続き 1 行（確かめ用）：今の状態・続いた秒・「映っている」と「見ている」の最長・切りかわった回数。 */
function runsLine(name: string, runs: SubjectRuns): string {
  if (runs.state === null) return `${name}：まだ数えていない`;
  // 「映っている」の最長は、「映っている」と「映っている（見ているかは分からない）」の長いほう（Android のネコは後者だけ）
  const visibleLongest = Math.max(runs.longestMs.visible, runs.longestMs.visible_unknown);
  return (
    `${name}：今「${RUN_STATE_LABEL[runs.state]}」${seconds(runs.currentMs)} 秒 ／ 最長 映っている ${seconds(visibleLongest)} 秒` +
    ` 見ている ${seconds(runs.longestMs.looking)} 秒 ／ 切りかわり ${runs.switches} 回`
  );
}

function ProbeBody({ feed, controls }: { feed: LookFeed; controls: LookDetectionControls }) {
  // 開いたらすぐ「許可を聞いて」と頼む（今と同じ。BR6.3）
  const requestedRef = useRef(false);
  useEffect(() => {
    if (requestedRef.current) return;
    requestedRef.current = true;
    controls.requestPermission();
  }, [controls]);

  const running = feed.status === 'running';

  // 表示の続き（確かめ用）。見分けている間だけ数える
  const feedRef = useRef(feed);
  feedRef.current = feed;
  const [runs, setRuns] = useState<RunTracker>(EMPTY_RUN_TRACKER);
  useEffect(() => {
    const count = () => {
      const current = feedRef.current;
      if (current.status !== 'running') return;
      setRuns((prev) => trackRuns(prev, current.observation, Date.now()));
    };
    count();
    const timer = setInterval(count, RUN_TICK_MS);
    return () => clearInterval(timer);
  }, [running, feed.observation]);

  // かかった時間の、直近 200 回の中央値と最長（確かめ用。NFR2.5）。見分けた数が増えるたびに 1 つ足す
  const [durations, setDurations] = useState<number[]>([]);
  const lastMs = feed.debug.lastDetectMs;
  const detectCount = feed.debug.detectCount;
  useEffect(() => {
    if (lastMs === null || detectCount === 0) return;
    setDurations((prev) => [...prev.slice(-199), lastMs]);
  }, [detectCount, lastMs]);
  const durationSummary = summarizeDurations(durations);

  const obs = running ? feed.observation : null;
  const d = feed.debug;

  return (
    <>
      {running ? null : (
        <View style={styles.previewArea} testID="camera-probe-preview-area">
          <View style={styles.previewFallback}>
            <Text style={styles.fallbackText} testID="camera-probe-unavailable">
              {feed.status === 'off' || feed.status === 'checking' || feed.status === 'ready' || feed.status === 'asking'
                ? 'カメラを準備しています…'
                : feed.status === 'denied'
                  ? 'カメラの許可が得られませんでした'
                  : '見分けの部品が組み込めなかった（カメラのプレビューは出せません）'}
            </Text>
          </View>
        </View>
      )}
      <Text style={styles.fallbackText} testID="camera-probe-status">
        状態：{LOOK_STATUS_LABEL[feed.status]}
        {feed.unsupportedReason ? `（${feed.unsupportedReason}）` : ''} ／ ネコの「見ている」：
        {feed.capability === null ? '-' : feed.capability.catLooking ? '見分ける' : '見分けない'}
      </Text>
      <Text style={styles.fallbackText} testID="camera-probe-counts">
        前のカメラ {d.deviceFound ? 'あり' : 'なし'} ／ コマ {d.framesSeen} ／ 見分けた数 {d.detectCount} ／ 誤り {d.errorCount} ／ 捨てた {d.lateResultCount} ／ かかった時間{' '}
        {d.lastDetectMs === null ? '-' : `${d.lastDetectMs} ms`}
      </Text>
      <Text style={styles.fallbackText} testID="camera-probe-durations">
        かかった時間（直近 {durationSummary.count} 回）：中央値 {durationSummary.medianMs === null ? '-' : `${durationSummary.medianMs} ms`} ／ 最長{' '}
        {durationSummary.maxMs === null ? '-' : `${durationSummary.maxMs} ms`}
      </Text>
      <View style={styles.resultRow}>
        <View style={styles.resultCard}>
          <Text style={styles.resultLabel}>ネコ</Text>
          <Text style={styles.resultValue} testID="camera-probe-cat-state">
            {labelOfLook(obs === null ? null : obs.cat)}
          </Text>
        </View>
        <View style={styles.resultCard}>
          <Text style={styles.resultLabel}>人間</Text>
          <Text style={styles.resultValue} testID="camera-probe-human-state">
            {labelOfLook(obs === null ? null : obs.human)}
          </Text>
        </View>
      </View>
      {feed.unsupportedReason === 'os_too_old' ? (
        <Text style={styles.fallbackText} testID="camera-probe-unsupported-os">
          この端末では見分けできません（iOS 17 以上が必要）
        </Text>
      ) : null}
      {d.lastError ? (
        <Text style={styles.fallbackText} testID="camera-probe-detector-error">
          誤り：{d.lastError}
        </Text>
      ) : null}
      <Text style={styles.runsText} testID="camera-probe-runs">
        {runsLine('ネコ', runs.cat)}
        {'\n'}
        {runsLine('人間', runs.human)}
      </Text>
    </>
  );
}

export default function CameraProbeScreen() {
  const router = useRouter();

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.topBar}>
        <Button label="< 戻る" onPress={() => router.back()} variant="link" testID="camera-probe-back-button" />
        <Heading testID="camera-probe-heading">カメラ部品の確かめ</Heading>
      </View>

      <LookDetectionHost enabled previewVisible previewStyle={styles.preview}>
        {(feed, controls) => <ProbeBody feed={feed} controls={controls} />}
      </LookDetectionHost>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md },
  previewArea: { flex: 1, backgroundColor: colors.playBgDark, margin: spacing.md, borderRadius: 8, overflow: 'hidden' },
  preview: { flex: 1, margin: spacing.md, borderRadius: 8, overflow: 'hidden' },
  previewFallback: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg, gap: spacing.sm },
  fallbackText: { color: colors.resultText, fontSize: fontSize.body, textAlign: 'center' },
  runsText: { color: colors.resultText, fontSize: fontSize.body, paddingHorizontal: spacing.md, paddingBottom: spacing.md },
  resultRow: { flexDirection: 'row', gap: spacing.md, padding: spacing.md },
  resultCard: {
    flex: 1,
    backgroundColor: colors.surfaceAlt,
    borderRadius: 8,
    padding: spacing.md,
    alignItems: 'center',
    gap: spacing.xs,
  },
  resultLabel: { fontSize: fontSize.body, color: colors.textMuted },
  resultValue: { fontSize: fontSize.title, color: colors.text, fontWeight: '700' },
});
