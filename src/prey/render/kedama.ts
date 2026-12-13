/**
 * けだまを Skia で描く（FR2.1〜FR2.4。BR2.1・BR2.6〜BR2.8・WF7・U2-LD2）。
 * 描く順：尻尾（16 点を 1 本の線）→ 毛（触られてから 1 秒の間だけ。24 本を 1 本の線）→ 玉 → 白目 2 → 黒目 2。
 * 体の色は U1 が渡す色（色の組の 2 番）、白目は反対の色（contrast）、黒目は体の色。色の文字は書かない（NFR9.2）。
 * 毛の向きの表（cos・sin の 24 組）と長さの掛け率は、読み込んだとき 1 回だけ作る。毎コマの毛の計算は、表の値と r の掛け算だけ。
 */
import { Skia } from '@shopify/react-native-skia';

import type { KedamaState } from '../behaviors/kedama';
import { KEDAMA_NOTE_BASE, KEDAMA_RADIUS } from '../behaviors/kedama';
import { fixScale, isFiniteNumber, touchedAtOk } from '../behaviors/safe';
import type { Render } from '../types';
import { setFill, setStroke } from './strand';

/** 毛の本数（BR2.7）：24 本。向きは、全周を 24 に等しく分けた向きから 0.13 ラジアンずらす */
export const HAIR_COUNT = 24;
/** 毛の向きの表。読み込んだときに 1 回だけ作る（U2-LD2） */
export const HAIR_COS: number[] = [];
export const HAIR_SIN: number[] = [];
for (let i = 0; i < HAIR_COUNT; i += 1) {
  const a = (i * Math.PI * 2) / HAIR_COUNT + 0.13;
  HAIR_COS.push(Math.cos(a));
  HAIR_SIN.push(Math.sin(a));
}
/**
 * 毛の長さ ＝ HAIR_LEN[i & 3] × r。1 本おきに、短い組（0.30・0.42）と、その 1.5 倍の長い組（0.45・0.63）を混ぜる
 * （そろった放射の形にしない）
 */
export const HAIR_LEN: readonly number[] = [0.3, 0.45, 0.42, 0.63];
/** 毛は玉の縁（0.92 × r）から外へ出す。毛が出ている長さ（ミリ秒）。伸び縮み・揺れはさせない（BR2.7） */
const HAIR_ROOT = 0.92;
const HAIR_MS = 1000;

export const drawKedama: Render<KedamaState> = (canvas, state, ctx) => {
  'worklet';
  const notes = state.notes;
  const size = fixScale(notes, KEDAMA_NOTE_BASE, ctx.bodySize);
  const r = KEDAMA_RADIUS * size;
  const cx = state.center.x;
  const cy = state.center.y;

  // 1. 尻尾：16 点を順につないだ線（太さ 5 × 体の大きさ・体の色）
  const tail = Skia.PathBuilder.Make();
  for (let i = 0; i < state.tail.length; i += 1) {
    if (i === 0) tail.moveTo(state.tail[i].x, state.tail[i].y);
    else tail.lineTo(state.tail[i].x, state.tail[i].y);
  }
  setStroke(ctx.stroke, ctx.color, 5 * size);
  canvas.drawPath(tail.detach(), ctx.stroke);

  // 2. 毛：触られた時刻から 1 秒の中なら、24 本を 1 本の線で描く（BR2.6）。まだ触られていない（null）は、範囲の外ではない
  const touchedAt = ctx.touchedAt;
  if (touchedAt !== null && touchedAtOk(notes, KEDAMA_NOTE_BASE, touchedAt) && isFiniteNumber(ctx.now)) {
    const since = ctx.now - touchedAt;
    if (since >= 0 && since < HAIR_MS) {
      const hair = Skia.PathBuilder.Make();
      for (let i = 0; i < HAIR_COUNT; i += 1) {
        const c = HAIR_COS[i];
        const s = HAIR_SIN[i];
        hair.moveTo(cx + c * HAIR_ROOT * r, cy + s * HAIR_ROOT * r);
        hair.lineTo(cx + c * (HAIR_ROOT + HAIR_LEN[i & 3]) * r, cy + s * (HAIR_ROOT + HAIR_LEN[i & 3]) * r);
      }
      setStroke(ctx.stroke, ctx.color, 3 * size);
      canvas.drawPath(hair.detach(), ctx.stroke);
    }
  }

  // 3. 玉：半径 r の円を体の色で塗る
  setFill(ctx.fill, ctx.color);
  canvas.drawCircle(cx, cy, r, ctx.fill);

  // 4. 白目 2 つ（反対の色）・黒目 2 つ（体の色）。玉の上の半分に、見る向きの側へ寄せて並べる（BR2.1）
  const g = state.gaze;
  const gx = Math.cos(g);
  const gy = Math.sin(g);
  const pairX = cx + 0.38 * r * gx;
  const pairY = cy - 0.22 * r + 0.3 * r * gy;
  const white = 0.21 * r;
  const pupil = white / 2;
  setFill(ctx.fill, ctx.contrast);
  canvas.drawCircle(pairX - 0.25 * r, pairY, white, ctx.fill);
  canvas.drawCircle(pairX + 0.25 * r, pairY, white, ctx.fill);
  setFill(ctx.fill, ctx.color);
  canvas.drawCircle(pairX - 0.25 * r + gx * 0.4 * white, pairY + gy * 0.4 * white, pupil, ctx.fill);
  canvas.drawCircle(pairX + 0.25 * r + gx * 0.4 * white, pairY + gy * 0.4 * white, pupil, ctx.fill);
};
