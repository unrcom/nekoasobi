/**
 * S5 遊びの結果（FR3.3, FR3.4, FR4.1〜FR4.7, FR9.1, NFR1）
 * - 暗めの画面に、遊んだ時間と保存状態。一度も触られなかったら「今回は遊びませんでした」
 * - カメラの許可を断られて記録できなかったときは、「誰もいなかった」（見分けなし）と
 *   区別できる文と、設定から許可し直せる案内を出す（FR3.3・FR3.4）
 * - 遊びの長さの上限（FR2.3）に達して終わったときは、「上限（○分）まで遊んだ」と表示する
 *   （ネコ・人間の時間は見分けた時間のまま変えない。ループバック1）
 * - ボタンは置かない。「α」を描いたときだけホームに戻る。それ以外の触り方では何も起きない
 */
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, BackHandler, StyleSheet, Text, View } from 'react-native';

import type { StrokeEnd } from '../src/domain/alphaGesture';
import { displayDurationMs, formatDuration, formatDurationSpoken } from '../src/domain/records';
import { useApp } from '../src/state/AppProvider';
import { clearLatestResult, getLatestResult } from '../src/state/resultStore';
import { SaveStatus, type SaveStatusKind } from '../src/ui/SaveStatus';
import { colors, fontSize, spacing } from '../src/ui/theme';
import { TouchSurface } from '../src/ui/TouchSurface';
import { useHideNavigationBar } from '../src/ui/useHideNavigationBar';

export default function ResultScreen() {
  const router = useRouter();
  const { services, userId } = useApp();
  const [result] = useState(() => getLatestResult());
  const [status, setStatus] = useState<SaveStatusKind | null>(null);
  const leaving = useRef(false);
  useHideNavigationBar();

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, []);

  // 1回の遊びを1件として保存する（同じ記録は二度送らない）
  useEffect(() => {
    if (!result?.recorded || !userId) return undefined;
    const { record } = result;
    let active = true;
    services.pending
      .save(userId, record)
      .then((s) => active && setStatus(s))
      .catch((error) => {
        console.error('[result] could not keep the record on the device', error);
        if (active) setStatus('failed');
      });
    const unsubscribe = services.pending.subscribe(() => {
      services.pending
        .statusOf(record.clientId)
        .then((s) => active && s && setStatus(s))
        .catch((error) => console.warn('[result] status check failed', error));
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [result, services, userId]);

  function handleStroke(stroke: StrokeEnd) {
    if (!stroke.isAlpha || leaving.current) return;
    leaving.current = true;
    AccessibilityInfo.announceForAccessibility('ホームに戻ります');
    clearLatestResult();
    router.replace('/');
  }

  // 大きい数字は、どの場合も「始めてから終わるまでの時間」にそろえる（FR4.1・FR9.1）
  const played = result?.recorded ? displayDurationMs(result.record) : null;
  // カメラを使ったかで内訳の出し分けを決める（FR9.1）。カメラを使った遊びはネコ・人間の時間を
  // 分けて出し、使わなかった遊びは「分けていません」の一文を出す（FR3.3）
  const cameraUsed = result?.recorded ? result.record.cameraUsed === true : false;
  const catDurationMs = result?.recorded ? result.record.catDurationMs : undefined;
  const humanDurationMs = result?.recorded ? result.record.humanDurationMs : undefined;
  // 上限（FR2.3）に達して終わったときだけ入る。ネコ・人間の時間（内訳）はそのまま、表示だけ加える
  const cappedAtMinutes = result?.recorded ? result.record.cappedAtMinutes : undefined;

  return (
    <TouchSurface style={styles.root} onStrokeEnd={handleStroke} testID="result-screen">
      {/* ネコの画面なので、時刻・電波・バッテリーも出さない */}
      <StatusBar hidden />
      <View style={styles.content} pointerEvents="none">
        <Text accessibilityRole="header" style={styles.heading}>
          遊びが終わりました
        </Text>
        {result && !result.recorded ? (
          result.cameraPermissionDenied ? (
            <>
              {/* FR3.3：「誰もいなかった」（見分けなし）と区別できる文にする */}
              <Text style={styles.message} testID="result-camera-denied">
                カメラの許可がなかったので、今回は時間を記録しませんでした
              </Text>
              <Text style={styles.hint} testID="result-camera-denied-hint">
                端末の設定からいつでも許可できます
              </Text>
            </>
          ) : (
            <Text style={styles.message} testID="result-not-played">
              今回は遊びませんでした
            </Text>
          )
        ) : null}
        {played !== null ? (
          <>
            <Text style={styles.time} accessibilityLabel={`遊んだ時間 ${formatDurationSpoken(played)}`} testID="result-time">
              {formatDuration(played)}
            </Text>
            {cameraUsed ? (
              <View style={styles.splitRow} testID="result-split-duration">
                <Text
                  style={styles.splitText}
                  accessibilityLabel={`ネコが見ていた時間 ${formatDurationSpoken(catDurationMs ?? 0)}`}
                  testID="result-cat-duration"
                >
                  ネコ：{formatDuration(catDurationMs ?? 0)}
                </Text>
                <Text
                  style={styles.splitText}
                  accessibilityLabel={`人間が見ていた時間 ${formatDurationSpoken(humanDurationMs ?? 0)}`}
                  testID="result-human-duration"
                >
                  人間：{formatDuration(humanDurationMs ?? 0)}
                </Text>
              </View>
            ) : (
              <Text style={styles.splitText} testID="result-no-split">
                カメラを使わなかったので、ネコと人間は分けていません
              </Text>
            )}
            {cappedAtMinutes !== undefined ? (
              <Text style={styles.hint} testID="result-capped">
                上限（{cappedAtMinutes}分）まで遊んだ
              </Text>
            ) : null}
            {status ? (
              <SaveStatus
                status={status}
                tone="result"
                failedDetail="ホームの『再試行』で送り直せます"
                testID="result-save-status"
              />
            ) : null}
          </>
        ) : null}
        <Text style={styles.hint}>画面に指で「α」を描くとホームに戻ります</Text>
      </View>
    </TouchSurface>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.resultDim },
  content: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.lg },
  heading: { fontSize: fontSize.title, color: colors.resultText, fontWeight: '600' },
  time: { fontSize: fontSize.resultTime, color: colors.resultText, fontWeight: '300' },
  splitRow: { flexDirection: 'row', gap: spacing.lg },
  splitText: { fontSize: fontSize.body, color: colors.resultText },
  message: { fontSize: fontSize.body + 4, color: colors.resultText },
  hint: { fontSize: fontSize.caption, color: colors.resultText, marginTop: spacing.xl },
});
