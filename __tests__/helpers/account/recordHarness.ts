/**
 * U6 RecordSync のテストの助け（LC10）：セッション・記録の表・通信の有無の偽物と、RecordSync を作る道具。
 * 保存は U3 の iOS の写し（`iosLikeStorage.ts`）を、U3 の共有の包みを通して使う。
 */
import type { NewRecord, PlayRecord } from '../../../src/domain/records';
import { createIosLikeStorage } from '../iosLikeStorage';
import type { IosLikeStorage } from '../iosLikeStorage';
import { createPaddedStore } from '../../../src/settings/paddedStore';
import { createAccountLogPort } from '../../../src/account/logPort';
import { createRecordSync } from '../../../src/account/recordSync';
import type { RecordSyncService } from '../../../src/account/recordSync';
import type { NetPort, RecordRow, RecordTablePort, SessionProvider, UsableSession } from '../../../src/account/ports';
import type { TableReply } from '../../../src/account/replyMapper';

export const USER_A = 'user-a';
export const USER_B = 'user-b';

export const OK: TableReply = { type: 'result', status: 201 };

export const record = (id: string, playedAt = '2026-01-01T00:00:00.000Z', extra: Partial<NewRecord> = {}): NewRecord => ({
  clientId: id,
  playedAt,
  durationMs: 1000,
  elapsedMs: 2000,
  cameraUsed: false,
  catDurationMs: 0,
  humanDurationMs: 0,
  tapCount: 3,
  hitCounts: { string: 2 },
  ...extra,
});

export type FakeSession = SessionProvider & {
  usable: UsableSession;
  /** 強制で新しくしたあとに返すもの（指定しなければ、今の `usable` のまま） */
  afterForce?: UsableSession;
  diagnosis: 'gone' | 'unusable' | 'transient';
  calls: Array<{ op: 'getUsable' | 'diagnose'; force?: boolean }>;
};

export function createFakeSession(userId: string | undefined = USER_A): FakeSession {
  const session: FakeSession = {
    usable: userId ? { type: 'fresh', accessToken: 'token', userId } : { type: 'no_session' },
    diagnosis: 'transient',
    calls: [],
    async getUsable(force) {
      session.calls.push({ op: 'getUsable', force });
      if (force && session.afterForce) return session.afterForce;
      return session.usable;
    },
    async diagnose() {
      session.calls.push({ op: 'diagnose' });
      return session.diagnosis;
    },
  };
  return session;
}

export type FakeTable = RecordTablePort & {
  inserts: RecordRow[];
  /** 送るたびの返事（既定は、できた）。呼ぶたびの数を第 2 引数に渡す */
  onInsert: (row: RecordRow, count: number) => TableReply | Promise<TableReply>;
  onUpdateMemo: (id: string, memo: string | null) => TableReply;
  /** サーバーにある記録（新しい順に並べて渡す。ページに切る） */
  server: PlayRecord[];
  pageFailAt?: number;
  pageCalls: Array<{ offset: number; limit: number }>;
  /**
   * サーバーのいまの決まり（`with check (auth.uid() = user_id)`）を真似る口（U5・BR3.11）：送る時のログインの持ち主を返す。
   * 決めると、行の `user_id` が、これと違う（または行に `user_id` がない）ときは、`onInsert` を呼ばず、403・`42501` を返す。決めなければ、真似ない。
   * `insertsRejected` は、断った行の数
   */
  authUid?: () => string | undefined | Promise<string | undefined>;
  insertsRejected: number;
};

/** サーバーの決まりが断る返事（権限なし。403・`42501`。NFR6.16） */
export const RLS_DENIED: TableReply = { type: 'result', status: 403, code: '42501' };

export function createFakeTable(): FakeTable {
  const table: FakeTable = {
    inserts: [],
    server: [],
    pageCalls: [],
    insertsRejected: 0,
    onInsert: () => OK,
    onUpdateMemo: () => ({ type: 'result', status: 200, rowCount: 1 }),
    async insert(row) {
      table.inserts.push(row);
      if (table.authUid) {
        const uid = await table.authUid();
        if (row.user_id !== uid) {
          table.insertsRejected += 1;
          return RLS_DENIED; // 食い違いは、サーバーが断る（行は足されない）
        }
      }
      return table.onInsert(row, table.inserts.length);
    },
    async listPage(offset, limit) {
      table.pageCalls.push({ offset, limit });
      if (table.pageFailAt !== undefined && table.pageCalls.length === table.pageFailAt) return { reply: { type: 'no_reply' }, records: [] };
      return { reply: { type: 'result', status: 200 }, records: table.server.slice(offset, offset + limit) };
    },
    async updateMemo(id, memo) {
      return table.onUpdateMemo(id, memo);
    },
  };
  return table;
}

export type Harness = {
  storage: IosLikeStorage;
  sync: RecordSyncService;
  session: FakeSession;
  table: FakeTable;
  net: NetPort & { online: boolean };
  lines: string[];
  padded: ReturnType<typeof createPaddedStore>;
};

export function createHarness(
  options: {
    storage?: IosLikeStorage;
    userId?: string | undefined;
    pageSize?: number;
    owner?: { userId?: string; accepting: boolean };
    timer?: Parameters<typeof createRecordSync>[0]['timer'];
    clock?: Parameters<typeof createRecordSync>[0]['clock'];
  } = {},
): Harness {
  const storage = options.storage ?? createIosLikeStorage();
  const lines: string[] = [];
  const log = createAccountLogPort((l) => lines.push(l));
  const padded = createPaddedStore(storage, { log });
  const session = createFakeSession('userId' in options ? options.userId : USER_A);
  const table = createFakeTable();
  // サーバーの今の決まりを真似る：送る時のログインの持ち主は、偽のセッションの持ち主（試験が `session.usable` を替えると、送りの途中のログインの入れ替わりを作れる）
  table.authUid = () => (session.usable.type === 'fresh' ? session.usable.userId : undefined);
  const net = { online: true, isOnline: async () => net.online };
  const sync = createRecordSync({
    padded,
    session,
    table,
    net,
    clock: options.clock ?? { now: () => 0 },
    timer: options.timer ?? { after: () => () => undefined },
    log,
    pageSize: options.pageSize,
  });
  const userId = 'userId' in options ? options.userId : USER_A;
  sync.currentOwner(options.owner ?? { userId, accepting: true });
  return { storage, sync, session, table, net, lines, padded };
}
