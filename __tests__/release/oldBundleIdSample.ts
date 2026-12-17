/**
 * 「古い bundle id に戻ったら止まる」ことを試す試験のための、古い値の見本（U5。NFR1.3）。
 *
 * 古い bundle id は、製品のコード・設定のどこにも残さない（`oldNames.test.ts` と、手で打つ 1 回の検索が見張る）。
 * その見張りに、この見本の文字が引っかからないよう、古い値を書くのは、この 1 つのファイルだけにする。
 * 使う試験（`configCheck`・`checkAppNames`・`checkIosConfig`）は、ここから受け取る。
 * 本物の `app.json`・`ios/`・サーバーの設定には、使わない。
 */
export const OLD_BUNDLE_ID_SAMPLE = 'dev.nekoui.app';
