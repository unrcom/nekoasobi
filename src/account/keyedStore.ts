/**
 * U6 保存のキーごとの列（LC7 の U6 の分。SD5・SD6・SD11）。U3 の共有の包み（`src/settings/paddedStore.ts`）の上に載せる。
 *
 * 1 つのキー（`nekoui.account.v1`・`nekoui.pending.v2`・`nekoui.upgrade.v1`）に 1 つの「スロット」を作る。
 * - **キーごとに 1 本の列**：同じキーへの書き込みを 1 つずつ行う。ほかのキーの列は止めない。書くのは、いつも**全体の写し**
 * - **メモリの写しが正**：頼みは、受けたときにメモリの写しに当て、その写しの `write` を並べる。`write` が失敗しても、メモリは戻さない。
 *   失敗のあと `dirty` が残り、次の頼み・`flush` が、全体の写しを書き直す。置きかえられて 1 回にまとまった `write` が失敗したときは、
 *   まとめに入った呼び手の全員に `failed` を返す
 * - 5 種類の頼み：`mutate`（一部だけ変える。期待は、**受けたときに**、メモリの写しに対して確かめる。合わなければ `rejected`・`stale`。
 *   `commit`・`discardOwner`・`discardExcept`・`clearOwner` は、この `mutate`）・`set`（全体を置く）・`reset`（キー全体を初めの値にする。
 *   待っている書き込みを捨て（`superseded_by_reset`）、書いている途中の 1 つは終わるのを待つ。そのあいだの新しい頼みは `reset_pending`）
 * - 読めなかった印のあるキーには、全体の写しを書かない（包みが `unreadable_key` で断る）。`reset` だけは書ける（`allowMarked`）
 * - 投げない。結果で返す（NFR5.10）
 * 時計・乱数・通信・ログの出し口に触れない（ログは、渡された関数だけ）。`AsyncStorage` を直接 import しない。
 */
import type { PaddedStore } from '../settings/paddedStore';

export type SlotWriteResult =
  | { status: 'ok' }
  | { status: 'failed'; cause: string }
  | {
      status: 'rejected';
      reason: 'reset_pending' | 'superseded_by_reset' | 'unreadable_key' | 'marks_unsaved' | 'stale';
    };

export type SlotLoad<T> =
  | { status: 'ok'; value: T | null }
  /** JSON として読めない・形が合わない（中身は返さない） */
  | { status: 'corrupt' }
  | { status: 'failed'; reason: 'storage_failed' | 'unreadable_this_launch' | 'suspect_lost'; cause: string };

/** メモリの写しを受けて、新しい写しか、断る理由（`stale`）を返す。受けたときに 1 回だけ呼ぶ */
export type SlotChange<T> = (current: T) => { next: T } | { rejected: 'stale' };

export type SlotEvent = 'read_failed' | 'read_corrupt' | 'write_failed' | 'write_rejected';

export type KeyedSlot<T> = {
  readonly key: string;
  /** 保存を読む。読めたら、メモリの写しにする（値がなければ、初めの値のまま） */
  load(): Promise<SlotLoad<T>>;
  /** メモリの写し（正） */
  get(): T;
  mutate(change: SlotChange<T>): Promise<SlotWriteResult>;
  set(next: T): Promise<SlotWriteResult>;
  reset(initial: T): Promise<SlotWriteResult>;
  /** `dirty` のとき、全体の写しを 1 回書き直す。書くことがない（`dirty` でない・`reset` 中・印のあるキー）ときは undefined */
  flush(): Promise<SlotWriteResult | undefined>;
  /** 書き込みが失敗した（またはまだ書けていない）写しがある */
  isDirty(): boolean;
  /** 読めなかった印がある（メモリか保存した印）。全体の写しを書けない */
  isBlocked(): boolean;
  /** 保存した印の null の数（印がなければ 0） */
  nulls(): number;
  /** 列の書き込みがすべて終わるまで待つ */
  settled(): Promise<void>;
};

export type KeyedSlotOptions<T> = {
  key: string;
  padded: PaddedStore;
  /** 保存がないとき・読めなかったときの、メモリの初めの写し */
  initial: T;
  /** 読んだ JSON の値を、この形に直す。形が合わなければ undefined（`corrupt` になる） */
  decode: (raw: unknown) => T | undefined;
  /** ログの出し口（任意。投げても結果を変えない） */
  onEvent?: (event: SlotEvent, fields: { key: string; reason?: string }) => void;
};

export function createKeyedSlot<T>(options: KeyedSlotOptions<T>): KeyedSlot<T> {
  const { key, padded, decode } = options;
  const emit = (event: SlotEvent, reason?: string) => {
    try {
      options.onEvent?.(event, { key, reason });
    } catch {
      // ログが失敗しても、結果は変えない
    }
  };

  let memory: T = options.initial;
  let version = 0;
  let dirty = false;
  let resetting = false;
  let inFlight: Promise<void> | undefined;
  let waiting: { waiters: Array<(result: SlotWriteResult) => void> } | undefined;

  const health = () => padded.health().find((h) => h.key === key);

  const writeWhole = async (snapshot: T, allowMarked: boolean): Promise<SlotWriteResult> => {
    let text: string;
    try {
      text = JSON.stringify(snapshot);
    } catch {
      return { status: 'failed', cause: 'encode_failed' };
    }
    const result = await padded.write(key, text, allowMarked ? { allowMarked: true } : undefined);
    if (result.status === 'ok') return { status: 'ok' };
    if (result.status === 'failed') {
      emit('write_failed', result.cause);
      return { status: 'failed', cause: result.cause };
    }
    emit('write_rejected', result.reason);
    return { status: 'rejected', reason: result.reason };
  };

  const drain = async (): Promise<void> => {
    while (waiting) {
      const batch = waiting;
      waiting = undefined;
      const startVersion = version;
      // 書き始めるときの、メモリの最新の写しを書く（待っている間に来た頼みは、この写しに入っている）
      const result = await writeWhole(memory, false);
      if (result.status === 'ok') {
        if (version === startVersion) dirty = false;
      } else {
        dirty = true;
      }
      for (const resolve of batch.waiters) resolve(result);
    }
    inFlight = undefined;
  };

  const enqueue = (): Promise<SlotWriteResult> =>
    new Promise<SlotWriteResult>((resolve) => {
      if (waiting) {
        waiting.waiters.push(resolve); // まだ書き始めていない書き込みがあれば、新しい写しで置きかえる（同じ書き込みにまとまる）
        return;
      }
      waiting = { waiters: [resolve] };
      if (!inFlight) inFlight = drain();
    });

  const self: KeyedSlot<T> = {
    key,

    async load() {
      const read = await padded.read(key);
      if (read.status === 'failed') {
        emit('read_failed', read.reason);
        return { status: 'failed', reason: read.reason, cause: read.cause };
      }
      if (read.value === null) return { status: 'ok', value: null };
      let decoded: T | undefined;
      try {
        decoded = decode(JSON.parse(read.value));
      } catch {
        decoded = undefined;
      }
      if (decoded === undefined) {
        emit('read_corrupt');
        return { status: 'corrupt' };
      }
      memory = decoded;
      version += 1;
      dirty = false;
      return { status: 'ok', value: decoded };
    },

    get: () => memory,

    async mutate(change) {
      if (resetting) return { status: 'rejected', reason: 'reset_pending' };
      let outcome: ReturnType<SlotChange<T>>;
      try {
        outcome = change(memory);
      } catch {
        return { status: 'rejected', reason: 'stale' };
      }
      if ('rejected' in outcome) return { status: 'rejected', reason: outcome.rejected };
      memory = outcome.next;
      version += 1;
      dirty = true;
      return enqueue();
    },

    set(next) {
      return self.mutate(() => ({ next }));
    },

    async reset(initial) {
      if (resetting) return { status: 'rejected', reason: 'reset_pending' };
      resetting = true;
      try {
        // 待っている書き込みを捨てる。書いている途中の 1 つは、終わるのを待つ（割り込まない）
        if (waiting) {
          const dropped = waiting;
          waiting = undefined;
          for (const resolve of dropped.waiters) resolve({ status: 'rejected', reason: 'superseded_by_reset' });
        }
        memory = initial;
        version += 1;
        while (inFlight) await inFlight;
        const result = await writeWhole(initial, true);
        dirty = result.status !== 'ok';
        return result;
      } finally {
        resetting = false; // 失敗しても、すぐ投げても、窓を閉じる
      }
    },

    async flush() {
      if (!dirty || resetting || self.isBlocked()) return undefined;
      return enqueue();
    },

    isDirty: () => dirty,
    isBlocked: () => health() !== undefined,
    nulls: () => health()?.nulls ?? 0,

    async settled() {
      while (inFlight) await inFlight;
      await padded.whenMarksSettled();
    },
  };
  return self;
}
