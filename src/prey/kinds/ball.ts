/**
 * はねるボールの定義（FR1.1・FR1.2。BR6.1〜BR6.6。id は ball。名前は name の 1 か所だけ。BR6.2）。
 * 動き・描き方は behaviors/ball.ts・render/ball.ts。色は遊びの色の組の 0 番（青）。止まった形は BR6.7。
 */
import { BALL_NOTE_BASE, ballBehavior, ballStillPose, type BallState } from '../behaviors/ball';
import { drawBall } from '../render/ball';
import { defaultMainSound } from '../sounds';
import { definePreyKind } from './define';
import { dashUse } from './modifierUses';

export const ballKind = definePreyKind<BallState>({
  id: 'ball',
  name: 'はねるボール',
  baseMotion: ballBehavior,
  baseRender: drawBall,
  stillPose: ballStillPose,
  // BR6.3：止まってから急に走り出す（見込み 1・初めの待ち 2〜5 秒・次の待ち 4〜8 秒）。ボールは床の上で止まる（BR5.5）
  modifiers: [dashUse(BALL_NOTE_BASE, 1, [2, 5], [4, 8])],
  sounds: {
    // 床ではずんだとき、玉が見えていれば（続けて鳴らす間は 120 ミリ秒以上。BR6.6）。音のファイルは、用意した音の一覧（初めの音）から引く
    bounce: defaultMainSound('ball-bounce', 120),
  },
  // 0.4.0 U10：選べる音の枠は bounce の 1 つ。初めの音は、新しい「ぼよーん」（これまでは小鳥の「チッ」を借りていた。BR2.2）
  mainCue: 'bounce',
  defaultSoundId: 'ball-bounce',
  // BR6.6：基準の大きさ タブレット 1・スマートフォン 0.8
  size: { tablet: 1, phone: 0.8 },
  // BR6.5：色の組の 0 番（青）
  color: 0,
  // BR6.4：1 匹・6 秒 ± 2.5 秒（出てくるまで 3.5〜8.5 秒）
  defaultCount: 1,
  defaultIntervalSec: 6,
  defaultSpreadSec: 2.5,
});
