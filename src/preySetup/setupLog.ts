/**
 * U9 ログの出し口（LC10。SD6・NFR11.1）。`console.warn`・`console.error` を呼ぶのは、このファイルだけ。
 * 自由な文字を受けない（出来事の名前は型で決める）。値は 32 文字まで・並びは `array(<長さ>)`。
 * 同じ（出来事・場所・種類・項目）は、この出し口（画面ごとに 1 つ作る）では 1 回だけ。出し口が投げても、結果は変えない。
 */
export type SetupEvent =
  | 'unknown_kind'
  | 'value_repaired'
  | 'world_create_failed'
  | 'render_failed'
  | 'save_field_malformed'
  | 'reduce_motion_read_failed';

export type SetupFields = {
  place?: 'S7' | 'S8';
  kind?: string;
  item?: string;
  /** 受け取った値（人の入力・道の引数など）。文字にして 32 文字までに切る */
  received?: unknown;
};

export type SetupLogSink = { warn(message: string): void; error(message: string): void };

export type SetupLog = {
  report(event: SetupEvent, fields?: SetupFields): void;
};

const MAX_SHOWN = 32;
const ERROR_EVENTS: ReadonlySet<SetupEvent> = new Set(['world_create_failed', 'render_failed']);

export function showReceived(value: unknown): string {
  if (Array.isArray(value)) return `array(${value.length})`;
  if (typeof value === 'string') return JSON.stringify(value.length > MAX_SHOWN ? `${value.slice(0, MAX_SHOWN)}…` : value);
  if (typeof value === 'number' || typeof value === 'boolean' || value === null || value === undefined) return String(value);
  return typeof value;
}

const defaultSink: SetupLogSink = {
  warn: (message) => console.warn(message),
  error: (message) => console.error(message),
};

export function createSetupLog(sink: SetupLogSink = defaultSink): SetupLog {
  const seen = new Set<string>();
  return {
    report(event, fields = {}) {
      const key = [event, fields.place ?? '', fields.kind ?? '', fields.item ?? ''].join('|');
      if (seen.has(key)) return;
      seen.add(key);
      try {
        const parts = [`[prey-setup] ${event}`];
        if (fields.place !== undefined) parts.push(`place=${fields.place}`);
        if (fields.kind !== undefined) parts.push(`kind=${showReceived(fields.kind)}`);
        if (fields.item !== undefined) parts.push(`item=${showReceived(fields.item)}`);
        if ('received' in fields) parts.push(`received=${showReceived(fields.received)}`);
        const message = parts.join(' ');
        if (ERROR_EVENTS.has(event)) sink.error(message);
        else sink.warn(message);
      } catch {
        // 出し口が投げても、画面の結果は変えない
      }
    },
  };
}
