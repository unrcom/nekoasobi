/**
 * 画面の広さ・向き・端末の種類を読む所（NFR7.2・NFR7.3）。1 か所。
 * `decideLayout` は純粋な関数（短い辺が 600 pt 以上をタブレットとし、横向きなら 2 列）。`useLayout` が、`useWindowDimensions` で読んで渡す。
 * U7 の画面は、`useWindowDimensions`・`Dimensions`・`Platform.isPad` を、ここ以外で読まない。
 */
import { useWindowDimensions } from 'react-native';

import { CONTENT_MAX_WIDTH, TABLET_MIN_SIDE, spacing } from './theme';

export type Layout = {
  tablet: boolean;
  landscape: boolean;
  /** 横向きのタブレットは 2 列。ほかは 1 列 */
  columns: 1 | 2;
  /** 中身の幅（pt）。タブレットは 560 pt まで。ほかは画面の幅いっぱい */
  contentWidth: number;
};

/** 入力が数でない・負のときは、いちばん狭い形（1 列・幅 0）に倒す。投げない */
export function decideLayout(width: unknown, height: unknown): Layout {
  const w = typeof width === 'number' && Number.isFinite(width) && width > 0 ? width : 0;
  const h = typeof height === 'number' && Number.isFinite(height) && height > 0 ? height : 0;
  const tablet = Math.min(w, h) >= TABLET_MIN_SIDE;
  const landscape = w > h;
  return {
    tablet,
    landscape,
    columns: tablet && landscape ? 2 : 1,
    contentWidth: tablet ? Math.min(w, CONTENT_MAX_WIDTH) : w,
  };
}

/**
 * ホームの「ネコを遊ばせる」の幅（pt）。同じ大きさのボタンを別の画面に置くときに使う。
 * ホームと同じ決まり：左右の余白は 16。タブレットの中身は 560 まで。タブレットの横向きは 2 列（列の間は 24）。
 */
export function homePlayButtonWidth(width: number, height: number): number {
  const { columns, contentWidth } = decideLayout(width, height);
  const inner = columns === 2 ? (width - spacing.md * 2 - spacing.lg) / 2 : contentWidth - spacing.md * 2;
  return Math.max(0, inner);
}

/**
 * 「遊ぶ前に」（S2a）の並べ方（B-13。FR3.3）。
 * `side`：絵を左・文とボタンを右に分けて並べる。縦の高さをつめる。タブレットでない端末の横向き（iPhone の横）だけ。
 * `stack`：上から順に積む（今までの並べ方）。縦向き・タブレットは、高さが足りるので、こちら。
 */
export type GuideArrangement = 'side' | 'stack';

export function guideArrangement(layout: Pick<Layout, 'tablet' | 'landscape'>): GuideArrangement {
  return layout.landscape && !layout.tablet ? 'side' : 'stack';
}

export function useLayout(): Layout {
  const { width, height } = useWindowDimensions();
  return decideLayout(width, height);
}
