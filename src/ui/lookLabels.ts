/**
 * 見分けの状態の文（確かめ画面と、遊びの画面の確かめ用の表示で使う。BR6.3）。
 * 5 つの文：見ている・映っている・映っている（見ているかは分からない）・いない・見分けなし。
 */
import type { LookState } from '../domain/lookDetection';
import type { LookStatus } from '../domain/lookSession';

export const LOOK_STATE_LABEL: Record<LookState, string> = {
  looking: '見ている',
  visible: '映っている',
  visible_unknown: '映っている（見ているかは分からない）',
  absent: 'いない',
};

export const NO_DETECTION_LABEL = '見分けなし';

/** 空（見分けなし）のときは「見分けなし」。 */
export function labelOfLook(state: LookState | null): string {
  return state === null ? NO_DETECTION_LABEL : LOOK_STATE_LABEL[state];
}

export const LOOK_STATUS_LABEL: Record<LookStatus, string> = {
  off: '使わない',
  checking: '調べている',
  unsupported: '部品がない',
  ready: '許可の頼みを待つ',
  asking: '許可を確かめている',
  denied: '許可を断られた',
  running: '見分けている',
};
