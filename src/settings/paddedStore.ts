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
 *    - 印の出口：同じキーの読みが値を返したとき・書き込みが成功したとき（Q-D の A）・取り除いたとき・
 *      飼い主の承認のある回復（`acknowledge`。U6 の `acknowledgeLoss`）
 * 書き方の誤りで投げない。結果で返す（SD12）。時計は渡された関数だけを使う（Date を使わない。NFR7.4）。
 *
 * U6 のレビューで足した・直したもの（U3 のレビュー R-01・R-02。U6 の計画 Step 7）：
 * - 書き込み・取り除きは、待ち終わったとき `barrier` が変わっていたら、もう一度待つ（待っている間に印の書き込みが足されても、印が先）
 * - 印のキーが「読めなかった」起動（getItem が失敗）では、前の起動の印を消さない（印を書き直さない。メモリの印だけで守る）。
 *   あとの操作で印のキーが読めたら、読んだ印とメモリの印を合わせて書く。中身が壊れて読めないときは、前の印は失われているので、書き直す
 * - 印を付けるのは、そのキー自身の読みのまちがいだけ。ほかのキーのまちがいだと分かる読みでは付けない（R-15）
 * - 足したもの：`health`・`hasUnsavedMarks`・`ensureMarkKey`（空の印を最初に作る。呼ぶのは U6 だけ）・`acknowledge`
 */
import { PAD_MIN_LENGTH, READFAIL_MARK_KEY } from './constants';
import type { KeyValueStorage } from './keyValueStorage';
import type { LogPort } from './logPort';
import { errorName, safe } from './safe';

export type PaddedReadResult =
  | { status: 'ok'; value: string | null }
  | { status: 'failed'; cause: string; reason: 'storage_failed' | 'unreadable_this_launch' | 'suspect_lost' };

export type PaddedWriteResult =
  | { status: 'ok' }
  | { status: 'failed'; cause: string }
  | { status: 'rejected'; reason: 'unreadable_key' | 'marks_unsaved' };

/** 印の付いたキー 1 つの様子（`health`）。`onDisk`：保存した印にそのキーが載っている */
export type MarkHealth = { key: string; nulls: number; since: number; onDisk: boolean };

export type PaddedStore = {
  read(key: string): Promise<PaddedReadResult>;
  /**
   * 文字を、1,100 文字以上にそろえて書く。allowMarked が true のときは、印のあるキーにも書き、成功したら印を外す。
   * 印が保存できていない間は、この起動で読めた・書けたキー（ファイルにあると分かっているキー）の上書きだけ通す。
   * 新しいキーの最初の書き込みは断る（`marks_unsaved`。表をディスクに書くため。GR13-d (2)）
   */
  write(key: string, text: string, options?: { allowMarked?: boolean }): Promise<PaddedWriteResult>;
  /**
   * キーを取り除く。印が保存できていない間（`hasUnsavedMarks()`）は断る（`marks_unsaved`）：取り除きは表をディスクに書き、
   * 読めなかったキーを抜いた表が、印より先に残るため（GR13-d (2)。U3 のレビュー 2 回目の R-02）
   */
  remove(key: string): Promise<PaddedWriteResult>;
  /** 印の書き込みが終わるまで待つ（テスト・書き手の列が使う） */
  whenMarksSettled(): Promise<void>;
  /** 印の付いたキー（メモリの印と保存した印）と、null の数（保存した印の数。起動ごとに 1 ずつ） */
  health(): MarkHealth[];
  /** 印がメモリにしかないキーがある（保存した印に載っていない）か、印のキーが読めていない。表を変える頼みを次の起動に回す目安（GR13-d (2)） */
  hasUnsavedMarks(): boolean;
  /**
   * 印のキーがまだないとき、空の印を 1,100 文字にそろえて作る（GR13-d (1)。あとの印の書き込みが表を変えない。`:639` の条件）。
   * 起動の初めに 1 回呼ぶのは U6 だけ（U3 の store は呼ばない）。印のキーが読めていないときは、何もしない。
   */
  ensureMarkKey(): Promise<{ status: 'ok'; created: boolean } | { status: 'failed'; cause: string }>;
  /** 飼い主の承認のある回復：そのキーの印（メモリと保存）を外す。印の書き込みに失敗したら、印は残る */
  acknowledge(key: string): Promise<{ status: 'ok'; cleared: boolean } | { status: 'failed'; cause: string }>;
};

/** 書く文字を、1,100 文字以上にそろえる（Q-A の A。数は 1 か所の定数）。長さは JS の length（UTF-16 の数）で数える */
export function padText(text: string): string {
  return text.length >= PAD_MIN_LENGTH ? text : text + ' '.repeat(PAD_MIN_LENGTH - text.length);
}

type MarkEntry = { since: number; nulls: number };

type RawRead = { ok: true; value: string | null } | { ok: false; error: string; foreignKey: boolean };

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
  /** 保存した印のキーに載っていると分かっているキー（読んだか、書けたあと） */
  let diskKeys = new Set<string>();
  /** この起動で、値が読めた・書けたキー（ファイルにあると分かっている。ファイルへの上書きは、表を書かない） */
  const knownInFile = new Set<string>();
  /** 印のキーが読めない間に、印を外したキー（あとで印のキーが読めても、戻さない） */
  const clearedWhileUnreadable = new Set<string>();
  /** この起動で nulls を増やしたキー（起動ごとに 1 回だけ） */
  const nullsCounted = new Set<string>();
  /** 印が分からない（印のキーが読めない・中身が壊れている）：この起動の間、すべての null を信じない */
  let marksUnknown = false;
  /**
   * 印のキーに書いてよいか。印のキーの getItem が失敗した起動は false（前の起動の印を、消さないため。R-02）。
   * 中身が壊れて読めないときは、前の印は失われているので true（書き直して、直す）。
   */
  let marksCanWrite = true;
  let markKeyPresent = false;
  let marksLoaded: Promise<void> | undefined;
  let retrying: Promise<void> | undefined;
  /** 印の書き込みの順（書き終わるまで、ほかの書き込みを待たせる） */
  let barrier: Promise<void> = Promise.resolve();

  const writeMarks = (): Promise<boolean> => {
    const run = barrier.then(async (): Promise<boolean> => {
      if (!marksCanWrite) {
        // 印のキーが読めていない：前の起動の印を消さないため、書かない。メモリの印だけで、その起動を守る（R-02）
        log.emit('mark_write_failed', { cause: 'marks_unreadable' });
        return false;
      }
      const keys: Record<string, MarkEntry> = {};
      for (const [k, v] of savedMarks) keys[k] = v;
      const result = await safe(() => storage.setItem(READFAIL_MARK_KEY, padText(JSON.stringify({ keys }))));
      if (!result.ok) {
        log.emit('mark_write_failed', { cause: result.error }); // メモリの印だけで、その起動を守る
        return false;
      }
      diskKeys = new Set(Object.keys(keys));
      return true;
    });
    barrier = run.then(() => undefined);
    return run;
  };

  /** 読んだ印の中身を、メモリの印に合わせる。壊れて読めなかったときは false */
  const mergeDiskMarks = (value: string): boolean => {
    try {
      const parsed: unknown = JSON.parse(value);
      const keys = typeof parsed === 'object' && parsed !== null ? (parsed as { keys?: unknown }).keys : undefined;
      const onDisk = new Set<string>();
      if (typeof keys === 'object' && keys !== null && !Array.isArray(keys)) {
        for (const k of Object.keys(keys)) {
          onDisk.add(k);
          if (clearedWhileUnreadable.has(k)) continue; // 印のキーが読めない間に外した印は、戻さない
          if (savedMarks.has(k)) continue; // この起動で付けた印（メモリ）を、読んだ印で書きかえない
          const entry = (keys as Record<string, unknown>)[k];
          const since = typeof entry === 'object' && entry !== null ? (entry as { since?: unknown }).since : 0;
          const nulls = typeof entry === 'object' && entry !== null ? (entry as { nulls?: unknown }).nulls : 0;
          savedMarks.set(k, {
            since: typeof since === 'number' && Number.isFinite(since) ? since : 0,
            nulls: typeof nulls === 'number' && Number.isFinite(nulls) && nulls >= 0 ? Math.floor(nulls) : 0,
          });
        }
      }
      diskKeys = onDisk;
      return true;
    } catch {
      return false;
    }
  };

  const loadMarks = (): Promise<void> => {
    if (marksLoaded) return marksLoaded;
    marksLoaded = (async () => {
      let first = await safe(() => storage.getItem(READFAIL_MARK_KEY));
      let failedOnce = false;
      if (!first.ok) {
        failedOnce = true;
        first = await safe(() => storage.getItem(READFAIL_MARK_KEY)); // 1 回だけ読み直す
      }
      // 1 回でもまちがいを返したあとの null は、「印がない」と読まない。iOS は、ファイルを読めないと、そのキーを表のメモリから
      // 取り除き、2 回目以降は、まちがいなしの null を返す（U3 のレビュー 2 回目の R-02）。値が読めたときだけ、読めたとみる
      if (!first.ok || (failedOnce && first.value === null)) {
        // 印が分からない：この起動の間、すべての null を信じない。前の起動の印を消さないよう、印は書かない（R-02）
        marksUnknown = true;
        marksCanWrite = false;
        return;
      }
      if (first.value === null) return;
      markKeyPresent = true;
      if (!mergeDiskMarks(first.value)) {
        // 中身が壊れて読めない：前の印は失われている。この起動の間は null を信じず、新しい印を書いて直す（R-16）
        marksUnknown = true;
        void writeMarks();
      }
    })();
    return marksLoaded;
  };

  /**
   * 印のキーが読めなかった起動で、あとの操作のたびに 1 回だけ読み直す。**値が読めたときだけ**、読んだ印とメモリの印を合わせて書く
   * （まちがい・null は、読めたとみない。iOS は、まちがいのあとの null を返し続ける）。
   */
  const retryMarksIfUnreadable = (): Promise<void> => {
    if (marksCanWrite) return Promise.resolve();
    retrying ??= (async () => {
      const again = await safe(() => storage.getItem(READFAIL_MARK_KEY));
      if (!again.ok || again.value === null) return;
      marksCanWrite = true;
      markKeyPresent = true;
      let repair = false;
      if (mergeDiskMarks(again.value)) {
        marksUnknown = false;
      } else {
        marksUnknown = true; // 壊れている：この起動の間は信じない。書き直して直す
        repair = true;
      }
      for (const k of suspectThisLaunch) {
        if (!savedMarks.has(k) && !clearedWhileUnreadable.has(k)) savedMarks.set(k, { since: now(), nulls: 0 });
      }
      const needsWrite =
        repair ||
        [...savedMarks.keys()].some((k) => !diskKeys.has(k)) ||
        [...diskKeys].some((k) => !savedMarks.has(k));
      clearedWhileUnreadable.clear();
      if (needsWrite) void writeMarks();
    })().finally(() => {
      retrying = undefined;
    });
    return retrying;
  };

  const touchMarks = async (): Promise<void> => {
    const firstTouch = !marksLoaded;
    await loadMarks();
    if (!firstTouch) await retryMarksIfUnreadable();
  };

  /** 待ち終わったとき `barrier` が変わっていたら、もう一度待つ（待っている間に、印の書き込みが足されることがある。R-01） */
  const waitBarrier = async (): Promise<void> => {
    let seen: Promise<void>;
    do {
      seen = barrier;
      await seen;
    } while (seen !== barrier);
  };

  const isMarked = (key: string) => suspectThisLaunch.has(key) || savedMarks.has(key);

  const clearMark = (key: string): Promise<boolean> | undefined => {
    // 印のキーが読めない間は、保存した印に何が載っているか分からない。外したことを覚えておき、あとで合わせるときに戻さない
    if (!marksCanWrite) {
      clearedWhileUnreadable.add(key);
      suspectThisLaunch.delete(key);
      savedMarks.delete(key);
      return undefined;
    }
    // 2 つとも消す（片方だけ true のとき、もう片方が残らないように、短絡しない）
    const inMemory = suspectThisLaunch.delete(key);
    const saved = savedMarks.delete(key);
    return inMemory || saved ? writeMarks() : undefined;
  };

  /** 印がメモリにしかないキーがある（保存した印に載っていない）か、印のキーが読めていない */
  const hasUnsaved = (): boolean => {
    if (!marksCanWrite) return true;
    const keys = new Set<string>([...suspectThisLaunch, ...savedMarks.keys()]);
    for (const key of keys) if (!diskKeys.has(key)) return true;
    return false;
  };

  const readRaw = async (key: string): Promise<RawRead> => {
    try {
      return { ok: true, value: await storage.getItem(key) };
    } catch (e) {
      // ほかのキーの読みのまちがい（表の読みなど）と分かるときは、このキーに印を付けない（R-15）
      const reportedKey = typeof e === 'object' && e !== null ? (e as { key?: unknown }).key : undefined;
      return { ok: false, error: errorName(e), foreignKey: typeof reportedKey === 'string' && reportedKey !== key };
    }
  };

  return {
    async read(key) {
      if (key !== READFAIL_MARK_KEY) await touchMarks();
      const result = await readRaw(key);
      if (!result.ok) {
        if (key !== READFAIL_MARK_KEY && result.foreignKey) {
          // 保存した印は付けない。その起動の間だけ、メモリの印に入れる（読み直しの null を信じない）
          suspectThisLaunch.add(key);
          log.emit('null_distrusted', { key, reason: 'foreign_key_error' });
          return { status: 'failed', cause: result.error, reason: 'storage_failed' };
        }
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
      // 値が読めた：印の出口（a）。ファイルにあると分かったキー（上書きは、表を書かない）
      if (key !== READFAIL_MARK_KEY) {
        knownInFile.add(key);
        void clearMark(key);
      }
      return { status: 'ok', value: result.value };
    },

    async write(key, text, writeOptions) {
      await touchMarks();
      // 待ち終わったとき `barrier` が変わっていたら、もう一度待つ。輪を抜けてから `setItem` を呼ぶまでに、`await` を置かない（R-01）
      for (;;) {
        const seen = barrier;
        await seen;
        if (seen === barrier) break;
      }
      if (isMarked(key) && !writeOptions?.allowMarked) return { status: 'rejected', reason: 'unreadable_key' };
      // 印が保存できていない間、新しいキーの最初の書き込みは、表をディスクに書く。読めなかったキーを抜いた表が、印より先に残らないよう断る
      if (!knownInFile.has(key) && hasUnsaved()) return { status: 'rejected', reason: 'marks_unsaved' };
      const result = await safe(() => storage.setItem(key, padText(text)));
      if (!result.ok) return { status: 'failed', cause: result.error };
      knownInFile.add(key);
      void clearMark(key); // 書けたら、そのキーの印を外す（Q-D の A：飼い主の保存のあと）
      return { status: 'ok' };
    },

    async remove(key) {
      await touchMarks();
      for (;;) {
        const seen = barrier;
        await seen;
        if (seen === barrier) break;
      }
      // 取り除きは、表をディスクに書く。印が保存できていない間は断る
      if (hasUnsaved()) return { status: 'rejected', reason: 'marks_unsaved' };
      const result = await safe(() => storage.removeItem(key));
      if (!result.ok) return { status: 'failed', cause: result.error };
      knownInFile.delete(key);
      void clearMark(key);
      return { status: 'ok' };
    },

    whenMarksSettled: () => barrier,

    health() {
      const keys = new Set<string>([...suspectThisLaunch, ...savedMarks.keys()]);
      return [...keys].map((key) => {
        const mark = savedMarks.get(key);
        return { key, nulls: mark?.nulls ?? 0, since: mark?.since ?? 0, onDisk: diskKeys.has(key) };
      });
    },

    hasUnsavedMarks: hasUnsaved,

    async ensureMarkKey() {
      await loadMarks();
      await waitBarrier();
      if (markKeyPresent || !marksCanWrite) return { status: 'ok', created: false };
      const wrote = await writeMarks();
      if (!wrote) return { status: 'failed', cause: 'mark_write_failed' };
      markKeyPresent = true;
      return { status: 'ok', created: true };
    },

    async acknowledge(key) {
      await touchMarks();
      await waitBarrier();
      // 印のキーが読めていない起動は、保存した印に何が載っているか分からない。外せたと言えないので、印を残す
      if (!marksCanWrite) return { status: 'failed', cause: 'marks_unreadable' };
      const hadMemory = suspectThisLaunch.delete(key);
      const previous = savedMarks.get(key);
      savedMarks.delete(key);
      if (!hadMemory && !previous) return { status: 'ok', cleared: false };
      if (diskKeys.has(key)) {
        const wrote = await writeMarks();
        if (!wrote) {
          // 印は残る（承認があっても、保存した印を外せなかった）
          if (hadMemory) suspectThisLaunch.add(key);
          if (previous) savedMarks.set(key, previous);
          return { status: 'failed', cause: 'mark_write_failed' };
        }
      }
      nullsCounted.delete(key);
      return { status: 'ok', cleared: true };
    },
  };
}
