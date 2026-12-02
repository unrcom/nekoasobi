/**
 * U8 のテストの助け：偽の LookFeed（U4 の `LookFeed` の形）。値は、テストごとに作る。
 *  - `feed(status, ...)`：その状態の LookFeed
 *  - `running(cat, human, observedAt)`：見分けている結果つき
 *  - `unknownValue(...)`：型にない値（U4 の約束が破れた形。SD8 の `unknown_look_value` を通す）
 */
import { capabilityFor, type LookCapability, type LookObservation } from '../../../src/domain/lookDetection';
import { startSession, type LookFeed, type LookStatus } from '../../../src/domain/lookSession';

/** 数の初めの値（U4 の本物の初めの値を使う） */
const EMPTY_DEBUG: LookFeed['debug'] = startSession(0, 'ios', false).debug;

export const ANDROID_CAPABILITY: LookCapability = capabilityFor('android');
export const IOS_CAPABILITY: LookCapability = capabilityFor('ios');

export function feed(status: LookStatus, extra: Partial<LookFeed> = {}): LookFeed {
  return { status, capability: null, observation: null, unsupportedReason: null, debug: EMPTY_DEBUG, ...extra };
}

export function running(
  cat: LookObservation['cat'],
  human: LookObservation['human'],
  observedAt: number,
  capability: LookCapability = IOS_CAPABILITY,
): LookFeed {
  return feed('running', { capability, observation: { cat, human, observedAt } as LookObservation });
}

/** 型にない値（SD8）。`as never` で型を外して渡す */
export function unknownValue(observedAt: number): LookFeed {
  return feed('running', { capability: IOS_CAPABILITY, observation: { cat: 'weird', human: 'absent', observedAt } as never });
}
