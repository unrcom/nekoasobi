/**
 * 止まった絵を描く（WF8。U9 の見本の止まった絵。BR6.6）。UI スレッドで呼ぶ（'worklet'）。
 * 種類・見本の四角の大きさ・背景の設定・大きさの倍率を受け取り、その種類の止まった形（stillPose）から作った状態を、
 * かぶせる前の描き方（baseRender）で 1 枚の絵に描く。状態は残さず、毎回作る。入れ直しも noteOnce もしない（D3）。
 * 四角から世界の広さと縮める割合を決める（BR6.4）。体の大きさは、スマートフォンの基準の大きさ × 大きさの倍率（BR3.1）。
 * 止まった形を持たない種類・使えない四角のときは、まちがいの値（null）を返す（呼ぶ側の U9 が、名前の頭の文字を出す）。
 */
import { createPicture, type SkPicture } from '@shopify/react-native-skia';

import { PREY_COLORS, PREY_KINDS } from '../kinds';
import type { PreyKind } from '../types';
import { colorOf, makePaints, paintGroundAndClip } from './drawWorld';
import { isUsableSize, pickPalette, show } from './guards';
import { PREVIEW_SHORT_SIDE } from './world';

export type DrawStillArgs = {
  kindId: string;
  boxWidth: number;
  boxHeight: number;
  /** 背景の設定（'dark'・'light'。それ以外は暗い色の組） */
  background: unknown;
  sizeScale: number;
};

export function drawStill({ kindId, boxWidth, boxHeight, background, sizeScale }: DrawStillArgs): SkPicture | null {
  'worklet';
  let def: PreyKind | undefined;
  for (const k of PREY_KINDS) if (k.id === kindId) def = k;
  // 世界を持たない呼び方なので、世界ごとの「1 回」の印がない。直したときは、呼ばれるたびに警告を出す（SD3 の最後。見本の絵を作るときだけ呼ばれる）
  if (!def || typeof def.stillPose !== 'function') {
    console.warn(`[prey] 止まった形がない種類なので、止まった絵を返さない: 種類=${show(kindId)}`);
    return null;
  }
  if (!isUsableSize(boxWidth, boxHeight)) {
    console.warn(`[prey] 使えない見本の四角のとき、止まった絵を返さない: 幅=${show(boxWidth)} 高さ=${show(boxHeight)}`);
    return null;
  }
  const usableScale = typeof sizeScale === 'number' && Number.isFinite(sizeScale);
  const scale = usableScale ? Math.min(2, Math.max(0.5, sizeScale)) : 1;
  if (scale !== sizeScale) console.warn(`[prey] ${def.id} sizeScale: 受け取った値=${show(sizeScale)} → ${scale}`);
  const k = Math.min(boxWidth, boxHeight) / PREVIEW_SHORT_SIDE;
  const field = { width: boxWidth / k, height: boxHeight / k };
  const bodySize = def.size.phone * scale;
  const state = def.stillPose({ bodySize, field });
  const palette = pickPalette(null, background);
  const baseRender = def.baseRender;
  const color = colorOf(PREY_COLORS[def.id], palette);
  return createPicture((canvas) => {
    const { stroke, fill } = makePaints();
    canvas.save();
    canvas.scale(k, k);
    paintGroundAndClip(canvas, field, palette.background, fill);
    baseRender(canvas, state, { color, outline: palette.outline, contrast: palette.contrast, now: 0, stroke, fill, touchedAt: null, bodySize });
    canvas.restore();
  });
}
