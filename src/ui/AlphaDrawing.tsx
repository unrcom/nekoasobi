/**
 * 「α」の描き方の絵（S2a 遊ぶ前の案内と、S5 遊びの結果で使う）。
 */
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { colors } from './theme';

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

/**
 * 「α」の描き方を、線が描かれていく動きで見せる。
 * `tone="result"` は暗い結果の画面用（明るい線を、暗めに）。動きを減らす設定のときは、描き終わった形で止める。
 */
export function AlphaDrawing({ tone = 'guide', testID = 'guide-alpha-animation' }: { tone?: 'guide' | 'result'; testID?: string }) {
  const result = tone === 'result';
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
    <View accessible accessibilityLabel="右下から書き始め、左側に左回りの輪を描いて右上へ抜ける、一筆の「α」の描き方" testID={testID}>
      <Svg width={170} height={160} viewBox="0 0 170 160">
        <Path
          d={ALPHA_GUIDE_PATH}
          stroke={result ? colors.resultText : colors.surfaceAlt}
          strokeOpacity={result ? 0.25 : 1}
          strokeWidth={10}
          fill="none"
          strokeLinecap="round"
        />
        <AnimatedPath
          d={ALPHA_GUIDE_PATH}
          stroke={result ? colors.resultText : colors.primary}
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
