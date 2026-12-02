/**
 * S3 遊び画面 ＋ S4 飼い主メニュー（U8 の PlayFlow。FR2.1〜FR2.5, FR3.1〜FR3.4, FR4.1〜FR4.7, FR5.1〜FR5.3, NFR1, NFR2）
 * - 画面を暗くしない（expo-keep-awake）、始まった時点の向きで固定する。遊びが終わる・画面が外れるときに必ず解く
 * - 「α」でメニューを開く。「α」でない指の動きはネコのタッチとして数える（FR5.1：タップ数、「α」は引く）
 * - 通信は使わない（通信が切れても遊びは止まらない）
 * - カメラでネコ・人間を見分け、見ている間は自動で終わらせない（FR2）。許可は始めた直後に 1 回だけ聞く（FR3.1・D5）。
 *   断られた・使えない端末では、見分けなしと同じに動く（FR3.2）。映像は画面に出さない（Assumption A4）
 * - 遊びの長さの上限（FR2.3）は、始めた時点の設定から渡す。世界も設定も、始めたときの値のまま（途中で設定が変わっても変えない）
 * - 遊びの状態は ref で持つ。React の状態は、メニューを開いているかと、飽きの合図だけ（PD2。tick・見分けの結果では描き直さない）
 * - 遊びが終わったら `finish`（SD1）：tick を止める → 記録の値を作る → 結果の置き場に置く → `saveRecord` を呼ぶ（返事は待たない）
 *   → `router.replace('/result')`。`saveRecord` が投げても・失敗しても・返らなくても、S5 への移りは止めない（SD5）。
 *   後ろに回った知らせの同じ呼び出しの中で書き込みを頼む（`await`・`setTimeout` をはさまない。R-02）
 */
import { useKeepAwake } from 'expo-keep-awake';
import { useRouter } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as ScreenOrientation from 'expo-screen-orientation';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, BackHandler, StyleSheet, Text, View } from 'react-native';

import type { StrokeEnd } from '../src/domain/alphaGesture';
import type { LookFeed } from '../src/domain/lookSession';
import {
  catTouch,
  closeMenu,
  endByOwner,
  menuSecondsLeft,
  openMenu,
  outcomeOf,
  playedMs,
  startSession,
  tick,
  type PlaySession,
} from '../src/domain/playSession';
import { addHits, createClientId, type HitCounts, type NewRecord } from '../src/domain/records';
import { createPauseState } from '../src/play/askingNow';
import { buildRecord } from '../src/play/buildRecord';
import { PauseWatcher } from '../src/play/PauseWatcher';
import { PlayLookBridge } from '../src/play/PlayLookBridge';
import { toPlayInput, type DeviceSettings } from '../src/settings';
import type { LogEvent, LogFields, LogSink } from '../src/shell/logSink';
import { usePlay, usePorts } from '../src/state/AppStateProvider';
import { setLatestResult, settleResult, type SaveReply } from '../src/state/resultStore';
import { LookDetectionHost } from '../src/ui/LookDetection';
import { labelOfLook, LOOK_STATUS_LABEL } from '../src/ui/lookLabels';
import { OwnerMenu } from '../src/ui/OwnerMenu';
import { PlayField } from '../src/ui/PlayField';
import { useHideNavigationBar } from '../src/ui/useHideNavigationBar';

const TICK_MS = 250;
/** カメラでの見分けを使うか。NFR1 の映像不送信は LookDetection.tsx 側で守られている。 */
const CAMERA_ENABLED = true;
const KNOWN_OUTCOMES: ReadonlySet<string> = new Set(['sent', 'kept', 'failed', 'discarded']);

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

/** ログの出し口が投げても、遊びと結果は変えない（SD6） */
function safeReport(log: LogSink, event: LogEvent, fields?: LogFields): void {
  try {
    log.report(event, fields);
  } catch {
    // 出し口の失敗は、遊びの流れに持ち込まない
  }
}

/** まちがいの名前だけ（本文は入れない。SD6） */
function errorKind(error: unknown): string {
  return error instanceof Error && typeof error.name === 'string' && error.name.length > 0 ? error.name : 'unknown';
}

/**
 * 遊んでいる間は、始まった時点の画面の向きで固定する。返す `release` で解く（何度呼んでもよい）。画面が外れるときにも解く。
 * 固定が終わる前に解いたときは、固定が終わったところで、もう一度解く（持ち越し 20）。
 */
function useOrientationLock(log: LogSink): () => void {
  const released = useRef(false);
  const unlock = useCallback(() => {
    try {
      ScreenOrientation.unlockAsync().catch(() => safeReport(log, 'orientation_lock_failed', { place: 'play', kind: 'unlock' }));
    } catch {
      safeReport(log, 'orientation_lock_failed', { place: 'play', kind: 'unlock' });
    }
  }, [log]);
  const release = useCallback(() => {
    if (released.current) return;
    released.current = true;
    unlock();
  }, [unlock]);

  useEffect(() => {
    released.current = false;
    try {
      ScreenOrientation.getOrientationAsync()
        .then((o) => (released.current ? undefined : ScreenOrientation.lockAsync(lockFor(o)).then(() => released.current && unlock())))
        .catch(() => safeReport(log, 'orientation_lock_failed', { place: 'play', kind: 'lock' }));
    } catch {
      safeReport(log, 'orientation_lock_failed', { place: 'play', kind: 'lock' });
    }
    return release;
  }, [log, release, unlock]);

  return release;
}

/** Android の戻るボタンで画面が移らないようにする（NFR1）。 */
function useBlockBackButton() {
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => sub.remove();
  }, []);
}

/** 遊びを始めた時点の設定の写し（途中で設定が変わっても、世界と終わり方は始めたときのまま。WF1） */
function capturePlayStart(settings: DeviceSettings) {
  const { playCapMinutes, absentEndSeconds, boredSeconds, soundOn, background } = settings.playPreferences;
  return {
    items: toPlayInput(settings).items,
    soundOn,
    background,
    boredSeconds,
    // 「上限なし」は null で渡す（FR2.3）。absentEndSeconds は、見分けている間だけ使う（FR7.5）
    prefs: { playCapMinutes: playCapMinutes === 'unlimited' ? null : playCapMinutes, absentEndSeconds },
  };
}

export default function PlayScreen() {
  useKeepAwake();
  useHideNavigationBar();
  useBlockBackButton();

  const router = useRouter();
  const play = usePlay();
  const { log, platform, records } = usePorts();
  const { debugFlags } = play;
  const releaseOrientation = useOrientationLock(log);

  // 始めた時点の設定を 1 回だけ読む（世界・終わり方・音・背景は、このあと変えない）
  const [start] = useState(() => {
    // 「時刻を整えた」知らせは、遊び 1 回につき 1 回（SD8）。LogSink はアプリに 1 つなので、遊びの始めに覚えを消す。
    // 子の部品の effect より先（描画の間）に消すので、この遊びの最初の知らせも出る
    try {
      log.clear('look_time_clamped');
    } catch {
      // 出し口の失敗は、遊びを始めることに持ち込まない
    }
    const config = capturePlayStart(play.settings);
    return { config, session: startSession(Date.now(), config.prefs) };
  });
  const sessionRef = useRef<PlaySession>(start.session);
  const fingersDown = useRef(0);
  /** 許可を頼んだ時刻・今の status・許可を聞いている間に後ろに回った時刻（PD2：React の状態にしない） */
  const pauseRef = useRef(createPauseState());
  const finished = useRef(false);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  /** 指が触れた回数（「α」は引く。FR5.1）と、獲物の種類ごとのヒット数（FR5.3）。 */
  const tapCountRef = useRef(0);
  const hitCountsRef = useRef<HitCounts>({});
  const [menuOpen, setMenuOpen] = useState(false);
  /**
   * ネコが「映っている」だけ（見ていない）か（FR6.1・FR6.2）。「見ているか」が分からない端末（カメラが使えない・Android など）では
   * undefined のままにし、PlayField に動きの変化を出させない（FR6.2）
   */
  const [catVisibleOnly, setCatVisibleOnly] = useState<boolean | undefined>(undefined);

  /** `saveRecord` の返事（・投げたこと）を結果に書く。書けなければ（前の遊びの遅い返事など）ログだけ（SD9） */
  const settle = useCallback(
    (clientId: string, reply: SaveReply, keepFirst: boolean) => {
      if (!settleResult(clientId, reply, { keepFirst })) safeReport(log, 'stale_result_ignored', { place: 'play' });
    },
    [log],
  );

  const startSave = useCallback(
    (record: NewRecord) => {
      const clientId = record.clientId;
      const onThrew = (error: unknown) => {
        safeReport(log, 'save_threw', { place: 'play', kind: errorKind(error) });
        settle(clientId, 'threw', false);
      };
      try {
        // 待たない。S5 への移りは、返事より前（SD1）
        Promise.resolve(records.saveRecord(record)).then((result) => {
          const outcome: unknown = result?.outcome;
          if (typeof outcome === 'string' && KNOWN_OUTCOMES.has(outcome)) {
            settle(clientId, outcome as SaveReply, false);
            return;
          }
          // 型にない返事は failed と同じ文にする。2 回目以降は、前の文を保つ（SD5）
          safeReport(log, 'unknown_save_outcome', { place: 'play' });
          settle(clientId, 'failed', true);
        }, onThrew);
      } catch (error) {
        onThrew(error);
      }
    },
    [log, records, settle],
  );

  const finish = useCallback(
    (ended: PlaySession) => {
      if (finished.current) return;
      finished.current = true;
      if (timerRef.current !== null) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      const outcome = outcomeOf(ended);
      const endInfo = { endReason: ended.endReason ?? undefined, cameraMode: ended.cameraMode, noDetectAfterLimit: ended.noDetectAfterLimit };
      if (outcome.recorded) {
        // clientId は、ここで 1 回だけ作る（S5 の付け直しでも同じ。R-05）
        const record = buildRecord(outcome, createClientId(), tapCountRef.current, hitCountsRef.current);
        setLatestResult({ recorded: true, record, ...endInfo });
        startSave(record);
      } else {
        setLatestResult({ recorded: false, cameraPermissionDenied: ended.cameraMode === 'denied', ...endInfo });
      }
      releaseOrientation();
      router.replace('/result');
    },
    [releaseOrientation, router, startSave],
  );

  const update = useCallback(
    (next: (s: PlaySession) => PlaySession) => {
      if (finished.current) return; // 終わったあとの知らせは受けない（PD5）
      const prev = sessionRef.current;
      const s = next(prev);
      if (s === prev) return;
      sessionRef.current = s;
      setMenuOpen((open) => (open === (s.phase === 'menu') ? open : s.phase === 'menu'));
      if (s.phase === 'ended') finish(s);
    },
    [finish],
  );

  useEffect(() => {
    timerRef.current = setInterval(() => {
      // 許可を聞いている間に後ろに回っている間は、何もしない（SD4）
      if (pauseRef.current.pausedAt !== null) return;
      const t = Date.now();
      update((s) => tick(s, t, fingersDown.current > 0));
    }, TICK_MS);
    return () => {
      if (timerRef.current !== null) clearInterval(timerRef.current);
      timerRef.current = null;
    };
  }, [update]);

  const handleStroke = useCallback(
    (stroke: StrokeEnd) => {
      const current = sessionRef.current;
      if (stroke.isAlpha) {
        // 「α」はネコのタッチに数えない。タップ数にも入れない（FR5.1：「α」は引く）。
        // メニュー中・終了後の「α」は何もしない
        if (current.phase === 'waiting' || current.phase === 'playing') {
          const t = Date.now();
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

  const handleActiveCount = useCallback((n: number) => {
    fingersDown.current = n;
  }, []);
  const getSession = useCallback(() => sessionRef.current, []);
  const handleOwnerEnd = useCallback(() => update((s) => endByOwner(s, Date.now())), [update]);
  const handleResume = useCallback(() => update((s) => closeMenu(s, Date.now())), [update]);

  return (
    <View style={styles.root} testID="play-screen">
      {/* 時刻・電波・バッテリーも出さない（FR2.5） */}
      <StatusBar hidden />
      {/* 読み上げ用の見出しだけ（画面には表示しない） */}
      <Text accessibilityRole="header" style={styles.srOnly} testID="play-sr-heading">
        遊び中
      </Text>
      {/* 後ろに回った知らせを聞く（S3・S4 が出ている間だけ。SD4・WF7） */}
      <PauseWatcher platform={platform} pause={pauseRef.current} getSession={getSession} update={update} />
      {/* カメラでの見分け（FR1〜FR3）。断られた・使えない端末では、結果が一度も来ないので、見分けなしと同じに遊べる（FR3.2） */}
      <LookDetectionHost enabled={CAMERA_ENABLED}>
        {(look, controls) => (
          <>
            <PlayLookBridge
              look={look}
              controls={controls}
              startedAt={start.session.startedAt}
              update={update}
              onCatVisibleOnlyChange={setCatVisibleOnly}
              logSink={log}
              pause={pauseRef.current}
            />
            {debugFlags.cameraDebugOn ? <CameraDebugOverlay look={look} /> : null}
          </>
        )}
      </LookDetectionHost>
      <PlayField
        background={start.config.background}
        soundOn={start.config.soundOn}
        preyItems={start.config.items}
        onStrokeEnd={handleStroke}
        onActiveCountChange={handleActiveCount}
        onHit={handleHit}
        catVisibleOnly={catVisibleOnly}
        boredSeconds={start.config.boredSeconds}
        hiddenFromAccessibility={menuOpen}
        showDebug={debugFlags.cameraDebugOn}
      />
      {menuOpen ? <OwnerMenuHost getSession={getSession} onEnd={handleOwnerEnd} onResume={handleResume} /> : null}
    </View>
  );
}

/** メニューの残り秒は、この部品だけが 250 ミリ秒ごとに描き直す（遊び場は描き直さない。PD2） */
function OwnerMenuHost({ getSession, onEnd, onResume }: { getSession: () => PlaySession; onEnd: () => void; onResume: () => void }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(timer);
  }, []);
  const session = getSession();
  return <OwnerMenu playedMs={playedMs(session)} secondsLeft={menuSecondsLeft(session, now)} onEnd={onEnd} onResume={onResume} />;
}

/**
 * 確かめ用の表示（debugFlags.cameraDebugOn が true のときだけ）、遊び画面の左上に
 * カメラの結線の状態を小さく出す（実機で「どこで止まっているか」を見るため）。
 * 映像・顔の値は出さない（NFR1）。ふだんは出ない（初期値オフ）。ホーム画面の版表示を
 * 3秒以内に7回タップする隠し操作でオン・オフを切り替える（HiddenDebugToggle.tsx。
 * v0.2 ループバック1：ビルド時の環境変数 EXPO_PUBLIC_CAMERA_PROBE に代わる）。
 * FpsMeter（右上）と重ならないよう、ここは左上に置く。
 */
/** 確かめ用の表示に出す誤りの文の長さの上限（SD7。長い文が画面をおおわない） */
const LAST_ERROR_MAX_CHARS = 120;

function CameraDebugOverlay({ look }: { look: LookFeed }) {
  const d = look.debug;
  const obs = look.observation;
  const lines = [
    `状態 ${LOOK_STATUS_LABEL[look.status]}${look.unsupportedReason ? `（${look.unsupportedReason}）` : ''} / 前カメラ ${d.deviceFound ? 'あり' : 'なし'}`,
    `コマ ${d.framesSeen} / 見分け ${d.detectCount} / 誤り ${d.errorCount} / 捨てた ${d.lateResultCount} / ${d.lastDetectMs === null ? '-' : `${d.lastDetectMs} ms`}`,
    `ネコの見ている ${look.capability === null ? '-' : look.capability.catLooking ? '見分ける' : '見分けない'} / ネコ ${labelOfLook(obs === null ? null : obs.cat)} / 人 ${labelOfLook(obs === null ? null : obs.human)}`,
  ];
  if (d.lastError) lines.push(`誤り: ${String(d.lastError).slice(0, LAST_ERROR_MAX_CHARS)}`);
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

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },
  debug: { position: 'absolute', top: 8, left: 8, zIndex: 10, padding: 6, backgroundColor: 'rgba(0,0,0,0.6)', borderRadius: 4 },
  debugText: { color: '#fff', fontSize: 12 },
  srOnly: { position: 'absolute', width: 1, height: 1, opacity: 0, overflow: 'hidden' },
});
