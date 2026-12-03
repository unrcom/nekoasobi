/**
 * U9 画面ごとの入力 1 組（LC7。PD4・PD5）。S7・S8 の画面が 1 つ持ち、見本へ渡す。見本ごとには持たない。
 * - focused：画面が前に出ているか（`useScreenFocus`）
 * - appActive：アプリが前面か（`AppState`。`active` だけを真にする）
 * - reduceMotion：動きを減らす設定。`null`＝まだ答えがない（動かさない）。読み出しが失敗したら true（止まった絵の側に倒す。1 回記録）。
 *   先に知らせを付けてから読み出す。知らせがすでに届いていたら、あとから来た読み出しの答えは捨てる
 * - token：S7 の「また出た」の合図の数。画面が前に出たとき・前に出ているときにアプリが `active` に戻ったとき進める。最初の 1 回では進めない
 * 画面を離れたら、購読を全部外す。
 */
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState } from 'react-native';

import type { SetupLog } from './setupLog';
import { useScreenFocus } from './useScreenFocus';

export type PreviewEnv = {
  focused: boolean;
  appActive: boolean;
  /** 画面が前に出ている ∧ アプリが前面 */
  screenVisible: boolean;
  reduceMotion: boolean | null;
  token: number;
};

function useAppActive(): boolean {
  const [active, setActive] = useState(AppState.currentState === 'active');
  useEffect(() => {
    setActive(AppState.currentState === 'active');
    const sub = AppState.addEventListener('change', (next) => setActive(next === 'active'));
    return () => sub?.remove?.();
  }, []);
  return active;
}

export function useReduceMotion(log: SetupLog, place: 'S7' | 'S8'): boolean | null {
  const [value, setValue] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    let heard = false;
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', (next: boolean) => {
      heard = true;
      if (alive) setValue(next === true);
    });
    Promise.resolve()
      .then(() => AccessibilityInfo.isReduceMotionEnabled())
      .then((now) => {
        if (alive && !heard) setValue(now === true);
      })
      .catch(() => {
        if (!alive || heard) return;
        setValue(true); // 読めなかったら、止まった絵の側に倒す
        log.report('reduce_motion_read_failed', { place });
      });
    return () => {
      alive = false;
      sub?.remove?.();
    };
    // log は画面ごとに 1 つ。付け直さない
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return value;
}

export function usePreviewEnv(log: SetupLog, place: 'S7' | 'S8'): PreviewEnv {
  const focused = useScreenFocus();
  const appActive = useAppActive();
  const reduceMotion = useReduceMotion(log, place);
  const [token, setToken] = useState(0);
  const wasVisible = useRef(false);
  const seenFirst = useRef(false);
  const screenVisible = focused && appActive;

  useEffect(() => {
    if (place !== 'S7') return;
    if (screenVisible && !wasVisible.current) {
      if (seenFirst.current) setToken((t) => t + 1);
      seenFirst.current = true;
    }
    wasVisible.current = screenVisible;
  }, [place, screenVisible]);

  return { focused, appActive, screenVisible, reduceMotion, token };
}
