/**
 * アプリの中のページの住所（U8。NFR6.1・`[NR-Q7]`）：公開中の住所（`unremoted.com/nekoasobi/`）になっていること。
 * 住所の形（`https://`・値なし・表の名前だけ）の一般の試験は、`inAppPageLink.test.tsx`（UT-19）にある。ここは、U8 で直した住所の中身を見る。
 */
import { PAGE_URLS, pageUrl } from '../../src/ui/pageUrls';

describe('pageUrls（U8：公開中の住所）', () => {
  test('プライバシーとサポートが、公開中の住所で、表の 2 つの名前から引ける（https で始まり、値がない）', () => {
    expect(PAGE_URLS).toEqual({
      privacy: 'https://unremoted.com/nekoasobi/privacy-policy.html',
      support: 'https://unremoted.com/nekoasobi/support.html',
    });
    for (const name of ['privacy', 'support'] as const) {
      const url = pageUrl(name);
      expect(url).toBe(PAGE_URLS[name]);
      expect(url?.startsWith('https://')).toBe(true);
      expect(url).not.toMatch(/[?#]/);
    }
  });

  test('古い仮の住所（unrcom.github.io/catcha）は、表に残っていない。表にない名前・古い住所を足した表では、住所を返さない', () => {
    const all = Object.values(PAGE_URLS).join('\n');
    expect(all).not.toMatch(/github\.io|catcha|nekoui/i);
    expect(pageUrl('terms')).toBeUndefined();
    expect(pageUrl('privacy', { privacy: 'http://unremoted.com/nekoasobi/privacy-policy.html' })).toBeUndefined();
    expect(pageUrl('privacy', { privacy: 'https://unremoted.com/nekoasobi/privacy-policy.html?from=app' })).toBeUndefined();
  });
});
