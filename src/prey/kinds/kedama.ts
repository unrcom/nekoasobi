/**
 * けだまの定義（FR2.1〜FR2.4。BR6.1〜BR6.6。id は kedama。名前は name の 1 か所だけ。BR6.2。「けだま」は仮の名前）。
 * 動き・描き方は behaviors/kedama.ts・render/kedama.ts。色は遊びの色の組の 2 番（明るい背景で黒、暗い背景で白）。止まった形は BR6.7。
 */
import { kedamaBehavior, kedamaStillPose, type KedamaState } from '../behaviors/kedama';
import { drawKedama } from '../render/kedama';
import { defaultMainSound } from '../sounds';
import { definePreyKind } from './define';

export const kedamaKind = definePreyKind<KedamaState>({
  id: 'kedama',
  name: 'けだま',
  baseMotion: kedamaBehavior,
  baseRender: drawKedama,
  stillPose: kedamaStillPose,
  // 動きの部品（peek・dash）は付けない：のぞく・通り過ぎるは、けだまの動きそのものにある
  sounds: {
    // 出たあと初めて画面の中に見えたコマ（今の紐・しっぽ・じゃらしと同じ。1000 ミリ秒以上）。音のファイルは、用意した音の一覧（初めの音）から引く
    move: defaultMainSound('kedama', 1000),
  },
  // 0.4.0 U10：選べる音の枠は move の 1 つ。初めの音は、新しいけだまの専用の音（これまでは猫じゃらしの「ボヨーン」を借りていた。BR2.2）
  mainCue: 'move',
  defaultSoundId: 'kedama',
  // BR6.6：基準の大きさ タブレット 1・スマートフォン 0.75（ネズミと同じく、スマートフォンでは小さめ）
  size: { tablet: 1, phone: 0.75 },
  // BR6.5：色の組の 2 番
  color: 2,
  // BR6.4：1 匹・3 秒 ± 1.5 秒（出てくるまで 1.5〜4.5 秒）
  defaultCount: 1,
  defaultIntervalSec: 3,
  defaultSpreadSec: 1.5,
});
