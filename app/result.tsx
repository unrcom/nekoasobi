/**
 * S5 遊びの結果（U8 の LC6。FR3.3, FR3.4, FR4.1〜FR4.7, FR9.1, FR10.5, FR13.2, NFR1）
 * - 暗めの画面に、遊んだ時間と保存状態。記録にしなかった遊び（0.4.0 から、触らず・見えた時間も 0 で、10 秒より短い遊びだけ。
 *   触らなくても 10 秒以上なら記録になる）は「今回は遊びませんでした」
 * - **`saveRecord` は呼ばない**（遊びの終わりに PlayFlow が 1 回だけ呼んでいる。SD1）。S5 は、結果の置き場（`resultStore`）の返事と、
 *   U6 の `recordState`・`subscribe` を読んで、保存の文を決める（`saveKindOf`。SD2・SD3）。付け直しても、saveRecord は増えない
 * - カメラの許可を断られて記録できなかったときは、「誰もいなかった」（見分けなし）と区別できる文と、設定から許可し直せる案内を出す（FR3.3・FR3.4）。
 *   見分けの部品がない端末（unsupported）は、許可の案内を出さず、M28（FR13.2）
 * - 上限（FR2.3）に達して終わったときは、「上限（○分）まで遊んだ」。上限なしでカメラを使わず 120 分で終わったときは「120 分まで遊んだ」、
 *   120 分を過ぎてから見分けなしになったときは M21（D6）
 * - 保存の文が捨てた（discarded）になったら M31 だけ。端末に置けていない（unsaved）は M62（再試行の案内は、どちらも出さない）
 * - ボタンは置かない。「α」を描いたときだけホームに戻る。それ以外の触り方では何も起きない
 * - 「α」の描き方を線が描かれていく動きで見せる（S2a と同じ絵）。iPhone の横向きは、絵を左・文を右に並べる
 */
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, BackHandler, StyleSheet, Text, View } from 'react-native';

import type { RecordState } from '../src/account/recordSyncTypes';
import type { StrokeEnd } from '../src/domain/alphaGesture';
import { displayDurationMs, formatDuration, formatDurationSpoken } from '../src/domain/records';
import { saveKindOf, type SaveKind } from '../src/play/saveKind';
import { SCREEN_TEXT } from '../src/shell/screenTexts';
import { SETTINGS_TEXT } from '../src/shell/settingsTexts';
import { usePlay, usePorts } from '../src/state/AppStateProvider';
import { clearLatestResult, getLatestResult, subscribeResult } from '../src/state/resultStore';
import { AlphaDrawing } from '../src/ui/AlphaDrawing';
import { guideArrangement, useLayout } from '../src/ui/layout';
import { SaveStatus, type SaveStatusKind } from '../src/ui/SaveStatus';
import { colors, fontSize, spacing } from '../src/ui/theme';
import { TouchSurface } from '../src/ui/TouchSurface';
import { useHideNavigationBar } from '../src/ui/useHideNavigationBar';

/** 保存の文の種類を、画面の部品の種類に直す（none は何も出さない） */
function statusOfKind(kind: SaveKind): SaveStatusKind | null {
  switch (kind) {
    case 'sent':
      return 'saved';
    case 'kept':
      return 'pending';
    case 'failed':
      return 'failed';
    case 'discarded':
      return 'discarded';
    case 'unsaved':
      return 'unsaved';
    case 'none':
      return null;
  }
}

/**
 * 上限の行（記録にした遊びだけ）。playCap は「上限（○分）まで遊んだ」。noCameraLimit は、120 分ちょうどで終わったら「120 分まで遊んだ」、
 * 120 分を過ぎてから見分けなしになったら M21（D6）。ほかの終わり方（owner・absent・background）は出さない。
 * 終わり方の入っていない結果（前の形）は、`cappedAtMinutes` があれば上限の行を出す。
 */
function capLineOf(result: ReturnType<typeof getLatestResult>): string | null {
  if (!result?.recorded) return null;
  if (result.endReason === 'noCameraLimit') {
    return result.noDetectAfterLimit ? SETTINGS_TEXT.M21 : SCREEN_TEXT.noCameraLimitReached;
  }
  if (result.endReason !== undefined && result.endReason !== 'playCap') return null;
  return result.record.cappedAtMinutes !== undefined ? `上限（${result.record.cappedAtMinutes}分）まで遊んだ` : null;
}

export default function ResultScreen() {
  const router = useRouter();
  const { records } = usePorts();
  const { leavePlay } = usePlay();
  const [result] = useState(() => getLatestResult());
  const clientId = result?.recorded ? result.record.clientId : null;
  const [kind, setKind] = useState<SaveKind>('none');
  const kindRef = useRef<SaveKind>('none');
  const leaving = useRef(false);
  useHideNavigationBar();
  // iPhone の横向きは高さが足りないので、「α」の絵を左・文を右に並べる（S2a の B-13 と同じ分け方）
  const side = guideArrangement(useLayout()) === 'side';

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, []);

  // 保存の文（SD2）：結果の置き場の返事の変わり目と U6 の知らせを、**先に**受け始め、そのあとで今の状態を 1 回読む。知らせのたびに読み直す。
  // 離れたあとの知らせは受けない（外す。画面を書きかえず、落ちず、警告も出さない）
  useEffect(() => {
    if (clientId === null) return undefined;
    let active = true;
    const recompute = () => {
      if (!active || leaving.current) return;
      const current = getLatestResult();
      const stored = current?.recorded && current.record.clientId === clientId ? current.save : undefined;
      let state: RecordState = 'unknown';
      try {
        state = records.recordState(clientId);
      } catch {
        // 読めなければ、覚えていないのと同じ（返事を使う）
      }
      const next = saveKindOf(kindRef.current, stored, state);
      if (next === kindRef.current) return;
      kindRef.current = next;
      setKind(next);
    };
    const unsubscribeResult = subscribeResult(recompute);
    const unsubscribeRecords = records.subscribe((event) => {
      if (event.clientId !== undefined && event.clientId !== clientId) return;
      recompute();
    });
    recompute();
    return () => {
      active = false;
      unsubscribeResult();
      unsubscribeRecords();
    };
  }, [clientId, records]);

  function handleStroke(stroke: StrokeEnd) {
    if (!stroke.isAlpha || leaving.current) return;
    leaving.current = true;
    AccessibilityInfo.announceForAccessibility('ホームに戻ります');
    clearLatestResult();
    // LC6・WF6：結果から離れるとき、U7 の本物の `leavePlay` で遊び中をやめる。遊び中にアカウントがなくなっていれば、ここで S0 に移る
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
  // 見分けの部品がない端末（FR13.2）：許可を断られたのとは別の文（M28）にする
  const unsupported = result?.cameraMode === 'unsupported';
  // 上限の行（FR2.3・D6）：ネコ・人間の時間（内訳）はそのまま、表示だけ加える
  const capLine = capLineOf(result);
  const status = statusOfKind(kind);
  const drawing = <AlphaDrawing tone="result" testID="result-alpha-animation" />;

  return (
    <TouchSurface style={styles.root} onStrokeEnd={handleStroke} testID="result-screen">
      {/* ネコの画面なので、時刻・電波・バッテリーも出さない */}
      <StatusBar hidden />
      <View style={[styles.content, side && styles.contentSide]} pointerEvents="none">
        {side ? drawing : null}
        <View style={styles.column}>
          <Text accessibilityRole="header" style={styles.heading}>
            遊びが終わりました
          </Text>
          {result && !result.recorded ? (
            result.cameraPermissionDenied || result.cameraMode === 'denied' ? (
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
              {unsupported ? (
                <Text style={styles.splitText} testID="result-camera-unsupported">
                  {SCREEN_TEXT.M28}
                </Text>
              ) : cameraUsed ? (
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
              {capLine !== null ? (
                <Text style={styles.hint} testID="result-capped">
                  {capLine}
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
          {side ? null : drawing}
          <Text style={styles.alphaHint}>画面に指で「α」を描くとホームに戻ります</Text>
        </View>
      </View>
    </TouchSurface>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.resultDim },
  content: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl, gap: spacing.lg },
  contentSide: { flexDirection: 'row', padding: spacing.md },
  column: { alignItems: 'center', gap: spacing.lg, flexShrink: 1 },
  alphaHint: { fontSize: fontSize.body, color: colors.resultText, textAlign: 'center' },
  heading: { fontSize: fontSize.title, color: colors.resultText, fontWeight: '600' },
  time: { fontSize: fontSize.resultTime, color: colors.resultText, fontWeight: '300' },
  splitRow: { flexDirection: 'row', gap: spacing.lg },
  splitText: { fontSize: fontSize.body, color: colors.resultText },
  message: { fontSize: fontSize.body + 4, color: colors.resultText },
  hint: { fontSize: fontSize.caption, color: colors.resultText, marginTop: spacing.xl },
});
