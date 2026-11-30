/**
 * 顔を出す部品（peek）と、元の動きの「顔を出す形に置く」働きが共有する、端の計算（BR4.1・BR4.4・BR4.9）。
 * 端は、見えている広さ（VisibleRect。拡大していなければ世界の広さと同じ）の四角の 4 辺。端の上の位置 along は、端の長さに対する割合（0〜1）。
 * 深さ depth は、体の先が端から内側に出ている長さ（負は外）。毎コマの計算なので、新しい物を作らない（数だけを返す）。
 */
import type { VisibleRect } from '../types';

export type Edge = 'top' | 'right' | 'bottom' | 'left';

/** 端から内側へ向かう向きの x 成分。 */
export function inwardX(edge: Edge): number {
  'worklet';
  return edge === 'left' ? 1 : edge === 'right' ? -1 : 0;
}

/** 端から内側へ向かう向きの y 成分。 */
export function inwardY(edge: Edge): number {
  'worklet';
  return edge === 'top' ? 1 : edge === 'bottom' ? -1 : 0;
}

/** 端の上の位置 along（割合）の、端の上の点の x。 */
export function edgePointX(edge: Edge, along: number, vis: VisibleRect): number {
  'worklet';
  if (edge === 'left') return vis.left;
  if (edge === 'right') return vis.left + vis.width;
  return vis.left + along * vis.width;
}

/** 端の上の位置 along（割合）の、端の上の点の y。 */
export function edgePointY(edge: Edge, along: number, vis: VisibleRect): number {
  'worklet';
  if (edge === 'top') return vis.top;
  if (edge === 'bottom') return vis.top + vis.height;
  return vis.top + along * vis.height;
}

/** 体の先の位置（x, y）から、いちばん外に出ている端を選ぶ。lrOnly なら、左右の端だけ（ネズミ。BR4.2）。 */
export function outermostEdge(x: number, y: number, vis: VisibleRect, lrOnly: boolean): Edge {
  'worklet';
  const left = vis.left - x;
  const right = x - (vis.left + vis.width);
  let best: Edge = left >= right ? 'left' : 'right';
  let bestOut = left >= right ? left : right;
  if (!lrOnly) {
    const top = vis.top - y;
    const bottom = y - (vis.top + vis.height);
    if (top > bestOut) {
      best = 'top';
      bestOut = top;
    }
    if (bottom > bestOut) {
      best = 'bottom';
      bestOut = bottom;
    }
  }
  return best;
}

/** 端の上の位置 along（割合）を、端の長さの 0.1〜0.9 に収める（BR4.2・BR4.4）。 */
export function alongOf(edge: Edge, x: number, y: number, vis: VisibleRect): number {
  'worklet';
  const raw = edge === 'top' || edge === 'bottom' ? (x - vis.left) / vis.width : (y - vis.top) / vis.height;
  return Math.min(0.9, Math.max(0.1, raw));
}
