/**
 * U9 のテストの助け：`useScreenFocus` の偽物（画面が前に出ているか）。`routerMock.ts` は書きかえない。
 * 使い方：jest.mock('<…>/src/preySetup/useScreenFocus', () => require('<…>/helpers/u9/fakeFocus'));
 */
import { useSyncExternalStore } from 'react';

let focused = false;
const listeners = new Set<() => void>();

/** 画面を前に出す・外す */
export function setFocus(value: boolean): void {
  focused = value;
  listeners.forEach((l) => l());
}

export function resetFocus(value = false): void {
  focused = value;
  listeners.clear();
}

export function useScreenFocus(): boolean {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    () => focused,
  );
}
