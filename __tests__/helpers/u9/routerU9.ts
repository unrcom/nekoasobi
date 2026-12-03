/**
 * U9 のテストの助け：`expo-router` の偽物。`routerMock.ts`（U7 のもの。書きかえない）に、道の引数 `useLocalSearchParams` と、何もしない `useFocusEffect` を足す。
 * 使い方：jest.mock('expo-router', () => require('../helpers/u9/routerU9'));
 */
import { mockNavigation, mockRouter, resetRouter, useNavigation, useRouter } from '../routerMock';

export { mockNavigation, mockRouter, resetRouter, useNavigation, useRouter };

let params: Record<string, unknown> = {};

/** S8 の道の引数を決める（例：setParams({ kind: 'mouse' })） */
export function setParams(next: Record<string, unknown>): void {
  params = next;
}

export function useLocalSearchParams<T extends Record<string, unknown>>(): T {
  return params as T;
}

/** 画面が前に出ているかは、`useScreenFocus` の偽物（`fakeFocus.ts`）が決める。ここは何もしない */
export function useFocusEffect(): void {
  // 何もしない
}
