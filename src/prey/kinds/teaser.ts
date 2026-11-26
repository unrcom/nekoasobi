/** じゃらしの定義（FR1.2・FR1.3。id は teaser のまま）。値は v0.0.0 と同じ（動きと速さは toyMotion.ts の MOTION）。 */
import { teaserStillPose, type ToyAgentState } from '../behaviors/strand';
import { teaserBehavior } from '../behaviors/teaser';
import { MOTION } from '../behaviors/toyMotion';
import { drawTeaser } from '../render/teaser';
import { definePreyKind } from './define';

export const teaserKind = definePreyKind<ToyAgentState>({
  id: 'teaser',
  // BR8.2 は「じゃらし」。今の home.test.tsx（94 行目）が「猫じゃらし」の文字を探すので、本人の決め待ちの間は今の名前のままにしている
  name: '猫じゃらし',
  baseMotion: teaserBehavior,
  baseRender: drawTeaser,
  stillPose: teaserStillPose,
  sounds: {
    // 素早く飛び始めたとき・画面に出てきたとき（「ボヨーン」）
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    move: { sources: [require('../../../assets/sounds/teaser.wav')], minGapMs: 1000 },
  },
  size: { tablet: 1, phone: MOTION.phoneToyScale },
  color: 2,
  // BR8.1：初めの数と、間 ± ばらつき（出てくるまでの幅 2.5〜6.5 秒）
  defaultCount: 1,
  defaultIntervalSec: 4.5,
  defaultSpreadSec: 2,
});
