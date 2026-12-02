/**
 * UiKit の hook（PD4・TS5。UT-27）。`useAnnounce` は `announcer.ts`。
 *   usePressOnce(fn)       押した同期で押せなくする（latch と pressing の 2 つ。2 度目は何もしない）
 *   useFocusOn(ref, when)  画面が変わったとき・結果が出たとき・ページを閉じたときの、フォーカスの移り先
 *   useBlockBack(busy)     busy のとき、Android の戻るボタンと（渡されれば）スワイプを止める
 *   useScreenPresence(s)   S7・S8・S9 が出ている間、AppState に「この画面が出ている」と伝える
 */
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, BackHandler, findNodeHandle } from 'react-native';

/**
 * 押した同期で `pressing` と latch を真にし、`fn` の約束が終わる（できた・まちがい・やめた）か、部品が消えたら戻す。
 * latch が真のあいだの 2 度目は、何もしない。`fn` が投げても（同期でも約束でも）戻し、`onError` に渡す（なければ捨てる。画面は壊さない）。
 */
export function usePressOnce<Args extends unknown[]>(
  fn: (...args: Args) => void | Promise<unknown>,
  options: { onError?: (error: unknown) => void } = {},
): { press: (...args: Args) => void; pressing: boolean } {
  const latch = useRef(false);
  const mounted = useRef(true);
  const [pressing, setPressing] = useState(false);
  const latest = useRef({ fn, onError: options.onError });
  latest.current = { fn, onError: options.onError };

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const release = useCallback(() => {
    latch.current = false;
    if (mounted.current) setPressing(false);
  }, []);

  const press = useCallback(
    (...args: Args) => {
      if (latch.current) return;
      latch.current = true;
      setPressing(true);
      let result: void | Promise<unknown>;
      try {
        result = latest.current.fn(...args);
      } catch (error) {
        safe(latest.current.onError, error);
        release();
        return;
      }
      if (result && typeof (result as Promise<unknown>).then === 'function') {
        (result as Promise<unknown>).then(release, (error) => {
          safe(latest.current.onError, error);
          release();
        });
      } else {
        release();
      }
    },
    [release],
  );

  return { press, pressing };
}

function safe(handler: ((error: unknown) => void) | undefined, error: unknown) {
  try {
    handler?.(error);
  } catch {
    // 警告の出し口が投げても、画面は壊さない
  }
}

/** `when` が真になった（か、真のまま別の値に変わった）とき、1 回だけ、`ref` の部品へフォーカスを移す。投げない */
export function useFocusOn(
  ref: React.RefObject<unknown>,
  when: unknown,
  /** 部品から端末の取っ手を取る関数（初めは `findNodeHandle`。端末の部品のないテストが差しかえる） */
  handleOf: (node: unknown) => number | null | undefined = (node) => findNodeHandle(node as Parameters<typeof findNodeHandle>[0]),
): void {
  useEffect(() => {
    if (!when) return;
    try {
      const handle = handleOf(ref.current);
      if (handle != null) AccessibilityInfo.setAccessibilityFocus(handle);
    } catch {
      // フォーカスを移せなくても、画面の結果は変わらない
    }
    // handleOf は、描き直しのたびに作り直される関数でも、フォーカスを移し直さない
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, when]);
}

/**
 * busy のとき、Android の戻るボタン（`hardwareBackPress`）を止める（`true` を返す）。busy が終わったら外す。
 * スワイプは、画面の `gestureEnabled` を切る関数を渡されたときだけ止める（Navigation をここで読まない。画面が渡す）。
 */
export function useBlockBack(busy: boolean, setGestureEnabled?: (enabled: boolean) => void): void {
  useEffect(() => {
    if (!busy) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => true);
    try {
      setGestureEnabled?.(false);
    } catch {
      // スワイプを切れなくても、戻るボタンは止める
    }
    return () => {
      sub.remove();
      try {
        setGestureEnabled?.(true);
      } catch {
        // 戻すのに失敗しても、画面は壊さない
      }
    };
  }, [busy, setGestureEnabled]);
}

/** S7・S8・S9 が出ているかを、AppState に伝える窓口。AppStateProvider が差しかえる（初めは何もしない） */
export type ScreenName = 'S7' | 'S8' | 'S9';
export type ScreenPresence = (screen: ScreenName, present: boolean) => void;

export const ScreenPresenceContext = createContext<ScreenPresence>(() => undefined);

export function useScreenPresence(screen: ScreenName): void {
  const report = useContext(ScreenPresenceContext);
  useEffect(() => {
    report(screen, true);
    return () => report(screen, false);
  }, [report, screen]);
}
