/**
 * 実機でのカメラ部品の確かめ専用画面（v0.2 Code Generation Step 5・Revision 1 Step 9〜10・
 * Revision 2 Step 16〜21、FR1.1〜FR1.4、Constraints）。
 * 既存の画面（ホームなど）からは案内しない。Expo Router の `/camera-probe` で直接開く
 * （process.env.EXPO_PUBLIC_CAMERA_PROBE === '1' のビルドのときだけ、ホーム画面に
 * 入口を出す。Revision 2 Step 17 参照）。
 *
 * 目的：前のカメラの実際の映像から、iOS の Vision（ネコの関節・姿勢、人間の顔の向き）で
 * 本当に見分けられるかを実機で確かめる。src/domain/lookDetection.ts の判定
 * （ネコ・人間：見ている／映っている／いない）を画面に大きく表示して、写真や動画・
 * 実物のネコ・人間を、床置き・立てかけで前に置いたり取り除いたりして変化を見る。
 *
 * 結線（Revision 2・Step 19〜22）：
 *   useFrameOutput({ onFrame }) の worklet 内で、1 フレームごとに
 *   frame.getNativeBuffer()（CVPixelBufferRef への UInt64 ポインタ、
 *   react-native-vision-camera v5 の契約）を取得し、frame.orientation・
 *   frame.isMirrored も合わせて、scheduleOnRN で JS スレッドに渡して、
 *   modules/look-detector/（Expo Local Module、Vision 呼び出し）を非同期に呼ぶ。
 *   ネイティブバッファ（nativeBuffer）は、この検出が終わる（Promise が解決・
 *   失敗する）まで release() しない（Step 19）。間引いて使わなかったフレームは
 *   即座に dispose する。
 *   結果は src/domain/lookDetection.ts の LookDetectionFrame の形に変換し、
 *   lookDetectionStateOf にかけて画面に表示する。
 *
 * iOS バージョン（Step 16）：ネイティブ側（modules/look-detector）が
 *   iOS 17 未満の端末では `supported: false` を返す。この画面はそれを受けて
 *   「この端末では見分けできません（iOS 17 以上が必要）」と表示する。
 *
 * worklet・スレッドをまたぐ値（Revision 2・Step 21）：
 *   react-native-worklets 0.13 のソース（node_modules/react-native-worklets/src/
 *   threads.native.ts）を確認した。`runOnJS`（このファイルでは scheduleOnRN を
 *   直接使う）に渡す関数を worklet の外（React コンポーネント本体）で作ること自体は
 *   正しい使い方（ドキュメント例・createSerializable の非 worklet 関数パスが
 *   this を想定している）。一方、`lastFrameAtRef` のような通常の useRef は
 *   JS スレッドのオブジェクトであり、UI/Worklet スレッドで動く onFrame の中から
 *   直接書き換えても、JS スレッド側に同期される保証がない（worklet は値を
 *   JS オブジェクトからコピー・シリアライズして実行するため）。そのため
 *   `lastFrameAtRef` は `useSharedValue`（react-native-reanimated、
 *   FpsMeter.tsx と同じもの。worklet・JS の両スレッドから安全に読み書きできる）
 *   に置き換えた。
 *
 * react-native-vision-camera・react-native-worklets の hooks（useFrameOutput・
 * useCameraDevice など）は、部品そのものが読み込めない環境では呼び出せない
 * （hooks のルール上、呼ぶかどうかを実行時に分岐してはいけない）。そのため
 * この画面は 2 段構成にする：
 *   - `CameraProbeScreen`（外側）：require() で部品を動的に読み込み、
 *     読み込めた場合だけ `CameraProbeReady` をマウントする（マウントの有無で
 *     hooks 呼び出しの条件分岐を安全に行う。部品が無い・権限がない場合は
 *     フォールバック表示だけを出す）
 *   - `CameraProbeReady`（内側）：部品が読み込めたときだけマウントされ、
 *     vision-camera・worklets の hooks を常に無条件で呼ぶ
 *
 *   実機で確かめていない点（不確実、code-summary.md にも記載）：
 *   - NativeBuffer のポインタが、worklet → JS → ネイティブモジュール呼び出しの
 *     往復のあいだ有効なままか（解放タイミングは Step 19 で検出完了後に
 *     移したが、実機での確認はまだ）
 *   - VNDetectAnimalBodyPoseRequest・VNDetectFaceRectanglesRequest の実機での
 *     検出精度・処理の速さ（NFR2 相当の滑らかさを崩さないか）
 *   - 前のカメラの isMirrored=true のケースでの orientation 入れ替え
 *     （modules/look-detector/ios/LookDetector.swift の orientationFor）が
 *     実機の見え方と一致するか
 *   - New Architecture 下での Expo Local Module（TurboModule 相当）の動作
 *
 * 部品が組み込めなかった場合（モジュールの読み込みに失敗、権限がない、カメラがないなど）は、
 * カメラのプレビューを出さず、「見分けの部品が組み込めなかった」旨を表示する（Step 5 のフォールバック、
 * そのまま残す）。見分けの結果は常に absent 扱いになる（isLookDetectionStale により見分けなしになる）。
 */
import { useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useSharedValue } from 'react-native-reanimated';

import { isLookDetectionStale, lookDetectionStateOf, type LookDetectionFrame, type LookState } from '../src/domain/lookDetection';
import { detect as detectLook, isLookDetectorAvailable, type LookDetectionNativeResult } from '../modules/look-detector';
import { Button, Heading } from '../src/ui/controls';
import { colors, fontSize, spacing } from '../src/ui/theme';

const TICK_MS = 500;
/**
 * 検出をかける間隔（ミリ秒）。カメラは毎フレーム（数十 fps）呼ぶが、Vision の
 * 推論は重いので間引く。この値は試作値であり、実機の滑らかさを見て調整する前提
 * （NFR2 は本実装の対象。この確かめ段階では対象外）。
 */
const DETECTION_INTERVAL_MS = 500;

type VisionCameraModule = {
  Camera: React.ComponentType<Record<string, unknown>>;
  useCameraDevice: (position: string) => unknown;
  useFrameOutput: (props: { onFrame: (frame: NativeFrame) => void }) => unknown;
  VisionCamera?: { requestCameraPermission?: () => Promise<boolean> };
};

type NativeBuffer = { pointer: { toString(): string }; release: () => void };

type NativeFrame = {
  hasNativeBuffer: boolean;
  /** Frame に対する相対回転。'up'|'right'|'down'|'left'（react-native-vision-camera の CameraOrientation）。 */
  orientation: string;
  /** 出力はミラーされているが、実ピクセルバッファ自体はミラーされていないか。 */
  isMirrored: boolean;
  getNativeBuffer: () => NativeBuffer;
  dispose: () => void;
};

/**
 * react-native-worklets の scheduleOnRN を安全に読み込む。useFrameOutput の
 * onFrame は worklet として実行されるため、JS スレッドの非同期処理
 * （modules/look-detector の detect）を呼ぶにはこの関数で橋渡しする必要がある。
 * runOnJS は react-native-worklets 0.13 で deprecated（scheduleOnRN を使う）。
 */
type ScheduleOnRN = <Args extends unknown[]>(fn: (...args: Args) => void, ...args: Args) => void;

function loadScheduleOnRN(): ScheduleOnRN | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('react-native-worklets');
    if (!mod || typeof mod.scheduleOnRN !== 'function') return null;
    return mod.scheduleOnRN as ScheduleOnRN;
  } catch (error) {
    console.warn('[camera-probe] react-native-worklets の scheduleOnRN を読み込めませんでした', error);
    return null;
  }
}

/**
 * react-native-vision-camera を安全に読み込む。インストールされていない、
 * または実機で組み込めない環境では null を返し、呼び出し側はプレビューなしの
 * 表示に切り替える（計画 Step 5）。静的 import にすると、この部品を
 * 入れていない環境で型解決・バンドルに失敗するため、あえて動的に読み込む。
 */
function loadVisionCameraModule(): VisionCameraModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('react-native-vision-camera');
    if (!mod || !mod.Camera || typeof mod.useFrameOutput !== 'function') return null;
    return mod as VisionCameraModule;
  } catch (error) {
    console.warn('[camera-probe] react-native-vision-camera を読み込めませんでした', error);
    return null;
  }
}

const LOOK_STATE_LABEL: Record<LookState, string> = {
  looking: '見ている',
  visible: '映っている',
  absent: 'いない',
};

const NO_DETECTION_LABEL = '見分けなし';

function labelOf(state: LookState | null): string {
  return state === null ? NO_DETECTION_LABEL : LOOK_STATE_LABEL[state];
}

type DetectionDisplayProps = {
  catState: LookState | null;
  humanState: LookState | null;
  detectorError: string | null;
  unsupportedOs: boolean;
};

function DetectionResultRow({ catState, humanState, detectorError, unsupportedOs }: DetectionDisplayProps) {
  return (
    <>
      <View style={styles.resultRow}>
        <View style={styles.resultCard}>
          <Text style={styles.resultLabel}>ネコ</Text>
          <Text style={styles.resultValue} testID="camera-probe-cat-state">
            {labelOf(catState)}
          </Text>
        </View>
        <View style={styles.resultCard}>
          <Text style={styles.resultLabel}>人間</Text>
          <Text style={styles.resultValue} testID="camera-probe-human-state">
            {labelOf(humanState)}
          </Text>
        </View>
      </View>
      {unsupportedOs ? (
        <Text style={styles.fallbackText} testID="camera-probe-unsupported-os">
          この端末では見分けできません（iOS 17 以上が必要）
        </Text>
      ) : null}
      {detectorError ? (
        <Text style={styles.fallbackText} testID="camera-probe-detector-error">
          {detectorError}
        </Text>
      ) : null}
    </>
  );
}

/**
 * 部品（react-native-vision-camera・react-native-worklets）が読み込め、
 * カメラの許可も得られたときだけマウントされる内側のコンポーネント。
 * vision-camera・worklets の hooks をここで無条件に呼ぶ。
 */
function CameraProbeReady({ visionCamera, scheduleOnRN }: { visionCamera: VisionCameraModule; scheduleOnRN: ScheduleOnRN }) {
  const device = visionCamera.useCameraDevice('front');

  const lastResultAtRef = useRef<number | null>(null);
  const inFlightRef = useRef(false);
  const [result, setResult] = useState<LookDetectionNativeResult | null>(null);
  const [detectorError, setDetectorError] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  // 検出の間引きに使う最後のフレーム時刻。onFrame worklet（UI/Worklet スレッド）
  // の中で読み書きするため、通常の useRef ではなく useSharedValue にする
  // （Revision 2・Step 21。react-native-worklets のソースで、worklet から
  // 書き換えた通常の JS オブジェクトの値が JS スレッド側に同期される保証がないと
  // 確認したため）。
  const lastFrameAt = useSharedValue(0);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);

  /**
   * modules/look-detector を呼び、Vision の検出結果を state に反映する。
   * worklet から scheduleOnRN で呼ばれるため、JS スレッドで実行される
   * 通常の async 関数でよい。呼び出し中（inFlightRef）は新しい呼び出しを
   * 間引く（検出が追いつかないほど速くフレームが来た場合に、呼び出しが
   * 積み重なるのを防ぐ）。
   *
   * ネイティブバッファ（nativeBuffer）の release・frame の dispose は、
   * この検出が終わる（成功・失敗いずれでも）まで呼ばず、必ず finally で
   * 呼ぶ（Revision 2・Step 19。見分けの Promise が解決・失敗する前に
   * バッファを手放さない。かつ、どの分岐でも必ず呼ばれるのでリークしない）。
   *
   * nativeBuffer・frame は Nitro HybridObject（react-native-nitro-modules）
   * であり、スレッドをまたいでネイティブ参照を共有するための契約を持つ
   * オブジェクトなので、ポインタ文字列と違って、オブジェクトそのものを
   * scheduleOnRN の引数としてそのまま渡す（worklet → JS スレッド）。
   * release()・dispose() は参照さえあればどちらのスレッドからでも呼べる
   * 通常のメソッド呼び出しであるため、JS スレッド側（この関数の finally）で
   * 呼んでよい。
   */
  const detectFromFrameRef = useRef(
    async (pointerString: string, orientation: string, isMirrored: boolean, nativeBuffer: NativeBuffer, frame: NativeFrame) => {
      if (inFlightRef.current) {
        nativeBuffer.release();
        frame.dispose();
        return;
      }
      if (!isLookDetectorAvailable()) {
        setDetectorError('LookDetector（ネイティブモジュール）が見つかりません（ios/ への組み込み手順は code-summary.md 参照）');
        nativeBuffer.release();
        frame.dispose();
        return;
      }
      inFlightRef.current = true;
      try {
        const nativeResult = await detectLook(pointerString, orientation, isMirrored);
        lastResultAtRef.current = Date.now();
        setResult(nativeResult);
        setDetectorError(null);
      } catch (error) {
        // 検出の失敗（Vision のエラー・ポインタ不正など）は、見分けなし表示に
        // 倒す（lastResultAtRef を更新しないので、isLookDetectionStale が
        // やがて「見分けなし」にする）。エラー自体は画面にも出し、
        // 実機確認の記録（camera-probe-findings.md）で扱えるようにする。
        console.warn('[camera-probe] LookDetector.detect に失敗しました', error);
        setDetectorError('見分けの処理に失敗しました（詳しくは camera-probe-findings.md 参照）');
      } finally {
        inFlightRef.current = false;
        // 検出が終わった（成功・失敗いずれでも）ので、ここでネイティブバッファを
        // 手放す（Step 19。間引かれて使われなかったフレームは、呼び出し元
        // の onFrame worklet が即座に dispose するため、ここには来ない）。
        nativeBuffer.release();
        frame.dispose();
      }
    },
  );

  const detectOnJS = useMemo(
    () =>
      (pointerString: string, orientation: string, isMirrored: boolean, nativeBuffer: NativeBuffer, frame: NativeFrame) => {
        void detectFromFrameRef.current(pointerString, orientation, isMirrored, nativeBuffer, frame);
      },
    [],
  );

  const frameOutput = visionCamera.useFrameOutput({
    onFrame(frame) {
      'worklet';
      const nowMs = Date.now();
      if (nowMs - lastFrameAt.value < DETECTION_INTERVAL_MS) {
        // 間引いたフレームはネイティブバッファを取得していないので、
        // そのまま即座に dispose してよい（Revision 2・Step 19）。
        frame.dispose();
        return;
      }
      lastFrameAt.value = nowMs;

      if (!frame.hasNativeBuffer) {
        frame.dispose();
        return;
      }
      const nativeBuffer = frame.getNativeBuffer();
      // pointer は bigint（UInt64）。JS ブリッジの精度劣化を避けるため
      // 文字列化してから JS スレッドへ渡す（modules/look-detector/ios/
      // LookDetector.swift 側のコメント参照）。
      const pointerString = nativeBuffer.pointer.toString();
      const orientation = frame.orientation;
      const isMirrored = frame.isMirrored;
      // nativeBuffer・frame への参照はそのまま JS スレッドへ渡す。検出が
      // 終わるまで release()・dispose() は呼ばない（Step 19。detectOnJS →
      // detectFromFrameRef.current の finally で、検出完了後に呼ばれる）。
      scheduleOnRN(detectOnJS, pointerString, orientation, isMirrored, nativeBuffer, frame);
    },
  });

  const unsupportedOs = result !== null && result.supported === false;
  const stale = isLookDetectionStale(lastResultAtRef.current, now);
  const lookFrame: LookDetectionFrame | null =
    result === null ? null : { cat: result.cat, human: result.human };
  const catState = stale || lookFrame === null ? null : lookDetectionStateOf(lookFrame).cat;
  const humanState = stale || lookFrame === null ? null : lookDetectionStateOf(lookFrame).human;

  const CameraPreview = visionCamera.Camera;

  return (
    <>
      <View style={styles.previewArea} testID="camera-probe-preview-area">
        {device ? (
          <CameraPreview style={styles.preview} isActive device={device} outputs={[frameOutput]} />
        ) : (
          <View style={styles.previewFallback}>
            <Text style={styles.fallbackText} testID="camera-probe-unavailable">
              前のカメラが見つかりませんでした
            </Text>
          </View>
        )}
      </View>
      <DetectionResultRow catState={catState} humanState={humanState} detectorError={detectorError} unsupportedOs={unsupportedOs} />
    </>
  );
}

type ProbeStatus = 'loading' | 'unavailable' | 'ready';

export default function CameraProbeScreen() {
  const router = useRouter();
  const visionCamera = useMemo(() => loadVisionCameraModule(), []);
  const scheduleOnRN = useMemo(() => loadScheduleOnRN(), []);
  const [status, setStatus] = useState<ProbeStatus>(visionCamera === null || scheduleOnRN === null ? 'unavailable' : 'loading');
  const [permissionError, setPermissionError] = useState<string | null>(null);

  useEffect(() => {
    if (visionCamera === null || scheduleOnRN === null) {
      setStatus('unavailable');
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const factory = visionCamera.VisionCamera;
        if (!factory || typeof factory.requestCameraPermission !== 'function') {
          throw new Error('VisionCamera.requestCameraPermission が見つかりませんでした');
        }
        // react-native-vision-camera v5 の requestCameraPermission() は
        // Promise<boolean> を返す（CameraFactory.nitro.ts で確認。Revision 2・Step 18）。
        // Nitro の関数は持ち主（factory）から切り離して呼ぶと this が無くなり、
        // アプリごと落ちる（実機の iPad (A16) で確認）。必ず factory.〜() の形で呼ぶ。
        const granted: boolean = await factory.requestCameraPermission();
        if (cancelled) return;
        if (!granted) {
          setPermissionError('カメラの許可が得られませんでした');
          setStatus('unavailable');
          return;
        }
        setStatus('ready');
      } catch (error) {
        if (cancelled) return;
        console.warn('[camera-probe] カメラの許可の確認に失敗しました', error);
        setPermissionError('カメラの許可を確認できませんでした');
        setStatus('unavailable');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [visionCamera, scheduleOnRN]);

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.topBar}>
        <Button label="< 戻る" onPress={() => router.back()} variant="link" testID="camera-probe-back-button" />
        <Heading testID="camera-probe-heading">カメラ部品の確かめ</Heading>
      </View>

      {status === 'ready' && visionCamera && scheduleOnRN ? (
        <CameraProbeReady visionCamera={visionCamera} scheduleOnRN={scheduleOnRN} />
      ) : (
        <>
          <View style={styles.previewArea} testID="camera-probe-preview-area">
            <View style={styles.previewFallback}>
              <Text style={styles.fallbackText} testID="camera-probe-unavailable">
                {status === 'loading'
                  ? 'カメラを準備しています…'
                  : '見分けの部品が組み込めなかった（カメラのプレビューは出せません）'}
              </Text>
              {permissionError ? <Text style={styles.fallbackText}>{permissionError}</Text> : null}
            </View>
          </View>
          <DetectionResultRow catState={null} humanState={null} detectorError={null} unsupportedOs={false} />
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.surface },
  topBar: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, padding: spacing.md },
  previewArea: { flex: 1, backgroundColor: colors.playBgDark, margin: spacing.md, borderRadius: 8, overflow: 'hidden' },
  preview: { flex: 1 },
  previewFallback: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.lg, gap: spacing.sm },
  fallbackText: { color: colors.resultText, fontSize: fontSize.body, textAlign: 'center' },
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
