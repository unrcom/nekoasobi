/**
 * 小鳥の定義（関節と視線のある小鳥。FR2.1〜FR2.8。範囲の変更、2026-11-07 から v0.1 の小鳥）。
 * 前の小鳥（kinds/bird.ts の birdKind と、Rive の表示）は、Rive を外すとき（U1 Step 24）に消した。
 * 位置の動きの数（BIRD_MOTION）・大きさ（BIRD_SIZE）・音・色は、前の小鳥から、ここへ移した（値は変えていない）。
 * 動きの数は実機で調整する（FR2.8。最初の値は要件のとおり）。
 */
import type { BirdMotion } from '../behaviors/birdHop';
import { birdJointBehavior, birdJointStillPose, type BirdJointState } from '../behaviors/birdJoint';
import { drawBirdJoint } from '../render/birdJoint';
import { defaultMainSound } from '../sounds';
import { definePreyKind } from './define';

/** 小鳥の動きの数（タブレットを基準にした画面の点・ミリ秒） */
export const BIRD_MOTION: BirdMotion = {
  // FR2.1：1 回の跳ねで 40 点、0.15 秒。跳ねたあと 0.3〜0.9 秒止まる
  hopLength: 40,
  hopMs: 150,
  restMs: [300, 900],
  // FR2.2：指が 150 点以内に触れたら逃げる
  noticeRadius: 150,
  // FR2.3：秒速 900 点で逃げる（今の獲物の逃げる速さと同じ）
  fleeSpeed: 900,
  // FR2.4：画面の端から 40 点で向きを変える
  edgeTurn: 40,
  // FR2.5：画面の外へ出きったあとは、世界が決めた時刻（間 ± ばらつき）に、端から歩いて入ってくる
  // 歩くのは横が主。たまに（横の跳ね 1 回ごとに 4 %）、向いている側の斜め上か斜め下へ、2〜4 回続けて跳ねる
  climbProb: 0.04,
  climbHops: [2, 4],
  climbRad: Math.PI / 4,
  bodyRadius: 24,
  hitRadius: 40,
};

/** 小鳥の大きさ。スマートフォンはタブレットの 75%（ネズミと同じ割合。FR2.7） */
export const BIRD_SIZE = { tablet: 1.6, phone: 1.2 };

const behavior = birdJointBehavior(BIRD_MOTION);

/* eslint-disable @typescript-eslint/no-require-imports */
export const birdJointKind = definePreyKind<BirdJointState>({
  id: 'bird',
  name: '小鳥',
  baseMotion: behavior,
  baseRender: drawBirdJoint,
  stillPose: birdJointStillPose(behavior),
  sounds: {
    // 跳ねるたびの小さな「チッ」（たくさんの小鳥が同時に跳ねても鳴りすぎないよう、間隔を空ける）。音のファイルは、用意した音の一覧（初めの音）から引く
    hop: defaultMainSound('bird-hop', 90),
    // 逃げるときの羽ばたき「パタタッ」。選べず、定義のまま（0.4.0 U10。BR2.4）
    flap: { sources: [require('../../../assets/sounds/bird-flap.wav')], minGapMs: 150 },
  },
  // 0.4.0 U10：選べる音の枠は hop の 1 つ（flap は選べない）。初めの音は今と同じ「チッ」
  mainCue: 'hop',
  defaultSoundId: 'bird-hop',
  size: BIRD_SIZE,
  // 小鳥だけの色（暗い背景でも明るい背景でも赤）
  color: 'bird',
  // BR8.1：初めの数と、間 ± ばらつき（出てくるまでの幅 2〜5 秒）
  defaultCount: 1,
  defaultIntervalSec: 3.5,
  defaultSpreadSec: 1.5,
});
/* eslint-enable @typescript-eslint/no-require-imports */
