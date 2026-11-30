/**
 * ログの出し口（LC7。SD10）。1 つだけ。文は `[settings] <出来事の名前>` で始め、値は決まった名前だけを付ける。
 * 値の文字は 40 文字で切る。保存の文字全体・メール・ID は付けない（NFR11）。
 * 「1 回だけ」の覚えは、この出し口（store ごと）のメモリだけに置く。端末には保存しない（NFR11.3）。
 * SettingsStore のファイルで `console.warn` を呼ぶのは、ここの 1 か所だけ（T14）。
 */
export type LogSink = (line: string) => void;

export type LogEvent =
  | 'read_failed'
  | 'read_bad_shape'
  | 'repaired'
  | 'legacy_read_failed'
  | 'legacy_repaired'
  | 'upgrade_check_failed'
  | 'save_normalized'
  | 'save_failed'
  | 'legacy_remove_failed'
  | 'reset_failed'
  | 'scale_overflow'
  | 'null_distrusted'
  | 'mark_write_failed';

export type LogFields = Record<string, string | number | boolean | undefined>;

export type LogPort = {
  /** 呼ばれるたびに出す */
  emit(event: LogEvent, fields?: LogFields): void;
  /** 同じ key の組は、この store で 1 回だけ出す */
  emitOnce(event: LogEvent, key: string, fields?: LogFields): void;
  /** 失敗が続く間は 1 回だけ出す。成功したら覚えを消す（`save_failed`） */
  emitWhileFailing(event: LogEvent, kind: string, fields?: LogFields): void;
  clearFailing(event: LogEvent): void;
};

const MAX_VALUE_LENGTH = 40;

function cut(value: string | number | boolean): string {
  const text = String(value);
  return text.length > MAX_VALUE_LENGTH ? `${text.slice(0, MAX_VALUE_LENGTH)}…` : text;
}

function format(event: LogEvent, fields: LogFields | undefined): string {
  const parts = Object.keys(fields ?? {})
    .filter((k) => (fields as LogFields)[k] !== undefined)
    .map((k) => `${k}=${cut((fields as LogFields)[k] as string | number | boolean)}`);
  return parts.length > 0 ? `[settings] ${event} ${parts.join(' ')}` : `[settings] ${event}`;
}

/** 初めの出し口は console.warn（出来事ごとの文字を 1 行にして出す） */
export const defaultLogSink: LogSink = (line) => {
  console.warn(line);
};

export function createLogPort(sink: LogSink = defaultLogSink): LogPort {
  const seen = new Set<string>();
  const failing = new Map<LogEvent, string>();

  const out = (event: LogEvent, fields?: LogFields) => {
    try {
      sink(format(event, fields));
    } catch {
      // 出し口が失敗しても、設定の結果は変えない（ログは結果を変えない）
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
      if (failing.get(event) === kind) return;
      failing.set(event, kind);
      out(event, fields);
    },
    clearFailing(event) {
      failing.delete(event);
    },
  };
}
