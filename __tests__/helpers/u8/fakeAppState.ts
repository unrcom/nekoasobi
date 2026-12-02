/**
 * U8 のテストの助け：偽の AppState（実機の順で送れる）。U7 の `createFakeAppState` を土台にする。
 * 実機の順（本物のアプリが受ける順）：
 *  - iOS：前面 → `inactive` → `background`。戻るときは `inactive` → `active`
 *  - Android：前面 → `background`（`inactive` は挟まない）。戻るときは `active`
 * 本物の OS が後ろに回ったアプリを止めること・本物の許可のダイアログは、この偽物では確かめられない（Build and Test）。
 */
import { createFakeAppState, type FakeAppState } from '../u7/fakePorts';

export type DeviceKind = 'ios' | 'android';

export type U8FakeAppState = FakeAppState & {
  /** 後ろに回る（その OS の順で送る） */
  goBackground(os: DeviceKind): void;
  /** 前面に戻る（その OS の順で送る） */
  comeBack(os: DeviceKind): void;
};

export function createU8AppState(): U8FakeAppState {
  const base = createFakeAppState('active') as U8FakeAppState;
  base.goBackground = (os) => {
    if (os === 'ios') base.emit('inactive' as never);
    base.emit('background' as never);
  };
  base.comeBack = (os) => {
    if (os === 'ios') base.emit('inactive' as never);
    base.emit('active' as never);
  };
  return base;
}
