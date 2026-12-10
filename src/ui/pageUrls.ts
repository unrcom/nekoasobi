/**
 * アプリの中のページの住所（W1。NFR3.5）。UiKit の 1 つのファイルに、ページの名前から `https://` の住所を引く表を置く。
 * 住所の中身は、公開中のページの住所（会社のサイトの `unremoted.com/nekoasobi/`。U8・`[NR-Q7]`）。
 * 2 ページが実機から開くことは、Build and Test で確かめる（ここでは、住所の形だけを試験で見る）。公開先が変わったら、ここだけ書き換える。
 * 引く関数は、表にある名前だけ受ける。入力・サーバーの返事・外から開いた住所・本人の値から住所を作らない。
 * `https://` で始まらない住所は、返さない（呼び手が開かず、M23 と警告 `page_open_failed` を出す）。住所に値（クエリ・個人の情報）を付けない。
 */

export type PageName = 'privacy' | 'support';

export const PAGE_URLS: Readonly<Record<PageName, string>> = {
  privacy: 'https://unremoted.com/nekoasobi/privacy-policy.html',
  support: 'https://unremoted.com/nekoasobi/support.html',
};

/** 表にある名前で、住所が `https://` で始まり、値（`?`・`#`）が付いていないときだけ、その住所を返す。ほかは undefined */
export function pageUrl(name: unknown, table: Readonly<Record<string, string>> = PAGE_URLS): string | undefined {
  if (typeof name !== 'string' || !Object.prototype.hasOwnProperty.call(table, name)) return undefined;
  const url = table[name];
  if (typeof url !== 'string' || !url.startsWith('https://')) return undefined;
  if (/[?#]/.test(url)) return undefined;
  return url;
}
