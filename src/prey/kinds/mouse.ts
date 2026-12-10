/** ネズミの定義（FR1.2・FR1.3）。値は v0.0.0 と同じ（動きと速さは toyMotion.ts の MOTION）。 */
import { mouseBehavior, mouseStillPose, type MouseAgentState } from '../behaviors/mouse';
import { MOTION } from '../behaviors/toyMotion';
import { drawMouse } from '../render/mouse';
import { defaultMainSound } from '../sounds';
import { definePreyKind } from './define';
import { dashUse, peekUse } from './modifierUses';

export const mouseKind = definePreyKind<MouseAgentState>({
  id: 'mouse',
  name: 'ネズミ',
  baseMotion: mouseBehavior,
  baseRender: drawMouse,
  // BR6.3：隠れてときどき顔を出す（左右の端だけ）→ 止まってから急に走り出す（見込み 1・初めの待ち 2〜5 秒・次の待ち 4〜8 秒）。note の土台は 並び 3 × 8
  modifiers: [peekUse(24, true), dashUse(24, 1, [2, 5], [4, 8])],
  stillPose: mouseStillPose,
  sounds: {
    // 足音「テ」「ケ」。交互に鳴らして「テケテケ」にする（逃げるときの速い足どりでも続けて鳴るように間隔は短く）。音のファイルは、用意した音の一覧（初めの音）から引く
    step: defaultMainSound('mouse-step', 60),
  },
  // 0.4.0 U10：選べる音の枠は step の 1 つ。初めの音は今と同じ「テケテケ」
  mainCue: 'step',
  defaultSoundId: 'mouse-step',
  // スマートフォンのネズミは、タブレットより小さく描く
  size: { tablet: MOTION.mouseScale, phone: MOTION.phoneMouseScale },
  color: 'mouse',
  // BR8.1：初めの数と、間 ± ばらつき（出てくるまでの幅 7〜17 秒）
  defaultCount: 1,
  defaultIntervalSec: 12,
  defaultSpreadSec: 5,
});
