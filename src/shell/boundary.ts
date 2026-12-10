/**
 * 受け取った値の境目（SD3。NFR5.7・NFR11.2）。U6・U3・UiKit から受け取った値を、決めた形にそろえる。純粋で、投げない。
 * AppState の中と画面は、そろえたあとの値だけを使う。決めた形でない値があれば、警告を返す（呼び手が `unknown_value` として出し口に渡す）。
 * 警告に入れるのは、場所・値の名前・値の先頭 40 文字（文字のとき）か型の名前だけ。アドレス・ID・ログインの値は、警告にも入れない。
 *
 * **「アカウントがなくなった」とは決めない**：ここは、`not_started`・`gone` を、U6 が `readStatus = ok` で返したときだけ見せる。
 * 知らない phase は `unknown` にして、S0 にも S2 にも移さない。
 */
import type { AccountErrorKind, AccountNotice, AccountOperationKind, AccountPhase, GoneReason, Provider } from '../account/types';

/** 呼び手が `LogSink.report('unknown_value', warning)` に渡す形（`LogFields` の部分） */
export type BoundaryWarning = { place: string; field: string; value?: string };

export type Read<T> = { value: T; warnings: BoundaryWarning[] };

const PHASES: readonly AccountPhase[] = ['not_started', 'pending', 'anonymous', 'linked', 'gone'];
const GONE_REASONS: readonly GoneReason[] = ['other_device', 'inactive', 'merged', 'session_lost', 'logged_out'];
const OPERATION_KINDS: readonly AccountOperationKind[] = ['start', 'link', 'restore_welcome', 'restore_merge', 'delete', 'logout', 'switch'];
const OPERATION_STATUSES = ['running', 'succeeded', 'failed'] as const;
const ERROR_KINDS: readonly AccountErrorKind[] = [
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
  'email_exists',
  'network',
  'cancelled',
  'busy',
];
const NOTICES: readonly AccountNotice[] = ['none', 'linked_no_records', 'restored', 'unfinished_delete', 'same_account'];
const PROVIDERS: readonly Provider[] = ['apple', 'google'];

const MAX_VALUE_LENGTH = 40;

/** 警告に入れる値の見え方：文字は先頭 40 文字、ほかは型の名前だけ（中身は入れない） */
function describe(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value === 'string') return value.length > MAX_VALUE_LENGTH ? `${value.slice(0, MAX_VALUE_LENGTH)}…` : value;
  if (value === null) return 'null';
  return typeof value;
}

function warning(place: string, field: string, raw: unknown): BoundaryWarning {
  const value = describe(raw);
  return value === undefined ? { place, field } : { place, field, value };
}

const isRecord = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

/** readStatus が ok でも unreadable でもない → unreadable（SD1 の行 3。S0 にも S2 にも移さない） */
export function readReadStatus(raw: unknown): Read<'ok' | 'unreadable'> {
  if (raw === 'ok') return { value: 'ok', warnings: [] };
  if (raw === 'unreadable') return { value: 'unreadable', warnings: [] };
  return { value: 'unreadable', warnings: [warning('readStatus', 'readStatus', raw)] };
}

/** `readAccount` がそろえたあとの形。phase が `unknown` のとき、`decideRoute` は SD1 の行 6 で決める */
export type AccountRead = {
  readStatus: 'ok' | 'unreadable';
  phase: AccountPhase | 'unknown';
  goneReason?: GoneReason;
  linkedProvider?: Provider;
  /** なければ、「○○ のアカウントにつないでいます」だけを出す */
  linkedEmail?: string;
  cleanupPending: boolean;
};

export function readAccount(raw: unknown): Read<AccountRead> {
  const warnings: BoundaryWarning[] = [];
  const view = isRecord(raw) ? raw : {};
  if (!isRecord(raw)) warnings.push(warning('readAccount', 'account', raw));

  const status = readReadStatus(view.readStatus);
  warnings.push(...status.warnings);

  let phase: AccountRead['phase'] = 'unknown';
  if (PHASES.includes(view.phase as AccountPhase)) phase = view.phase as AccountPhase;
  else if (isRecord(raw)) warnings.push(warning('readAccount', 'phase', view.phase));

  const out: AccountRead = { readStatus: status.value, phase, cleanupPending: false };

  // goneReason：知らない値は「なし」（わけの 1 行も M12 以外の帯も出さず S0）。ない（undefined）ときは警告を出さない
  if (view.goneReason !== undefined) {
    if (GONE_REASONS.includes(view.goneReason as GoneReason)) out.goneReason = view.goneReason as GoneReason;
    else warnings.push(warning('readAccount', 'goneReason', view.goneReason));
  }
  if (view.linkedProvider !== undefined) {
    if (PROVIDERS.includes(view.linkedProvider as Provider)) out.linkedProvider = view.linkedProvider as Provider;
    else warnings.push(warning('readAccount', 'linkedProvider', view.linkedProvider));
  }
  // linkedEmail：ない・空は「なし」。文字でない値は「なし」にして警告（値は型の名前だけ。アドレスは警告に入れない）
  if (typeof view.linkedEmail === 'string') {
    if (view.linkedEmail.trim() !== '') out.linkedEmail = view.linkedEmail;
  } else if (view.linkedEmail !== undefined && view.linkedEmail !== null) {
    warnings.push({ place: 'readAccount', field: 'linkedEmail', value: typeof view.linkedEmail });
  }
  // cleanupPending：ない・真偽でないときは、偽として扱い、警告を 1 つ
  if (view.cleanupPending === true) out.cleanupPending = true;
  else if (view.cleanupPending !== false) warnings.push(warning('readAccount', 'cleanupPending', view.cleanupPending));

  return { value: out, warnings };
}

/** `readOperation` がそろえたあとの形 */
export type OperationRead = {
  /** 知らない種類は `unknown`（running のとき busy として扱う。SD4） */
  kind: AccountOperationKind | 'unknown';
  /** 知らない status は `idle`（走っていないとして扱う） */
  status: 'idle' | 'running' | 'succeeded' | 'failed';
  /** 知らない種類のまちがいは `unknown`（その操作の「そのほか」の文） */
  errorKind?: AccountErrorKind | 'unknown';
  notice: AccountNotice;
};

export function readOperation(raw: unknown): Read<OperationRead> {
  const warnings: BoundaryWarning[] = [];
  if (raw === undefined || raw === null) return { value: { kind: 'unknown', status: 'idle', notice: 'none' }, warnings };
  if (!isRecord(raw)) {
    return { value: { kind: 'unknown', status: 'idle', notice: 'none' }, warnings: [warning('readOperation', 'operation', raw)] };
  }

  let kind: OperationRead['kind'] = 'unknown';
  if (OPERATION_KINDS.includes(raw.kind as AccountOperationKind)) kind = raw.kind as AccountOperationKind;
  else warnings.push(warning('readOperation', 'kind', raw.kind));

  let status: OperationRead['status'] = 'idle';
  if ((OPERATION_STATUSES as readonly unknown[]).includes(raw.status)) status = raw.status as OperationRead['status'];
  else warnings.push(warning('readOperation', 'status', raw.status));

  const out: OperationRead = { kind, status, notice: 'none' };

  const error = raw.error;
  if (isRecord(error)) {
    if (ERROR_KINDS.includes(error.kind as AccountErrorKind)) out.errorKind = error.kind as AccountErrorKind;
    else {
      out.errorKind = 'unknown';
      warnings.push(warning('readOperation', 'errorKind', error.kind));
    }
  }
  if (raw.notice !== undefined) {
    if (NOTICES.includes(raw.notice as AccountNotice)) out.notice = raw.notice as AccountNotice;
    else warnings.push(warning('readOperation', 'notice', raw.notice));
  }
  return { value: out, warnings };
}

/** providers：知らない値は捨てる。Android で apple が入っていても捨てる。重なりも捨てる。空ならサインインのボタンを出さない */
export function readProviders(raw: unknown, platform: 'ios' | 'android'): Read<Provider[]> {
  if (!Array.isArray(raw)) return { value: [], warnings: raw === undefined ? [] : [warning('readProviders', 'providers', raw)] };
  const warnings: BoundaryWarning[] = [];
  const out: Provider[] = [];
  for (const item of raw) {
    if (!PROVIDERS.includes(item as Provider)) {
      warnings.push(warning('readProviders', 'provider', item));
      continue;
    }
    if (item === 'apple' && platform === 'android') continue;
    if (!out.includes(item as Provider)) out.push(item as Provider);
  }
  return { value: out, warnings };
}

/** pendingStatus：count が 0 以上の整数でなければ 0（S9a の件数の文を出さない）。hasFailed・blocked は、真のときだけ真（知らない値は偽） */
export type PendingRead = { count: number; hasFailed: boolean; blocked: boolean };

export function readPending(raw: unknown): Read<PendingRead> {
  const warnings: BoundaryWarning[] = [];
  const status = isRecord(raw) ? raw : {};
  if (!isRecord(raw)) warnings.push(warning('readPending', 'pendingStatus', raw));
  let count = 0;
  if (typeof status.count === 'number' && Number.isInteger(status.count) && status.count >= 0) count = status.count;
  else if (isRecord(raw)) warnings.push(warning('readPending', 'count', status.count));
  let hasFailed = false;
  if (status.hasFailed === true) hasFailed = true;
  else if (isRecord(raw) && status.hasFailed !== false) warnings.push(warning('readPending', 'hasFailed', status.hasFailed));
  let blocked = false;
  if (status.blocked === true) blocked = true;
  else if (isRecord(raw) && status.blocked !== false) warnings.push(warning('readPending', 'blocked', status.blocked));
  return { value: { count, hasFailed, blocked }, warnings };
}

/** 読めなかった印の付いた種類（`storageHealth()` の答え）：知らない種類は捨てる。受ける値は、種類の名前だけ */
export type StorageKindRead = { kind: 'state' | 'session' | 'records' | 'upgrade'; nulls: number };

/**
 * 種類ごとの「null の数」（`nulls`）も受ける：0＝この起動で初めて読めなかった（開き直すと直ることがある）／1 以上＝開き直しても読めなかった（保存の中身がなくなっていた）。
 * `nulls` が 0 以上の整数でないときは 0（警告 1 つ）。同じ種類が重なったら、大きいほうを取る。
 */
export function readStorageKinds(raw: unknown): Read<StorageKindRead[]> {
  const order = ['state', 'session', 'records', 'upgrade'] as const;
  const kinds = isRecord(raw) && Array.isArray(raw.kinds) ? raw.kinds : [];
  const warnings: BoundaryWarning[] = [];
  const found = new Map<string, number>();
  for (const item of kinds) {
    const kind = isRecord(item) ? item.kind : undefined;
    if (!(order as readonly unknown[]).includes(kind)) {
      warnings.push(warning('readStorageKinds', 'kind', kind));
      continue;
    }
    let nulls = 0;
    const n = (item as Record<string, unknown>).nulls;
    if (typeof n === 'number' && Number.isInteger(n) && n >= 0) nulls = n;
    else warnings.push(warning('readStorageKinds', 'nulls', n));
    found.set(kind as string, Math.max(found.get(kind as string) ?? 0, nulls));
  }
  return { value: order.filter((k) => found.has(k)).map((kind) => ({ kind, nulls: found.get(kind) as number })), warnings };
}
