/** 紐の定義（FR1.2・FR1.3）。値は v0.0.0 と同じ（動きと速さは toyMotion.ts の MOTION）。 */
import { strandBehavior, strandStillPose, type ToyAgentState } from '../behaviors/strand';
import { MOTION } from '../behaviors/toyMotion';
import { drawStrand } from '../render/strand';
import { definePreyKind } from './define';

export const stringKind = definePreyKind<ToyAgentState>({
  id: 'string',
  name: '紐',
  baseMotion: strandBehavior('string'),
  baseRender: drawStrand,
  stillPose: strandStillPose('string'),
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
});
