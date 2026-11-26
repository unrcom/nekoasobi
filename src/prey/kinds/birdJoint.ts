/**
 * 関節と視線のある小鳥の定義（範囲の変更、2026-11-07 から v0.1 の小鳥）。種類の一覧（kinds/index.ts）で前の小鳥と入れ替わる。
 * 入れ替わるので ID は前と同じ bird にした（設定に保存した種類ごとの数を、そのまま使える）。
 * 位置の動きの数・大きさ・音・色は前の小鳥と同じ。
 */
import { birdJointBehavior, birdJointStillPose, type BirdJointState } from '../behaviors/birdJoint';
import { drawBirdJoint } from '../render/birdJoint';
import { BIRD_MOTION, BIRD_SIZE, birdKind } from './bird';
import { definePreyKind } from './define';

const behavior = birdJointBehavior(BIRD_MOTION);

export const birdJointKind = definePreyKind<BirdJointState>({
  id: 'bird',
  name: '小鳥',
  baseMotion: behavior,
  baseRender: drawBirdJoint,
  stillPose: birdJointStillPose(behavior),
  sounds: birdKind.sounds,
  size: BIRD_SIZE,
  color: birdKind.color,
  // BR8.1：初めの数と、間 ± ばらつき（出てくるまでの幅 2〜5 秒）
  defaultCount: 1,
  defaultIntervalSec: 3.5,
  defaultSpreadSec: 1.5,
});
