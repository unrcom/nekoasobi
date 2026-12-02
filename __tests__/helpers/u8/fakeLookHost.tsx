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
  set(next: LookFeed) {
    current = next;
    for (const listener of [...listeners]) listener();
  },
  reset() {
    current = feed('off');
    lookHost.requests = 0;
  },
  hostCount: () => listeners.size,
};

const controls: Controls = {
  requestPermission: () => {
    lookHost.requests += 1;
  },
};

export function LookDetectionHost({ children }: { enabled?: boolean; children: (feed: LookFeed, controls: Controls) => React.ReactNode }) {
  const [, force] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    listeners.add(force);
    return () => {
      listeners.delete(force);
    };
  }, []);
  return <>{children(current, controls)}</>;
}
