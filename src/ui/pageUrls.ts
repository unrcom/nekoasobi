/**
 * アプリの中のページの住所（W1。NFR3.5）。UiKit の 1 つのファイルに、ページの名前から `https://` の住所を引く表を置く。
 * 住所の中身は、U10（公開の用意）が決める。**下の住所は、U10 が公開先を決めるまでの仮の書き方で、未確認**
 * （`docs/release/privacy-policy.html`・`support.html` の公開先。公開先が決まったら、ここだけ書き換える）。
 * 引く関数は、表にある名前だけ受ける。入力・サーバーの返事・外から開いた住所・本人の値から住所を作らない。
 * `https://` で始まらない住所は、返さない（呼び手が開かず、M23 と警告 `page_open_failed` を出す）。住所に値（クエリ・個人の情報）を付けない。
 */

export type PageName = 'privacy' | 'support';

export const PAGE_URLS: Readonly<Record<PageName, string>> = {
  privacy: 'https://unrcom.github.io/catcha/privacy-policy.html',
  support: 'https://unrcom.github.io/catcha/support.html',
};

/** 表にある名前で、住所が `https://` で始まり、値（`?`・`#`）が付いていないときだけ、その住所を返す。ほかは undefined */
export function pageUrl(name: unknown, table: Readonly<Record<string, string>> = PAGE_URLS): string | undefined {
  if (typeof name !== 'string' || !Object.prototype.hasOwnProperty.call(table, name)) return undefined;
  const url = table[name];
  if (typeof url !== 'string' || !url.startsWith('https://')) return undefined;
  if (/[?#]/.test(url)) return undefined;
  return url;
}
