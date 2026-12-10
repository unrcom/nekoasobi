/** じゃらしの定義（FR1.2・FR1.3。id は teaser のまま）。値は v0.0.0 と同じ（動きと速さは toyMotion.ts の MOTION）。 */
import { teaserStillPose, type ToyAgentState } from '../behaviors/strand';
import { teaserBehavior } from '../behaviors/teaser';
import { MOTION } from '../behaviors/toyMotion';
import { drawTeaser } from '../render/teaser';
import { defaultMainSound } from '../sounds';
import { definePreyKind } from './define';

export const teaserKind = definePreyKind<ToyAgentState>({
  id: 'teaser',
  name: 'じゃらし', // BR8.2（今は「猫じゃらし」）
  baseMotion: teaserBehavior,
  baseRender: drawTeaser,
  stillPose: teaserStillPose,
  sounds: {
    // 素早く飛び始めたとき・画面に出てきたとき（「ボヨーン」）。音のファイルは、用意した音の一覧（初めの音）から引く
    move: defaultMainSound('teaser', 1000),
  },
  // 0.4.0 U10：選べる音の枠は move の 1 つ。初めの音は今と同じ「ボヨーン」
  mainCue: 'move',
  defaultSoundId: 'teaser',
  size: { tablet: 1, phone: MOTION.phoneToyScale },
  color: 2,
  // BR8.1：初めの数と、間 ± ばらつき（出てくるまでの幅 2.5〜6.5 秒）
  defaultCount: 1,
  defaultIntervalSec: 4.5,
  defaultSpreadSec: 2,
});
