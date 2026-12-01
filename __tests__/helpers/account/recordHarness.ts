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
};

export function createFakeTable(): FakeTable {
  const table: FakeTable = {
    inserts: [],
    server: [],
    pageCalls: [],
    onInsert: () => OK,
    onUpdateMemo: () => ({ type: 'result', status: 200, rowCount: 1 }),
    async insert(row) {
      table.inserts.push(row);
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
