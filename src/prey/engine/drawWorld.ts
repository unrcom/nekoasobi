/**
 * 獲物の世界を 1 枚の Skia の Picture に描く（FR3.1・FR4.3）。UI スレッドで毎フレーム呼ぶ（'worklet'）。
 * 描き方と色は種類の定義から引く（kinds/index.ts の PREY_RENDERERS・PREY_COLORS）。ここには種類ごとの分岐を書かない。
 * 描く順番：獲物（種類の一覧の順）→ 波紋（いちばん上）。
 */
import { createPicture, PaintStyle, Skia, type SkPicture } from '@shopify/react-native-skia';

import { PREY_BEHAVIORS, PREY_COLORS, PREY_RENDERERS } from '../kinds';
import type { PlayPalette } from '../kinds/palette';
import type { PreyColor, World } from '../types';
import { drawRipple } from './ripple';

/** 色の番号を、遊び画面の色（背景の明暗で変わる）の色にする。 */
export function colorOf(color: PreyColor, palette: PlayPalette): string {
  'worklet';
  if (color === 'mouse') return palette.mouse;
  return palette.toys[color % palette.toys.length];
}

/**
 * 世界を描く。skipKinds の種類は描かない（Skia の上に重ねた表示で描いているもの）。
 * world.boredMultiplier.size が 1 より大きいとき（FR6.1）は、画面の中心を基準に
 * 拡大して描く（「大きく動かす」を、見た目の動く幅が広がって見える形で表す）。
 */
export function drawWorld(world: World, palette: PlayPalette, now: number, skipKinds: readonly string[], field?: { width: number; height: number }): SkPicture {
  'worklet';
  return createPicture((canvas) => {
    const stroke = Skia.Paint();
    stroke.setAntiAlias(true);
    stroke.setStyle(PaintStyle.Stroke);
    const fill = Skia.Paint();
    fill.setAntiAlias(true);
    fill.setStyle(PaintStyle.Fill);

    const sizeMultiplier = world.boredMultiplier.size;
    const scaling = sizeMultiplier !== 1 && field;
    if (scaling) {
      canvas.save();
      const cx = field.width / 2;
      const cy = field.height / 2;
      canvas.translate(cx, cy);
      canvas.scale(sizeMultiplier, sizeMultiplier);
      canvas.translate(-cx, -cy);
    }

    for (const a of world.agents) {
      if (skipKinds.includes(a.kind)) continue;
      if (a.phase === 'waiting') continue; // 待っている獲物は描かない（BR1.6）
      if (!PREY_BEHAVIORS[a.kind].isVisible(a.state)) continue;
      PREY_RENDERERS[a.kind](canvas, a.state, {
        color: colorOf(PREY_COLORS[a.kind], palette),
        outline: palette.outline,
        now,
        stroke,
        fill,
      });
    }
    for (const r of world.ripples) drawRipple(canvas, r, colorOf(r.color, palette), now, stroke);

    if (scaling) canvas.restore();
  });
}
