/**
 * 向きの診断の表示（確かめ用。`src/play/probeFlag.ts` がオンのビルドでだけ、遊びの画面が出す）。
 * 画面の隅に小さく置く。指を受けない・読み上げに出さない（遊びの邪魔をしない）。
 */
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

import { probeLines, type ProbeValues } from '../play/orientationProbe';

export function OrientationProbeOverlay({ values }: { values: ProbeValues }) {
  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.box} testID="orientation-probe">
      {probeLines(values).map((line) => (
        <Text key={line} style={styles.line}>
          {line}
        </Text>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  box: { position: 'absolute', left: 8, bottom: 8, padding: 6, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 6 },
  line: { color: '#fff', fontSize: 12 },
});
