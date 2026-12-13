/**
 * U6 RecordSync（LC2。SD4・SD5・SD11・SD12・BR3.1〜BR3.8）：送れていない記録を端末に置いて、送る。記録の列（`nekoui.pending.v2`）を書くのはここだけ。
 *
 * - **遊びの終わり（`saveRecord`）**：先に端末に書き（BR3.1）、そのあと 1 回送ってみて、`sent`・`kept`・`failed`・`discarded` を返す。**書き込みは、
 *   走っている送り直しの通信の待ちの後ろに並ばない**（C7。書き込みの列は、保存だけ。通信は別の列）。返事の前に、`recordState` を更新する（C3）
 * - **送る相手**：持ち主（`ownerUserId`）が、今のセッションの userId と同じときだけ（BR3.2）。持ち主が空の記録は、`assignOwner` で入るまで置く。
 *   送る頼みの中身は、表の列の許可の一覧だけ（`toRecordRow`。`...record` で写さない。NFR1.1）
 * - **送れたら端末から消す**のは、サーバーが受けたと分かったとき（ok・同じ clientId がもうある）だけ。返事が来ないときは置き、送り直しても 2 件にならない
 * - **送り直し**：通信が戻ったとき・30 秒ごと（`startAutoRetry`）・「再試行」（`retry`）。続けて 3 回失敗したら「保存できていない」。最初の 1 回の失敗と、
 *   通信がなくて（使えるセッションがなくて）送らなかったときは、数えない（BR3.3）
 * - **読めなかった記録のキー**：全体の写しを書かない。メモリにだけ置き（`unsaved`）、送ってみて結果を返す（送れなければ `failed`。`kept` にしない）。
 *   次の機会に読み直し、読めたら、ディスクとメモリを clientId で合わせて、そのとき初めて全体の写しを書く。一部を捨てる頼みは、そのとき実行する
 * - **捨てる道は 4 つだけ**（NFR5.3）：`device_deleted`（`discardAll`。`reset`）・`account_gone`（`discardAll`）・`expired_hold`（`discardOwner`）・`legacy_v1`。
 *   `discardAll` は、**対象のアカウントの記録と持ち主なしの記録だけ**を捨てる（U5。BR3.4・BR3.5・NFR4.6。ほかのアカウントの記録は残す）。
 *   見える記録の決め（数・一覧。BR3.2）は `isVisibleRecord`・`summarizeVisible`、捨てる範囲は `inDiscardScope`（1 か所ずつ）
 *   上限・network・server_error・not_authenticated・知らない返事・保存のまちがいでは、捨てない。捨てた持ち主は「閉じた持ち主」にし、
 *   AccountService が持ち主を変えるまで、その持ち主の記録は書かずに `discarded`
 * - `account_gone`（決まった「アカウントがない」。BR3.8）：残りを送らず、AccountService に知らせる（記録を捨てるのは AccountService の頼み）
 * 保存は、U3 の共有の包み（`padded`）を通す。AccountService を import しない（`SessionProvider` は、組み立てが渡す）。時計・タイマーは渡されたものだけ。
 * - **仮の記録（`saveDraft`。B-10・0.3.1）**：遊びが後ろに回ったとき、遊びが続くかもしれないので、先に `draft: true` の印を付けて端末に置く。
 *   **送らない**（`attempt` の先頭で止める。サーバーは、先に入った行を残す）。同じ clientId の `saveRecord` が置き換えて本物にする。
 *   置き換えが来ないまま次の起動になったら、`init`・`reconcile`・`flushOwned` が、「この起動で書いた仮（`liveDraftId`）以外」の印を外す
 *   （本物として送る）。一覧・件数には出さない
 */
import type { NewRecord, PlayRecord } from '../domain/records';
import type { PaddedStore } from '../settings/paddedStore';
import { createKeyedSlot } from './keyedStore';
import type { SlotWriteResult } from './keyedStore';
import type { AccountLogPort } from './logPort';
import type { ClockPort, NetPort, RecordRow, RecordTablePort, SessionProvider, TimerPort } from './ports';
import { LEGACY_PENDING_KEY_V1, MAX_RETRY_FAILURES, PENDING_KEY_V2, RETRY_INTERVAL_MS } from './policy';
import { mapTable } from './replyMapper';
import type { TableReply } from './replyMapper';
import type {
  DiscardReason,
  ListRecordsResult,
  ListedRecord,
  OwnerState,
  PendingStatus,
  RecordState,
  RecordSync,
  RecordSyncEvent,
} from './recordSyncTypes';
import type { PendingRecord, SaveResult } from './types';

export type RecordSyncDeps = {
  padded: PaddedStore;
  session: SessionProvider;
  table: RecordTablePort;
  net: NetPort;
  clock: ClockPort;
  timer: TimerPort;
  log: AccountLogPort;
  /** 記録の表を 1 回に読む件数（API の上限。初めは 1,000）。続きは、返った行がこれより少なくなるまで読む（NFR5.15） */
  pageSize?: number;
};

export type RecordSyncService = RecordSync & {
  /** 保存を読む。何度呼んでも 1 回だけ読む（`saveRecord` などが、先に呼ぶ） */
  init(): Promise<void>;
  /**
   * 30 秒ごとの送り直しを始める。止める関数を返す。
   * `onTick`（任意）：毎回、送り直し（`retry`）が終わったあとに 1 回呼ぶ（止めたあとは呼ばない。投げても、送り直しは続く）。
   * U7 が、片付けを止めている間（`cleanupPending`）に、同じ 30 秒の拍で `reread` を呼ぶのに使う（時計を U7 に置かないため。U7 のレビュー R-01 の続き）。
   */
  startAutoRetry(onTick?: () => void): () => void;
};

const STATE_MEMORY = 20;
const DEFAULT_PAGE_SIZE = 1000;

/**
 * 送る 1 行を、列を 1 つずつ書いて作る（許可の一覧の外の項目は入らない。`cameraUsed` → `camera_used`）。
 * `user_id` には、記録の持ち主（`ownerUserId`）を入れる（U5・BR3.11・NFR6.16）：送る時のログインの持ち主と食い違えば、サーバーが断る
 * （ログアウトのあと入り直す間に、元のアカウントの送りが重なっても、新しいアカウントの記録として登録されない）。持ち主のない記録には入れない（送らない道を通る）
 */
export function toRecordRow(record: PendingRecord): RecordRow {
  const row: RecordRow = {
    ...(record.ownerUserId ? { user_id: record.ownerUserId } : {}),
    client_id: record.clientId,
    played_at: record.playedAt,
    duration_ms: record.durationMs,
    elapsed_ms: record.elapsedMs ?? null,
    camera_used: record.cameraUsed ?? null,
    cat_duration_ms: record.catDurationMs ?? null,
    human_duration_ms: record.humanDurationMs ?? null,
  };
  if (record.tapCount !== undefined) row.tap_count = record.tapCount;
  if (record.hitCounts !== undefined) row.hit_counts = record.hitCounts;
  if (record.cappedAtMinutes !== undefined) row.capped_at_minutes = record.cappedAtMinutes;
  return row;
}

function decodeRecords(raw: unknown): PendingRecord[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  for (const r of raw as Array<Partial<PendingRecord> | null>) {
    if (
      !r ||
      typeof r.clientId !== 'string' ||
      typeof r.playedAt !== 'string' ||
      typeof r.durationMs !== 'number' ||
      typeof r.failures !== 'number' ||
      (r.ownerUserId !== undefined && typeof r.ownerUserId !== 'string')
    ) {
      return undefined;
    }
  }
  return raw as PendingRecord[];
}

/** 端末の記録を、一覧に足す形にする（サーバーの行と同じ型。メモは、まだない） */
function toPlayRecord(r: PendingRecord): PlayRecord {
  return {
    id: r.clientId,
    clientId: r.clientId,
    playedAt: r.playedAt,
    durationMs: r.durationMs,
    elapsedMs: r.elapsedMs ?? null,
    cameraUsed: r.cameraUsed ?? null,
    catDurationMs: r.catDurationMs ?? 0,
    humanDurationMs: r.humanDurationMs ?? 0,
    isLegacyRecord: false,
    tapCount: r.tapCount ?? 0,
    hitCounts: r.hitCounts ?? {},
    cappedAtMinutes: r.cappedAtMinutes ?? null,
    memo: null,
  };
}

/** 遊んだ時刻の新しい順。同じなら、clientId の文字の番号の大きい順（U5 の RET-300 の読み方） */
function newestFirst(a: PlayRecord, b: PlayRecord): number {
  const t = Date.parse(b.playedAt) - Date.parse(a.playedAt);
  if (t !== 0 && !Number.isNaN(t)) return t;
  return a.clientId < b.clientId ? 1 : a.clientId > b.clientId ? -1 : 0;
}

/**
 * 見える記録（U5。BR3.2・NFR8.3。1 か所の決め）：仮でなく、かつ、持ち主がない、または、今の持ち主と同じ記録。
 * 今の持ち主がいない（S0。`ownerUserId` が空）ときは、持ち主なしの記録だけが見える。数・一覧は、みなこの決めを読む。
 * 「消す」「消えていた」の捨てる範囲は、この決めでなく、対象のアカウントの userId で決める（NFR4.6。`inDiscardScope`）。
 */
export function isVisibleRecord(record: PendingRecord, ownerUserId: string | undefined): boolean {
  if (record.draft) return false;
  const recordOwner = record.ownerUserId;
  return !recordOwner || recordOwner === ownerUserId;
}

/** 見える記録の数と、送り直しが続けて失敗している記録があるか。記録 1 件につき 1 回見る、1 回の走査（NFR1.2） */
export function summarizeVisible(records: readonly PendingRecord[], ownerUserId: string | undefined): { count: number; hasFailed: boolean } {
  let count = 0;
  let hasFailed = false;
  for (const record of records) {
    if (!isVisibleRecord(record, ownerUserId)) continue;
    count += 1;
    if (record.failures >= MAX_RETRY_FAILURES) hasFailed = true;
  }
  return { count, hasFailed };
}

/** 捨てる範囲（NFR4.6・BR3.4・BR3.5）：対象のアカウント（`userId`）の記録と、持ち主なしの記録。ほかのアカウントの記録は入れない。`userId` がなければ、持ち主なしだけ */
export function inDiscardScope(record: PendingRecord, userId: string | undefined): boolean {
  return !record.ownerUserId || (userId !== undefined && record.ownerUserId === userId);
}

type Attempt = 'sent' | 'kept' | 'failed' | 'gone';

export function createRecordSync(deps: RecordSyncDeps): RecordSyncService {
  const { padded, session, table, net, timer, log } = deps;
  const pageSize = deps.pageSize ?? DEFAULT_PAGE_SIZE;

  const slot = createKeyedSlot<PendingRecord[]>({
    key: PENDING_KEY_V2,
    padded,
    initial: [],
    decode: decodeRecords,
    onEvent: (event, fields) => {
      if (event === 'read_failed') log.emitWhileFailing('records_read_failed', fields.reason ?? 'read', { reason: fields.reason });
      else if (event === 'read_corrupt') log.emitOnce('records_corrupt', 'load');
      else if (event === 'write_failed') log.emitWhileFailing('records_write_failed', fields.reason ?? 'write', { cause: fields.reason });
    },
  });

  let loadState: 'unloaded' | 'ok' | 'failed' | 'corrupt' = 'unloaded';
  /** 保存のキーを読めない間に受けた記録（メモリにだけある。全体の写しは書かない） */
  let volatile: PendingRecord[] = [];
  let owner: OwnerState = { accepting: true };
  const closed = new Set<string>();
  const states = new Map<string, RecordState>();
  const listeners = new Set<(event: RecordSyncEvent) => void>();
  const goneListeners = new Set<(userId: string | undefined) => void>();
  /** 読めなかった間に頼まれた、一部を捨てる頼み（読めたあとに実行する） */
  let deferred: Array<() => Promise<void>> = [];
  let initPromise: Promise<void> | undefined;
  /** 通信の列（保存の列とは別。C7） */
  let sending: Promise<unknown> = Promise.resolve();

  const all = (): PendingRecord[] => (loadState === 'ok' ? slot.get() : volatile);
  /** この起動で書いた仮の clientId（遊びの途中の仮。起動のときに印を外さない）。本物に置き換わったら空にする */
  let liveDraftId: string | undefined;

  /**
   * 数と失敗の印は、「見える記録」（`isVisibleRecord`。BR3.2）だけで数える（BR3.3）。仮の記録・ほかのアカウントの記録は入れない。
   * `blocked`（記録のキーが読めなかった印）は、持ち主に関係なく、いまのまま
   */
  const status = (): PendingStatus => {
    const { count, hasFailed } = summarizeVisible(all(), owner.userId);
    return { count, hasFailed, blocked: loadState !== 'ok' || slot.isBlocked() };
  };

  const emit = (extra: { clientId?: string; state?: RecordState } = {}) => {
    const event: RecordSyncEvent = { ...extra, status: status() };
    for (const l of [...listeners]) {
      try {
        l(event);
      } catch {
        // 聞き手が失敗しても、結果は変えない
      }
    }
  };

  const setState = (clientId: string, next: RecordState) => {
    const prev = states.get(clientId);
    if (prev === 'sent' || prev === 'discarded') return; // 変わらない（C2）
    states.delete(clientId);
    states.set(clientId, next);
    while (states.size > STATE_MEMORY) states.delete(states.keys().next().value as string);
    emit({ clientId, state: next });
  };

  /** 記録の列を変える。読めている間は保存の列（メモリが正）。読めない間は、メモリの写しだけ */
  const mutateRecords = async (change: (current: PendingRecord[]) => PendingRecord[]): Promise<SlotWriteResult | 'volatile'> => {
    if (loadState === 'ok') return slot.mutate((cur) => ({ next: change(cur) }));
    volatile = change(volatile);
    return 'volatile';
  };

  /**
   * 前の起動で置かれた仮（この起動で書いた仮ではないもの）の印を外す。仮のままの遊びは、もう続かないので、本物の記録として送る。
   * 印を外す記録がなければ、書かない。読めている間だけ行う（読めない間は、ディスクの仮が見えない）
   */
  const promoteStaleDrafts = async (): Promise<void> => {
    if (loadState !== 'ok') return;
    if (!all().some((r) => r.draft && r.clientId !== liveDraftId)) return;
    await mutateRecords((cur) =>
      cur.map((r) => {
        if (!r.draft || r.clientId === liveDraftId) return r;
        const { draft: _draft, ...rest } = r;
        return rest;
      }),
    );
  };

  const init = async (): Promise<void> => {
    const read = await slot.load();
    if (read.status === 'ok') loadState = 'ok';
    else if (read.status === 'corrupt') loadState = 'corrupt'; // 触らない（上書きしない）。次の機会に読み直す
    else loadState = 'failed';
    await promoteStaleDrafts();
    emit();
  };
  const ensureLoaded = (): Promise<void> => (initPromise ??= init());

  /** 読めなかったとき、次の機会に読み直し、読めたら、ディスクとメモリを clientId で合わせて、そのとき初めて全体の写しを書く */
  const reconcile = async (): Promise<void> => {
    if (loadState === 'ok') return;
    const read = await slot.load();
    if (read.status !== 'ok') return; // まだ読めない
    const disk = read.value ?? [];
    const known = new Set(disk.map((r) => r.clientId));
    const merged = [...disk, ...volatile.filter((r) => !known.has(r.clientId))];
    const hadVolatile = volatile.map((r) => r.clientId);
    loadState = 'ok';
    volatile = [];
    await slot.mutate(() => ({ next: merged }));
    await promoteStaleDrafts();
    for (const id of hadVolatile) if (states.get(id) === 'unsaved') states.set(id, 'kept');
    const pendingDiscards = deferred;
    deferred = [];
    for (const run of pendingDiscards) await run();
    emit();
  };

  const record = (clientId: string): PendingRecord | undefined => all().find((r) => r.clientId === clientId);

  /** `ownerUserId` は、送った記録の持ち主（U5。知らせを出した時点の今の持ち主ではない。受け手が、今のアカウントと比べる） */
  const handleGone = (ownerUserId: string | undefined): 'gone' => {
    for (const l of [...goneListeners]) {
      try {
        l(ownerUserId);
      } catch {
        // 知らせの先が失敗しても、結果は変えない
      }
    }
    return 'gone';
  };

  const insertOnce = async (rec: PendingRecord): Promise<ReturnType<typeof mapTable>> => {
    let reply: TableReply;
    try {
      reply = await table.insert(toRecordRow(rec));
    } catch {
      reply = { type: 'no_reply' };
    }
    return mapTable('insert', reply);
  };

  /** 1 件を送ってみる（通信の列の中で呼ぶ） */
  const attempt = async (rec: PendingRecord): Promise<Attempt> => {
    if (rec.draft) return 'kept'; // 仮の記録は送らない（本物になるまで。B-10）。失敗に数えない
    if (!rec.ownerUserId || rec.ownerUserId !== owner.userId) return 'kept'; // 持ち主が今のアカウントのときだけ送る（BR3.2）
    if (!(await net.isOnline())) return 'kept'; // 通信がなくて送らなかった：失敗に数えない
    const usable = await session.getUsable(false);
    if (usable.type === 'gone') return handleGone(rec.ownerUserId);
    if (usable.type === 'ambiguous') {
      const diagnosis = await session.diagnose();
      return diagnosis === 'gone' ? handleGone(rec.ownerUserId) : 'kept';
    }
    if (usable.type !== 'fresh') return 'kept'; // セッションなし・一時のまちがい：置いたまま（失敗に数えない）
    if (usable.userId !== rec.ownerUserId) return 'kept'; // 食い違い：どちらの持ち主の記録も、ほかのアカウントへ送らない
    let mapped = await insertOnce(rec);
    if (mapped.type === 'kind' && mapped.kind === 'not_authenticated') {
      const again = await session.getUsable(true); // 1 回だけ新しくしてやり直す
      if (again.type === 'fresh' && again.userId === rec.ownerUserId) mapped = await insertOnce(rec);
      if (mapped.type === 'kind' && mapped.kind === 'not_authenticated') {
        const diagnosis = await session.diagnose();
        return diagnosis === 'gone' ? handleGone(rec.ownerUserId) : 'kept'; // ログインの情報が使えない・一時のまちがい：記録は残す
      }
    }
    if (mapped.type === 'ok') return 'sent';
    if (mapped.type === 'gone') return handleGone(rec.ownerUserId);
    if (mapped.warn) log.emitOnce('unexpected_reply', `table:${mapped.warn.status ?? ''}`, { kind: 'table', status: mapped.warn.status });
    log.emitThrottled('send_failed', 'send', 10 * 60 * 1000, { kind: mapped.type === 'kind' ? mapped.kind : mapped.type });
    return 'failed';
  };

  const runSend = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = sending.then(fn, fn);
    sending = next.catch(() => undefined);
    return next;
  };

  const removeRecord = async (clientId: string): Promise<void> => {
    await mutateRecords((cur) => cur.filter((r) => r.clientId !== clientId));
  };

  const bumpFailure = async (clientId: string): Promise<void> => {
    await mutateRecords((cur) => cur.map((r) => (r.clientId === clientId ? { ...r, failures: r.failures + 1 } : r)));
  };

  /** 閉じた持ち主：AccountService が持ち主を変えるまで、その持ち主の記録は書かずに discarded */
  const close = (ids: Array<string | undefined>) => {
    for (const id of ids) if (id) closed.add(id);
  };

  const self: RecordSyncService = {
    init: ensureLoaded,

    async saveRecord(input: NewRecord): Promise<SaveResult> {
      const id = input.clientId;
      try {
        await ensureLoaded();
        if (!owner.accepting || (owner.userId !== undefined && closed.has(owner.userId))) {
          setState(id, 'discarded');
          return { clientId: id, outcome: 'discarded' };
        }
        const entry: PendingRecord = { ...input, ownerUserId: owner.userId, failures: 0 }; // 仮の印は付けない（同じ clientId の仮を、本物に置き換える）
        if (liveDraftId === id) liveDraftId = undefined;
        setState(id, loadState === 'ok' ? 'kept' : 'unsaved'); // 返事の前に、記録の様子を更新する（C3）
        const written = await mutateRecords((cur) => [...cur.filter((r) => r.clientId !== id), entry]);
        if (written !== 'volatile' && written.status === 'rejected' && written.reason === 'reset_pending') {
          setState(id, 'discarded'); // 消す・捨てる列が待っている：書かず、discarded（C6）
          return { clientId: id, outcome: 'discarded' };
        }
        const persisted = written !== 'volatile' && written.status === 'ok';
        if (!persisted) setState(id, 'unsaved'); // メモリにだけある（読めなかった印のキー・書けなかった）
        const result = await runSend(async () => {
          const current = record(id);
          return current ? attempt(current) : 'kept';
        });
        if (result === 'sent') {
          await removeRecord(id);
          setState(id, 'sent');
          return { clientId: id, outcome: 'sent' };
        }
        if (result === 'gone') {
          setState(id, 'discarded');
          return { clientId: id, outcome: 'discarded' };
        }
        // 送れなかった：端末に置いた（kept）。メモリにしかないときは failed（kept にしない）
        if (!persisted) {
          setState(id, 'unsaved');
          return { clientId: id, outcome: 'failed' };
        }
        const failures = record(id)?.failures ?? 0;
        setState(id, failures >= MAX_RETRY_FAILURES ? 'failed' : 'kept');
        return { clientId: id, outcome: failures >= MAX_RETRY_FAILURES ? 'failed' : 'kept' };
      } catch {
        // 投げない（U8 の遊びの終わりを止めない）
        return { clientId: id, outcome: 'failed' };
      }
    },

    /** 仮の記録を置く。書き込みの頼みが、最初の非同期の仕事（`saveRecord` と同じ順）。通信しない・投げない */
    async saveDraft(input: NewRecord): Promise<void> {
      const id = input.clientId;
      liveDraftId = id; // 同期で決める：このあとの `init`・`reconcile` が、この仮の印を外さないように
      try {
        await ensureLoaded();
        if (!owner.accepting || (owner.userId !== undefined && closed.has(owner.userId))) return; // 受けない持ち主：書かない（本物のときは discarded）
        const entry: PendingRecord = { ...input, ownerUserId: owner.userId, failures: 0, draft: true };
        await mutateRecords((cur) => [...cur.filter((r) => r.clientId !== id), entry]);
      } catch {
        // 投げない（遊びを止めない）。仮が置けなかったときは、仮がないだけで、今までの道（本物の保存）は残る
      }
    },

    recordState: (clientId) => states.get(clientId) ?? 'unknown',

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    status,
    pendingRecords: () => all(),

    async retry() {
      await ensureLoaded();
      await reconcile();
      await slot.flush(); // 書けていない写しを、1 回書き直す（印のあるキーでは書かない）
      if (!(await net.isOnline())) return;
      await runSend(async () => {
        for (const rec of all().filter((r) => r.ownerUserId && r.ownerUserId === owner.userId)) {
          const result = await attempt(rec);
          if (result === 'sent') {
            await removeRecord(rec.clientId);
            setState(rec.clientId, 'sent');
          } else if (result === 'gone') {
            setState(rec.clientId, 'discarded');
            break; // 残りを送らない（BR3.8）
          } else if (result === 'failed') {
            await bumpFailure(rec.clientId);
            const failures = record(rec.clientId)?.failures ?? 0;
            setState(rec.clientId, failures >= MAX_RETRY_FAILURES ? 'failed' : 'kept');
          }
        }
      });
      emit();
    },

    startAutoRetry(onTick) {
      let stopped = false;
      let cancel: () => void = () => undefined;
      const loop = () => {
        cancel = timer.after(RETRY_INTERVAL_MS, () => {
          if (stopped) return;
          void self.retry().finally(() => {
            if (stopped) return;
            try {
              onTick?.(); // 拍の知らせ。投げても、送り直しは続ける
            } catch {
              // 呼び手の失敗は、ここで止める
            }
            if (!stopped) loop(); // 拍の知らせの中で止められたら、次を始めない
          });
        });
      };
      loop();
      return () => {
        stopped = true;
        cancel();
      };
    },

    currentOwner(next) {
      owner = next;
      for (const id of [...closed]) if (id !== next.userId) closed.delete(id); // 持ち主が変わったら、閉じた持ち主を開ける
    },

    async assignOwner(userId) {
      await ensureLoaded();
      await mutateRecords((cur) => cur.map((r) => (r.ownerUserId ? r : { ...r, ownerUserId: userId })));
      emit();
    },

    /** 指したアカウントの記録だけ、持ち主を空にする（BR3.6）。ほかのアカウントの記録は、持ち主を変えない */
    async clearOwner(userId) {
      await ensureLoaded();
      await mutateRecords((cur) => cur.map((r) => (r.ownerUserId === userId ? { ...r, ownerUserId: undefined } : r)));
      emit();
    },

    /**
     * 対象のアカウントの記録と、持ち主なしの記録だけを捨てる（BR3.4・BR3.5・NFR4.6）。ほかのアカウントの記録は残す。
     * `device_deleted`：キー全体を、残す記録で書き直す（`reset`。読めなかった印のあるキーにも書ける。残す記録は、メモリにある分だけ）。
     * `account_gone`：列から外す（読めなかったキーでは、次の機会に回す）。どちらも、範囲は渡された `userId` で決める（今の持ち主の知らせは使わない）。
     * 捨てた件数と、ほかのアカウントの記録を残した件数を、数だけログに残す（NFR8.9）
     */
    async discardAll(reason: DiscardReason, userId: string | undefined) {
      await ensureLoaded();
      if (reason !== 'device_deleted' && reason !== 'account_gone') {
        log.emit('operation_failed', { reason: 'discard_refused', kind: reason }); // 捨ててよい道は 4 つだけ（NFR5.3）
        return;
      }
      if (reason === 'device_deleted') {
        close([userId]);
        const ids = all().filter((r) => inDiscardScope(r, userId)).map((r) => r.clientId);
        const keep = all().filter((r) => !inDiscardScope(r, userId));
        const wasOk = loadState === 'ok';
        volatile = wasOk ? [] : keep;
        const result = await slot.reset(keep);
        if (result.status === 'ok' && !wasOk) {
          loadState = 'ok'; // reset が書けた：印が消えた
          volatile = [];
          const pendingDiscards = deferred; // 読めなかった間に頼まれた、一部を捨てる頼み：読めたので、いま実行する（reconcile は、読めているときは走らない）
          deferred = [];
          for (const run of pendingDiscards) await run();
        }
        for (const id of ids) setState(id, 'discarded');
        log.emit('records_discarded', { reason, count: ids.length, kept: keep.length });
        emit();
        return;
      }
      const run = async () => {
        const ids = all().filter((r) => inDiscardScope(r, userId)).map((r) => r.clientId);
        const kept = all().length - ids.length;
        close([userId]);
        await mutateRecords((cur) => cur.filter((r) => !inDiscardScope(r, userId)));
        for (const id of ids) setState(id, 'discarded');
        log.emit('records_discarded', { reason, count: ids.length, kept });
        emit();
      };
      if (loadState !== 'ok') deferred.push(run);
      else await run();
    },

    async acknowledgeLoss() {
      await ensureLoaded();
      const keep = loadState === 'ok' ? slot.get() : volatile; // メモリにある分は残す。ディスクにあった（読めなかった）分は失う
      const result = await slot.reset(keep); // 印のあるキーにも書ける。書けたら印が外れる
      if (result.status !== 'ok') return { ok: false }; // 印が残る。`blocked` のまま
      const wasVolatile = volatile.map((r) => r.clientId);
      volatile = [];
      loadState = 'ok';
      for (const id of wasVolatile) if (states.get(id) === 'unsaved') states.set(id, 'kept');
      const pendingDiscards = deferred;
      deferred = [];
      for (const run of pendingDiscards) await run();
      emit();
      return { ok: true };
    },

    async discardOwner(userId, reason) {
      await ensureLoaded();
      if (reason !== 'expired_hold') {
        log.emit('operation_failed', { reason: 'discard_refused', kind: reason });
        return;
      }
      const run = async () => {
        close([userId]);
        const gone = all().filter((r) => r.ownerUserId === userId).map((r) => r.clientId);
        await mutateRecords((cur) => cur.filter((r) => r.ownerUserId !== userId));
        for (const id of gone) setState(id, 'discarded');
        emit();
      };
      if (loadState !== 'ok') deferred.push(run); // 読めなかったキーでは実行せず、次の機会に回す
      else await run();
    },

    async flushOwned() {
      await ensureLoaded();
      await reconcile();
      await promoteStaleDrafts(); // 殺された遊びの仮が残っていて、まとめが止まらないように（この起動の仮は、そのまま）
      let allSent = true;
      await runSend(async () => {
        for (const rec of all().filter((r) => r.ownerUserId && r.ownerUserId === owner.userId)) {
          const result = await attempt(rec);
          if (result === 'sent') {
            await removeRecord(rec.clientId);
            setState(rec.clientId, 'sent');
          } else {
            allSent = false;
            if (result === 'gone') break;
          }
        }
      });
      if (all().some((r) => r.ownerUserId && r.ownerUserId === owner.userId)) allSent = false;
      return allSent;
    },

    onAccountGone(listener) {
      goneListeners.add(listener);
      return () => {
        goneListeners.delete(listener);
      };
    },

    async discardLegacy() {
      const removed = await padded.remove(LEGACY_PENDING_KEY_V1);
      return { ok: removed.status === 'ok' };
    },

    async listRecords(): Promise<ListRecordsResult> {
      await ensureLoaded();
      const local = all().filter((r) => isVisibleRecord(r, owner.userId)); // 見える記録だけ（BR3.2。仮・ほかのアカウントの記録は出さない）
      const pendingOnly: ListedRecord[] = local
        .map((r) => ({ record: toPlayRecord(r), pendingOnDevice: true }))
        .sort((a, b) => newestFirst(a.record, b.record));
      if (!owner.userId) return { ok: true, records: pendingOnly }; // アカウントがない：端末の記録だけ
      const usable = await session.getUsable(false);
      if (usable.type !== 'fresh') return { ok: false, reason: 'network', pendingOnly };
      const server: PlayRecord[] = [];
      for (let offset = 0; ; offset += pageSize) {
        let page;
        try {
          page = await table.listPage(offset, pageSize);
        } catch {
          return { ok: false, reason: 'network', pendingOnly };
        }
        const mapped = mapTable('list', page.reply);
        if (mapped.type !== 'ok') {
          return { ok: false, reason: mapped.type === 'kind' && mapped.kind === 'network' ? 'network' : 'server_error', pendingOnly };
        }
        server.push(...page.records);
        if (page.records.length < pageSize) break; // 1 回の上限より少なくなるまで読む（300 件に切らない）
      }
      const onServer = new Set(server.map((r) => r.clientId));
      const merged: ListedRecord[] = [
        ...server.map((r) => ({ record: r, pendingOnDevice: false })),
        ...pendingOnly.filter((p) => !onServer.has(p.record.clientId)), // どちらにもある clientId は 1 つ
      ];
      merged.sort((a, b) => newestFirst(a.record, b.record));
      return { ok: true, records: merged };
    },

    async updateMemo(id, memo) {
      const usable = await session.getUsable(false);
      if (usable.type !== 'fresh') return { ok: false };
      let reply: TableReply;
      try {
        reply = await table.updateMemo(id, memo);
      } catch {
        reply = { type: 'no_reply' };
      }
      return { ok: mapTable('update_memo', reply).type === 'ok' }; // 書きかわる行が 0 件（上限で消えた）は、まちがいにしない
    },
  };

  return self;
}
