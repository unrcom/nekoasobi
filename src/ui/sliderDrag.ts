/**
 * ValueSlider の 1 回の動かし方（drag）の流れ（PD3。Q2 の A）。React に依存しない。PanResponder の受け口は ValueSlider が付ける。
 *
 *   grant   : active = true; startIndex = lastIndex = 今の index; AppState の聞き耳を始める
 *   move    : index を出す; index != lastIndex なら lastIndex = index; 表示を変える; onSliding(値)
 *   release / terminate / AppState が active でなくなった / disabled になった / unmount
 *           : すべて finish(理由) を呼ぶ。どれが先でも、あとのものは何もしない
 *   finish  : if (!active) return; active = false（コールバックより先）; 聞き耳をやめる;
 *             final = lastIndex; final != startIndex のときだけ onChange(値) を 1 回
 *
 * onChange は、動かした中身が変わったドラッグで、ちょうど 1 回。変わらなかったドラッグ（元に戻した・触っただけ）では呼ばない。
 * コールバックが投げても、動きは止めない（別々の try。onSliding が投げても onChange は呼ぶ）。
 */
import { fitSlider, indexFromX, stepCount, valueAt, type SliderSpec } from './sliderMath';

/**
 * 指の動きの向きの決め（B-33・FR4.4。0.3.1）。触れてから、最初に決められるだけ動いた区間で、縦か横かを 1 回だけ決める。
 *   - 決める前：どちらの向きにも、`slop`（pt）に届くまで動いていない → 'undecided'（つまみは受け取らない）
 *   - 最初の区間：縦の動き（|dy|）が横の動き（|dx|）より大きい → 'vertical'（縦のスクロール。つまみは動かさない）。
 *     横の動きが縦の動き以上 → 'horizontal'（つまみの動き）
 *   - いちど決めたら、次に `reset`（新しく触れたとき）するまで変えない（横に動かし始めたあとの縦ぶれ・縦に払い始めたあとの横ぶれで、向きは変わらない）
 * 数（`slop`）は、触れた指のぶれ（1〜3 pt ほど）より大きく、ふつうの払いの最初の 1〜2 コマ（8〜16 pt）より小さい 6 pt。
 */
export const DIRECTION_SLOP_PT = 6;

export type Direction = 'undecided' | 'horizontal' | 'vertical';

export type DirectionGate = {
  /** 新しく触れた（決めを消す） */
  reset(): void;
  /** 触れてからの動き（dx・dy は、触れた所からの合計。pt）を渡して、今の決めを返す。数でないときは決めない */
  update(dx: number, dy: number): Direction;
  current(): Direction;
};

export function createDirectionGate(slop: number = DIRECTION_SLOP_PT): DirectionGate {
  let decided: Direction = 'undecided';
  return {
    reset() {
      decided = 'undecided';
    },
    update(dx, dy) {
      if (decided !== 'undecided') return decided;
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) return decided;
      const across = Math.abs(dx);
      const along = Math.abs(dy);
      if (Math.max(across, along) < slop) return decided;
      decided = along > across ? 'vertical' : 'horizontal';
      return decided;
    },
    current: () => decided,
  };
}

export type FinishReason = 'release' | 'terminate' | 'app_inactive' | 'disabled' | 'unmount';

export type SliderDragDeps = {
  spec: SliderSpec;
  /** 今の値（動かし始めの index を出すために読む） */
  getValue(): number;
  getWidth(): number;
  onSliding?(value: number): void;
  onChange(value: number): void;
  /** 動かしている間の表示（index）。index が変わったときだけ呼ぶ。動かし終えたら undefined（props の値に戻す） */
  show(index: number | undefined): void;
  /** コールバックが投げたとき（SD8 の `slider_callback_threw`） */
  onThrow?(kind: 'onSliding' | 'onChange'): void;
  /** AppState の聞き耳（動かしている間だけ持つ）。返す関数で外す */
  subscribeAppState(listener: (state: string) => void): () => void;
};

export type SliderDrag = {
  grant(x: unknown): void;
  move(x: unknown): void;
  finish(reason: FinishReason): void;
  /** 読み上げの 1 段（increment・decrement・矢印キー）：onChange だけを 1 回。onSliding は呼ばない。動かしている途中は何もしない */
  stepBy(delta: number): void;
  setDisabled(disabled: boolean): void;
  isActive(): boolean;
  /** 今、AppState の聞き耳を持っているか（動かしていないとき 0 個） */
  listening(): boolean;
};

export function createSliderDrag(getDeps: () => SliderDragDeps): SliderDrag {
  let active = false;
  let disabled = false;
  let startIndex = 0;
  let lastIndex = 0;
  let unsubscribe: (() => void) | undefined;

  const call = (kind: 'onSliding' | 'onChange', deps: SliderDragDeps, value: number) => {
    try {
      if (kind === 'onSliding') deps.onSliding?.(value);
      else deps.onChange(value);
    } catch {
      try {
        deps.onThrow?.(kind);
      } catch {
        // ログの出し口が投げても、結果は変えない
      }
    }
  };

  const drag: SliderDrag = {
    grant(x) {
      const deps = getDeps();
      if (disabled || active) return;
      active = true;
      startIndex = lastIndex = fitSlider(deps.getValue(), deps.spec).index;
      unsubscribe = deps.subscribeAppState((state) => {
        if (state !== 'active') drag.finish('app_inactive');
      });
      // 触ったところへ動かすことはしない（触っただけでは変わらない）。動かして初めて値が変わる
      void x;
    },
    move(x) {
      if (!active) return; // finish のあとに来た move は捨てる（次の grant までの動き。PT-13j・PT-13k）
      const deps = getDeps();
      const index = indexFromX(x, deps.getWidth(), deps.spec);
      if (index === null || index === lastIndex) return;
      lastIndex = index;
      deps.show(index);
      call('onSliding', deps, valueAt(index, deps.spec));
    },
    finish(reason) {
      void reason;
      if (!active) return;
      active = false; // コールバックより先に false にする（onChange の中から再び来ても 2 回目は何もしない）
      unsubscribe?.();
      unsubscribe = undefined;
      const deps = getDeps();
      const final = lastIndex;
      deps.show(undefined);
      if (final !== startIndex) call('onChange', deps, valueAt(final, deps.spec));
    },
    stepBy(delta) {
      const deps = getDeps();
      if (disabled || active) return;
      const count = stepCount(deps.spec);
      const current = fitSlider(deps.getValue(), deps.spec).index;
      const next = Math.min(Math.max(current + delta, 0), count);
      if (next === current) return;
      call('onChange', deps, valueAt(next, deps.spec));
    },
    setDisabled(next) {
      disabled = next;
      if (next) drag.finish('disabled');
    },
    isActive: () => active,
    listening: () => unsubscribe !== undefined,
  };
  return drag;
}
