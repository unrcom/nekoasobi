/**
 * そろえる包み（LC8 の上。Q-A の A・Q-C の A。U6 の SD4 の PaddedStore と同じ形・同じ定数）。U3 と U6 が共有する 1 か所。
 *
 * 1. 書く文字を、いつも 1,100 文字以上にそろえる（末尾に空白を足す。`JSON.parse` は末尾の空白を無視する）。
 *    iOS の AsyncStorage は、1,024 文字を超える値を別のファイルに、以下を表（manifest）の中に置く。縮む書きかえが境目をまたぐと、
 *    ファイルを先に消し、表はあとで書くので、途中で止まるとそのキーが「ない」と読まれる（R-01）。いつも超えた長さなら、またがない。
 * 2. 「読めなかった」の印（R-07）。iOS は、ファイルを読めないと、そのキーを表のメモリから取り除き、次の読みはまちがいなしの null になる。
 *    - メモリの印：一度 failed を返したキーは、その起動の間、null を返しても信じず failed にする
 *    - 保存した印（`nekoui.readfail.v1`）：failed を返したら、その場で書く。書き終わるまで、この包みを通るほかの書き込みを待たせる。
 *      次の起動の初めに、ほかのキーの読みより先に読み、印のあるキーの null を信じない
 *    - 印の出口：同じキーの読みが値を返したとき・書き込みが成功したとき（Q-D の A）・取り除いたとき
 * 書き方の誤りで投げない。結果で返す（SD12）。時計は渡された関数だけを使う（Date を使わない。NFR7.4）。
 */
import { PAD_MIN_LENGTH, READFAIL_MARK_KEY } from './constants';
import type { KeyValueStorage } from './keyValueStorage';
import type { LogPort } from './logPort';
import { safe } from './safe';

export type PaddedReadResult =
  | { status: 'ok'; value: string | null }
  | { status: 'failed'; cause: string; reason: 'storage_failed' | 'unreadable_this_launch' | 'suspect_lost' };

export type PaddedWriteResult =
  | { status: 'ok' }
  | { status: 'failed'; cause: string }
  | { status: 'rejected'; reason: 'unreadable_key' };

export type PaddedStore = {
  read(key: string): Promise<PaddedReadResult>;
  /** 文字を、1,100 文字以上にそろえて書く。allowMarked が true のときは、印のあるキーにも書き、成功したら印を外す */
  write(key: string, text: string, options?: { allowMarked?: boolean }): Promise<PaddedWriteResult>;
  remove(key: string): Promise<PaddedWriteResult>;
  /** 印の書き込みが終わるまで待つ（テスト・書き手の列が使う） */
  whenMarksSettled(): Promise<void>;
};

/** 書く文字を、1,100 文字以上にそろえる（Q-A の A。数は 1 か所の定数）。長さは JS の length（UTF-16 の数）で数える */
export function padText(text: string): string {
  return text.length >= PAD_MIN_LENGTH ? text : text + ' '.repeat(PAD_MIN_LENGTH - text.length);
}

type MarkEntry = { since: number; nulls: number };

export function createPaddedStore(
  storage: KeyValueStorage,
  options: { log: LogPort; now?: () => number },
): PaddedStore {
  const { log } = options;
  const now = options.now ?? (() => 0);

  /** この起動で failed を返したキー */
  const suspectThisLaunch = new Set<string>();
  /** 保存した印（キー → 印）。起動の初めに読み、変わるたびに書き直す */
  const savedMarks = new Map<string, MarkEntry>();
  /** この起動で nulls を増やしたキー（起動ごとに 1 回だけ） */
  const nullsCounted = new Set<string>();
  /** 印のキー自体が読めなかった（印が分からない）：この起動の間、すべての null を信じない */
  let marksUnknown = false;
  let marksLoaded: Promise<void> | undefined;
  /** 印の書き込みの順（書き終わるまで、ほかの書き込みを待たせる） */
  let barrier: Promise<void> = Promise.resolve();

  const writeMarks = (): Promise<void> => {
    barrier = barrier.then(async () => {
      const keys: Record<string, MarkEntry> = {};
      for (const [k, v] of savedMarks) keys[k] = v;
      const result = await safe(() => storage.setItem(READFAIL_MARK_KEY, padText(JSON.stringify({ keys }))));
      if (!result.ok) log.emit('mark_write_failed', { cause: result.error }); // メモリの印だけで、その起動を守る
    });
    return barrier;
  };

  const loadMarks = (): Promise<void> => {
    if (marksLoaded) return marksLoaded;
    marksLoaded = (async () => {
      let first = await safe(() => storage.getItem(READFAIL_MARK_KEY));
      if (!first.ok) first = await safe(() => storage.getItem(READFAIL_MARK_KEY)); // 1 回だけ読み直す
      if (!first.ok) {
        marksUnknown = true;
        return;
      }
      if (first.value === null) return;
      try {
        const parsed: unknown = JSON.parse(first.value);
        const keys = typeof parsed === 'object' && parsed !== null ? (parsed as { keys?: unknown }).keys : undefined;
        if (typeof keys === 'object' && keys !== null && !Array.isArray(keys)) {
          for (const k of Object.keys(keys)) {
            const entry = (keys as Record<string, unknown>)[k];
            const since = typeof entry === 'object' && entry !== null ? (entry as { since?: unknown }).since : 0;
            const nulls = typeof entry === 'object' && entry !== null ? (entry as { nulls?: unknown }).nulls : 0;
            savedMarks.set(k, {
              since: typeof since === 'number' && Number.isFinite(since) ? since : 0,
              nulls: typeof nulls === 'number' && Number.isFinite(nulls) && nulls >= 0 ? Math.floor(nulls) : 0,
            });
          }
        }
      } catch {
        // 印の中身が読めない：印が分からないものとして、その起動の間、null を信じない
        marksUnknown = true;
      }
    })();
    return marksLoaded;
  };

  const isMarked = (key: string) => suspectThisLaunch.has(key) || savedMarks.has(key);

  const clearMark = (key: string): Promise<void> | undefined => {
    // 2 つとも消す（片方だけ true のとき、もう片方が残らないように、短絡しない）
    const inMemory = suspectThisLaunch.delete(key);
    const saved = savedMarks.delete(key);
    return inMemory || saved ? writeMarks() : undefined;
  };

  return {
    async read(key) {
      if (key !== READFAIL_MARK_KEY) await loadMarks();
      const result = await safe(() => storage.getItem(key));
      if (!result.ok) {
        suspectThisLaunch.add(key);
        if (key !== READFAIL_MARK_KEY && !savedMarks.has(key)) {
          savedMarks.set(key, { since: now(), nulls: 0 });
          void writeMarks(); // その場で書く。書き終わるまで、ほかの書き込みを待たせる（barrier）
        }
        return { status: 'failed', cause: result.error, reason: 'storage_failed' };
      }
      if (result.value === null) {
        if (key !== READFAIL_MARK_KEY) {
          if (suspectThisLaunch.has(key) || marksUnknown) {
            log.emit('null_distrusted', { key, reason: 'unreadable_this_launch' });
            return { status: 'failed', cause: 'null_after_failed_read', reason: 'unreadable_this_launch' };
          }
          const mark = savedMarks.get(key);
          if (mark) {
            if (!nullsCounted.has(key)) {
              nullsCounted.add(key);
              savedMarks.set(key, { since: mark.since, nulls: mark.nulls + 1 });
              void writeMarks();
            }
            log.emit('null_distrusted', { key, reason: 'suspect_lost' });
            return { status: 'failed', cause: 'null_with_saved_mark', reason: 'suspect_lost' };
          }
        }
        return { status: 'ok', value: null };
      }
      // 値が読めた：印の出口（a）
      if (key !== READFAIL_MARK_KEY) void clearMark(key);
      return { status: 'ok', value: result.value };
    },

    async write(key, text, writeOptions) {
      await barrier;
      if (isMarked(key) && !writeOptions?.allowMarked) return { status: 'rejected', reason: 'unreadable_key' };
      const result = await safe(() => storage.setItem(key, padText(text)));
      if (!result.ok) return { status: 'failed', cause: result.error };
      void clearMark(key); // 書けたら、そのキーの印を外す（Q-D の A：飼い主の保存のあと）
      return { status: 'ok' };
    },

    async remove(key) {
      await barrier;
      const result = await safe(() => storage.removeItem(key));
      if (!result.ok) return { status: 'failed', cause: result.error };
      void clearMark(key);
      return { status: 'ok' };
    },

    whenMarksSettled: () => barrier,
  };
}
