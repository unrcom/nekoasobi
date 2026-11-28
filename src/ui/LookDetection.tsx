/**
 * カメラでネコ・人間を見分ける部品（FR13.1・FR13.2・FR1.1〜FR1.5・FR3.1〜FR3.4・NFR1。U4）。
 * 遊びの画面（`app/play.tsx`）と確かめ画面（`app/camera-probe.tsx`）が、**この 1 つの作り**を使う（BR6.1）。
 * 違うのは、映像を画面に出すか（`previewVisible`。確かめ画面だけ。BR5.2）と、確かめ用の表示だけ。
 *
 * 状態の決まり（SM1）は `src/domain/lookSession.ts`（純粋な関数）が持ち、この部品は、カメラ・許可・見分けの部品を呼んで、
 * その結果を決まりに渡すだけ。子には `LookFeed`（状態・見分けの力・今の結果・確かめ用の数）を渡す。
 *
 * - `react-native-vision-camera`（前のカメラ）→ `useFrameOutput` の worklet から、`modules/look-detector`
 *   （iOS は Vision、Android は ML Kit）を呼ぶ
 * - 部品が読み込めない・端末の力がない・前のカメラがない・5 秒で調べ終わらない、のときは、カメラを開かず、許可も聞かない
 *   （`unsupported`。BR2.1・BR2.2）。許可を断られたら `denied`（BR2.3）。この 2 つは、その回の間は変わらない（BR2.5）
 * - 許可を聞くのは、子が `controls.requestPermission()` で頼んだときだけ（BR2.6）。聞く呼び出しは、この部品の 1 か所だけ（SD7）
 * - 映像そのもの・顔や体の特徴の値は、この部品の外に一切出さない・保存しない・送らない（NFR1）。
 *   子に渡すのは `LookFeed` だけ。映像は、確かめ画面（`previewVisible`）のときだけ画面に出す
 * - コマの箱は、取り出したらその場で `frame.dispose()` し、番号の文字列だけを JS へ渡す。
 *   箱は、見分けの部品（ネイティブ）が 1 回だけ返す（BR3.4）
 *
 * hooks のルール（呼ぶかどうかを実行時に分岐してはいけない）を守るため、vision-camera・worklets の hooks は、
 * 見分けている間（`running`）だけマウントする内側の部品（`LookCameraRunner`）で、常に無条件で呼ぶ。
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, type StyleProp, type ViewStyle } from 'react-native';
import { useSharedValue } from 'react-native-reanimated';

import { LOOK_CAMERA_LIGHT, LOOK_TUNING, type LookPlatform } from '../domain/lookDetection';
import {
  OFF_FEED,
  beginDetect,
  canTakeFrame,
  endSession,
  onCheckResult,
  onCheckTimeout,
  onDetectError,
  onDetectResult,
  onPermissionResult,
  onTick,
  requestPermission as requestPermissionOf,
  startSession,
  toFeed,
  withCameraDebug,
  type CheckInput,
  type LookFeed,
  type LookSession,
} from '../domain/lookSession';
import { capability as detectorCapability, detect as detectLook, isLookDetectorAvailable } from '../../modules/look-detector';
import { LookLog } from './LookLog';

/** コマを取る間（ミリ秒）。iOS・Android 同じ（BR3.1）。 */
const DETECTION_INTERVAL_MS = LOOK_TUNING.detectionIntervalMs;

/** 見分けがこの長さ（ミリ秒）返らなければ、詰まったとみなして次のコマを頼む（BR3.3）。 */
const IN_FLIGHT_TIMEOUT_MS = LOOK_TUNING.inFlightTimeoutMs;

/** 箱の番号（+1 retain）。返すのはネイティブ側（detect）なので、release は使わない。 */
type NativeBuffer = { pointer: { toString(): string } };

type NativeFrame = {
  hasNativeBuffer: boolean;
  orientation: string;
  isMirrored: boolean;
  getNativeBuffer: () => NativeBuffer;
  dispose: () => void;
};

type CameraDeviceFactoryLike = unknown;

type VisionCameraModule = {
  Camera: React.ComponentType<Record<string, unknown>>;
  useCameraDevice: (position: string) => unknown;
  useFrameOutput: (props: { onFrame: (frame: NativeFrame) => void; pixelFormat?: string }) => unknown;
  getCameraDevice?: (factory: CameraDeviceFactoryLike, position: string) => unknown;
  VisionCamera?: {
    requestCameraPermission?: () => Promise<boolean>;
    createDeviceFactory?: () => Promise<CameraDeviceFactoryLike>;
  };
};

type ScheduleOnRN = <Args extends unknown[]>(fn: (...args: Args) => void, ...args: Args) => void;

function loadScheduleOnRN(): ScheduleOnRN | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('react-native-worklets');
    if (!mod || typeof mod.scheduleOnRN !== 'function') return null;
    return mod.scheduleOnRN as ScheduleOnRN;
  } catch {
    LookLog.warn('react-native-worklets を読み込めませんでした');
    return null;
  }
}

function loadVisionCameraModule(): VisionCameraModule | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('react-native-vision-camera');
    if (!mod || !mod.Camera || typeof mod.useFrameOutput !== 'function') return null;
    return mod as VisionCameraModule;
  } catch {
    LookLog.warn('react-native-vision-camera を読み込めませんでした');
    return null;
  }
}

/** 前のカメラがあるか（許可は要らない。W1 の 4）。調べられなければ false。 */
async function hasFrontCamera(visionCamera: VisionCameraModule): Promise<boolean> {
  try {
    const owner = visionCamera.VisionCamera;
    if (!owner || typeof owner.createDeviceFactory !== 'function' || typeof visionCamera.getCameraDevice !== 'function') return false;
    // 持ち主から切り離さずに呼ぶ（Nitro の関数は、切り離すとアプリごと落ちる。実機の iPad で確認済み）
    const factory = await owner.createDeviceFactory();
    return visionCamera.getCameraDevice(factory, 'front') != null;
  } catch {
    return false;
  }
}

/** 子から使う頼み口（W2）。 */
export type LookDetectionControls = {
  /** 許可を聞いて、の頼み。ready になっていれば聞き、checking の間なら覚えて ready になったらすぐ聞く（BR2.6） */
  requestPermission: () => void;
};

/**
 * 見分けている間（running）だけマウントされる内側の部品。vision-camera・worklets の hooks をここで無条件に呼ぶ。
 * カメラは、見えない大きさで動かす（遊びの画面に映像を出さない。BR5.2）。確かめ画面だけ、`previewStyle` の大きさで映像を出す。
 */
function LookCameraRunner({
  visionCamera,
  scheduleOnRN,
  previewVisible,
  previewStyle,
  begin,
  finishResult,
  finishError,
  onCameraDebug,
}: {
  visionCamera: VisionCameraModule;
  scheduleOnRN: ScheduleOnRN;
  previewVisible: boolean;
  previewStyle: StyleProp<ViewStyle> | undefined;
  begin: () => number | null;
  finishResult: (seq: number, answer: unknown) => void;
  finishError: (seq: number, error: unknown) => void;
  onCameraDebug: (patch: { deviceFound: boolean; framesSeen: number }) => void;
}) {
  const device = visionCamera.useCameraDevice('front');

  const lastFrameAt = useSharedValue(0);
  const framesSeen = useSharedValue(0);
  /**
   * 見分けを頼んでいる最中か（頼んだ時刻。0 なら頼んでいない）。worklet（カメラ側）と JS スレッドの両方から
   * 読み書きするので shared value にする。見分け中は新しいコマの箱を取り出さない（BR3.2）。
   */
  const inFlightSince = useSharedValue(0);
  /** いちばん新しく頼んだ番号。古い頼み（詰まりとみなしたもの）が終わっても、新しい頼みの待ちは解かない */
  const latestSeqRef = useRef<number | null>(null);

  const handlersRef = useRef({ begin, finishResult, finishError });
  handlersRef.current = { begin, finishResult, finishError };

  /**
   * 見分けを頼む（JS スレッド）。箱は取り出した時点で、必ず `detect` に渡す（見分けの部品が 1 回だけ返す。BR3.4）。
   * 回が終わっていて番号が付かなくても、箱を返すために `detect` は呼ぶ。
   */
  const detectFromFrameRef = useRef(async (pointerString: string, orientation: string, isMirrored: boolean) => {
    const seq = handlersRef.current.begin();
    if (seq !== null) latestSeqRef.current = seq;
    try {
      const answer = await detectLook(pointerString, orientation, isMirrored);
      if (seq !== null) handlersRef.current.finishResult(seq, answer);
    } catch (error) {
      if (seq !== null) handlersRef.current.finishError(seq, error);
    } finally {
      if (seq === null || seq === latestSeqRef.current) inFlightSince.value = 0;
    }
  });

  const detectOnJS = useMemo(
    () => (pointerString: string, orientation: string, isMirrored: boolean) => {
      void detectFromFrameRef.current(pointerString, orientation, isMirrored);
    },
    [],
  );

  // Android は、箱を CPU から読める RGB の形にする（R-08 の (a)。既定の 'native' は GPU だけで読めないことがある）。
  // iOS は今のまま（BR6.2）
  // Android は、コマの流れも軽くする（LOOK_CAMERA_LIGHT。見分けは 0.5 秒に 1 回なので、10 コマ／秒・480×640 で足りる）
  const lightCamera = Platform.OS === 'android' && LOOK_CAMERA_LIGHT.enabled;
  const frameOutput = visionCamera.useFrameOutput({
    ...(Platform.OS === 'android' ? { pixelFormat: 'rgb' } : {}),
    ...(lightCamera ? { targetResolution: LOOK_CAMERA_LIGHT.targetResolution } : {}),
    onFrame(frame: NativeFrame) {
      'worklet';
      framesSeen.value += 1;
      const nowMs = Date.now();
      // 取らないコマ（500 ms たっていない・見分け中・箱がない）は、箱を取り出さずにすぐ返す。
      // 見分けが 5 秒以上返らないときは、詰まったとみなして次を頼む（BR3.1〜BR3.3）
      if (!canTakeFrame(nowMs, lastFrameAt.value, inFlightSince.value, frame.hasNativeBuffer, true, DETECTION_INTERVAL_MS, IN_FLIGHT_TIMEOUT_MS)) {
        frame.dispose();
        return;
      }
      lastFrameAt.value = nowMs;
      inFlightSince.value = nowMs;
      const nativeBuffer = frame.getNativeBuffer();
      const pointerString = nativeBuffer.pointer.toString();
      const orientation = frame.orientation;
      const isMirrored = frame.isMirrored;
      // 箱の番号（+1 retain）は見分けの部品が引き取るので、ここでは release() しない
      frame.dispose();
      scheduleOnRN(detectOnJS, pointerString, orientation, isMirrored);
    },
  });

  // 確かめ用：前のカメラの有無と、届いたコマ数を 1 秒ごとに知らせる（映像の値は含めない）
  const deviceFound = device != null;
  useEffect(() => {
    onCameraDebug({ deviceFound, framesSeen: framesSeen.value });
    const timer = setInterval(() => onCameraDebug({ deviceFound, framesSeen: framesSeen.value }), 1000);
    return () => clearInterval(timer);
  }, [deviceFound, framesSeen, onCameraDebug]);

  if (device == null) return null;
  const CameraView = visionCamera.Camera;
  // 遊びの画面は、映像を見えない大きさで動かす（BR5.2）。確かめ画面だけ、映像を出す
  const style = previewVisible ? previewStyle : { position: 'absolute', width: 1, height: 1, opacity: 0 };
  return lightCamera ? (
    <CameraView style={style} isActive device={device} outputs={[frameOutput]} constraints={LIGHT_CONSTRAINTS} />
  ) : (
    <CameraView style={style} isActive device={device} outputs={[frameOutput]} />
  );
}

/** カメラのコマ数の条件。毎回同じ物を渡す（作り直しを避ける）。 */
const LIGHT_CONSTRAINTS = [{ fps: LOOK_CAMERA_LIGHT.fps }];

/**
 * カメラでの見分けを使う部品。`enabled` が false の間は、部品の読み込み・許可の確認・コマの処理のいずれも行わない
 * （カメラを使わない遊び・カメラが使えない環境でも、今までどおり触って遊べるようにするため）。
 *
 * 子に `LookFeed` と、許可を頼む口（`controls`）を渡す（render props）。見た目は、映像を出すとき（`previewVisible`）の
 * カメラのほかは何も描かない。映像は、子の前に並べる（`previewStyle` で大きさを決める）。
 */
export function LookDetectionHost({
  enabled,
  previewVisible = false,
  previewStyle,
  children,
}: {
  enabled: boolean;
  /** true にできるのは確かめ画面だけ（BR5.2） */
  previewVisible?: boolean;
  previewStyle?: StyleProp<ViewStyle>;
  children: (feed: LookFeed, controls: LookDetectionControls) => React.ReactNode;
}) {
  const visionCamera = useMemo(() => (enabled ? loadVisionCameraModule() : null), [enabled]);
  const scheduleOnRN = useMemo(() => (enabled ? loadScheduleOnRN() : null), [enabled]);

  const [session, setSession] = useState<LookSession | null>(null);
  const sessionRef = useRef<LookSession | null>(null);
  /**
   * 回ができる前に来た「許可を聞いて」の頼み。子の効果は、この部品の効果より先に動くので、画面が開いた直後の頼みは、
   * 回がまだない時点で来る。覚えておいて、回を作ったらすぐ渡す（捨てると、許可を聞かないまま ready で止まる。BR2.6）
   */
  const pendingPermissionRef = useRef(false);

  /** 決まりの関数で LookSession を更新する。変わらなければ、画面を作り直さない。 */
  const apply = useCallback((update: (s: LookSession) => LookSession) => {
    const current = sessionRef.current;
    if (current === null) return;
    const next = update(current);
    if (next === current) return;
    sessionRef.current = next;
    setSession(next);
  }, []);

  // 見分けの回：enabled の間に 1 つ。調べる（W1）・5 秒の見張り・見分けなしの見張り（W4）・終える（W5）
  useEffect(() => {
    if (!enabled) {
      sessionRef.current = null;
      setSession(null);
      return;
    }
    const platform: LookPlatform = Platform.OS === 'android' ? 'android' : 'ios';
    const started = startSession(Date.now(), platform, previewVisible);
    const first = pendingPermissionRef.current ? requestPermissionOf(started) : started;
    pendingPermissionRef.current = false;
    sessionRef.current = first;
    setSession(first);

    let cancelled = false;
    const timers: ReturnType<typeof setTimeout>[] = [];

    if (first.status === 'checking') {
      timers.push(setTimeout(() => apply((s) => onCheckTimeout(s, Date.now())), LOOK_TUNING.checkTimeoutMs));
      void (async () => {
        const cameraLibrary = visionCamera !== null && scheduleOnRN !== null;
        const nativeModule = isLookDetectorAvailable();
        let native: CheckInput['native'] = null;
        let frontCamera = false;
        if (cameraLibrary && nativeModule) {
          native = await detectorCapability();
          if (native.ok && visionCamera !== null) frontCamera = await hasFrontCamera(visionCamera);
        }
        if (cancelled) return;
        apply((s) => onCheckResult(s, { cameraLibrary, nativeModule, native, frontCamera }));
      })();
    }

    const tick = setInterval(() => apply((s) => onTick(s, Date.now())), LOOK_TUNING.noDetectionCheckMs);
    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
      clearInterval(tick);
      apply(endSession);
      sessionRef.current = null;
    };
  }, [enabled, previewVisible, visionCamera, scheduleOnRN, apply]);

  // 許可の確かめ（W2・SD7）：status が asking になったときに 1 回だけ。聞く呼び出しは、ここ 1 か所
  const status = session?.status ?? 'off';
  const startedAt = session?.startedAt ?? null;
  useEffect(() => {
    if (status !== 'asking' || visionCamera === null) return;
    let cancelled = false;
    void (async () => {
      let result: 'granted' | 'denied' | 'error';
      try {
        const factory = visionCamera.VisionCamera;
        if (!factory || typeof factory.requestCameraPermission !== 'function') {
          result = 'error';
        } else {
          // factory から切り離さずに呼ぶ（実機の iPad (A16) で EXC_BAD_ACCESS を確認済み）
          result = (await factory.requestCameraPermission()) ? 'granted' : 'denied';
        }
      } catch {
        LookLog.warn('カメラの許可の確認に失敗しました');
        result = 'error';
      }
      if (cancelled) return;
      apply((s) => onPermissionResult(s, result));
    })();
    return () => {
      cancelled = true;
    };
  }, [status, startedAt, visionCamera, apply]);

  const controls = useMemo<LookDetectionControls>(
    () => ({
      requestPermission: () => {
        if (sessionRef.current === null) {
          pendingPermissionRef.current = true;
          return;
        }
        apply(requestPermissionOf);
      },
    }),
    [apply],
  );

  const begin = useCallback((): number | null => {
    const current = sessionRef.current;
    if (current === null) return null;
    const begun = beginDetect(current, Date.now());
    if (begun.session !== current) {
      sessionRef.current = begun.session;
      setSession(begun.session);
    }
    return begun.seq;
  }, []);
  const finishResult = useCallback(
    (seq: number, answer: unknown) => apply((s) => onDetectResult(s, Date.now(), seq, answer)),
    [apply],
  );
  const finishError = useCallback(
    (seq: number, error: unknown) => apply((s) => onDetectError(s, Date.now(), seq, error)),
    [apply],
  );
  const onCameraDebug = useCallback(
    (patch: { deviceFound: boolean; framesSeen: number }) => apply((s) => withCameraDebug(s, patch)),
    [apply],
  );

  const feed = useMemo(() => (session === null ? OFF_FEED : toFeed(session)), [session]);

  return (
    <>
      {session !== null && session.status === 'running' && visionCamera !== null && scheduleOnRN !== null ? (
        <LookCameraRunner
          visionCamera={visionCamera}
          scheduleOnRN={scheduleOnRN}
          previewVisible={session.previewVisible}
          previewStyle={previewStyle}
          begin={begin}
          finishResult={finishResult}
          finishError={finishError}
          onCameraDebug={onCameraDebug}
        />
      ) : null}
      {children(feed, controls)}
    </>
  );
}
