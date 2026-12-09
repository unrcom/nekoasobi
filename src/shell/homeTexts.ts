/**
 * S2 ホーム（HomeScreen。WF4・Step 20）の文と、獲物の要約を作る関数。画面のないコード（投げない・保存や時計に触れない）。
 * 文は `mockups.md` の S2 のとおり（新しい文は足していない）。M55（記録を端末に保存できません）は `PendingBanner.tsx` の定数、
 * M32 の S2 の 1 行「設定を読めませんでした」は、ここの `HOME_TEXT.settingsUnreadable`。
 */
import type { LoginRestore } from '../account/types';
import type { DeviceSettings } from '../settings';

export const HOME_TEXT = {
  heading: 'ホーム',
  play: 'ネコを遊ばせる',
  prey: '獲物',
  records: '記録',
  settings: '設定',
  cameraProbe: 'カメラ部品の確かめ（開発用）',
  /** M32 の S2 の側：S7・S8・S9 のどれかに M32 の印が残っている間、要約の下に出す */
  settingsUnreadable: '設定を読めませんでした',
  /** 獲物の順番が空のとき、押せない「ネコを遊ばせる」の下に出す理由の 1 行（U3。BR3.1。案：文） */
  playBlocked: '獲物の順番が空です。『獲物』で、段を足してください。',
} as const;

/** 順番の要約の頭（U3。BR3.2） */
const ORDER_SUMMARY_LEAD = '獲物の順番：';
const ORDER_SUMMARY_JOIN = ' → ';
/** 要約に名前を出す段の数。これより段が多いと、残りは「ほか ○ 段」にまとめる */
const ORDER_NAMES_SHOWN = 3;

/**
 * 獲物の順番の要約の文（U3。BR3.2。古い「✓」の要約の置きかえ。古い要約は U4 が消した）。`names` は、順番の段ごとの種類の名前（段の順）。
 * 3 段まで：全部を「 → 」でつなぐ。4 段から：最初の 3 段を「 → 」でつなぎ、「 ほか ○ 段」（○ ＝ 段の数 − 3）を付ける。
 * 同じ種類が続いても、段ごとに名前を出す。0 段は出さない（`undefined`。ホームは理由の行を出す）。
 * 文は最初の 3 段の名前だけから作る（段が 14 でも、全部を文にしない。NFR1.6）。
 */
export function orderSummaryLine(names: readonly string[]): string | undefined {
  const count = names.length;
  if (count === 0) return undefined;
  const head = names.slice(0, ORDER_NAMES_SHOWN).join(ORDER_SUMMARY_JOIN);
  const rest = count > ORDER_NAMES_SHOWN ? ` ほか ${count - ORDER_NAMES_SHOWN} 段` : '';
  return `${ORDER_SUMMARY_LEAD}${head}${rest}`;
}

/**
 * 順番の段ごとの種類の名前を、段の順に取り出す（種類の一覧 `kinds` から引く）。一覧にない種類の段は、名前を持たないので、飛ばす
 * （U1 が読み込みで知らない種類の段を落とすので、ふだんは起きない）。
 */
export function orderStepNames(settings: Pick<DeviceSettings, 'preyOrder'>, kinds: readonly { id: string; name: string }[]): string[] {
  const names: string[] = [];
  for (const step of settings.preyOrder) {
    const kind = kinds.find((k) => k.id === step.kindId);
    if (kind) names.push(kind.name);
  }
  return names;
}

/** 確かめ用の表示の 1 行（C-A7）。値は列挙の 3 つだけを、そのまま出す。ほかの値は出さない（`undefined`） */
export function loginRestoreLine(value: LoginRestore | unknown): string | undefined {
  return value === 'none' || value === 'decrypted' || value === 'discarded' ? `ログインの復元：${value}` : undefined;
}
