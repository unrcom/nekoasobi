/**
 * LC4 PlayLookBridge：LookFeed（U4）を、遊びのきまり（`playSession.ts`）の `observeLook`・`noteCameraStatus` と、
 * 飽きの合図に読み替える（U8 の WF3・WF4・SD4・SD8）。見た目は何も描かない。変換は `lookFeedForPlay`（純粋）、
 * 時刻の整えは `clampObservedAt`（純粋）が受け持つ。
 *
 * - 許可は、この部品が出た直後に 1 回だけ頼む（D5・FR3.1・NFR8.1）。denied のあとも頼み直さない。頼みが投げても遊びは止めない
 *   （`camera_permission_request_failed` を 1 回出す）
 * - status の読み替え（WF4）：off・checking・ready・asking・running は何もしない。unsupported・denied は `noteCameraStatus`
 * - 許可を断られたら、`onPermissionDenied` で上（`app/play.tsx`）に 1 回だけ知らせる（U4。BR6.1）。設定のカメラ・回数・印は、読まず、書かない（知らせるだけ）。
 *   部品がない（`unsupported`）では知らせない（BR6.3）。知らせる関数が投げても、遊びは止めない（`camera_permission_request_failed` を 1 回出す）
 * - 新しい結果は、時刻を整えてから `observeLook`。整えたときは `look_time_clamped` を 1 回だけ出す（遊び 1 回につき 1 回。SD8）
 * - 結果が空（見分けなし）の間は、tick ごとに「見分けなし」を渡す（FR1.4・FR1.5）
 * - 知らない status・LookState は数えない側に倒し、`unknown_look_value` を 1 回だけ出す（SD8）
 */
import { useEffect, useMemo, useRef } from 'react';

import { lookFeedForPlay } from '../domain/lookFeedForPlay';
import type { LookFeed } from '../domain/lookSession';
import { noteCameraStatus, observeLook, type PlaySession } from '../domain/playSession';
import type { LogEvent, LogFields, LogSink } from '../shell/logSink';
import type { PauseState } from './askingNow';
import { clampObservedAt } from './clampObservedAt';

export const LOOK_TICK_MS = 250;

/** ログの出し口が投げても、見分けの結果の受け渡しは止めない（SD6。`app/play.tsx` の `safeReport` と同じ形） */
function safeReport(log: LogSink, event: LogEvent, fields?: LogFields): void {
  try {
    log.report(event, fields);
  } catch {
    // 出し口の失敗は、遊びの流れに持ち込まない
  }
}

export type PlayLookBridgeProps = {
  look: LookFeed;
  /** 許可を頼む口（U4 の `LookDetectionControls` のうち、この部品が使う分） */
  controls: { requestPermission: () => void };
  /** 遊びの始めの時刻（`PlaySession.startedAt`）。結果の時刻を整える下限 */
  startedAt: number;
  update: (next: (s: PlaySession) => PlaySession) => void;
  /** ネコが「映っている」だけか（FR6.1）。見ているかが分からない端末・見分けなしの間は undefined（FR6.2） */
  onCatVisibleOnlyChange: (catVisibleOnly: boolean | undefined) => void;
  logSink: LogSink;
  /** 許可を頼んだ時刻・今の status・後ろに回った時刻の共有（PauseWatcher と同じものを渡す。なくてもよい） */
  pause?: PauseState;
  /** 許可を断られたとき、1 回だけ呼ぶ（U4。BR6.1）。投げても、遊びは止めない。なくてもよい */
  onPermissionDenied?: () => void;
  /** 時計（テストが渡す。ふだんは `Date.now`） */
  now?: () => number;
};

export function PlayLookBridge({ look, controls, startedAt, update, onCatVisibleOnlyChange, logSink, pause, onPermissionDenied, now = Date.now }: PlayLookBridgeProps) {
  const forPlay = useMemo(() => lookFeedForPlay(look), [look]);
  const forPlayRef = useRef(forPlay);
  forPlayRef.current = forPlay;
  const nowRef = useRef(now);
  nowRef.current = now;
  const pauseRef = useRef(pause);
  pauseRef.current = pause;
  // 許可を聞いている間かを、PauseWatcher が知らせの時刻で決められるように、今の status を渡しておく（SD4）
  if (pause) pause.status = look.status;

  const requestedRef = useRef(false);
  useEffect(() => {
    if (requestedRef.current) return;
    requestedRef.current = true;
    if (pauseRef.current) pauseRef.current.requestedAt = nowRef.current();
    try {
      controls.requestPermission();
    } catch {
      // 頼みが投げても、遊びは見分けなしで続ける（FR3.2）
      safeReport(logSink, 'camera_permission_request_failed', { place: 'play', kind: 'threw' });
    }
  }, [controls, logSink]);

  useEffect(() => {
    if (forPlay.unknownValue) safeReport(logSink, 'unknown_look_value', { place: 'play', field: 'look' });
  }, [forPlay.unknownValue, logSink]);

  // WF4：部品がない・許可を断られた。used のあとは noteCameraStatus が何もしない
  useEffect(() => {
    if (forPlay.unsupported) update((s) => noteCameraStatus(s, 'unsupported'));
    else if (forPlay.permissionDenied) update((s) => noteCameraStatus(s, 'denied'));
  }, [forPlay.unsupported, forPlay.permissionDenied, update]);

  // U4（BR6.1）：許可を断られたことを、上に 1 回だけ知らせる（設定のカメラを OFF に戻すのは、上の仕事）
  const onPermissionDeniedRef = useRef(onPermissionDenied);
  onPermissionDeniedRef.current = onPermissionDenied;
  const deniedNotified = useRef(false);
  useEffect(() => {
    if (!forPlay.permissionDenied || deniedNotified.current) return;
    deniedNotified.current = true;
    try {
      onPermissionDeniedRef.current?.();
    } catch {
      // 知らせが投げても、遊びは見分けなしで続ける（FR3.2）
      safeReport(logSink, 'camera_permission_request_failed', { place: 'play', kind: 'denied_notice' });
    }
  }, [forPlay.permissionDenied, logSink]);

  const lastAppliedAt = useRef<number | null>(null);
  useEffect(() => {
    if (forPlay.observation === null || forPlay.observedAt === null || forPlay.observedAt === lastAppliedAt.current) return;
    lastAppliedAt.current = forPlay.observedAt;
    const { observation } = forPlay;
    const { at, clamped } = clampObservedAt(forPlay.observedAt, startedAt, nowRef.current());
    if (clamped) safeReport(logSink, 'look_time_clamped', { place: 'play' });
    update((s) => observeLook(s, at, observation));
    onCatVisibleOnlyChange(forPlay.catVisibleOnly);
  }, [forPlay, startedAt, update, onCatVisibleOnlyChange, logSink]);

  // 見分けなし（FR1.4・FR1.5）：tick ごとに、今の結果が空なら「見分けなし」を渡す
  useEffect(() => {
    const timer = setInterval(() => {
      if (forPlayRef.current.observation !== null) return;
      // 許可を聞いている間に後ろに回っている間は、何もしない（SD4）
      if (pauseRef.current?.pausedAt != null) return;
      update((s) => observeLook(s, nowRef.current(), null));
      onCatVisibleOnlyChange(undefined);
    }, LOOK_TICK_MS);
    return () => clearInterval(timer);
  }, [update, onCatVisibleOnlyChange]);

  return null;
}
