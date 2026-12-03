/**
 * 行が画面に見えているか（PD4。純粋）。重なりが 1 pt 以上で真。接するだけは偽。位置がまだ分からない（数でない）ときは偽（動かさない側に倒す）。
 */
export type RowGeometry = {
  /** 行の上端（スクロールの中身の上から。pt）。まだ測っていないとき undefined */
  top: number | undefined;
  height: number | undefined;
  /** スクロールの位置 */
  scrollY: number | undefined;
  /** スクロールの見える高さ */
  viewHeight: number | undefined;
};

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export function isRowInView({ top, height, scrollY, viewHeight }: RowGeometry): boolean {
  if (!isNum(top) || !isNum(height) || !isNum(scrollY) || !isNum(viewHeight)) return false;
  if (height <= 0 || viewHeight <= 0) return false;
  const overlap = Math.min(top + height, scrollY + viewHeight) - Math.max(top, scrollY);
  return overlap >= 1;
}
