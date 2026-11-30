/**
 * 種類に付ける動きの部品の数（BR6.3）。どの種類も同じ数は PEEK_COMMON・DASH_COMMON、種類ごとの数（見込み・待ち）はここで渡す。
 * noteBase ＝ 種類の並びの番号 × 8（U2-SD3。範囲の外の値の note の code の土台）。
 */
import { DASH_COMMON } from '../behaviors/dash';
import { PEEK_COMMON } from '../behaviors/peek';
import type { ModifierUse } from '../types';

/** 隠れてときどき顔を出す（peek）。数はどの種類も同じ。lrOnly は、ネズミだけ（左右の端だけで隠れる。BR4.2） */
export function peekUse(noteBase: number, lrOnly = false): ModifierUse {
  return { id: 'peek', params: { ...PEEK_COMMON, lrOnly, noteBase } };
}

/** 止まってから急に走り出す（dash）。止まる長さ・倍率・戻る長さはどの種類も同じ。見込みと待ちは種類ごと（BR6.3） */
export function dashUse(noteBase: number, prob: number, firstWaitSec: readonly [number, number], nextWaitSec: readonly [number, number]): ModifierUse {
  return { id: 'dash', params: { ...DASH_COMMON, prob, firstWaitSec, nextWaitSec, noteBase } };
}
