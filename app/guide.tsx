/**
 * S2a 遊ぶ前の案内（FR3.1, FR8.1、RF-Q1）
 * 「α」の描き方を線が描かれていく動きで見せ、5秒数えてから遊び画面へ。「すぐ始める」で待たずに入る。
 * 端末の置き方は、床置き・立てかけのどちらでもよいと分かる文言にする（FR8.1。カメラで見分けるため）。
 */
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';

import { usePlay } from '../src/state/AppStateProvider';
import { Button, Heading } from '../src/ui/controls';
import { guideArrangement, useLayout } from '../src/ui/layout';
import { colors, fontSize, spacing } from '../src/ui/theme';

const GUIDE_COUNTDOWN_SECONDS = 5;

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

export default function GuideScreen() {
  const router = useRouter();
  const { enterPlay, leavePlay } = usePlay();
  const [secondsLeft, setSecondsLeft] = useState(GUIDE_COUNTDOWN_SECONDS);
  const started = useRef(false);

  // LC7：案内に入ると「遊び中」にし（1 回）、遊びに進まずに離れたら（「< 戻る」・スワイプ・Android の戻る）戻す。
  // 遊びに進むときは、そのまま遊び中（S5 の「α」で戻す）
  useEffect(() => {
    enterPlay();
    return () => {
      if (!started.current) void leavePlay();
    };
  }, [enterPlay, leavePlay]);

  const start = () => {
    if (started.current) return;
    started.current = true;
    router.replace('/play');
  };

  useEffect(() => {
    const timer = setInterval(() => setSecondsLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (secondsLeft === 0) start();
    // start は ref で一度きりにしているので、依存に入れなくてよい
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secondsLeft]);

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
  const rest = (
    <>
      {/* FR8.1：カメラで見分けるので、床置き・立てかけのどちらでもよい */}
      <Text style={[styles.body, side && styles.bodySide]} testID="guide-placement">
        端末は、床に置いても、立てかけても、どちらでも遊べます。カメラでネコを見分けます。
      </Text>
      <View style={[styles.row, side && styles.rowSide]}>
        <Text style={[styles.body, side && styles.bodySide]} accessibilityLiveRegion="polite" testID="guide-countdown">
          {secondsLeft} 秒後に始まります
        </Text>
        <Button label="すぐ始める" onPress={start} testID="guide-start-button" />
      </View>
    </>
  );

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.topBar}>
        <Button label="< 戻る" onPress={() => router.back()} variant="link" testID="guide-back-button" />
      </View>
      {/* 高さが足りないとき（文字を大きくしたときなど）でも、ボタンが下の端で切れないよう、中身をスクロールできる形にする（Q-H） */}
      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, side && styles.contentSide]}
        showsVerticalScrollIndicator={false}
        testID="guide-scroll"
      >
        {side ? (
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
  /** 右の列：残りの幅を使い、文は左にそろえる */
  sideText: { flex: 1, gap: spacing.md, alignItems: 'flex-start' },
  body: { fontSize: fontSize.body, color: colors.text, textAlign: 'center' },
  bodySide: { textAlign: 'left' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, flexWrap: 'wrap', justifyContent: 'center' },
  rowSide: { justifyContent: 'flex-start' },
});
