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
import type { RecordState } from '../src/account/recordSyncTypes';
import type { SaveOutcome } from '../src/account/types';
import { usePlay, usePorts } from '../src/state/AppStateProvider';
import { clearLatestResult, getLatestResult } from '../src/state/resultStore';
import { SaveStatus, type SaveStatusKind } from '../src/ui/SaveStatus';
import { colors, fontSize, spacing } from '../src/ui/theme';
import { TouchSurface } from '../src/ui/TouchSurface';
import { useHideNavigationBar } from '../src/ui/useHideNavigationBar';

/**
 * U6 の保存の結果・記録の様子を、今の結果画面の表示に直す（B7 の仮のつなぎ。NFR10.4 の (2)。U8 が置きかえる）。
 * 端末にも置けなかった（`failed`・`unsaved`）記録は「保存できていない」と同じに出す。捨てられた（`discarded`。アカウントがなくなった）
 * 記録と、覚えていない（`unknown`）記録は、何も出さない（U8 が文を決める）。
 */
function statusOfOutcome(outcome: SaveOutcome): SaveStatusKind | null {
  switch (outcome) {
    case 'sent':
      return 'saved';
    case 'kept':
      return 'pending';
    case 'failed':
      return 'failed';
    default:
      return null;
  }
}
function statusOfState(state: RecordState): SaveStatusKind | null {
  switch (state) {
    case 'sent':
      return 'saved';
    case 'kept':
      return 'pending';
    case 'failed':
    case 'unsaved':
      return 'failed';
    default:
      return null;
  }
}

export default function ResultScreen() {
  const router = useRouter();
  const { records } = usePorts();
  const { leavePlay } = usePlay();
  const [result] = useState(() => getLatestResult());
  const [status, setStatus] = useState<SaveStatusKind | null>(null);
  const leaving = useRef(false);
  useHideNavigationBar();

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, []);

  // 1回の遊びを1件として保存する（U6 の `saveRecord`。持ち主はアカウントの側が決める。同じ記録は二度送らない）。
  // 様子の変わりは、この記録のものだけを受ける
  useEffect(() => {
    if (!result?.recorded) return undefined;
    const { record } = result;
    let active = true;
    const unsubscribe = records.subscribe((event) => {
      if (event.clientId !== record.clientId || event.state === undefined) return;
      const next = statusOfState(event.state);
      if (active && next !== null) setStatus(next);
    });
    records
      .saveRecord(record)
      .then((saved) => active && setStatus(statusOfOutcome(saved.outcome)))
      .catch(() => active && setStatus('failed')); // `saveRecord` は投げない約束（C-B3）。投げても、遊びの流れは止めない
    return () => {
      active = false;
      unsubscribe();
    };
  }, [result, records]);

  function handleStroke(stroke: StrokeEnd) {
    if (!stroke.isAlpha || leaving.current) return;
    leaving.current = true;
    AccessibilityInfo.announceForAccessibility('ホームに戻ります');
    clearLatestResult();
    // B7 の仮のつなぎ（NFR10.4 の (1)）：遊び中をやめる。遊び中にアカウントがなくなっていれば、ここで S0 に移る
    void leavePlay();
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
