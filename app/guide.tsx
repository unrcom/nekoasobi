/**
 * S2a 遊ぶ前の案内（FR3.1, FR8.1、RF-Q1。U4：カメラの案内 BR1.1〜BR1.4・BR5.1〜BR5.4・BR6.2・BR8.3）
 * 「α」の描き方を線が描かれていく動きで見せ、5秒（カメラの案内を出す回は 10 秒）数えてから遊び画面へ。「すぐ始める」で待たずに入る。
 * 端末の置き方は、床置き・立てかけのどちらでもよいと分かる文言にする（FR8.1）。カメラの文は、この遊びでカメラを使うときだけ足す。
 * 開いた時に 1 回だけ、設定から「案内を出すか・この遊びでカメラを使うか・秒数」を決め（`decideInvitation`）、画面の間は持つ（設定が変わっても変えない。BR5.1）。
 * 案内の枠（`CameraInvitationCard`）：「カメラを使う」は設定のカメラを ON にして、「今回は使わない」は何も書かずに、どちらも待たずに遊びへ進む。
 * 進むのは 1 回だけ（2 度押し・押しとカウントダウンの重なりで、2 回進まない）。「戻る」では、回数を変えない（回数は遊びの画面が開いた時に足す。BR3.2）。
 * 獲物の順番が空（段が 0）のときは、理由の 1 行と「< 戻る」だけを出す（枠・カウントダウン・「すぐ始める」は出さず、遊びに進まない。BR8.3）。
 * 許可は、この画面では頼まない（読むだけ。頼むのは遊びの画面が開いた直後の 1 回。BR2.2・BR6.2）。
 */
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { decideInvitation, type CameraPermissionStatus } from '../src/play/cameraInvitation';
import { canStartPlay } from '../src/settings';
import { GUIDE_TEXT } from '../src/shell/screenTexts';
import { HOME_TEXT } from '../src/shell/homeTexts';
import { usePlay, usePorts, useScreen } from '../src/state/AppStateProvider';
import { CameraInvitationCard } from '../src/ui/CameraInvitationCard';
import { Button, Heading } from '../src/ui/controls';
import { guideArrangement, useLayout } from '../src/ui/layout';
import { LoadingView } from '../src/ui/LoadingView';
import { colors, fontSize, spacing } from '../src/ui/theme';

/**
 * 「α」の書き順の線。判定（src/domain/alphaGesture.ts）と同じ形：
 * 右下から書き始め、左側に左回り（反時計回り）の輪を描いて交差し、右上へ抜ける。
 * 結節点のある3次曲線 x = s²−1, y = −s(s²−1) を点に並べたもの。
 */
const GUIDE_POINTS = Array.from({ length: 41 }, (_, k) => {
  const s = -1.5 + (3 * k) / 40;
  return { x: 90 + 40 * (s * s - 1), y: 80 - 40 * s * (s * s - 1) * 0.85 };
});
const ALPHA_GUIDE_PATH = GUIDE_POINTS.map((p, k) => `${k === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
const PATH_LENGTH = Math.ceil(
  GUIDE_POINTS.reduce((sum, p, k) => (k === 0 ? 0 : sum + Math.hypot(p.x - GUIDE_POINTS[k - 1].x, p.y - GUIDE_POINTS[k - 1].y)), 0),
);

const AnimatedPath = Animated.createAnimatedComponent(Path);

function AlphaDrawing() {
  const progress = useRef(new Animated.Value(0)).current;
  const [reduceMotion, setReduceMotion] = useState(false);

  useEffect(() => {
    let active = true;
    AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => active && setReduceMotion(enabled))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (reduceMotion) {
      progress.setValue(1);
      return undefined;
    }
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(progress, { toValue: 1, duration: 1600, easing: Easing.inOut(Easing.quad), useNativeDriver: false }),
        Animated.delay(600),
        Animated.timing(progress, { toValue: 0, duration: 0, useNativeDriver: false }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [progress, reduceMotion]);

  const dashOffset = progress.interpolate({ inputRange: [0, 1], outputRange: [PATH_LENGTH, 0] });
  return (
    <View accessible accessibilityLabel="右下から書き始め、左側に左回りの輪を描いて右上へ抜ける、一筆の「α」の描き方" testID="guide-alpha-animation">
      <Svg width={170} height={160} viewBox="0 0 170 160">
        <Path d={ALPHA_GUIDE_PATH} stroke={colors.surfaceAlt} strokeWidth={10} fill="none" strokeLinecap="round" />
        <AnimatedPath
          d={ALPHA_GUIDE_PATH}
          stroke={colors.primary}
          strokeWidth={10}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={`${PATH_LENGTH}`}
          strokeDashoffset={dashOffset}
        />
      </Svg>
    </View>
  );
}

/** 端末（OS）が許可を聞けない状態（断った・制限）か。読めない・まだ聞いていない・許可ずみは、端末の設定の文を足さない（BR6.2） */
function permissionBlocked(status: CameraPermissionStatus): boolean {
  return status === 'denied' || status === 'restricted';
}

/** 設定が読めるまでは、何も決めず「読み込み中」（いまの `useScreen().ready` の扱い）。読めてから開いた時に、案内の有無などを 1 回決める */
export default function GuideScreen() {
  const { ready } = useScreen();
  return ready ? <GuideBody /> : <LoadingView />;
}

function GuideBody() {
  const router = useRouter();
  const routerRef = useRef(router);
  routerRef.current = router;
  const { settings, enterPlay, leavePlay, setCameraOn } = usePlay();
  const { platform, readCameraPermission } = usePorts();

  // 開いた時に 1 回だけ決め、画面の間は持つ（BR5.1。設定が変わっても、描き直しても、案内の有無・秒数は変わらない）。
  // 許可の状態は、案内の枠を出すときだけ、聞かずに 1 回読む（BR6.2。読む口が投げても、読めないとして続ける）
  const [shown] = useState(() => {
    const verdict = decideInvitation(settings);
    const empty = !canStartPlay(settings).canStart;
    let osHint = false;
    if (!empty && verdict.invite) {
      try {
        osHint = permissionBlocked(readCameraPermission());
      } catch {
        osHint = false;
      }
    }
    return { verdict, empty, osHint };
  });
  const { verdict, empty, osHint } = shown;
  const [secondsLeft, setSecondsLeft] = useState(verdict.countdownSeconds);
  const started = useRef(false);

  // LC7：案内に入ると「遊び中」にし（1 回）、遊びに進まずに離れたら（「< 戻る」・スワイプ・Android の戻る）戻す。
  // 遊びに進むときは、そのまま遊び中（S5 の「α」で戻す）
  useEffect(() => {
    enterPlay();
    return () => {
      if (!started.current) void leavePlay();
    };
  }, [enterPlay, leavePlay]);

  /** 遊びへ進む（1 回だけ）。`before` は、進む前に 1 回だけ呼ぶ（「カメラを使う」の設定の書き込み）。保存は待たない */
  const go = useCallback(
    (before?: () => void) => {
      if (started.current) return;
      started.current = true;
      before?.();
      routerRef.current.replace('/play');
    },
    [],
  );
  const start = useCallback(() => go(), [go]);
  const chooseCamera = useCallback(() => go(() => setCameraOn(true)), [go, setCameraOn]);

  useEffect(() => {
    if (empty) return undefined; // 順番が空：数えない（遊びに進まない）
    const timer = setInterval(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(timer);
  }, [empty]);

  useEffect(() => {
    if (!empty && secondsLeft === 0) start();
  }, [empty, secondsLeft, start]);

  // B-13：iPhone の横向き（タブレットでない横向き）は、絵を左・文とボタンを右に並べて、ふつうの文字の大きさなら、ずらさずに 1 画面に入れる。
  // 縦向き・タブレット・文字を大きくしたときは、上から積む（高さが足りないときは、ずらせる。切れない）
  const side = guideArrangement(useLayout()) === 'side';
  const intro = (
    <>
      <Heading testID="guide-heading">遊ぶ前に</Heading>
      <Text style={[styles.body, side && styles.bodySide]} testID="guide-alpha-text">
        遊び中に終えるときは、画面に指で「α」を描いてください
      </Text>
    </>
  );
  // FR8.1：床置き・立てかけのどちらでもよい。カメラの文は、この遊びでカメラを使うときだけ（1〜10 回目の、カメラを使わない遊びには出さない）
  const placement = (
    <Text style={[styles.body, side && styles.bodySide]} testID="guide-placement">
      {verdict.useCamera ? `${GUIDE_TEXT.placement}${GUIDE_TEXT.placementCamera}` : GUIDE_TEXT.placement}
    </Text>
  );
  // 0.4.0 の実機の直し：「○ 秒後に始まります」「すぐ始める」は、カメラの案内の枠より上に置く（枠が高くて、「すぐ始める」が下へ押し出されないように）
  const countdownRow = (
    <View style={[styles.row, side && styles.rowSide]}>
      <Text style={[styles.body, side && styles.bodySide]} accessibilityLiveRegion="polite" testID="guide-countdown">
        {secondsLeft} 秒後に始まります
      </Text>
      <Button label="すぐ始める" onPress={start} testID="guide-start-button" />
    </View>
  );
  const card = verdict.invite ? (
    <CameraInvitationCard variant={platform === 'android' ? 'android' : 'ios'} osHint={osHint} onUse={chooseCamera} onSkip={start} />
  ) : null;
  const rest = (
    <>
      {placement}
      {countdownRow}
      {card}
    </>
  );
  // iPhone の横向きで案内の枠を出す回は、右の列に枠まで入れると高さが足りず、「すぐ始める」「カメラを使う」をずらさないと見えない。
  // そこで、見出し・「α」の文・絵を左の列へ、置き方の文・カウント・「すぐ始める」・枠を右の列へ分ける（右の列は、上から詰める）
  const sideInvite = side && verdict.invite;

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.topBar}>
        <Button label="< 戻る" onPress={() => router.back()} variant="link" testID="guide-back-button" />
      </View>
      {/* 高さが足りないとき（文字を大きくしたときなど）でも、ボタンが下の端で切れないよう、中身をスクロールできる形にする（Q-H） */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, side && !empty && styles.contentSide, sideInvite && !empty && styles.contentSideTop]}
        showsVerticalScrollIndicator={false}
        testID="guide-scroll"
      >
        {empty ? (
          // BR8.3：順番が空。理由の 1 行と「< 戻る」だけ（枠・カウントダウン・「すぐ始める」は出さない）
          <Text style={styles.body} testID="guide-empty-reason">
            {HOME_TEXT.playBlocked}
          </Text>
        ) : sideInvite ? (
          <>
            <View style={styles.sideLeft} testID="guide-side-left">
              {intro}
              <AlphaDrawing />
            </View>
            <View style={[styles.sideText, styles.sideTextInvite]} testID="guide-side-text">
              {rest}
            </View>
          </>
        ) : side ? (
          <>
            <AlphaDrawing />
            <View style={styles.sideText} testID="guide-side-text">
              {intro}
              {rest}
            </View>
          </>
        ) : (
          <>
            {intro}
            <AlphaDrawing />
            {rest}
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  topBar: { paddingHorizontal: spacing.md, paddingTop: spacing.sm, alignItems: 'flex-start' },
  scroll: { flex: 1 },
  content: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg, gap: spacing.lg },
  /** 横向きの電話：絵を左・文を右。上下の余白と間を、縦をつめるため 24 → 16 にする */
  contentSide: { flexDirection: 'row', padding: spacing.md, gap: spacing.lg },
  /** 案内の枠を出す横向き：2 つの列を上にそろえる（右の列の「すぐ始める」「カメラを使う」を、できるだけ上に置く） */
  contentSideTop: { alignItems: 'flex-start' },
  /** 案内の枠を出す横向きの左の列：見出し・「α」の文・絵（絵の幅 170 に合わせる） */
  sideLeft: { width: 170, gap: spacing.sm, alignItems: 'flex-start' },
  /** 右の列：残りの幅を使い、文は左にそろえる */
  sideText: { flex: 1, gap: spacing.md, alignItems: 'flex-start' },
  /** 案内の枠を出す横向きの右の列：部品の間をつめて、枠の下のボタンまで 1 画面に入れる */
  sideTextInvite: { gap: spacing.sm },
  body: { fontSize: fontSize.body, color: colors.text, textAlign: 'center' },
  bodySide: { textAlign: 'left' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flexWrap: 'wrap', justifyContent: 'center' },
  rowSide: { justifyContent: 'flex-start' },
});
