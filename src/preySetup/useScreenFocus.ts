/**
 * 画面が前に出ているか（PD4）。`expo-router` の `useFocusEffect` を包むだけの小さな口。
 * 知らせが来ないとき（ナビゲーションの外・テスト）は false のまま（見えないとして休む＝動かさない側に倒す）。
 * テストでは、`__tests__/helpers/u9/fakeFocus.ts` の偽物に置きかえる（`routerMock.ts` は書きかえない）。
 */
import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

export function useScreenFocus(): boolean {
  const [focused, setFocused] = useState(false);
  // 効果の関数は変えない（依存が変わると付け直されるため）
  useFocusEffect(
    useCallback(() => {
      setFocused(true);
      return () => setFocused(false);
    }, []),
  );
  return focused;
}
