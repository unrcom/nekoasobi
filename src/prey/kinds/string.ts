/** 紐の定義（FR1.2・FR1.3）。値は v0.0.0 と同じ（動きと速さは toyMotion.ts の MOTION）。 */
import { strandBehavior, type ToyAgentState } from '../behaviors/strand';
import { MOTION } from '../behaviors/toyMotion';
import { drawStrand } from '../render/strand';
import type { PreyKind } from '../types';

export const stringKind: PreyKind<ToyAgentState> = {
  id: 'string',
  label: '紐',
  behavior: strandBehavior('string'),
  render: drawStrand,
  sounds: {
    // 画面に入ってきて見えたとき
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    move: { sources: [require('../../../assets/sounds/string.wav')], minGapMs: 1000 },
  },
  size: { tablet: 1, phone: MOTION.phoneToyScale },
  color: 0,
  // BR8.1：初めの数と、間 ± ばらつき（出てくるまでの幅 0.5〜2.5 秒）
  defaultCount: 1,
  defaultIntervalSec: 1.5,
  defaultSpreadSec: 1,
};
