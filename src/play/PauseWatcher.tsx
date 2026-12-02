/**
 * LC3 PauseWatcher：S3・S4 が出ている間だけ、端末の AppState を聞く（U8 の SD4・WF7。見た目は何も描かない）。
 *
 * 知らせごとの動き：
 *  - inactive：何もしない（通知を引き下ろしただけで終えない）
 *  - background で `askingNow` が偽：その時刻で `endByBackground`（同じ呼び出しの中で `update` が `finish` まで進める。SD1）
 *  - background で `askingNow` が真：`pausedAt` を残すだけ（終えない。S5 へ移さない。tick は `pausedAt` がある間、何もしない）
 *  - active で `pausedAt` がある：`shiftAfterPause(今 − pausedAt)` でずらし、`pausedAt` を消す。遊びを続ける
 *  - active で `pausedAt` がない：何もしない
 * 時計を待つタイマーは使わない（知らせが来たときに、時刻をくらべるだけ）。購読は外れるときに `remove()`（PD5）。
 * 終わった遊び（`phase: 'ended'`）には、何もしない。
 */
import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';

import { endByBackground, shiftAfterPause, type PlaySession } from '../domain/playSession';
import { askingNow, type AskingPlatform, type PauseState } from './askingNow';

export type PauseWatcherProps = {
  platform: AskingPlatform;
  pause: PauseState;
  getSession: () => PlaySession;
  update: (next: (s: PlaySession) => PlaySession) => void;
  now?: () => number;
};

export function PauseWatcher({ platform, pause, getSession, update, now = Date.now }: PauseWatcherProps) {
  const latest = useRef({ platform, pause, getSession, update, now });
  latest.current = { platform, pause, getSession, update, now };

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      const { platform: os, pause: p, getSession: get, update: apply, now: clock } = latest.current;
      if (state === 'background') {
        if (get().phase === 'ended' || p.pausedAt !== null) return;
        const t = clock();
        if (askingNow(os, p.status, p.requestedAt, t)) {
          p.pausedAt = t;
          return;
        }
        apply((s) => endByBackground(s, t));
        return;
      }
      if (state === 'active') {
        if (p.pausedAt === null) return;
        const delta = clock() - p.pausedAt;
        p.pausedAt = null;
        apply((s) => shiftAfterPause(s, delta));
      }
      // inactive：何もしない
    });
    return () => subscription.remove();
  }, []);

  return null;
}
