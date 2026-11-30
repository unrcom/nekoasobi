/**
 * はねるボールを Skia で描く（FR1.1・FR1.2。BR1.6・BR1.7・BR6.5・WF8）。円 1 つ。
 * 半径 ＝ 28 × 体の大きさ。捕まえたで止まっている間（caught）は 1.15 倍（今の紐・しっぽの「ビクッ」と同じ役目）。
 * 色は U1 が渡す体の色（色の組の 0 番）。色の文字は書かない。範囲の外の体の大きさは、1 として描く（直したときだけ知らせる。U2-SD4）。
 */
import type { BallState } from '../behaviors/ball';
import { BALL_CAUGHT_SCALE, BALL_NOTE_BASE, BALL_RADIUS } from '../behaviors/ball';
import { fixScale } from '../behaviors/safe';
import type { Render } from '../types';
import { setFill } from './strand';

export const drawBall: Render<BallState> = (canvas, state, ctx) => {
  'worklet';
  const size = fixScale(state.notes, BALL_NOTE_BASE, ctx.bodySize);
  const radius = BALL_RADIUS * size * (state.phase === 'caught' ? BALL_CAUGHT_SCALE : 1);
  setFill(ctx.fill, ctx.color);
  canvas.drawCircle(state.x, state.y, radius, ctx.fill);
};
