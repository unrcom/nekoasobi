/**
 * 偽の写し（テストの道具）。世界を JS のスレッドから UI スレッドへ渡したときの形を、Jest の中で作る。
 * オブジェクトと配列を、出てくる所ごとに新しい物に作り直す（同じ物が 2 か所にあっても、2 つの別の物にする）。関数は同じ物を使う。
 * `structuredClone` や、同じ物を 1 つにまとめる写しは使わない：本物の渡しは、出てくる所ごとに新しい物を作るので、
 * 世界の warned.notes と、獲物の状態の notes が、別々の物になる（N2・前提 P1）。
 */
export function copyWorldLikeUi<T>(value: T): T {
  if (typeof value !== 'object' || value === null) return value;
  if (Array.isArray(value)) return value.map((item) => copyWorldLikeUi(item)) as unknown as T;
  const copy: Record<string, unknown> = {};
  for (const key of Object.keys(value)) copy[key] = copyWorldLikeUi((value as Record<string, unknown>)[key]);
  return copy as T;
}
