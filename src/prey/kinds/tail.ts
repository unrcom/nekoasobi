/** しっぽの定義（FR1.2・FR1.3）。値は v0.0.0 と同じ（動きと速さは toyMotion.ts の MOTION）。 */
import { strandBehavior, strandStillPose, type ToyAgentState } from '../behaviors/strand';
import { MOTION } from '../behaviors/toyMotion';
import { drawStrand } from '../render/strand';
import { definePreyKind } from './define';
import { peekUse } from './modifierUses';

export const tailKind = definePreyKind<ToyAgentState>({
  id: 'tail',
  name: 'しっぽ',
  baseMotion: strandBehavior('tail'),
  baseRender: drawStrand,
  // BR6.3：隠れてときどき顔を出す。note の土台は 並び 1 × 8
  modifiers: [peekUse(8)],
  stillPose: strandStillPose('tail'),
  sounds: {
    // 画面に入ってきて見えたとき
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    move: { sources: [require('../../../assets/sounds/tail.wav')], minGapMs: 1000 },
  },
  size: { tablet: 1, phone: MOTION.phoneToyScale },
  color: 1,
  // BR8.1：初めの数と、間 ± ばらつき（出てくるまでの幅 1.5〜3.5 秒）
  defaultCount: 1,
  defaultIntervalSec: 2.5,
  defaultSpreadSec: 1,
});
