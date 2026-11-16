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
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, BackHandler, StyleSheet, Text, View } from 'react-native';

import type { StrokeEnd } from '../src/domain/alphaGesture';
import { isLookDetectionStale, lookDetectionStateOf } from '../src/domain/lookDetection';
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
import { useApp } from '../src/state/AppProvider';
import { setLatestResult } from '../src/state/resultStore';
import { LookDetectionHost, type LookDetectionState } from '../src/ui/LookDetection';
import { OwnerMenu } from '../src/ui/OwnerMenu';
import { PlayField } from '../src/ui/PlayField';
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
  const { settings, debugFlags } = useApp();
  const [session, setSession] = useState<PlaySession>(() =>
    startSession(Date.now(), settings.idleSeconds, {
      cameraEnabled: CAMERA_ENABLED,
      lookGraceSeconds: settings.lookGraceSeconds,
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
        {(look) => (
          <>
            <PlayLookBridge
              look={look}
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
function CameraDebugOverlay({ look }: { look: LookDetectionState }) {
  const d = look.debug;
  const age = look.lastResultAt === null ? '-' : `${Math.round((Date.now() - look.lastResultAt) / 100) / 10}s`;
  const frame = look.lastFrame;
  const subject = (f: { present: boolean; looking: boolean } | undefined) => (!f ? '-' : !f.present ? 'いない' : f.looking ? '見ている' : '映っている');
  const lines = [
    `部品 ${look.available ? 'あり' : 'なし'} / 許可 ${look.permission} / 前カメラ ${d.deviceFound ? 'あり' : 'なし'}`,
    `コマ ${d.framesSeen} / 見分け ${d.detectCount} / 誤り ${d.errorCount} / 最後の結果 ${age}前`,
    `対応 ${look.supported === null ? '-' : look.supported ? 'はい' : 'いいえ'} / ネコ ${subject(frame?.cat)} / 人 ${subject(frame?.human)}`,
  ];
  if (d.lastError) lines.push(`誤り: ${d.lastError.slice(0, 120)}`);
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
 * LookDetectionHost から渡される見分け結果を、playSession の observeLook に反映する
 * （FR1.1〜FR1.4, FR2.1〜FR2.5）。見た目は何も描かない。
 *
 * - 遊びが始まった直後にカメラの許可を聞く（FR3.1）。断られたら何もしない（FR3.2：
 *   見分けなしと同じに動く。observeLook が呼ばれなければ、見分けなしのまま今までどおり
 *   触らない時間で終わる）
 * - 見分けの結果（lastResultAt・lastFrame）が更新されるたびに観測する。
 *   isLookDetectionStale で 5 秒間結果が来なければ見分けなしにする（FR1.4・FR1.5）
 */
function PlayLookBridge({
  look,
  update,
  onPermissionDenied,
  onCatVisibleOnlyChange,
}: {
  look: LookDetectionState;
  update: (next: (s: PlaySession) => PlaySession) => void;
  onPermissionDenied: () => void;
  /**
   * ネコが「映っている」だけか（FR6.1）を伝える。「見ているか」が分からない端末
   * （iOS 17 未満など、look.supported === false）や、見分けなしの間は undefined にする（FR6.2）。
   */
  onCatVisibleOnlyChange: (catVisibleOnly: boolean | undefined) => void;
}) {
  const requestedRef = useRef(false);

  useEffect(() => {
    if (!look.available || requestedRef.current) return;
    requestedRef.current = true;
    // ホームで「ネコを遊ばせる」を押した直後に聞く設計（FR3.1）。この画面が開いた直後がそれにあたる
    look.requestPermission().catch((error) => console.warn('[play] camera permission request failed', error));
  }, [look]);

  useEffect(() => {
    // 断られたら FR3.2（見分けなしと同じに動く）。結果画面に「誰もいなかった」と区別する
    // 文を出すため（FR3.3）、拒否されたことを記録しておく
    if (look.permission === 'denied') onPermissionDenied();
  }, [look.permission, onPermissionDenied]);

  const lastAppliedAt = useRef<number | null>(null);
  useEffect(() => {
    if (look.lastResultAt === null || look.lastResultAt === lastAppliedAt.current || look.lastFrame === null) return;
    lastAppliedAt.current = look.lastResultAt;
    const state = lookDetectionStateOf(look.lastFrame);
    update((s) => observeLook(s, look.lastResultAt!, { cat: state.cat, human: state.human }));
    // 「見ているか」が分からない端末（FR1.2 で下げた端末）では、この動きを出さない（FR6.2）
    onCatVisibleOnlyChange(look.supported === false ? undefined : state.cat === 'visible');
  }, [look, update, onCatVisibleOnlyChange]);

  // 見分けなしの判定（FR1.4・FR1.5）：250ms ごとの tick とは別に、lastResultAt の有無で判定する
  useEffect(() => {
    const timer = setInterval(() => {
      const t = Date.now();
      if (isLookDetectionStale(look.lastResultAt, t)) {
        update((s) => observeLook(s, t, null));
        onCatVisibleOnlyChange(undefined);
      }
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [look.lastResultAt, update, onCatVisibleOnlyChange]);

  return null;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  debug: { position: 'absolute', top: 8, left: 8, zIndex: 10, padding: 6, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 4 },
  debugText: { color: '#fff', fontSize: 12 },
  srOnly: { position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' },
});
