/**
 * U6 返事の読み替え（LC4。SD9・TS6・BR14.1・NFR4.2・NFR5.13・NFR5.17・NFR5.18）。純粋な部品：通信・保存・時計・ログに触れず、ほかの部品を呼ばない。
 *
 * 出どころ別に 3 つの関数：`mapOps`（U5 の操作）・`mapTable`（記録の表）・`mapAuth`（Auth）。呼び手は、結果の**種類**だけを見る：
 * - `ok`：できた（記録の表で、書きかわる行が 0 件のときは `effect: 'none'`）
 * - `kind`：決まったまちがい（`AccountErrorKind`。`network` を含む）
 * - `gone`：決まった「アカウントがない」。**記録を捨てる判断は、これだけから行う**（SD11 の「捨てる道は 4 つ」）
 * - `transient`：network と同じ（結果が分からない）。セッションを新しくする・消す頼みで、サーバーの一時のまちがいを、「アカウントがない」や
 *   「消えなかった」と読まないため（NFR5.18）
 * - `ambiguous`：SD2 のもう 1 つの確かめ（`report_activity`）に進む。セッションを新しくする・消す頼みの `not_authenticated`
 * 返事の**本文・メッセージ・ヘッダーは、結果にも持ち出さない**（種類と HTTP の番号だけ。NFR11.2）。知らない返事は、結果に `warn` を付ける
 * （呼び手が、ログの出し口に、出どころと番号だけを 1 つ出す。NFR11.3）。
 *
 * 「アカウントがない」とみてよい決まった返事の一覧は、ここの 1 か所だけ（`GONE_*`）。この一覧にない返事は `gone` にならない。
 * Auth の細かい番号（`code`）は、`auth-js` 2.118.0 の `error-codes` を読んで書いた。**サーバーが実際に返す番号は、本物の試しのプロジェクト
 * でないと決まらない（未確認。Build and Test の D3・D6）。** 決まらないものは、安全な側（`gone` にしない・`transient`）に倒す。
 */
import type { AccountErrorKind } from './types';

export type ReplySource = 'ops' | 'table' | 'auth';

export type Mapped<D = unknown> =
  | { type: 'ok'; data?: D; effect?: 'none'; warn?: Warn }
  | { type: 'kind'; kind: AccountErrorKind; warn?: Warn }
  | { type: 'gone'; warn?: Warn }
  | { type: 'transient'; warn?: Warn }
  | { type: 'ambiguous'; warn?: Warn };

/** 知らない返事の警告（出どころと HTTP の番号だけ。本文は持たない） */
export type Warn = { source: ReplySource; status?: number };

/** 返事がない・時間切れ・つながらない */
export type NoReply = { type: 'no_reply' };
/** 本文が JSON でない（HTML・空）。止まったプロジェクトの形はこれ（形は作る段で確かめる。[assumption]） */
export type OpaqueReply = { type: 'opaque'; status: number };

/** U5 の操作の返事：本文が JSON として読めたもの（`{ ok, data }` か `{ ok: false, error: { kind } }`） */
export type OpsReply = NoReply | OpaqueReply | { type: 'json'; status: number; body: unknown };

export type OpsName = 'report_activity' | 'check_linked' | 'register_apple_credential' | 'merge_into_linked' | 'delete_account';

/** 記録の表の返事：番号と、Postgres・PostgREST の `code`（本文・メッセージは持たない） */
export type TableReply = NoReply | OpaqueReply | { type: 'result'; status: number; code?: string; rowCount?: number };
export type TableName = 'insert' | 'list' | 'update_memo';

/** Auth の返事：supabase-js のまちがい（`status`・`code` だけ。メッセージは持たない） */
export type AuthReply = NoReply | OpaqueReply | { type: 'ok' } | { type: 'error'; status?: number; code?: string };
export type AuthOp =
  | 'anonymous_sign_in'
  | 'id_token_sign_in'
  | 'link_identity'
  | 'refresh'
  | 'get_user';

/** セッションを新しくする・消す頼み：サーバーの一時のまちがいを transient にし、`not_authenticated` は ambiguous（NFR5.18） */
const isStrict = (source: ReplySource, name: string): boolean =>
  (source === 'ops' && name === 'delete_account') || (source === 'auth' && name === 'refresh');

const OPS_KINDS: ReadonlySet<string> = new Set([
  'not_authenticated',
  'rate_limited',
  'already_linked',
  'not_linked',
  'apple_reauth_required',
  'apple_revoke_failed',
  'incomplete',
  'account_gone',
  'invalid_request',
  'server_error',
]);

/** Auth：決まった「アカウントがない」（更新・読み。U5 の 2.4）。番号は auth-js の一覧から。サーバーが返す形は未確認 */
const GONE_AUTH_CODES: ReadonlySet<string> = new Set(['user_not_found']);
/** Auth：本人を確かめられない（セッション・しるしが正しくない） */
const NOT_AUTH_CODES: ReadonlySet<string> = new Set([
  'bad_jwt',
  'no_authorization',
  'session_not_found',
  'session_expired',
  'invalid_credentials',
  'refresh_token_not_found',
  'refresh_token_already_used',
  'user_banned',
  'reauthentication_needed',
  'reauthentication_not_valid',
]);
const RATE_AUTH_CODES: ReadonlySet<string> = new Set([
  'over_request_rate_limit',
  'over_email_send_rate_limit',
  'over_sms_send_rate_limit',
]);
const INVALID_AUTH_CODES: ReadonlySet<string> = new Set([
  'validation_failed',
  'bad_json',
  'provider_disabled',
  'anonymous_provider_disabled',
  'manual_linking_disabled',
  'unexpected_audience',
  'oauth_provider_not_supported',
  'bad_code_verifier',
]);
const SERVER_AUTH_CODES: ReadonlySet<string> = new Set([
  'unexpected_failure',
  'request_timeout',
  'hook_timeout',
  'hook_timeout_after_retry',
  'conflict',
  'hook_payload_over_size_limit',
]);

const network = (strict: boolean): Mapped => (strict ? { type: 'transient' } : { type: 'kind', kind: 'network' });

function serverError(source: ReplySource, strict: boolean, status?: number, unknown = false): Mapped {
  const warn = unknown ? { warn: { source, status } } : {};
  return strict ? { type: 'transient', ...warn } : { type: 'kind', kind: 'server_error', ...warn };
}

/** U5 の操作の返事を読み替える */
export function mapOps(op: OpsName, reply: OpsReply): Mapped {
  const strict = isStrict('ops', op);
  if (reply.type === 'no_reply' || reply.type === 'opaque') return network(strict); // 返事がない・止まったプロジェクト（NFR5.13）
  const body = reply.body as { ok?: unknown; data?: unknown; error?: { kind?: unknown } } | null;
  if (typeof body !== 'object' || body === null || typeof body.ok !== 'boolean') {
    return serverError('ops', strict, reply.status, true); // 形が読めない：知らない返事
  }
  if (body.ok) return { type: 'ok', data: body.data }; // already_deleted も、ok の中身（SD7 の後片付け）
  const kind = typeof body.error?.kind === 'string' ? body.error.kind : undefined;
  if (kind === undefined || !OPS_KINDS.has(kind)) return serverError('ops', strict, reply.status, true);
  switch (kind) {
    case 'account_gone':
      return { type: 'gone' };
    case 'not_authenticated':
      return strict ? { type: 'ambiguous' } : { type: 'kind', kind: 'not_authenticated' };
    case 'rate_limited':
      // check_linked の rate_limited は、呼び手が、Auth に進まず操作を failed・rate_limited で終える（NFR4.2）。種類は同じ
      return strict ? { type: 'transient' } : { type: 'kind', kind: 'rate_limited' };
    case 'server_error':
      return serverError('ops', strict, reply.status);
    default:
      // already_linked・not_linked・apple_reauth_required・apple_revoke_failed・incomplete・invalid_request：同じ種類
      return { type: 'kind', kind: kind as AccountErrorKind };
  }
}

/** 記録の表の返事を読み替える（足す・読む・メモを書きかえる） */
export function mapTable(op: TableName, reply: TableReply): Mapped {
  if (reply.type === 'no_reply' || reply.type === 'opaque') return network(false);
  const { status, code } = reply;
  if (status >= 200 && status < 300) {
    // 足した（return=minimal・本文なし。上限で消された記録の送り直しも、足した記録自身が消えても「できた」。SD12）
    if (op === 'update_memo' && reply.rowCount === 0) return { type: 'ok', effect: 'none' }; // 書きかわる行が 0 件：まちがいにしない
    return { type: 'ok' };
  }
  if (code === '23503') return { type: 'gone' }; // 持ち主のアカウントがない（参照が切れている）。409 で返るので、409 より先に見る
  if (code === '23505' || (status === 409 && code === undefined)) return { type: 'ok' }; // 同じ (user_id, client_id) がもうある：送れたとして扱う（BR3.4）
  if (status === 401 || code === 'PGRST301' || code === 'PGRST303') return { type: 'kind', kind: 'not_authenticated' };
  if (status === 403 || status === 400 || code === '42501' || code === '23514' || (code !== undefined && code.startsWith('22'))) {
    return { type: 'kind', kind: 'invalid_request' }; // 値の範囲や権限で断られた
  }
  if (status >= 500) return { type: 'kind', kind: 'server_error' };
  return { type: 'kind', kind: 'server_error', warn: { source: 'table', status } }; // 知らない返事
}

/** Auth の返事を読み替える */
export function mapAuth(op: AuthOp, reply: AuthReply): Mapped {
  const strict = isStrict('auth', op);
  if (reply.type === 'ok') return { type: 'ok' };
  if (reply.type === 'no_reply' || reply.type === 'opaque') return network(strict);
  const { status, code } = reply;
  if (code !== undefined) {
    if (code === 'identity_already_exists' && op === 'link_identity') return { type: 'kind', kind: 'already_linked' };
    // 同じメールのアカウントが、別のサインイン（Apple・Google）で、もうある（0.3.1 の B-02）。押し直しても直らない。サインインする 2 つの道だけ
    if (code === 'email_exists' && (op === 'link_identity' || op === 'id_token_sign_in')) return { type: 'kind', kind: 'email_exists' };
    if (GONE_AUTH_CODES.has(code) && (op === 'refresh' || op === 'get_user')) return { type: 'gone' };
    if (op === 'id_token_sign_in' && (code === 'signup_disabled' || code === 'user_not_found')) {
      return { type: 'kind', kind: 'not_linked' }; // その ID がどこにもつながっておらず、作るのを断られた（BR2.4）[assumption：番号は未確認]
    }
    if (RATE_AUTH_CODES.has(code)) return strict ? { type: 'transient' } : { type: 'kind', kind: 'rate_limited' };
    if (NOT_AUTH_CODES.has(code)) return strict ? { type: 'ambiguous' } : { type: 'kind', kind: 'not_authenticated' };
    if (INVALID_AUTH_CODES.has(code)) return { type: 'kind', kind: 'invalid_request' };
    if (SERVER_AUTH_CODES.has(code)) return serverError('auth', strict, status);
  }
  if (status === 429) return strict ? { type: 'transient' } : { type: 'kind', kind: 'rate_limited' };
  if (status !== undefined && status >= 500) return serverError('auth', strict, status);
  if (status === undefined || status === 0) return network(strict);
  return serverError('auth', strict, status, true); // 知らない返事
}
