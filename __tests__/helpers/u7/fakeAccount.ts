/**
 * U7 のテストの助け：U6 の AccountService・RecordSync・LegacyUpgrade の偽物（LC11）。
 * 状態（`AccountView`）と操作の結果を、テストが決める。呼んだ数・順は `calls` と `order` に記録する。
 * 型は U6 の本物の型（`AccountCore`・`RecordSyncService`・`LegacyUpgradeService`）。U6 の名前が変わると、ここが型の誤りになる。
 * 本物の保存・通信には触れない。
 */
import { NO_LEGACY_OUTCOME } from '../../../src/settings';
import type { AccountView, LegacyUpgradeResult, LegacyUpgradeService, StorageHealth, AcknowledgeResult } from '../../../src/account/accountTypes';
import type { AccountCore } from '../../../src/account/accountService';
import type { RecordSyncService } from '../../../src/account/recordSync';
import type { AccountOperation, AccountOperationKind, LoginRestore, Provider, SaveOutcome, StorageKind } from '../../../src/account/types';
import type { NewRecord } from '../../../src/domain/records';
import type { ListRecordsResult, PendingStatus, RecordSyncEvent, RecordState } from '../../../src/account/recordSyncTypes';

export const READY_VIEW: AccountView = { phase: 'not_started', readStatus: 'ok', cleanupPending: false };

const done = (kind: AccountOperationKind): AccountOperation => ({ kind, status: 'succeeded', notice: 'none' });

export type FakeAccount = {
  core: AccountCore;
  /** 呼んだ関数の名前の順（起動の順・前面・通信の確かめ） */
  order: string[];
  counts: Record<string, number>;
  /** 最後の `deleteAccount` が、Apple にサインインし直す印つきで呼ばれたか */
  readonly lastDeleteReauth: boolean;
  /** 最後の `switchAccount` に渡された、サインインの相手（U5） */
  readonly lastSwitchProvider: Provider | undefined;
  /** 状態を変えて、聞き手に知らせる */
  setView(next: Partial<AccountView>): void;
  /** 聞き手に、同じ状態をもう一度知らせる（中身が同じ知らせ） */
  emit(): void;
  /** 「この端末で消した」を、登録された聞き手に知らせる。聞き手が投げたら、そのまま投げ直す */
  deviceDeleted(): Promise<void>;
  listenerCount(): number;
  deviceDeletedListenerCount(): number;
  setStorageHealth(health: StorageHealth): void;
  setAcknowledge(kind: StorageKind, result: AcknowledgeResult): void;
  setLoginRestore(value: LoginRestore): void;
  setProviders(providers: Provider[]): void;
  /** 次の操作（`start`・`link`・…）の答え。決めなければ、成功 */
  nextResult(kind: AccountOperationKind, result: AccountOperation): void;
  /** 次の `reread` を止める。`finish` で終わる。止めている間の呼び出しの数は `counts.reread` */
  holdNextReread(): { finish(): void };
  /** 操作を止める。`finish` で、決めた答えを返す */
  holdNextOperation(kind: AccountOperationKind): { finish(result?: AccountOperation): void };
  /** 呼んだら投げる関数（聞き手の登録より前の呼び出しの確かめなど） */
  throwOn(name: 'checkOnOpen' | 'reread' | 'initForUpgrade'): void;
};

export function createFakeAccount(initial: Partial<AccountView> = {}): FakeAccount {
  let view: AccountView = { ...READY_VIEW, ...initial };
  const listeners = new Set<(v: AccountView) => void>();
  const deviceListeners = new Set<() => void | Promise<void>>();
  const order: string[] = [];
  const counts: Record<string, number> = {};
  const results = new Map<AccountOperationKind, AccountOperation[]>();
  const holds = new Map<AccountOperationKind, Promise<AccountOperation | undefined>>();
  let health: StorageHealth = { kinds: [] };
  const acks = new Map<StorageKind, AcknowledgeResult>();
  let login: LoginRestore = 'none';
  let providers: Provider[] = ['google'];
  let rereadHold: Promise<void> | undefined;
  let lastDeleteReauth = false;
  let lastSwitchProvider: Provider | undefined;
  const throwing = new Set<string>();

  const note = (name: string) => {
    order.push(name);
    counts[name] = (counts[name] ?? 0) + 1;
    if (throwing.has(name)) throw new Error(`fake ${name} threw`);
  };

  const operation = async (kind: AccountOperationKind): Promise<AccountOperation> => {
    note(
      kind === 'restore_welcome'
        ? 'restoreFromWelcome'
        : kind === 'restore_merge'
          ? 'restoreIntoLinked'
          : kind === 'delete'
            ? 'deleteAccount'
            : kind === 'switch'
              ? 'switchAccount'
              : kind,
    );
    const held = holds.get(kind);
    holds.delete(kind);
    if (held) {
      const result = await held;
      if (result) return result;
    }
    const queue = results.get(kind);
    return queue?.shift() ?? done(kind);
  };

  const core: AccountCore = {
    state: () => view,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    async reread() {
      note('reread');
      if (rereadHold) {
        const wait = rereadHold;
        rereadHold = undefined;
        await wait;
      }
    },
    availableProviders: () => providers,
    storageHealth: () => health,
    async acknowledgeLoss(kind) {
      note('acknowledgeLoss');
      return acks.get(kind) ?? { ok: true, kind };
    },
    start: () => operation('start'),
    link: () => operation('link'),
    restoreFromWelcome: () => operation('restore_welcome'),
    restoreIntoLinked: () => operation('restore_merge'),
    deleteAccount: (appleReauth?: boolean) => {
      lastDeleteReauth = appleReauth === true;
      return operation('delete');
    },
    logout: () => operation('logout'),
    switchAccount: (provider) => {
      lastSwitchProvider = provider;
      return operation('switch');
    },
    onDeviceDeleted(listener) {
      note('onDeviceDeleted');
      deviceListeners.add(listener);
      return () => void deviceListeners.delete(listener);
    },
    async checkOnOpen() {
      note('checkOnOpen');
    },
    async checkOnForeground() {
      note('checkOnForeground');
    },
    async onNetworkRestored() {
      note('onNetworkRestored');
    },
    loginRestore: () => login,
    async initForUpgrade() {
      note('initForUpgrade');
    },
    sessionProvider: {} as AccountCore['sessionProvider'],
    async settled() {
      return undefined;
    },
  };

  const fake: FakeAccount = {
    core,
    order,
    counts,
    get lastDeleteReauth() {
      return lastDeleteReauth;
    },
    get lastSwitchProvider() {
      return lastSwitchProvider;
    },
    setView(next) {
      view = { ...view, ...next };
      for (const l of [...listeners]) l(view);
    },
    emit() {
      for (const l of [...listeners]) l(view);
    },
    async deviceDeleted() {
      for (const l of [...deviceListeners]) await l();
    },
    listenerCount: () => listeners.size,
    deviceDeletedListenerCount: () => deviceListeners.size,
    setStorageHealth(next) {
      health = next;
    },
    setAcknowledge(kind, result) {
      acks.set(kind, result);
    },
    setLoginRestore(value) {
      login = value;
    },
    setProviders(next) {
      providers = next;
    },
    nextResult(kind, result) {
      results.set(kind, [...(results.get(kind) ?? []), result]);
    },
    holdNextReread() {
      let release: () => void = () => undefined;
      rereadHold = new Promise<void>((resolve) => {
        release = resolve;
      });
      return { finish: () => release() };
    },
    holdNextOperation(kind) {
      let release: (r: AccountOperation | undefined) => void = () => undefined;
      holds.set(
        kind,
        new Promise<AccountOperation | undefined>((resolve) => {
          release = resolve;
        }),
      );
      return { finish: (result) => release(result) };
    },
    throwOn(name) {
      throwing.add(name);
    },
  };
  return fake;
}

export type FakeRecords = {
  service: RecordSyncService;
  counts: { retry: number; startAutoRetry: number; stopAutoRetry: number; saveRecord: number };
  /** `startAutoRetry` で始まって、まだ止まっていない道の数（二重に始めないことの確かめ） */
  activeAutoRetries(): number;
  setStatus(status: PendingStatus): void;
  /** `saveRecord` に渡された記録（呼んだ順。B7 の仮のつなぎの確かめ。UT-24） */
  saved: NewRecord[];
  /** 30 秒の拍を 1 回進める（動いている `startAutoRetry` の `onTick` を呼ぶ。止まっていれば何も呼ばない） */
  tick(): void;
  /** 次からの `saveRecord` の結果（既定は `kept`） */
  setSaveOutcome(outcome: SaveOutcome): void;
  /** 記録の知らせを、聞き手に送る */
  emit(event: RecordSyncEvent): void;
  setRecordState(clientId: string, state: RecordState): void;
  /** 次からの `listRecords` の答え（既定は、記録 0 件の成功）。関数なら、呼ぶたびに答えを作る（止める・投げるのに使う） */
  setList(result: ListRecordsResult | (() => Promise<ListRecordsResult>)): void;
  /** 次からの `updateMemo` の答え（既定は成功）。関数なら、呼ぶたびに答えを作る */
  setUpdateMemo(result: { ok: boolean } | (() => Promise<{ ok: boolean }>)): void;
  /** `listRecords`・`updateMemo` を呼んだ数と、`updateMemo` に渡した引数 */
  reads: { listRecords: number; updateMemo: { id: string; memo: string | null }[] };
  order: string[];
};

export function createFakeRecords(): FakeRecords {
  let status: PendingStatus = { count: 0, hasFailed: false, blocked: false };
  const listeners = new Set<(e: RecordSyncEvent) => void>();
  const states = new Map<string, RecordState>();
  const counts = { retry: 0, startAutoRetry: 0, stopAutoRetry: 0, saveRecord: 0 };
  const order: string[] = [];
  const saved: NewRecord[] = [];
  /** 動いている 30 秒ごとの送り直しの「拍の知らせ」（`startAutoRetry(onTick)` に渡されたもの。止めたら外れる） */
  const ticks = new Set<() => void>();
  let saveOutcome: SaveOutcome = 'kept';
  let active = 0;
  let listAnswer: ListRecordsResult | (() => Promise<ListRecordsResult>) = { ok: true, records: [] };
  let memoAnswer: { ok: boolean } | (() => Promise<{ ok: boolean }>) = { ok: true };
  const reads: { listRecords: number; updateMemo: { id: string; memo: string | null }[] } = { listRecords: 0, updateMemo: [] };

  const service: RecordSyncService = {
    async init() {
      order.push('records.init');
    },
    startAutoRetry(onTick) {
      order.push('records.startAutoRetry');
      counts.startAutoRetry += 1;
      active += 1;
      let stopped = false;
      const tick = () => {
        if (!stopped) onTick?.();
      };
      ticks.add(tick);
      return () => {
        if (stopped) return;
        stopped = true;
        ticks.delete(tick);
        counts.stopAutoRetry += 1;
        active -= 1;
      };
    },
    async retry() {
      order.push('records.retry');
      counts.retry += 1;
    },
    status: () => status,
    async saveDraft() {
      // 仮の記録（B-10）：U7 の確かめでは使わない。何もしない
    },
    async saveRecord(record) {
      counts.saveRecord += 1;
      saved.push(record);
      return { clientId: record.clientId, outcome: saveOutcome };
    },
    recordState: (clientId) => states.get(clientId) ?? 'unknown',
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    async listRecords() {
      reads.listRecords += 1;
      return typeof listAnswer === 'function' ? listAnswer() : listAnswer;
    },
    async updateMemo(id, memo) {
      reads.updateMemo.push({ id, memo });
      return typeof memoAnswer === 'function' ? memoAnswer() : memoAnswer;
    },
    pendingRecords: () => [],
    currentOwner() {},
    async assignOwner() {},
    async clearOwner() {},
    async discardAll() {},
    async discardOwner() {},
    async flushOwned() {
      return true;
    },
    onAccountGone: () => () => undefined,
    async discardLegacy() {
      return { ok: true };
    },
    async acknowledgeLoss() {
      return { ok: true };
    },
  };

  return {
    service,
    counts,
    order,
    activeAutoRetries: () => active,
    setStatus(next) {
      status = next;
    },
    saved,
    tick() {
      for (const t of [...ticks]) t();
    },
    setSaveOutcome(outcome) {
      saveOutcome = outcome;
    },
    emit(event) {
      for (const l of [...listeners]) l(event);
    },
    setRecordState(clientId, state) {
      states.set(clientId, state);
    },
    setList(result) {
      listAnswer = result;
    },
    setUpdateMemo(result) {
      memoAnswer = result;
    },
    reads,
  };
}

export type FakeLegacyUpgrade = {
  service: LegacyUpgradeService;
  counts: { run: number; dismiss: number };
  setResult(result: Partial<LegacyUpgradeResult>): void;
  /** `run` を投げさせる */
  throwOnRun(): void;
  order: string[];
};

export function createFakeLegacyUpgrade(): FakeLegacyUpgrade {
  let result: LegacyUpgradeResult = { completed: false, showLegacyNotice: false, settingsResult: 'no_legacy', outcome: NO_LEGACY_OUTCOME };
  let throws = false;
  const counts = { run: 0, dismiss: 0 };
  const order: string[] = [];
  return {
    counts,
    order,
    setResult(next) {
      result = { ...result, ...next };
    },
    throwOnRun() {
      throws = true;
    },
    service: {
      async run() {
        order.push('legacyUpgrade.run');
        counts.run += 1;
        if (throws) throw new Error('fake run threw');
        return result;
      },
      async dismissLegacyNotice() {
        counts.dismiss += 1;
      },
      marker: () => undefined,
    },
  };
}
