/**
 * 警告の文の元になる表（N5・D5）。値の名前の番号 code（0〜63）→ 名前の文字。
 * U1 の 5 種類は警告の受け渡しを使わないので空。U2 が足す（長さは 64 以下）。表にない code は、`note#<code>` として出す。
 */
export const NOTE_LABELS: readonly string[] = [];
