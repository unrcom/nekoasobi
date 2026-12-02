/**
 * S3 遊び画面 ＋ S4 飼い主メニュー（FR2.1〜FR2.5, FR3.1〜FR3.4, FR4.1〜FR4.7, FR5.1〜FR5.3, NFR1, NFR2）
 * - 画面を暗くしない（expo-keep-awake）、始まった時点の向きで固定する
 * - 「α」でメニューを開く。「α」でない指の動きはネコのタッチとして数える（FR5.1：タップ数、「α」は引く）
 * - 通信は使わない（通信が切れても遊びは止まらない）
 * - カメラでネコ・人間を見分け、見ている間は自動で終わらせない（FR2）。カメラの許可を
 *   始めた直後に聞く（FR3.1）。断られた・使えない端末では、今までどおりタッチだけで
 *   遊べる（FR3.2、Constraints）。映像は画面に出さない（Assumption A4）
 * - 遊びの長さの上限（FR2.3）は、飼い主の設定（settings.playCapMinutes）から渡す。カメラの
 *   有無に関わらず同じ上限を適用する（ループバック1）
 */
import { useKeepAwake } from 'expo-keep-awake';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as ScreenOrientation from 'expo-screen-orientation';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, BackHandler, StyleSheet, Text, View } from 'react-native';

import type { StrokeEnd } from '../src/domain/alphaGesture';
import { lookFeedForPlay } from '../src/domain/lookFeedForPlay';
import type { LookFeed } from '../src/domain/lookSession';
import {
  catTouch,
  closeMenu,
  endByOwner,
  menuSecondsLeft,
  observeLook,
  openMenu,
  outcomeOf,
  playedMs,
  startSession,
  tick,
  type PlaySession,
} from '../src/domain/playSession';
import { addHits, createClientId, type HitCounts } from '../src/domain/records';
import { usePlay } from '../src/state/AppStateProvider';
import { setLatestResult } from '../src/state/resultStore';
import { LookDetectionHost, type LookDetectionControls } from '../src/ui/LookDetection';
import { labelOfLook, LOOK_STATUS_LABEL } from '../src/ui/lookLabels';
import { OwnerMenu } from '../src/ui/OwnerMenu';
import { PlayField } from '../src/ui/PlayField';
import { playSettingsOf } from '../src/ui/playSpecs';
import { useHideNavigationBar } from '../src/ui/useHideNavigationBar';

const TICK_MS = 250;
/** カメラでの見分けを使うか。NFR1 の映像不送信は LookDetection.tsx 側で守られている。 */
const CAMERA_ENABLED = true;

function lockFor(orientation: ScreenOrientation.Orientation): ScreenOrientation.OrientationLock {
  switch (orientation) {
    case ScreenOrientation.Orientation.PORTRAIT_UP:
      return ScreenOrientation.OrientationLock.PORTRAIT_UP;
    case ScreenOrientation.Orientation.PORTRAIT_DOWN:
      return ScreenOrientation.OrientationLock.PORTRAIT_DOWN;
    case ScreenOrientation.Orientation.LANDSCAPE_LEFT:
      return ScreenOrientation.OrientationLock.LANDSCAPE_LEFT;
    case ScreenOrientation.Orientation.LANDSCAPE_RIGHT:
      return ScreenOrientation.OrientationLock.LANDSCAPE_RIGHT;
    default:
      return ScreenOrientation.OrientationLock.DEFAULT;
  }
}

/** 遊んでいる間は、始まった時点の画面の向きで固定する。 */
function useOrientationLock() {
  useEffect(() => {
    ScreenOrientation.getOrientationAsync()
      .then((o) => ScreenOrientation.lockAsync(lockFor(o)))
      .catch((error) => console.warn('[play] could not lock orientation', error));
    return () => {
      ScreenOrientation.unlockAsync().catch((error) => console.warn('[play] could not unlock orientation', error));
    };
  }, []);
}

/** Android の戻るボタンで画面が移らないようにする（NFR1）。 */
function useBlockBackButton() {
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, []);
}

export default function PlayScreen() {
  useKeepAwake();
  useHideNavigationBar();
  useOrientationLock();
  useBlockBackButton();

  const router = useRouter();
  const play = usePlay();
  const { debugFlags } = play;
  // 設定は、U3 の形から今の遊びが読む形にして使う（B7 の仮のつなぎ。NFR10.4。U8 が置きかえる）
  const settings = useMemo(() => playSettingsOf(play.settings), [play.settings]);
  const [session, setSession] = useState<PlaySession>(() =>
    startSession(Date.now(), settings.idleSeconds, {
      cameraEnabled: CAMERA_ENABLED,
      // 「上限なし」は null で渡す（カメラの有無に関わらず適用。FR2.3）
      maxDurationMinutes: settings.playCapMinutes === 'unlimited' ? null : settings.playCapMinutes,
    }),
  );
  const sessionRef = useRef(session);
  const fingersDown = useRef(0);
  const finished = useRef(false);
  const [now, setNow] = useState(Date.now());
  /** カメラの許可を断られたか（FR3.3：結果画面で「誰もいなかった」と区別する文を出す）。 */
  const cameraPermissionDeniedRef = useRef(false);
  /** 指が触れた回数（「α」は引く。FR5.1）と、獲物の種類ごとのヒット数（FR5.3）。 */
  const tapCountRef = useRef(0);
  const hitCountsRef = useRef<HitCounts>({});

  const finish = useCallback(
    (ended: PlaySession) => {
      if (finished.current) return;
      finished.current = true;
      const outcome = outcomeOf(ended);
      setLatestResult(
        outcome.recorded
          ? {
              recorded: true,
              record: {
                clientId: createClientId(),
                playedAt: outcome.playedAt,
                // 大きい数字は始めてから終わるまでの実時間（outcome.durationMs = elapsed）に
                // そろえる（FR4.1・FR9.1）。duration_ms 列も互換のため同じ値を入れる
                durationMs: outcome.durationMs,
                elapsedMs: outcome.durationMs,
                cameraUsed: outcome.cameraUsed,
                catDurationMs: outcome.catDurationMs,
                humanDurationMs: outcome.humanDurationMs,
                tapCount: tapCountRef.current,
                hitCounts: hitCountsRef.current,
                cappedAtMinutes: outcome.cappedAtMinutes,
              },
            }
          : { recorded: false, cameraPermissionDenied: cameraPermissionDeniedRef.current },
      );
      router.replace('/result');
    },
    [router],
  );

  const update = useCallback(
    (next: (s: PlaySession) => PlaySession) => {
      const prev = sessionRef.current;
      const s = next(prev);
      if (s === prev) return;
      sessionRef.current = s;
      setSession(s);
      if (s.phase === 'ended') finish(s);
    },
    [finish],
  );

  useEffect(() => {
    const timer = setInterval(() => {
      const t = Date.now();
      update((s) => tick(s, t, fingersDown.current > 0));
      if (sessionRef.current.phase === 'menu') setNow(t);
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [update]);

  const handleStroke = useCallback(
    (stroke: StrokeEnd) => {
      const current = sessionRef.current;
      if (stroke.isAlpha) {
        // 「α」はネコのタッチに数えない。タップ数にも入れない（FR5.1：「α」は引く）。
        // メニュー中・終了後の「α」は何もしない
        if (current.phase === 'waiting' || current.phase === 'playing') {
          const t = Date.now();
          setNow(t);
          update((s) => openMenu(s, t));
          AccessibilityInfo.announceForAccessibility('飼い主メニューを開きました');
        }
        return;
      }
      tapCountRef.current += 1; // 指が触れた回数（FR5.1）
      const first = stroke.points[0].t;
      const last = stroke.points[stroke.points.length - 1].t;
      update((s) => catTouch(catTouch(s, first), last));
    },
    [update],
  );

  const handleHit = useCallback((hitKinds: string[]) => {
    // 1 回のタッチで何匹に当たっても、種類ごとの回数として残す（FR5.2・FR5.3）
    hitCountsRef.current = addHits(hitCountsRef.current, hitKinds);
  }, []);

  /**
   * ネコが「映っている」だけ（見ていない）か（FR6.1・FR6.2）。「見ているか」が分からない
   * 端末（カメラが使えない・FR1.2 で「見ている」に下げた端末）では undefined のままにし、
   * PlayField に動きの変化を出させない（FR6.2）
   */
  const [catVisibleOnly, setCatVisibleOnly] = useState<boolean | undefined>(undefined);

  const menuOpen = session.phase === 'menu';

  return (
    <View style={styles.root} testID="play-screen">
      {/* 時刻・電波・バッテリーも出さない（FR2.5） */}
      <StatusBar hidden />
      {/* 読み上げ用の見出しだけ（画面には表示しない） */}
      <Text accessibilityRole="header" style={styles.srOnly} testID="play-sr-heading">
        遊び中
      </Text>
      {/* カメラでの見分け（FR1〜FR3）。断られた・使えない端末では available/permission が
          そのままで、観測が一度も来ないため、今までどおりタッチだけで遊べる（FR3.2） */}
      <LookDetectionHost enabled={CAMERA_ENABLED}>
        {(look, controls) => (
          <>
            <PlayLookBridge
              look={look}
              controls={controls}
              update={update}
              onPermissionDenied={() => {
                cameraPermissionDeniedRef.current = true;
              }}
              onCatVisibleOnlyChange={setCatVisibleOnly}
            />
            {debugFlags.cameraDebugOn ? <CameraDebugOverlay look={look} /> : null}
          </>
        )}
      </LookDetectionHost>
      <PlayField
        background={settings.background}
        soundOn={settings.soundOn}
        preyCounts={settings.preyCounts}
        onStrokeEnd={handleStroke}
        onActiveCountChange={(n) => {
          fingersDown.current = n;
        }}
        onHit={handleHit}
        catVisibleOnly={catVisibleOnly}
        boredSeconds={settings.boredSeconds}
        hiddenFromAccessibility={menuOpen}
        showDebug={debugFlags.cameraDebugOn}
      />
      {menuOpen ? (
        <OwnerMenu
          playedMs={playedMs(session)}
          secondsLeft={menuSecondsLeft(session, now)}
          onEnd={() => update((s) => endByOwner(s, Date.now()))}
          onResume={() => update((s) => closeMenu(s, Date.now()))}
        />
      ) : null}
    </View>
  );
}

/**
 * 確かめ用の表示（debugFlags.cameraDebugOn が true のときだけ）、遊び画面の左上に
 * カメラの結線の状態を小さく出す（実機で「どこで止まっているか」を見るため）。
 * 映像・顔の値は出さない（NFR1）。ふだんは出ない（初期値オフ）。ホーム画面の版表示を
 * 3秒以内に7回タップする隠し操作でオン・オフを切り替える（HiddenDebugToggle.tsx。
 * v0.2 ループバック1：ビルド時の環境変数 EXPO_PUBLIC_CAMERA_PROBE に代わる）。
 * FpsMeter（右上）と重ならないよう、ここは左上に置く。
 */
function CameraDebugOverlay({ look }: { look: LookFeed }) {
  const d = look.debug;
  const obs = look.observation;
  const lines = [
    `状態 ${LOOK_STATUS_LABEL[look.status]}${look.unsupportedReason ? `（${look.unsupportedReason}）` : ''} / 前カメラ ${d.deviceFound ? 'あり' : 'なし'}`,
    `コマ ${d.framesSeen} / 見分け ${d.detectCount} / 誤り ${d.errorCount} / 捨てた ${d.lateResultCount} / ${d.lastDetectMs === null ? '-' : `${d.lastDetectMs} ms`}`,
    `ネコの見ている ${look.capability === null ? '-' : look.capability.catLooking ? '見分ける' : '見分けない'} / ネコ ${labelOfLook(obs === null ? null : obs.cat)} / 人 ${labelOfLook(obs === null ? null : obs.human)}`,
  ];
  if (d.lastError) lines.push(`誤り: ${d.lastError}`);
  return (
    <View pointerEvents="none" style={styles.debug} testID="play-camera-debug">
      {lines.map((line) => (
        <Text key={line} style={styles.debugText}>
          {line}
        </Text>
      ))}
    </View>
  );
}

/**
 * LookDetectionHost から渡される LookFeed を、playSession の observeLook に反映する（BR6.4。U8 ができるまでのつなぎ）。
 * 見た目は何も描かない。変換は `lookFeedForPlay`（純粋な関数）が受け持つ。
 *
 * - 遊びが始まった直後にカメラの許可を聞いてと頼む（FR3.1）。聞くのは LookDetection の側（頼んだときだけ。BR2.6）。
 *   断られたら何もしない（FR3.2：見分けなしと同じに動く。observeLook に結果が来なければ、見分けなしのまま今までどおり触らない時間で終わる）
 * - 新しい結果が来るたびに観測する。結果が空（見分けなし。5 秒は LookDetection が数える）の間は、tick ごとに「見分けなし」を渡す（FR1.4・FR1.5）
 */
function PlayLookBridge({
  look,
  controls,
  update,
  onPermissionDenied,
  onCatVisibleOnlyChange,
}: {
  look: LookFeed;
  controls: LookDetectionControls;
  update: (next: (s: PlaySession) => PlaySession) => void;
  onPermissionDenied: () => void;
  /**
   * ネコが「映っている」だけか（FR6.1）を伝える。「見ているか」が分からない端末
   * （iOS 17 未満・Android など、capability.catLooking が false）や、見分けなしの間は undefined にする（FR6.2）。
   */
  onCatVisibleOnlyChange: (catVisibleOnly: boolean | undefined) => void;
}) {
  const requestedRef = useRef(false);
  const forPlay = useMemo(() => lookFeedForPlay(look), [look]);
  const forPlayRef = useRef(forPlay);
  forPlayRef.current = forPlay;

  useEffect(() => {
    if (requestedRef.current) return;
    requestedRef.current = true;
    // ホームで「ネコを遊ばせる」を押した直後に聞く設計（FR3.1）。この画面が開いた直後がそれにあたる
    controls.requestPermission();
  }, [controls]);

  useEffect(() => {
    // 断られたら FR3.2（見分けなしと同じに動く）。結果画面に「誰もいなかった」と区別する
    // 文を出すため（FR3.3）、拒否されたことを記録しておく。部品がない（unsupported）は、断られたのとは別
    if (forPlay.permissionDenied) onPermissionDenied();
  }, [forPlay.permissionDenied, onPermissionDenied]);

  const lastAppliedAt = useRef<number | null>(null);
  useEffect(() => {
    if (forPlay.observation === null || forPlay.observedAt === null || forPlay.observedAt === lastAppliedAt.current) return;
    lastAppliedAt.current = forPlay.observedAt;
    const { observation, observedAt } = forPlay;
    update((s) => observeLook(s, observedAt!, observation));
    onCatVisibleOnlyChange(forPlay.catVisibleOnly);
  }, [forPlay, update, onCatVisibleOnlyChange]);

  // 見分けなし（FR1.4・FR1.5）：250ms ごとの tick で、今の結果が空なら「見分けなし」を渡す
  useEffect(() => {
    const timer = setInterval(() => {
      if (forPlayRef.current.observation !== null) return;
      update((s) => observeLook(s, Date.now(), null));
      onCatVisibleOnlyChange(undefined);
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [update, onCatVisibleOnlyChange]);

  return null;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  debug: { position: 'absolute', top: 8, left: 8, zIndex: 10, padding: 6, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 4 },
  debugText: { color: '#fff', fontSize: 12 },
  srOnly: { position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' },
});
