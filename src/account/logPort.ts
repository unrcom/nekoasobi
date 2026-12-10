/**
 * U6 ログの出し口（LC8。SD14・NFR11.1〜NFR11.4）。出し口は 1 つだけ（U6 のファイルで `console.warn` を呼ぶのは、ここの 1 か所）。
 *
 * - 文は `[account] <出来事の名前>` で始め、値は**許可の一覧の名前だけ**を付ける（`AllowedFields`。型で、しるし・印・nonce・アドレス・
 *   アカウントの ID・返事の本文を入れられない。実行時も、一覧にない名前は捨てる）。値の文字は 40 文字で切る
 * - 「1 回だけ」「続く間 1 つ」「10 分に 1 つ」の覚えは、この出し口のメモリだけ（端末には保存しない）。時刻は、渡された関数だけを使う（Date を使わない）
 * - 出し口が投げても、結果は変えない
 * - U3 の `LogPort`（`src/settings/logPort.ts`）の形に合わせてある（共有の包み `createPaddedStore` に、そのまま渡せる）
 */
import type { LogEvent as SettingsLogEvent } from '../settings/logPort';

/** 出してよい項目の名前と、値の種類（この一覧にない名前は、型で入らず、実行時も捨てる） */
export type AllowedFields = {
  /** 保存のキーの名前（`nekoui.pending.v2` など。値ではない） */
  key?: string;
  reason?: string;
  /** まちがいの名前（`Error.name` など）。メッセージ・本文は入れない */
  cause?: string;
  count?: number;
  kind?: string;
  phase?: string;
  outcome?: string;
  /** HTTP の番号など */
  status?: number | string;
  attempt?: number;
  nulls?: number;
  /** U5（NFR8.9）：捨てたとき、ほかのアカウントの記録を何件残したか（数だけ。どのアカウントの分かは書かない） */
  kept?: number;
};

const ALLOWED_NAMES: ReadonlySet<string> = new Set([
  'key',
  'reason',
  'cause',
  'count',
  'kind',
  'phase',
  'outcome',
  'status',
  'attempt',
  'nulls',
  'kept',
]);

export type AccountLogEvent =
  | SettingsLogEvent
  | 'state_read_failed'
  | 'state_corrupt'
  | 'state_write_failed'
  | 'records_read_failed'
  | 'records_corrupt'
  | 'records_write_failed'
  | 'send_failed'
  | 'refresh_transient'
  | 'session_unavailable'
  | 'operation_failed'
  | 'upgrade_unreadable'
  | 'upgrade_step_failed'
  | 'random_failed'
  | 'unexpected_reply'
  | 'cleanup_pending'
  | 'invalid_transition'
  /** U5（NFR8.9）：記録を捨てた（数だけ。`reason`・`count`＝捨てた件数・`kept`＝ほかのアカウントの記録を残した件数） */
  | 'records_discarded'
  /** U5（NFR8.7）：ログアウト・切り替えの前の送りを待つ上限に着いた。失敗ではない（残して先に進む）。`kind` ＝ logout・switch */
  | 'flush_limit_reached';

export type AccountLogSink = (line: string) => void;

export type AccountLogPort = {
  /** 呼ばれるたびに出す */
  emit(event: AccountLogEvent, fields?: AllowedFields): void;
  /** 同じ key の組は、この出し口で 1 回だけ出す */
  emitOnce(event: AccountLogEvent, key: string, fields?: AllowedFields): void;
  /** 失敗が続く間は 1 回だけ出す（同じ種類の間）。成功したら `clearFailing` で覚えを消す */
  emitWhileFailing(event: AccountLogEvent, kind: string, fields?: AllowedFields): void;
  clearFailing(event: AccountLogEvent): void;
  /** 同じ（出来事・key）は、`intervalMs` に 1 回まで出す（送り直しが続く間の警告。10 分に 1 つ） */
  emitThrottled(event: AccountLogEvent, key: string, intervalMs: number, fields?: AllowedFields): void;
};

const MAX_VALUE_LENGTH = 40;

function cut(value: string | number | boolean): string {
  const text = String(value);
  return text.length > MAX_VALUE_LENGTH ? `${text.slice(0, MAX_VALUE_LENGTH)}…` : text;
}

function format(event: AccountLogEvent, fields: Record<string, unknown> | undefined): string {
  const parts = Object.keys(fields ?? {})
    .filter((name) => ALLOWED_NAMES.has(name))
    .filter((name) => {
      const v = (fields as Record<string, unknown>)[name];
      return typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean';
    })
    .map((name) => `${name}=${cut((fields as Record<string, string | number | boolean>)[name])}`);
  return parts.length > 0 ? `[account] ${event} ${parts.join(' ')}` : `[account] ${event}`;
}

/** 初めの出し口は console.warn（出来事ごとの文字を 1 行にして出す）。U6 のファイルで `console.warn` を呼ぶのは、ここだけ */
export const defaultAccountLogSink: AccountLogSink = (line) => {
  console.warn(line);
};

export function createAccountLogPort(
  sink: AccountLogSink = defaultAccountLogSink,
  now: () => number = () => 0,
): AccountLogPort {
  const seen = new Set<string>();
  /** 続く間に出した（出来事, 種類）の組（NFR11.4）。種類が違えば、別々に 1 回ずつ。`clearFailing` は、その出来事の分を全部消す */
  const failing = new Map<AccountLogEvent, Set<string>>();
  const lastThrottled = new Map<string, number>();

  const out = (event: AccountLogEvent, fields?: AllowedFields) => {
    try {
      sink(format(event, fields as Record<string, unknown> | undefined));
    } catch {
      // 出し口が失敗しても、結果は変えない
    }
  };

  return {
    emit: out,
    emitOnce(event, key, fields) {
      const id = `${event}|${key}`;
      if (seen.has(id)) return;
      seen.add(id);
      out(event, fields);
    },
    emitWhileFailing(event, kind, fields) {
      const kinds = failing.get(event) ?? new Set<string>();
      if (kinds.has(kind)) return;
      kinds.add(kind);
      failing.set(event, kinds);
      out(event, fields);
    },
    clearFailing(event) {
      failing.delete(event);
    },
    emitThrottled(event, key, intervalMs, fields) {
      const id = `${event}|${key}`;
      const at = now();
      const last = lastThrottled.get(id);
      if (last !== undefined && at - last < intervalMs) return;
      lastThrottled.set(id, at);
      out(event, fields);
    },
  };
}
