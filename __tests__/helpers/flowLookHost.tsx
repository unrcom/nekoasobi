/**
 * 流れ全体のテスト（Step 19）の助け：`LookDetectionHost`（カメラでの見分けの部品）の差しかえ。
 * 使い方：jest.mock('../../src/ui/LookDetection', () => require('../helpers/flowLookHost'));
 *  - `flowLook.engage()` を呼ぶまでは、本物の部品のまま（そのファイルの前からあるテストの動きを変えない）。
 *  - 呼んだあとは、偽物（`u8/fakeLookHost` の `lookHost`）。`lookHost.set(feed)` で、見分けの結果を差しかえる。
 *  - `flowLook.reset()` で、また本物に戻す（各テストの初めに呼ぶ）。
 * 本物のカメラ・許可の画面は、この偽物では確かめられない（「自動の側だけ。実機（本物）が要る」）。
 */
import React from 'react';

import { lookHost, LookDetectionHost as FakeHost } from './u8/fakeLookHost';

const actual = jest.requireActual('../../src/ui/LookDetection') as typeof import('../../src/ui/LookDetection');

export const flowLook = {
  engaged: false,
  engage() {
    flowLook.engaged = true;
    lookHost.reset();
  },
  reset() {
    flowLook.engaged = false;
    lookHost.reset();
  },
};

export function LookDetectionHost(props: React.ComponentProps<typeof FakeHost>) {
  return flowLook.engaged ? <FakeHost {...props} /> : <actual.LookDetectionHost {...(props as React.ComponentProps<typeof actual.LookDetectionHost>)} />;
}
