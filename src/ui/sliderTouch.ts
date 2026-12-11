/**
 * ValueSlider の指の位置（トラックの左端から。pt）の出し方（0.4.0。REDMI の実機：「間」「大きさ」のつまみで、指が左端を通り過ぎると元の位置に戻った）。
 *
 * Android の `nativeEvent.locationX` は、**動くたびに、そのときの指の下にある部品を探し直して**、その部品の左端からの位置で返る
 * （`JSTouchDispatcher.handleTouchEvent` の ACTION_MOVE が、`TouchTargetHelper.findTargetTagAndCoordinatesForTouch` を毎回呼ぶ。イベントを受ける部品は、触れ始めのままで、
 * 位置の基準だけが、指の下の部品になる）。指がつまみの範囲（`hitSlop` の余白を含む）の外へ出ると、基準が別の部品に替わり、`locationX` が、つまみの左端からの位置ではなくなる。
 * 右へ出たときは、基準が左にある部品なので、値が大きくなるだけ（右端に丸められて、気づかない）。左へ出たときだけ、値が狂う。
 *
 * そこで Android は、触れ始め（または動かし始め）の `locationX` ＋ 指の動いた量（`pageX` の差。`pageX` は、画面全体の左端からの位置で、基準が替わらない）で出す。
 * iOS は、今のとおり `locationX`（動かさない。本人の指示）。`pageX` が数でないときは、`locationX`。
 */

export type TouchPoint = { locationX?: unknown; pageX?: unknown };

export type TouchX = {
  /** 新しく触れた（または動かし始めた）ときの位置を覚える。すでに覚えているときは、何もしない（`reset` まで） */
  start(point: TouchPoint | undefined): void;
  /** 今の指の位置（トラックの左端から）。数でなければ、そのまま返す（呼ぶ側の `indexFromX` が動かさない） */
  at(point: TouchPoint | undefined): unknown;
  /** 指を離した・取り消された（覚えを消す） */
  reset(): void;
};

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** `byMovement` が true（Android）のとき、触れ始めの位置 ＋ 動いた量で出す。false（iOS ほか）は、いつも `locationX` */
export function createTouchX(byMovement: boolean): TouchX {
  let base: { locationX: number; pageX: number } | null = null;
  return {
    start(point) {
      if (!byMovement || base !== null || !point) return;
      if (finite(point.locationX) && finite(point.pageX)) base = { locationX: point.locationX, pageX: point.pageX };
    },
    at(point) {
      if (!point) return undefined;
      if (byMovement && base !== null && finite(point.pageX)) return base.locationX + (point.pageX - base.pageX);
      return point.locationX;
    },
    reset() {
      base = null;
    },
  };
}
