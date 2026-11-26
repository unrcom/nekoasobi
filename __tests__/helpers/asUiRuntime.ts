/**
 * UI スレッドと同じ形で worklet を動かす道具（テストだけで使う。BR7.3 の見張りの道具）。
 *
 * Jest では、worklet は「ふつうの関数」として動き、閉じ込みの変数は、ファイルの字句の範囲でそのまま読める。
 * 本物の UI スレッドでは、worklets の変換が作った文字（`__initData.code`）を取り出して評価し、
 * 使う変数は、関数の本体の先頭で `const [a, b] = this.__closure;` として取り出す。
 * そのため、「引数の初めの値」などが閉じ込みの変数を読むと、UI スレッドでだけ ReferenceError になる（ビルド 13 の落ち）。
 *
 * asUiRuntime(値)：worklet を、文字から作り直す。閉じ込み（`__closure`）の中の worklet・オブジェクト・配列も、同じに作り直す
 * （同じ物は同じ物のまま。循環があっても動く）。worklet でない関数・数・文字などは、そのまま通す。
 * 作り直した関数を呼ぶと、本物の UI スレッドと同じ形で動く（`this.__closure` を渡して、文字から作った関数を呼ぶ）。
 */

type AnyFn = (...args: unknown[]) => unknown;
type WorkletFn = AnyFn & { __initData?: { code?: string }; __closure?: unknown; __workletHash?: unknown };

/** 変換のあとの worklet か（文字と閉じ込みを持つ） */
export function isRebuildable(value: unknown): value is WorkletFn {
  return (
    typeof value === 'function' &&
    typeof (value as WorkletFn).__workletHash === 'number' &&
    typeof (value as WorkletFn).__initData?.code === 'string' &&
    Array.isArray((value as WorkletFn).__closure)
  );
}

/** 作り直す道具。同じ物を、同じ作り直した物にする（記憶を持つ）。 */
export function createUiRuntime(): { toUi: <T>(value: T) => T } {
  const memo = new Map<unknown, unknown>();

  function toUi(value: unknown): unknown {
    if (value === null || (typeof value !== 'object' && typeof value !== 'function')) return value;
    if (memo.has(value)) return memo.get(value);

    if (typeof value === 'function') {
      if (!isRebuildable(value)) return value; // worklet でない関数（テスト用の置き換えなど）は、そのまま
      let impl: AnyFn | null = null;
      // 呼ばれるときに作る（循環があっても、先に自分の入れ物を決められる）
      const wrapper = function (...args: unknown[]): unknown {
        if (impl === null) impl = (0, eval)(value.__initData!.code!) as AnyFn; // eslint-disable-line no-eval
        const closure = (value.__closure as unknown[]).map((item) => toUi(item));
        return impl.apply({ __closure: closure }, args);
      };
      memo.set(value, wrapper);
      return wrapper;
    }

    if (Array.isArray(value)) {
      const copy: unknown[] = [];
      memo.set(value, copy);
      for (let i = 0; i < value.length; i += 1) copy[i] = toUi(value[i]);
      return copy;
    }

    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) return value; // 作り方のある物（Map など）は、そのまま
    const copy: Record<string, unknown> = {};
    memo.set(value, copy);
    for (const key of Object.keys(value)) copy[key] = toUi((value as Record<string, unknown>)[key]);
    return copy;
  }

  return { toUi: toUi as <T>(value: T) => T };
}

/** 1 つの worklet（や、worklet の入った物）を、UI スレッドと同じ形に作り直す。 */
export function asUiRuntime<T>(value: T): T {
  return createUiRuntime().toUi(value);
}
