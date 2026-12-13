/**
 * 獲物の世界を 1 枚の Skia の Picture に描く（FR3.1・FR4.3）。UI スレッドで毎フレーム呼ぶ（'worklet'）。
 * 描き方と色は種類の定義から引く（kinds/index.ts の PREY_RENDERERS・PREY_COLORS）。ここには種類ごとの分岐を書かない。
 * 色の組は、呼ぶ側が渡す背景の設定（暗い・明るい）から、ここで選ぶ（BR7.6。呼ぶ側は色の組を読まない）。
 * 描く順番：地の色 → 獲物（種類の一覧の順）→ 波紋（いちばん上）。
 * 描く前に、世界の広さの四角を地の色で塗り、その四角で切る（拡大の前に。BR7.6）。見本の世界は、先に縮める割合で全体を縮める（BR6.4）。
 */
import {
  ClipOp,
  createPicture,
  PaintStyle,
  Skia,
  type SkCanvas,
  type SkPaint,
  type SkPicture,
} from '@shopify/react-native-skia';

import { PREY_BASE_RENDERERS, PREY_BEHAVIORS, PREY_BASE_BEHAVIORS, PREY_COLORS, PREY_RENDERERS } from '../kinds';
import type { PlayPalette } from '../kinds/palette';
import type { Field, PreyColor, World } from '../types';
import { isUsableSize, pickPalette, show, warnOnce } from './guards';
import { drawRipple } from './ripple';
import { enterOperation, leaveOperation } from './world';

/** 色の番号を、遊び画面の色（背景の明暗で変わる）の色にする。 */
export function colorOf(color: PreyColor, palette: PlayPalette): string {
  'worklet';
  if (color === 'mouse') return palette.mouse;
  if (color === 'bird') return palette.bird;
  return palette.toys[color % palette.toys.length];
}

/** 線の筆と塗りの筆を作る（獲物どうしで使い回す）。 */
export function makePaints(): { stroke: SkPaint; fill: SkPaint } {
  'worklet';
  const stroke = Skia.Paint();
  stroke.setAntiAlias(true);
  stroke.setStyle(PaintStyle.Stroke);
  const fill = Skia.Paint();
  fill.setAntiAlias(true);
  fill.setStyle(PaintStyle.Fill);
  return { stroke, fill };
}

/** 世界の広さの四角を地の色で塗り、その四角の外は描かないように切る（BR7.6）。 */
export function paintGroundAndClip(canvas: SkCanvas, field: Field, color: string, fill: SkPaint): void {
  'worklet';
  const rect = Skia.XYWHRect(0, 0, field.width, field.height);
  fill.setColor(Skia.Color(color));
  fill.setAlphaf(1);
  canvas.drawRect(rect, fill);
  canvas.clipRect(rect, ClipOp.Intersect, true);
}

/**
 * 世界を描く。background は背景の設定（'dark'・'light'。それ以外は暗い色の組）。field は遊びの世界の広さ
 * （見本の世界は、作るときに決めた広さを使い、渡された広さは使わない。BR6.4）。
 * world.boredMultiplier.size が 1 より大きいとき（FR6.1）は、画面の中心を基準に
 * 拡大して描く（「大きく動かす」を、見た目の動く幅が広がって見える形で表す）。
 */
function drawCore(world: World, background: unknown, now: number, field: Field): SkPicture {
  'worklet';
  const preview = world.previewMode === true;
  const size = (preview && world.field ? world.field : field) as Field | null | undefined;
  // 使えない広さ（0 × 0 の動かない見本の世界など）・使えない時刻は、何も描かない（SD2・SD5・SD7）
  if (!size || !isUsableSize(size.width, size.height)) {
    warnOnce(world, 'size', () => `[prey] 使えない広さのとき、描かない: 幅=${show(size?.width)} 高さ=${show(size?.height)}`);
    return createPicture(() => undefined);
  }
  if (typeof now !== 'number' || !Number.isFinite(now)) {
    warnOnce(world, 'input', () => `[prey] 使えない値のとき、描かない: now=${show(now)}`);
    return createPicture(() => undefined);
  }
  const palette = pickPalette(world, background);
  const renderers = world.motionVariant === 'base' ? PREY_BASE_RENDERERS : PREY_RENDERERS;
  const behaviors = world.motionVariant === 'base' ? PREY_BASE_BEHAVIORS : PREY_BEHAVIORS;
  return createPicture((canvas) => {
    const { stroke, fill } = makePaints();
    canvas.save();
    if (preview) {
      const k = world.previewScale ?? 1;
      canvas.scale(k, k); // 見本の四角に縮める（BR6.4）
    }
    paintGroundAndClip(canvas, size, palette.background, fill);

    const sizeMultiplier = world.boredMultiplier.size;
    const scaling = sizeMultiplier !== 1;
    if (scaling) {
      canvas.save();
      const cx = size.width / 2;
      const cy = size.height / 2;
      canvas.translate(cx, cy);
      canvas.scale(sizeMultiplier, sizeMultiplier);
      canvas.translate(-cx, -cy);
    }

    for (const a of world.agents) {
      if (a.phase === 'waiting') continue; // 待っている獲物は描かない（BR1.6）
      if (!behaviors[a.kind].isVisible(a.state)) continue;
      renderers[a.kind](canvas, a.state, {
        color: colorOf(PREY_COLORS[a.kind], palette),
        outline: palette.outline,
        contrast: palette.contrast,
        now,
        stroke,
        fill,
        touchedAt: a.lastTouchedAt,
        bodySize: a.baseSize * a.sizeScale,
      });
    }
    for (const r of world.ripples) drawRipple(canvas, r, colorOf(r.color, palette), now, stroke);

    if (scaling) canvas.restore();
    canvas.restore();
  });
}

export function drawWorld(world: World, background: unknown, now: number, field: Field): SkPicture {
  'worklet';
  enterOperation(world);
  const picture = drawCore(world, background, now, field);
  leaveOperation(world);
  return picture;
}
