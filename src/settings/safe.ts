/**
 * 端末の保存の呼び出しを、投げない形にする（SD12）。約束の失敗も、すぐ投げる失敗も、{ ok: false, error } にする。
 * error は、まちがいの名前だけ（保存の文字・メッセージは持たない）。
 */
export type SafeResult<T> = { ok: true; value: T } | { ok: false; error: string };

export async function safe<T>(fn: () => Promise<T>): Promise<SafeResult<T>> {
  try {
    return { ok: true, value: await fn() };
  } catch (e) {
    return { ok: false, error: errorName(e) };
  }
}

export function errorName(e: unknown): string {
  if (e instanceof Error) return e.name;
  return typeof e;
}
