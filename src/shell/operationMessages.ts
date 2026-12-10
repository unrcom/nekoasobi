/**
 * 操作の結果の文を決める表（SD5。NFR4.2・NFR5.1・NFR5.2・NFR5.7）。純粋で、投げない。1 か所。
 * `messageFor(op, context)`：`boundary.readOperation` がそろえた結果から、出す文・読み上げ・次の振る舞いを決める。
 * 画面は、この結果を出すだけ。表は機能の仕様の 5.2 のとおりで、M42（`restore_welcome` の `rate_limited`）を足す。
 *
 * - `account_gone` は文を出さない（route が決める。SD1）。`cancelled` は、出している文を変えない。
 * - 止まったプロジェクトは U6 が `network` と同じまちがいで返すので、区別しない（NFR5.2）。S0 へは移さない。
 * - 知らない種類・busy は、その操作の「そのほか」の文。`warn` に、呼び手が出し口へ渡す印を返す。
 * - 時計を使わない（自動で頼み直さない。NFR4.1・NFR4.2）。
 */
import type { OperationRead } from './boundary';

/** 文の ID。文の本文は `MESSAGES`。番号の台帳は `code-summary.md` の 6.5 */
export type MessageId =
  | 'M2'
  | 'M5'
  | 'M6'
  | 'M8'
  | 'M9'
  | 'M10'
  | 'M25'
  | 'M29'
  | 'M37'
  | 'M38'
  | 'M39'
  | 'M42'
  | 'M63'
  | 'M65'
  | 'M66'
  | 'M67'
  | 'M68'
  | 'M69';

/**
 * 0.3.1 の文の直し（計画の「画面の文の案」。OQ6）：
 *  - 「前の記録を戻す」の言い方は、どの文にも残さない（M6・M9・M29・M42）
 *  - M7（つなぎ先がすでに別の記録につながっている）は、出さなくなった：S9 のボタンは、まとめる道（`restore_merge`）だけを通る。
 *    `link` の `already_linked` は、S9 からは来ない（来ても、「そのほか」の M10 になる。無害）
 *  - M63（B-02）：同じメールのアカウントが別のサインインにもうある（`email_exists`）。押し直しても直らないことと、どうすればよいかを書く
 */
export const MESSAGES: Readonly<Record<MessageId, string>> = {
  M2: 'いまは新しく始められません。1 時間ほどたってから、もう一度お試しください',
  M5: 'このアカウントには記録がありません。「はじめる」で始めてください',
  M6: 'サインインして、この端末の記録をこのアカウントにつなぎました',
  M8: 'つながりませんでした。通信を確かめて、もう一度お試しください',
  M9: 'サインインして記録をまとめられませんでした。もう一度お試しください',
  M10: 'つなげませんでした。もう一度お試しください',
  M25: '消せませんでした。もう一度お試しください',
  M29: 'サインインして、記録をまとめました',
  M37: 'Apple のつながりを外すために、もう一度 Apple でサインインしてください',
  M38: 'Apple のつながりは外しましたが、記録とアカウントを消せませんでした。もう一度お試しください',
  M39: 'つないでいる Apple のアカウントと違います。同じアカウントでサインインしてください',
  M42: 'いまはサインインできません。1 時間ほどたってから、もう一度お試しください',
  M63: '同じメールのアカウントが、別のサインイン（Apple か Google）で、もうあります。押し直しても、つながりません。最初に使ったサインインで、サインインしてください',
  /**
   * 0.4.0（U5。BR4.3）の文（案。本人は、承認の場で、できた画面で確かめる。番号は `functional-spec.md` の案どおり。M64＝S0 の 1 行〔`screenTexts.ts`〕・M70＝ログアウトの待つ間〔`settingsTexts.ts`〕）。
   * 切り替えの失敗のうち、`network` は M8・`rate_limited` は M42・`email_exists` は M63 をそのまま使う
   */
  M65: 'アカウントを切り替えました',
  M66: 'いま使っているアカウントです',
  M67: 'このアカウントは、まだ使われていません。切り替えられません',
  M68: '切り替えられませんでした。もう一度お試しください',
  M69: 'ログアウトできませんでした。もう一度お試しください',
};

/** 次の振る舞い：to_home＝S2 へ／show_linked＝つないだ図にする／to_welcome_reset＝S0 へ（設定を初めの値に）／stay＝画面に残る／keep＝出している文を変えない／route＝文を出さず、route が決める */
export type Effect = 'to_home' | 'show_linked' | 'to_welcome_reset' | 'stay' | 'keep' | 'route';

/** error＝まちがいの文（赤。すぐ読み上げる）／info＝ふつうの文（すぐ読み上げる）／none＝文なし */
export type Tone = 'error' | 'info' | 'none';

export type MessageDecision = {
  message?: MessageId;
  tone: Tone;
  effect: Effect;
  /** 呼び手が出し口へ渡す印。unknown_error＝知らない種類のまちがい・unknown_operation＝知らない種類の操作・busy＝busy が返った・no_error＝failed なのにまちがいがない */
  warn?: 'unknown_error' | 'unknown_operation' | 'busy' | 'no_error';
};

export type MessageContext = {
  /** `delete` で、Apple にサインインし直したあとの結果か（このときの `not_authenticated` は M39） */
  afterAppleReauth?: boolean;
};

type Row = {
  success: Pick<MessageDecision, 'effect'> & { byNotice?: Partial<Record<OperationRead['notice'], MessageId>> };
  /** まちがいの種類ごとの文 */
  byError: Partial<Record<NonNullable<OperationRead['errorKind']>, MessageId>>;
  /** そのほか（server_error・invalid_request・not_authenticated・busy・知らない種類など） */
  other: MessageId;
};

const TABLE: Readonly<Record<'start' | 'restore_welcome' | 'link' | 'restore_merge' | 'delete' | 'logout' | 'switch', Row>> = {
  start: { success: { effect: 'to_home' }, byError: { rate_limited: 'M2', network: 'M8' }, other: 'M8' },
  restore_welcome: {
    success: { effect: 'to_home' },
    byError: { network: 'M8', not_linked: 'M5', rate_limited: 'M42', email_exists: 'M63' },
    other: 'M9',
  },
  link: { success: { effect: 'show_linked' }, byError: { network: 'M8', email_exists: 'M63' }, other: 'M10' },
  restore_merge: {
    success: { effect: 'show_linked', byNotice: { restored: 'M29', linked_no_records: 'M6' } },
    byError: { network: 'M8', incomplete: 'M9', email_exists: 'M63' },
    other: 'M9',
  },
  delete: {
    success: { effect: 'to_welcome_reset' },
    byError: { network: 'M8', apple_reauth_required: 'M37', incomplete: 'M38', apple_revoke_failed: 'M25' },
    other: 'M25',
  },
  // U5（BR4.3）：ログアウトの成功は文を出さず、道に任せる（状態が not_started になり、S0 へ移る。`route`）。失敗は、どれも M69
  logout: { success: { effect: 'route' }, byError: {}, other: 'M69' },
  // U5（BR4.3）：切り替えの成功は M65・同じアカウントは M66（どちらも S9 に残る）。つながっていない ID は M67
  switch: {
    success: { effect: 'stay', byNotice: { none: 'M65', same_account: 'M66' } },
    byError: { network: 'M8', not_linked: 'M67', rate_limited: 'M42', email_exists: 'M63' },
    other: 'M68',
  },
};

const NONE: MessageDecision = { tone: 'none', effect: 'stay' };

export function messageFor(op: OperationRead, context: MessageContext = {}): MessageDecision {
  // 知らない種類の操作：文は決めない（画面に残る）。running のときの busy 扱いは、画面の側（SD4。`readOperation` の status）
  if (op.kind === 'unknown') return { ...NONE, warn: 'unknown_operation' };
  if (op.status === 'idle' || op.status === 'running') return NONE;
  const row = TABLE[op.kind];

  if (op.status === 'succeeded') {
    const byNotice = row.success.byNotice?.[op.notice];
    if (byNotice) return { message: byNotice, tone: 'info', effect: row.success.effect };
    return { tone: 'none', effect: row.success.effect };
  }

  // failed
  const error = op.errorKind;
  if (error === undefined) return { message: row.other, tone: 'error', effect: 'stay', warn: 'no_error' };
  if (error === 'account_gone') return { tone: 'none', effect: 'route' }; // 文を出さない。route が決める
  if (error === 'cancelled') return { tone: 'none', effect: 'keep' }; // 出している文を変えない
  if (op.kind === 'delete' && error === 'not_authenticated' && context.afterAppleReauth) {
    return { message: 'M39', tone: 'error', effect: 'stay' };
  }
  const message = row.byError[error];
  if (message) {
    // M37 は、まちがいではなく次にすることの案内（ふつうの文の色）。ほかは赤い文
    return { message, tone: message === 'M37' ? 'info' : 'error', effect: 'stay' };
  }
  const warn = error === 'busy' ? 'busy' : error === 'unknown' ? 'unknown_error' : undefined;
  return warn ? { message: row.other, tone: 'error', effect: 'stay', warn } : { message: row.other, tone: 'error', effect: 'stay' };
}
