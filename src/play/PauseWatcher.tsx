/**
 * LC3 PauseWatcher：S3・S4 が出ている間だけ、端末の AppState を聞く（U8 の SD4・WF7。見た目は何も描かない）。
 *
 * 知らせごとの動き：
 *  - inactive：何もしない（通知を引き下ろしただけで終えない）
 *  - background（すでに終わっている・すでに止めている間は、何もしない）：
 *     - Android で `askingNow` が真（許可を聞いている間）：`pausedAt` を残すだけ（終えない。S5 へ移さない。tick は `pausedAt` がある間、何もしない）
 *     - 上限（上限なしなら 120 分）をすでに過ぎていた：その上限のわけで、その場で終える（`endByBackground`）
 *     - iPad・iPhone（`onAway` がある）：**終えずに止める**（B-10・0.3.1）。`onAway` で、その時刻までの記録を、仮として端末に置いて
 *       （同じ呼び出しの中で。`await`・`setTimeout` をはさまない。R-02・RD-1）、`pausedAt` を残す（`pausedKind: 'away'`）。結果の画面へは移さない
 *     - それ以外（Android の通常の後ろ）：その時刻で `endByBackground`（同じ呼び出しの中で `update` が `finish` まで進める。SD1）
 *  - active で `pausedAt` がある：
 *     - `asking`：`shiftAfterPause(今 − pausedAt)` でずらし、`pausedAt` を消す。遊びを続ける（今までどおり）
 *     - `away`：後ろにいた長さが `BACKGROUND_RESUME_WINDOW_MS`（180 秒）**以内**なら、同じくずらして続ける（後ろにいた間は、遊んだ時間に入らない）。
 *       **超えて**いたら、`pausedAt`（後ろに回った時刻）で終える（`finish` が、同じ clientId の本物の記録を置いて送り、結果の画面へ移す）
 *  - active で `pausedAt` がない：何もしない
 * 時計を待つタイマーは使わない（知らせが来たときに、時刻をくらべるだけ）。購読は外れるときに `remove()`（PD5）。
 * 終わった遊び（`phase: 'ended'`）には、何もしない。
 */
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { endByBackground, shiftAfterPause, type PlaySession } from '../domain/playSession';
import { askingNow, BACKGROUND_RESUME_WINDOW_MS, type AskingPlatform, type PauseState } from './askingNow';

export type PauseWatcherProps = {
  platform: AskingPlatform;
  pause: PauseState;
  getSession: () => PlaySession;
  update: (next: (s: PlaySession) => PlaySession) => void;
  /**
   * iPad・iPhone で後ろに回ったとき、遊びを終えずに止める前に、その時刻までの記録（`endByBackground` した遊び）を、仮として置く頼み。
   * なければ（Android・前の形）、今までどおり、その場で終える
   */
  onAway?: (endedAtAway: PlaySession) => void;
  now?: () => number;
};

export function PauseWatcher({ platform, pause, getSession, update, onAway, now = Date.now }: PauseWatcherProps) {
  const latest = useRef({ platform, pause, getSession, update, onAway, now });
  latest.current = { platform, pause, getSession, update, onAway, now };

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      const { platform: os, pause: p, getSession: get, update: apply, onAway: away, now: clock } = latest.current;
      if (state === 'background') {
        if (get().phase === 'ended' || p.pausedAt !== null) return;
        const t = clock();
        if (askingNow(os, p.status, p.requestedAt, t)) {
          p.pausedAt = t;
          p.pausedKind = 'asking';
          return;
        }
        const ended = endByBackground(get(), t);
        // 上限をすでに過ぎていた（終わるわけが `background` でない）・iPad・iPhone でない・口がない：今までどおり、その場で終える
        if (os !== 'ios' || away === undefined || ended.endReason !== 'background') {
          apply((s) => endByBackground(s, t));
          return;
        }
        try {
          away(ended); // 仮の記録を置く頼み（返事は待たない）。投げても、止めることは続ける
        } catch {
          // 仮が置けなくても、止めて待つ（今までの道の、本物の保存は、終わるときに行う）
        }
        p.pausedAt = t;
        p.pausedKind = 'away';
        return;
      }
      if (state === 'active') {
        if (p.pausedAt === null) return;
        const pausedAt = p.pausedAt;
        const kind = p.pausedKind;
        const delta = clock() - pausedAt;
        p.pausedAt = null;
        p.pausedKind = null;
        if (kind === 'away' && delta > BACKGROUND_RESUME_WINDOW_MS) {
          apply((s) => endByBackground(s, pausedAt)); // 長く戻らなかった：後ろに回った時刻で終える
          return;
        }
        apply((s) => shiftAfterPause(s, delta));
      }
      // inactive：何もしない
    });
    return () => subscription.remove();
  }, []);

  return null;
}
