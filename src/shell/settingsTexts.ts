/**
 * S9 その他設定・S9a 記録とアカウントを消す（SettingsScreen。WF6・WF7・Step 22）の文と、S9a の文を作る関数。画面のないコード（投げない・保存や時計に触れない）。
 * 文は `mockups.md` の S9・S9a と、今の `PlaySettings.tsx`（「今と同じ」）、`functional-spec.md` の 5.1（M37〜M41）のとおり。v1.0.0 で、消す確認（`DELETE_DIALOG_TEXT`）に 1 行（サーバーとこの端末の記録が消えること）を足した（`aidlc/spaces/default/intents/261212-nekoasobi-v100/construction/u1-app-screens/functional-design/functional-spec.md` の 5.2）。ほかの文は、足していない。
 * M22・M32・M56 は `screenTexts.ts`、M2x・M3x の操作の結果は `operationMessages.ts`、アカウントのまとまりの文は `AccountSection.tsx` にある（1 か所ずつ。SD10）。
 */
import type { AccountPhase } from '../account/types';
import type { MessageId } from './operationMessages';

export const SETTINGS_TEXT = {
  heading: '設定',
  /** 戻る先の名前（「< ホーム」） */
  back: 'ホーム',
  playHeading: '遊び',
  soundHeading: '音と背景',
  aboutHeading: 'このアプリについて',
  playCap: '遊びの長さの上限',
  /** U4：カメラを使うかの切り替えの行の名前と、その下の説明（案。映像は外に出さず保存しない） */
  camera: 'カメラ',
  cameraNote: 'カメラで、ネコや人を見分けます。映像は、端末の外に出さず、保存しません。',
  unlimited: '上限なし',
  /** M40：上限が 1 分のときに「−」を押した（読み上げ） */
  M40: '1 分より短くできません',
  /** M41：上限なしのときに「＋」を押した（読み上げ） */
  M41: '上限なしになっています',
  /** M20：カメラを使うときの設定の下の説明 */
  M20: 'カメラを使うときに使います。',
  /** M21：上限なしのときの説明 */
  M21: 'カメラを使わない遊びは、120 分で終わります。',
  /** B-38（0.3.1）：「ネコがいなくなってから…」から、人もいなくなったときを含む言い方に。画面の名前も読み上げの名前も、この 1 つ */
  absentEnd: 'ネコも人もいなくなってから終わるまで',
  bored: 'ネコが飽きてきたと決めるまでの長さ',
  sound: '音',
  background: '背景',
  privacy: 'プライバシーポリシー',
  support: 'サポート（問い合わせ）',
  /** 1.0.0（U1。FR3.1）：「このアプリについて」の「プライバシー」の次の行。アプリの中のライセンスの画面（`/license`）を開く */
  license: 'ライセンス',
  /** 同上の読み上げの補足。押せるときも、いつも出す（`InAppPageLink` は、押せない間だけ出す） */
  licenseHint: '使っているライブラリの一覧を開きます',
} as const;

/** 遊びの長さの上限の値の文：「5 分」「上限なし」 */
export function playCapText(value: number | 'unlimited'): string {
  return value === 'unlimited' ? SETTINGS_TEXT.unlimited : `${value} 分`;
}

/**
 * 選べる秒数の文（今の `PlaySettings.tsx` と同じ：「30秒」「1分」「2分」「5分」）。60 秒より短いときは秒、それ以上は分。
 * 選べる値の一覧は U3 の定数（`ABSENT_END_OPTIONS`・`BORED_OPTIONS`）が持つので、ここには数を並べない。
 */
export function secondsLabel(seconds: number): string {
  return seconds < 60 ? `${seconds}秒` : `${Math.round(seconds / 60)}分`;
}
export const BACKGROUND_LABELS: Readonly<Record<string, string>> = { dark: '暗い', light: '明るい' };

/** 版の 1 行（「版 v0.3.0 (13)」。WF10） */
export const versionText = (label: string): string => `版 ${label}`;

/** S9a の文（WF7 の 1・2）。ボタンの組は `ConfirmDialog.tsx` の `CONFIRM_BUTTONS` */
export const DELETE_DIALOG_TEXT = {
  title: '記録とアカウントを消しますか？',
  base: 'このアカウントの遊びの記録と、アカウントが消えます。',
  /** M61：アプリを端末から消すだけでは、サーバーの記録もアカウントも消えない。思いこみを防ぐ 1 文（本人の頼み：メッセージ 7e7e18dd） */
  M61: 'アプリを消すだけでは、サーバーの記録とアカウントは消えません。',
  /** 1.0.0（U1。FR5.1。本人の決めた文）：M61 の次の 1 行。サーバーにアカウントがある状態（匿名・つないでいる）：サーバーからも、この端末からも消える */
  onServerAndDevice: 'このアカウントの記録は、サーバーからも、この端末からも消えます。',
  /** 同上：サーバーにアカウントがない状態（`pending`・`not_started`・`gone`）：この端末から消える */
  onDeviceOnly: 'このアカウントの記録は、この端末から消えます。',
  linked: '同じアカウントにつないだほかの端末からも、記録が消えます。',
  reset: '獲物の選び方と遊びの設定も、初めの値に戻ります。',
  irreversible: '元に戻せません。',
  /** M24：消している間の「消す」の文 */
  M24: '消しています…',
} as const;

/**
 * S9a の文の並び：基本の文 → M61（いつも）→ 消える場所の 1 行（匿名・つないでいる：サーバーからもこの端末からも／それ以外の状態：この端末から）→
 * まだ送っていない記録の件数（1 件以上のときだけ）→ 「ほかの端末からも」（つないでいるときだけ）→ 初めの値に戻る → 元に戻せない（FR5.1。1.0.0 の U1）。
 * M61 は、基本の文のすぐあとに置く（「この操作で消えるもの」と「アプリを消すだけでは消えないもの」を並べて読めるように）。
 * 「消える場所の 1 行」は、M61 のすぐ次（本人の決めた形）。未送信の文と、ほかの端末の文の言い回しと並びは、変えない。
 * ログアウトで端末に残る、別のアカウントの記録の話は、文に足さない（本人の決め）。
 * 状態が `unknown`（読めない起動。`boundary` が知らない値をそろえた形）のときは、サーバーにアカウントがあるとは言えないので、「この端末から」の側（今までは、つないでいない扱いだった）。
 */
export function deleteDialogParagraphs(pendingCount: number, phase: AccountPhase | 'unknown'): string[] {
  const t = DELETE_DIALOG_TEXT;
  const where = phase === 'anonymous' || phase === 'linked' ? t.onServerAndDevice : t.onDeviceOnly;
  const count = Number.isInteger(pendingCount) && pendingCount >= 1 ? [`まだ送っていない記録 ${pendingCount} 件も消えます。`] : [];
  return [t.base, t.M61, where, ...count, ...(phase === 'linked' ? [t.linked] : []), t.reset, t.irreversible];
}

/**
 * S9b ログアウトの確認の画面の文（U5。BR4.2・BR4.5）と、S9 のログアウトのボタンの文。文は案（本人は、承認の場で、できた画面で確かめる）。
 * 結果の文（M69）は `operationMessages.ts`、S0 の 1 行（M64）は `screenTexts.ts`。待つ間の文（M70）は、ここ
 */
export const LOGOUT_TEXT = {
  title: 'ログアウトしますか？',
  body: 'この端末の記録は、残ります。記録は、このアカウントのものとして残り、次に入ったアカウントには渡りません。もう一度、このアカウントで入ると、記録が見えます。',
  confirm: 'ログアウト',
  cancel: 'やめる',
  /** M70：ログアウトしている間 */
  M70: 'ログアウトしています',
  /** S9 の「アカウント」のボタン（linked のときだけ） */
  logoutButton: 'ログアウト',
} as const;

/** S9a の下の文のあとのボタンの組：delete＝「消す」／retry＝「もう一度」／reauth＝「Apple でサインイン」。理由（M37〜M39・M8・M25）で決める */
export type DeleteButtons = 'delete' | 'retry' | 'reauth';

export function deleteButtonsFor(reason: MessageId | undefined): DeleteButtons {
  if (reason === 'M37' || reason === 'M39') return 'reauth';
  if (reason === 'M38' || reason === 'M8' || reason === 'M25') return 'retry';
  return 'delete';
}
