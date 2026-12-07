/**
 * S6 記録（RecordsScreen。WF5・Step 21）の文と、行の読み上げを作る関数。画面のないコード（投げない・保存や時計に触れない）。
 * 文は `mockups.md` の S6 と、今の `app/records.tsx` のもの（「今と同じ」）。新しい文は足していない。
 * M43（上限のお知らせ）は `src/ui/retentionNotice.ts` が 1 か所で持つ。ここには置かない（数を書かない・上限の数の定数を置かない。UT-13 の (g)）。
 */
import {
  displayDurationMs,
  formatDuration,
  formatDurationSpoken,
  formatPlayedAtSpoken,
  type PlayRecord,
} from '../domain/records';

export const RECORDS_TEXT = {
  heading: '記録',
  /** 戻る先の名前（「< ホーム」） */
  back: 'ホーム',
  loading: '読み込み中',
  loadError: '記録を読み込めませんでした',
  retry: '再試行',
  empty: 'まだ記録がありません',
  play: 'ネコを遊ばせる',
  /** M13：空のときの最後の 1 行（0.3.1：S9 にない名前を案内しない。S9 の見出し「アカウント」だけを指す。OQ6） */
  M13: 'アプリを入れ直した方は、設定の「アカウント」で、前に使っていた Apple・Google のアカウントでサインインできます。',
  // 0.3.1：M14「まだ送っていません」と、直近 3 回の平均の文（「3回遊ぶと平均が表示されます」「直近3回の平均」）は、なくした（B-05・B-08）
  legacy: '前の版（触った時間）',
  noSplit: 'カメラを使わなかったので、ネコと人間は分けていません',
  memoAdd: 'メモを追加',
  edit: '編集',
  editHint: 'メモを編集します',
  memoTitle: 'メモ',
  memoExample: '例：どのネコが遊んだか',
  cancel: 'やめる',
  save: '保存',
  memoSaveFailed: '保存できませんでした。もう一度お試しください',
} as const;

/** 行の中身の見出しに当たる文（内わけ）。前の版・カメラあり・カメラなしの 3 つのどれか（端末に置いている記録には出さない） */
export function splitText(record: PlayRecord): string {
  if (record.isLegacyRecord) return RECORDS_TEXT.legacy;
  if (record.cameraUsed === true) {
    return `ネコ ${formatDuration(record.catDurationMs)}・人間 ${formatDuration(record.humanDurationMs)}`;
  }
  return RECORDS_TEXT.noSplit;
}

/** 上限（FR2.3）に達して終わった記録だけ。ほかは `null` */
export function cappedText(record: PlayRecord): string | null {
  return record.cappedAtMinutes !== null ? `上限（${record.cappedAtMinutes}分）まで遊んだ` : null;
}

/**
 * 行の読み上げ：日時・遊んだ時間・内わけ・（上限の行・メモ）。端末に置いている記録は、内わけを読まない
 * （0.3.1 から、「まだ送っていません」も読まない。B-05。送れていない記録の扱いは、画面の外の仕組みが受け持つ）。
 */
export function recordRowLabel(record: PlayRecord, pendingOnDevice: boolean): string {
  const big = displayDurationMs(record);
  const sub = pendingOnDevice ? '' : `、${splitText(record)}`;
  const capped = cappedText(record);
  return `${formatPlayedAtSpoken(record.playedAt)}、${formatDurationSpoken(big)}${sub}${capped ? `、${capped}` : ''}${record.memo ? `、メモ ${record.memo}` : ''}`;
}
