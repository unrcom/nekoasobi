/**
 * ログの出し口（U7 の SD8。NFR11.1〜NFR11.3）。アプリに 1 つだけ。
 *   report(event, fields)  出す。同じ出来事を何度も出さない（「1 回だけ」の覚えは、この出し口のメモリだけ）
 *   clear(event)           その出来事の覚えを消す（うまくいったとき。次の失敗は、また出す）
 * 文は `[app] <出来事の名前>` で始め、値は決まった名前（place・kind・field・value・count・ok）だけを付ける。
 * 値の文字は 40 文字で切る。アドレス・アカウントの ID・ログインの値・メモの文字・記録の中身は、型でも入らない作りにする
 * （`LogFields` は、決まった名前の、文字・数・真偽だけを受ける。オブジェクトは受けない）。
 * 出し口が投げても、結果を変えない（覚えを先に更新し、文の組み立てと出し口の呼び出しだけを `try` で包む）。
 * `console.warn` を呼ぶのは、初めの出し口を作る 1 か所（`consoleOut`）だけ（UT-16 がソースで調べる）。
 */

/** 出来事の名前（決まった列挙。SD8 の表） */
export type LogEvent =
  | 'unknown_value'
  | 'save_failed_after_leave'
  | 'update_dropped_during_reset'
  | 'reset_failed'
  | 'legacy_upgrade_threw'
  | 'load_settings_threw'
  | 'debug_flags_failed'
  | 'page_open_failed'
  | 'busy_returned'
  | 'request_dropped'
  | 'state_unreadable'
  | 'play_outside_home'
  | 'slider_callback_threw'
  // U8（遊び）の出来事。fields に clientId・記録の中身は入れない（SD6）
  | 'save_threw'
  | 'unknown_save_outcome'
  | 'look_time_clamped'
  | 'unknown_look_value'
  | 'stale_result_ignored'
  | 'orientation_lock_failed'
  | 'camera_permission_request_failed'
  // U4（カメラの案内）の出来事。種類の名前だけ（回数・印の値・許可の値は入れない）
  | 'legacy_mark_set'
  | 'legacy_mark_skipped'
  | 'camera_off_by_denial';

/**
 * 付けてよい項目。名前は決まっていて、値は文字・数・真偽だけ。
 * place：どこで（画面・部品の名前）／kind：種類（操作・まちがいの種類）／field：値の名前（項目の名前まで。中身は入れない）。
 */
export type LogFields = {
  place?: string;
  kind?: string;
  field?: string;
  value?: string | number | boolean;
  count?: number;
  ok?: boolean;
};

export type LogSink = {
  report(event: LogEvent, fields?: LogFields): void;
  clear(event: LogEvent): void;
};

/** 出す文字の行き先（1 行の文字を受ける）。テストは、集める関数を渡す */
export type LogOut = (line: string) => void;

/** 1 回だけの範囲：pair＝同じ「出来事・place・kind・field」の組は、clear が呼ばれるまで 1 回／each＝呼ばれるたびに出す */
const ONCE: Readonly<Record<LogEvent, 'pair' | 'each'>> = {
  unknown_value: 'pair',
  save_failed_after_leave: 'pair',
  update_dropped_during_reset: 'pair',
  reset_failed: 'each',
  legacy_upgrade_threw: 'pair',
  load_settings_threw: 'pair',
  debug_flags_failed: 'pair',
  page_open_failed: 'each',
  busy_returned: 'pair',
  request_dropped: 'pair',
  state_unreadable: 'pair',
  play_outside_home: 'pair',
  slider_callback_threw: 'pair',
  save_threw: 'each', // saveRecord が投げた：起きるたびに 1 つ（まちがいの名前だけ。SD6）
  unknown_save_outcome: 'pair',
  look_time_clamped: 'pair', // 遊び 1 回につき 1 回（U8 が遊びの始めに clear する。SD8）
  unknown_look_value: 'pair',
  stale_result_ignored: 'pair', // 前の遊びの遅い返事（SD9）
  orientation_lock_failed: 'pair',
  camera_permission_request_failed: 'pair',
  legacy_mark_set: 'pair', // 起動で 1 回（kind は legacy か new だけ）
  legacy_mark_skipped: 'pair', // 許可の状態を読めなくて、印を付けずに見送った（次の起動でもう一度決める）
  camera_off_by_denial: 'each', // 許可を断られて、設定のカメラを OFF に戻した（1 回の遊びで 1 回）
};

const MAX_VALUE_LENGTH = 40;
const KEYS = ['place', 'kind', 'field', 'value', 'count', 'ok'] as const;

function cut(value: unknown): string {
  // 型の外から来た値（オブジェクトなど）は、中身を出さない
  if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') return '[?]';
  const text = String(value);
  return text.length > MAX_VALUE_LENGTH ? `${text.slice(0, MAX_VALUE_LENGTH)}…` : text;
}

function format(event: LogEvent, fields: LogFields | undefined): string {
  const parts: string[] = [];
  for (const key of KEYS) {
    const value = (fields as Record<string, unknown> | undefined)?.[key];
    if (value !== undefined) parts.push(`${key}=${cut(value)}`);
  }
  return parts.length > 0 ? `[app] ${event} ${parts.join(' ')}` : `[app] ${event}`;
}

/** 初めの出し口の行き先：console.warn（アプリの中で `console.warn` を呼ぶのは、ここの 1 か所だけ） */
export const consoleOut: LogOut = (line) => {
  console.warn(line);
};

/** 組の名前（値の中身は入れない。組の数が、決まった数に収まる） */
function pairKey(event: LogEvent, fields: LogFields | undefined): string {
  return [event, fields?.place ?? '', fields?.kind ?? '', fields?.field ?? ''].join('|');
}

export function createLogSink(out: LogOut = consoleOut): LogSink {
  const seen = new Set<string>();

  return {
    report(event, fields) {
      if (ONCE[event] === 'pair') {
        const key = pairKey(event, fields);
        if (seen.has(key)) return;
        seen.add(key); // 先に覚える（出し口が投げ続けても、同じ組が毎回出し口を呼ばないように）
      }
      try {
        out(format(event, fields));
      } catch {
        // 出し口が失敗しても、保存・状態・画面の結果は変えない
      }
    },
    clear(event) {
      const prefix = `${event}|`;
      for (const key of [...seen]) if (key.startsWith(prefix)) seen.delete(key);
    },
  };
}
