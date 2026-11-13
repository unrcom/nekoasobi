/**
 * カメラでネコ・人間を見分ける部品（FR1.1〜FR1.5, FR3.1〜FR3.4, NFR1）。
 * `app/camera-probe.tsx`（v0.2 Code Generation Revision 1・2）で確かめた結線を、
 * 遊び画面（`app/play.tsx`）でも使えるように共通化したもの（Revision 3・Step 29）。
 *
 * - `react-native-vision-camera`（前のカメラ）→ `useFrameOutput` の worklet から、
 *   `modules/look-detector`（Expo Local Module、iOS の Vision）を呼ぶ
 * - 部品が読み込めない・カメラの許可が得られない・iOS 17 未満などの端末では、
 *   見分けの結果を一度も返さない（呼び出し側は `src/domain/lookDetection.ts` の
 *   `isLookDetectionStale` で「見分けなし」（FR1.4・FR1.5）として扱う）
 * - 映像そのもの・顔や体の特徴の値は、この部品の外に一切出さない（NFR1）。
 *   呼び出し側に渡すのは `LookDetectionFrame`（見えているか・見ているかの有無）だけで、
 *   どこにも送信・保存しない
 * - カメラの映像そのものは、この部品の中だけで Camera（プレビュー）に渡し、画面には
 *   出さない（遊び画面はネコ・人間の状態だけを使う。Assumption A4）
 *
 * hooks のルール（呼ぶかどうかを実行時に分岐してはいけない）を守るため、`camera-probe.tsx`
 * と同じ 2 段構成にする：
 *   - `LookDetectionHost`（外側）：vision-camera・worklets の部品を動的に読み込み、
 *     読み込めたときだけ `LookDetectionActive` をマウントする
 *   - `LookDetectionActive`（内側）：部品が読み込めたときだけマウントされ、vision-camera・
 *     worklets の hooks を常に無条件で呼ぶ
 *
 * カメラの許可（FR3.1〜FR3.4）：
 * - `requestPermission()` を呼ぶと、端末の許可ダイアログが出る（まだ聞いていない場合）。
 *   断られても例外を投げない（FR3.2：断られたら見分けなしと同じに動く）
 * - 一度断られたあとの案内（設定から許可し直せること。FR3.4）は、呼び出し側の画面が表示する
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSharedValue } from 'react-native-reanimated';

import type { LookDetectionFrame } from '../domain/lookDetection';
import { detect as detectLook, isLookDetectorAvailable, type LookDetectionNativeResult } from '../../modules/look-detector';

/** 検出をかける間隔（ミリ秒）。camera-probe.tsx と同じ試作値（NFR2 は実機で調整）。 */
const DETECTION_INTERVAL_MS = 500;

/** 見分けがこの長さ（ミリ秒）返らなければ、詰まったとみなして次のコマを頼む。 */
const IN_FLIGHT_TIMEOUT_MS = 5_000;

export type CameraPermissionState = 'unknown' | 'granted' | 'denied';

/** 箱の番号（+1 retain）。返すのは Swift 側（LookDetector.detect）なので、release は使わない。 */
type NativeBuffer = { pointer: { toString(): string } };

type NativeFrame = {
  hasNativeBuffer: boolean;
  orientation: string;
  isMirrored: boolean;
  getNativeBuffer: () => NativeBuffer;
  dispose: () => void;
};

type VisionCameraModule = {
  Camera: React.ComponentType<Record<string, unknown>>;
  useCameraDevice: (position: string) => unknown;
  useFrameOutput: (props: { onFrame: (frame: NativeFrame) => void }) => unknown;
  VisionCamera?: { requestCameraPermission?: () => Promise<boolean> };
};

type ScheduleOnRN = <Args extends unknown[]>(fn: (...args: Args) => void, ...args: Args) => void;

function loadScheduleOnRN(): ScheduleOnRN | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('react-native-worklets');
    if (!mod || typeof mod.scheduleOnRN !== 'function') return null;
    return mod.scheduleOnRN as ScheduleOnRN;
  } catch (error) {
    console.warn('[LookDetection] react-native-worklets の scheduleOnRN を読み込めませんでした', error);
    return null;
  }
}

function loadVisionCameraModule(): VisionCameraModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('react-native-vision-camera');
    if (!mod || !mod.Camera || typeof mod.useFrameOutput !== 'function') return null;
    return mod as VisionCameraModule;
  } catch (error) {
    console.warn('[LookDetection] react-native-vision-camera を読み込めませんでした', error);
    return null;
  }
}

export type LookDetectionState = {
  /** 部品（vision-camera・worklets・ネイティブの LookDetector）が組み込めているか。 */
  available: boolean;
  /** カメラの許可の状態。 */
  permission: CameraPermissionState;
  /** 許可を聞く（FR3.1）。断られても例外を投げない（FR3.2）。 */
  requestPermission: () => Promise<void>;
  /** 最後に見分けの結果を受け取った時刻（ミリ秒）。一度も受け取っていなければ null。 */
  lastResultAt: number | null;
  /** 最後の見分け結果。一度も受け取っていなければ null。 */
  lastFrame: LookDetectionFrame | null;
  /** この端末で見分けができるか（iOS 17 未満などは false。FR1.2）。不明なら null。 */
  supported: boolean | null;
  /** 実機で結線を確かめるための数（確かめ用のビルドで遊び画面の隅に出す）。 */
  debug: LookDetectionDebug;
};

/** 実機で「どこで止まっているか」を見るための数。映像や顔の値は含まない（NFR1）。 */
export type LookDetectionDebug = {
  /** 前のカメラが見つかったか */
  deviceFound: boolean;
  /** カメラからコマが届いた数（間引く前） */
  framesSeen: number;
  /** 見分けを頼んで、結果が返った数 */
  detectCount: number;
  /** 見分けで誤りになった数と、最後の誤りの文 */
  errorCount: number;
  lastError: string | null;
};

const INITIAL_DEBUG: LookDetectionDebug = { deviceFound: false, framesSeen: 0, detectCount: 0, errorCount: 0, lastError: null };

type StatePatch = Partial<Pick<LookDetectionState, 'lastResultAt' | 'lastFrame' | 'supported'>> & { debug?: Partial<LookDetectionDebug> };

const UNAVAILABLE_STATE: LookDetectionState = {
  available: false,
  permission: 'denied',
  requestPermission: async () => undefined,
  lastResultAt: null,
  lastFrame: null,
  supported: null,
  debug: INITIAL_DEBUG,
};

/**
 * 部品が読み込めたときだけマウントされる内側の部品。vision-camera・worklets の
 * hooks をここで無条件に呼ぶ。許可が得られていなければカメラそのものは起動しない。
 */
function LookDetectionActive({
  visionCamera,
  scheduleOnRN,
  permission,
  onState,
}: {
  visionCamera: VisionCameraModule;
  scheduleOnRN: ScheduleOnRN;
  permission: CameraPermissionState;
  onState: (state: StatePatch) => void;
}) {
  const device = visionCamera.useCameraDevice('front');
  const ready = permission === 'granted' && device != null;

  const lastFrameAt = useSharedValue(0);
  const framesSeen = useSharedValue(0);
  /**
   * 見分けを頼んでいる最中か（頼んだ時刻。0 なら頼んでいない）。worklet（カメラ側）と
   * JS スレッドの両方から読み書きするので shared value にする。見分け中は新しいコマの
   * 箱を取り出さない（取り出した箱は、必ず LookDetector.detect に渡して Swift 側で返す）。
   */
  const inFlightSince = useSharedValue(0);
  const detectCountRef = useRef(0);
  const errorCountRef = useRef(0);
  // onState は毎レンダー新しい参照になりうるので、ref 経由で常に最新のものを呼ぶ
  // （detectFromFrameRef 自体は worklet から scheduleOnRN 経由で呼ばれる固定の関数）
  const onStateRef = useRef(onState);
  onStateRef.current = onState;

  /**
   * 箱の返し方（build 6 の実機で、15 コマほどでカメラが止まったための直し）：
   * - worklet の中で、frame.getNativeBuffer() で箱の番号（+1 retain）を取り出したら、
   *   その場で frame.dispose() する。NativeBuffer・Frame そのものは JS スレッドに渡さない
   *   （渡すと写しになり、release()・dispose() が元の箱に届かなかった）
   * - 番号の文字列だけを JS スレッドへ渡し、必ず LookDetector.detect に渡す。Swift 側が
   *   takeRetainedValue で引き取り、検出が終わると返す（呼び出し側は release() しない）
   */
  const detectFromFrameRef = useRef(async (pointerString: string, orientation: string, isMirrored: boolean) => {
    try {
      const result: LookDetectionNativeResult = await detectLook(pointerString, orientation, isMirrored);
      detectCountRef.current += 1;
      onStateRef.current({
        supported: result.supported,
        lastResultAt: Date.now(),
        lastFrame: { cat: result.cat, human: result.human },
        debug: { detectCount: detectCountRef.current },
      });
    } catch (error) {
      console.warn('[LookDetection] LookDetector.detect に失敗しました', error);
      errorCountRef.current += 1;
      onStateRef.current({ debug: { errorCount: errorCountRef.current, lastError: String(error) } });
    } finally {
      inFlightSince.value = 0;
    }
  });

  const detectOnJS = useMemo(
    () => (pointerString: string, orientation: string, isMirrored: boolean) => {
      void detectFromFrameRef.current(pointerString, orientation, isMirrored);
    },
    [],
  );

  const frameOutput = visionCamera.useFrameOutput({
    onFrame(frame: NativeFrame) {
      'worklet';
      framesSeen.value += 1;
      const nowMs = Date.now();
      // 間引き（DETECTION_INTERVAL_MS）・見分け中・箱のないコマは、箱を取り出さずにすぐ返す。
      // 見分けが IN_FLIGHT_TIMEOUT_MS 以上返らないときは、詰まったとみなして次を頼む
      const busy = inFlightSince.value !== 0 && nowMs - inFlightSince.value < IN_FLIGHT_TIMEOUT_MS;
      if (busy || nowMs - lastFrameAt.value < DETECTION_INTERVAL_MS || !frame.hasNativeBuffer) {
        frame.dispose();
        return;
      }
      lastFrameAt.value = nowMs;
      inFlightSince.value = nowMs;
      const nativeBuffer = frame.getNativeBuffer();
      const pointerString = nativeBuffer.pointer.toString();
      const orientation = frame.orientation;
      const isMirrored = frame.isMirrored;
      // 箱の番号（+1 retain）は Swift 側が引き取るので、ここでは release() しない
      frame.dispose();
      scheduleOnRN(detectOnJS, pointerString, orientation, isMirrored);
    },
  });

  // 結線の確かめ用：前のカメラの有無と、届いたコマ数を 1 秒ごとに知らせる
  const deviceFound = device != null;
  useEffect(() => {
    onStateRef.current({ debug: { deviceFound, framesSeen: framesSeen.value } });
    const timer = setInterval(() => onStateRef.current({ debug: { framesSeen: framesSeen.value } }), 1000);
    return () => clearInterval(timer);
  }, [deviceFound, framesSeen]);

  if (!ready) return null;
  const CameraPreview = visionCamera.Camera;
  // プレビューは画面には出さない（遊び画面に映像を出さない。Assumption A4）。
  // isActive のカメラとして動かすためだけに、見えない位置にレンダーする。
  return (
    <CameraPreview
      style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }}
      isActive
      device={device}
      outputs={[frameOutput]}
    />
  );
}

/**
 * カメラでの見分けを有効にする部品。`enabled` が false の間は、部品の読み込み・
 * 権限確認・フレーム処理のいずれも行わない（カメラを使わない遊び・カメラが使えない
 * 環境でも、今までどおり触って遊べるようにするため。Constraints）。
 *
 * 子に状態（`LookDetectionState`）を渡す（render props）。見た目は何も描かない。
 */
export function LookDetectionHost({
  enabled,
  children,
}: {
  enabled: boolean;
  children: (state: LookDetectionState) => React.ReactNode;
}) {
  const visionCamera = useMemo(() => (enabled ? loadVisionCameraModule() : null), [enabled]);
  const scheduleOnRN = useMemo(() => (enabled ? loadScheduleOnRN() : null), [enabled]);
  const available = enabled && visionCamera !== null && scheduleOnRN !== null && isLookDetectorAvailable();

  const [permission, setPermission] = useState<CameraPermissionState>('unknown');
  const [lastResultAt, setLastResultAt] = useState<number | null>(null);
  const [lastFrame, setLastFrame] = useState<LookDetectionFrame | null>(null);
  const [supported, setSupported] = useState<boolean | null>(null);
  const [debug, setDebug] = useState<LookDetectionDebug>(INITIAL_DEBUG);

  // enabled が切り替わったら（通常は遊び1回につき固定）、状態をリセットする
  useEffect(() => {
    setPermission('unknown');
    setLastResultAt(null);
    setLastFrame(null);
    setSupported(null);
    setDebug(INITIAL_DEBUG);
  }, [enabled]);

  const requestPermission = useCallback(async () => {
    if (!available || !visionCamera) {
      setPermission('denied');
      return;
    }
    try {
      const factory = visionCamera.VisionCamera;
      if (!factory || typeof factory.requestCameraPermission !== 'function') {
        setPermission('denied');
        return;
      }
      // factory から切り離さずに呼ぶ（実機の iPad (A16) で EXC_BAD_ACCESS を確認済み。
      // code-summary.md「実機確認時に人が直した点」参照）
      const granted: boolean = await factory.requestCameraPermission();
      setPermission(granted ? 'granted' : 'denied');
    } catch (error) {
      console.warn('[LookDetection] カメラの許可の確認に失敗しました', error);
      setPermission('denied');
    }
  }, [available, visionCamera]);

  const onState = useCallback(
    (patch: StatePatch) => {
      if (patch.lastResultAt !== undefined) setLastResultAt(patch.lastResultAt);
      if (patch.lastFrame !== undefined) setLastFrame(patch.lastFrame);
      if (patch.supported !== undefined) setSupported(patch.supported);
      const debugPatch = patch.debug;
      if (debugPatch !== undefined) setDebug((d) => ({ ...d, ...debugPatch }));
    },
    [],
  );

  const state: LookDetectionState = available
    ? { available, permission, requestPermission, lastResultAt, lastFrame, supported, debug }
    : UNAVAILABLE_STATE;

  return (
    <>
      {available && visionCamera !== null && scheduleOnRN !== null && permission === 'granted' ? (
        <LookDetectionActive visionCamera={visionCamera} scheduleOnRN={scheduleOnRN} permission={permission} onState={onState} />
      ) : null}
      {children(state)}
    </>
  );
}
