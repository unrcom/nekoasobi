/**
 * 記録の上限のお知らせ（M43）を出してよいか（NFR4.4・SD7。R-09 の直し）。
 * 上限の働き（`private.enforce_record_cap`）が、サーバーの移行（`supabase/migrations/*.sql`）に入っているときだけ、真にする。
 * 真にするのは、移行の「コメントでない行」に `create … function … enforce_record_cap` があり、`drop … enforce_record_cap` がないときだけ。
 * この値と移行の関係は、`UT-14`（`__tests__/ui/retentionNotice.test.ts`）が、移行のファイルを読んで確かめる（食い違うと落ちる）。
 * M43 の文には数を書かない。ここにも上限の数の定数を置かない（UT-13 の (g)）。
 */
export const RETENTION_NOTICE_ON = true;

/** M43：数を書かない（上限の数は U5 の RET-300 が持つ） */
export const RETENTION_NOTICE_TEXT = '記録には上限があり、超えると古い記録から消えます。この一覧は、残っている記録だけです';
