/**
 * U8 のテストの助け：偽の `LookDetectionHost`（U4 の `src/ui/LookDetection.tsx` の代わり）。
 * 使い方：`jest.mock('../../src/ui/LookDetection', () => require('../helpers/u8/fakeLookHost'))`
 *  - `lookHost.set(feed)`：LookFeed を差しかえる（変わるたびに、子を描き直す）
 *  - `lookHost.requests`：`requestPermission()` が呼ばれた数
 * 本物のカメラ・許可のダイアログは、この偽物では確かめられない（Build and Test）。
 */
import React, { useEffect, useReducer } from 'react';

import type { LookFeed } from '../../../src/domain/lookSession';
import { feed } from './fakeLookFeed';

type Controls = { requestPermission: () => void };

const listeners = new Set<() => void>();
let current: LookFeed = feed('off');

export const lookHost = {
  requests: 0,
  /** U4：部品が受け取った `enabled` の値（描かれるたびに 1 つ。本物は、false の間、部品の読み込み・許可の確認・コマの処理をしない） */
  enabledSeen: [] as boolean[],
  set(next: LookFeed) {
    current = next;
    for (const listener of [...listeners]) listener();
  },
  reset() {
    current = feed('off');
    lookHost.requests = 0;
    lookHost.enabledSeen = [];
  },
  hostCount: () => listeners.size,
};

const controls: Controls = {
  requestPermission: () => {
    lookHost.requests += 1;
  },
};

export function LookDetectionHost({ enabled, children }: { enabled?: boolean; children: (feed: LookFeed, controls: Controls) => React.ReactNode }) {
  lookHost.enabledSeen.push(enabled === true);
  const [, force] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    listeners.add(force);
    return () => {
      listeners.delete(force);
    };
  }, []);
  return <>{children(current, controls)}</>;
}
