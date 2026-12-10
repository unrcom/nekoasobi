/** 紐の定義（FR1.2・FR1.3）。値は v0.0.0 と同じ（動きと速さは toyMotion.ts の MOTION）。 */
import { strandBehavior, strandStillPose, type ToyAgentState } from '../behaviors/strand';
import { MOTION } from '../behaviors/toyMotion';
import { drawStrand } from '../render/strand';
import { defaultMainSound } from '../sounds';
import { definePreyKind } from './define';
import { dashUse } from './modifierUses';

export const stringKind = definePreyKind<ToyAgentState>({
  id: 'string',
  name: '紐',
  baseMotion: strandBehavior('string'),
  baseRender: drawStrand,
  // BR6.3：止まってから急に走り出す（見込み 0.6・初めの待ち 0.2〜0.5 秒・次の待ち 3〜6 秒）。note の土台は 並び 0 × 8
  modifiers: [dashUse(0, 0.6, [0.2, 0.5], [3, 6])],
  stillPose: strandStillPose('string'),
  sounds: {
    // 画面に入ってきて見えたとき。音のファイルは、用意した音の一覧（初めの音）から引く
    move: defaultMainSound('string', 1000),
  },
  // 0.4.0 U10：選べる音の枠は move の 1 つ。初めの音は今と同じ「シュッ」
  mainCue: 'move',
  defaultSoundId: 'string',
  size: { tablet: 1, phone: MOTION.phoneToyScale },
  color: 0,
  // BR8.1：初めの数と、間 ± ばらつき（出てくるまでの幅 0.5〜2.5 秒）
  defaultCount: 1,
  defaultIntervalSec: 1.5,
  defaultSpreadSec: 1,
});
