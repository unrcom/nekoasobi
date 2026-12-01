/**
 * U6 AccountService の状態の部分（LC1 の前半。Step 18。SD1・SD2・SD5・SD6・BR1.1〜BR1.6・BR2.x・BR8.x・BR9.x・BR10.x）。
 * 状態（DeviceAccount）を書くのは、ここの `commit` の列だけ（BR1.1）。メモリの状態が正で、書けなくても戻さない（SD5）。
 *
 * この版にあるもの：`state`・`subscribe`（すべての知らせに `readStatus`・`cleanupPending`。C-A1・C-A5）・`reread`（C-A2）・`availableProviders`・
 * `start`（はじめる）・`checkOnOpen`・`checkOnForeground`・`onNetworkRestored`・`loginRestore`（C-A7）と、RecordSync に渡す `sessionProvider`。
 * 開いたときの確かめ（WF1 の 3）：状態を読む（読めない・壊れている）→ セッションを読む → 保存の状態とセッションの食い違いを BR1.5 で決める →
 * セッションを新しくする（SessionGate。1 本）→ つながりを読む → `report_activity`（BR8.2）→ pending の作り直し（BR2.4）。
 * 「消されていた」（BR8.3）は、`report_activity`・セッションの更新・**RecordSync の `onAccountGone` の知らせ**（BR3.8）のどれから来ても、
 * 同じ道で行う：送れていない記録を捨てる（RecordSync の `discardExcept`）→ gone を書く → 端末のログインを消す（状態を先に書く）。
 * 状態を読めない起動（SD6）：メモリだけで gone にし、ディスクの片付けは次の機会に回す（`cleanupPending`）。
 * 操作（つなぐ・戻す・消す）・メモ（`operationNote`・`unverifiedNote`）の決め・`acknowledgeLoss`・`storageHealth` は、Step 20〜22 でこのファイルに足す。
 * TODO(Step 22)：決めてよいメモ（BR6.9）があるとき、BR8.3・BR9.1 より先にメモで決める。いまは、メモを読み書きせず、状態の中に残すだけ
 * （この版のテストは、メモのない形だけ。メモを足すときに、決める道を 1 か所に足す）。
 * 時計・乱数・通信・保存・ログは、渡されたものだけを使う。投げない（操作は結果で返す）。
 */
import type { PaddedStore } from '../settings/paddedStore';
import type { AccountService, AccountView } from './accountTypes';
import { createKeyedSlot } from './keyedStore';
import type { AccountLogPort } from './logPort';
import type { AuthPort, ClockPort, IdPort, OpsPort, SessionProvider } from './ports';
import { ACCOUNT_KEY, INACTIVE_PERIOD_MS, RECREATE_AFTER_MS } from './policy';
import { mapAuth, mapOps } from './replyMapper';
import type { OpsName, OpsReply } from './replyMapper';
import type { RecordSyncOwnerPort, OwnerState } from './recordSyncTypes';
import type { SessionGate } from './sessionGate';
import type { SessionStorage } from './sessionStorage';
import type { AccountOperation, AccountPhase, DeviceAccount, GoneReason, LoginRestore, Provider } from './types';

export type AccountServiceDeps = {
  padded: PaddedStore;
  sessionStorage: SessionStorage;
  gate: SessionGate;
  auth: AuthPort;
  ops: OpsPort;
  records: RecordSyncOwnerPort;
  clock: ClockPort;
  ids: IdPort;
  log: AccountLogPort;
  platform: 'ios' | 'android';
};

/** この版（Step 18）で出す口。操作・メモ・承認のある回復は、Step 20〜22 で足して、`AccountService` 全体にする */
export type AccountCore = Pick<
  AccountService,
  | 'state'
  | 'subscribe'
  | 'reread'
  | 'availableProviders'
  | 'start'
  | 'checkOnOpen'
  | 'checkOnForeground'
  | 'onNetworkRestored'
  | 'loginRestore'
> & {
  /** RecordSync に渡す、使えるセッションの窓口（SD2・SD11）。組み立てが、RecordSync に渡す */
  sessionProvider: SessionProvider;
  /** 走っている操作・確かめ・状態の書き込みが、すべて終わるまで待つ（テスト・組み立て用） */
  settled(): Promise<void>;
};

const PHASES: readonly AccountPhase[] = ['not_started', 'pending', 'anonymous', 'linked', 'gone'];
const GONE_REASONS: readonly GoneReason[] = ['other_device', 'inactive', 'merged', 'session_lost'];

function decodeAccount(raw: unknown): DeviceAccount | undefined {
  if (typeof raw !== 'object' || raw === null) return undefined;
  const r = raw as Partial<DeviceAccount>;
  if (!PHASES.includes(r.phase as AccountPhase)) return undefined;
  if (r.userId !== undefined && typeof r.userId !== 'string') return undefined;
  if (r.goneReason !== undefined && !GONE_REASONS.includes(r.goneReason)) return undefined;
  if (r.linkedProvider !== undefined && r.linkedProvider !== 'apple' && r.linkedProvider !== 'google') return undefined;
  return raw as DeviceAccount;
}

/** 持ち主の知らせ（SD11）：受けない状態は accepting: false */
export function ownerStateOf(account: DeviceAccount): OwnerState {
  if (account.phase === 'anonymous' || account.phase === 'linked') return { userId: account.userId, accepting: true };
  if (account.phase === 'pending') return { accepting: true };
  if (account.phase === 'not_started') {
    return { accepting: account.goneReason === 'merged' || account.goneReason === 'session_lost' };
  }
  return { accepting: false }; // gone（other_device・inactive）
}

type SignIn = { type: 'ok'; userId: string } | { type: 'rate_limited' } | { type: 'network' } | { type: 'error'; kind: 'server_error' | 'invalid_request' };

export function createAccountService(deps: AccountServiceDeps): AccountCore {
  const { padded, sessionStorage, gate, auth, ops, records, clock, ids, log } = deps;

  const slot = createKeyedSlot<DeviceAccount>({
    key: ACCOUNT_KEY,
    padded,
    initial: { phase: 'not_started' },
    decode: decodeAccount,
    onEvent: (event, fields) => {
      if (event === 'read_failed') log.emitWhileFailing('state_read_failed', fields.reason ?? 'read', { reason: fields.reason });
      else if (event === 'read_corrupt') log.emitOnce('state_corrupt', 'load');
      else if (event === 'write_failed') log.emitWhileFailing('state_write_failed', fields.reason ?? 'write', { cause: fields.reason });
    },
  });

  let loadState: 'unloaded' | 'ok' | 'failed' | 'corrupt' = 'unloaded';
  let cleanupPending = false;
  let email: string | undefined;
  /** この起動の印。メモ（Step 22）が使う。いまは、起動ごとに作るだけ */
  let launchId = ids.uuid();
  void launchId;
  const listeners = new Set<(view: AccountView) => void>();
  /** 走っている操作（BR1.3）。同じ「はじめる」は、結果を共有する */
  let running: { kind: AccountOperation['kind']; promise: Promise<AccountOperation> } | undefined;
  let foregroundAfter = false;
  const inflight = new Set<Promise<void>>();

  const canWrite = () => loadState === 'ok' || loadState === 'corrupt';
  const st = (): DeviceAccount => slot.get();

  const readStatus = (): 'ok' | 'unreadable' => (loadState === 'failed' || slot.isBlocked() ? 'unreadable' : 'ok');

  const view = (): AccountView => ({
    ...st(),
    readStatus: readStatus(),
    cleanupPending,
    ...(email !== undefined && st().phase === 'linked' ? { linkedEmail: email } : {}),
  });

  const publish = () => {
    records.currentOwner(ownerStateOf(st()));
    const v = view();
    for (const l of [...listeners]) {
      try {
        l(v);
      } catch {
        // 聞き手が失敗しても、結果は変えない
      }
    }
  };

  /** 状態の書き込み（BR1.1。1 本の列）。メモリの状態が正：書けなくても戻さない。期待は、受けたときに確かめる */
  const commit = async (
    change: (current: DeviceAccount) => DeviceAccount,
    expect?: { phase: AccountPhase; userId?: string },
  ): Promise<'ok' | 'stale' | 'unsaved'> => {
    const pending = slot.mutate((cur) => {
      if (expect && (cur.phase !== expect.phase || cur.userId !== expect.userId)) return { rejected: 'stale' };
      return { next: change(cur) };
    });
    publish();
    const result = await pending;
    if (result.status === 'rejected' && result.reason === 'stale') return 'stale';
    return result.status === 'ok' ? 'ok' : 'unsaved';
  };

  const clearLogin = async (reason: string): Promise<void> => {
    await sessionStorage.allowClear(async () => {
      await sessionStorage.clear(reason);
    });
  };

  const safeOps = async (op: OpsName, body?: unknown, accessToken?: string): Promise<OpsReply> => {
    try {
      return await ops.call(op, body, accessToken ? { accessToken } : undefined);
    } catch {
      return { type: 'no_reply' };
    }
  };

  const signIn = async (): Promise<SignIn> => {
    let result;
    try {
      result = await auth.signInAnonymously();
    } catch {
      return { type: 'network' };
    }
    const mapped = mapAuth('anonymous_sign_in', result.reply);
    if (mapped.type === 'ok') {
      if (!result.userId || result.sessionSaved === false) return { type: 'network' }; // 端末が持てない形：pending に倒す（SD1）
      return { type: 'ok', userId: result.userId };
    }
    if (mapped.type === 'kind') {
      if (mapped.kind === 'rate_limited') return { type: 'rate_limited' };
      if (mapped.kind === 'network') return { type: 'network' };
      return { type: 'error', kind: mapped.kind === 'invalid_request' ? 'invalid_request' : 'server_error' };
    }
    return { type: 'network' };
  };

  /** 匿名のアカウントができた：anonymous を書き、持ち主のない記録に持ち主を入れて送る（BR2.1・BR2.6） */
  const becomeAnonymous = async (userId: string): Promise<void> => {
    await commit((cur) => ({
      ...cur,
      phase: 'anonymous',
      userId,
      linkedProvider: undefined,
      goneReason: undefined,
      retryAfter: undefined,
      lastServerContactAt: clock.now(),
    }));
    email = undefined;
    await records.assignOwner(userId);
    void records.flushOwned();
  };

  /** pending で、匿名のアカウントを作り直す（BR2.4・BR2.5） */
  const recreate = async (ignoreRetryAfter: boolean): Promise<void> => {
    const cur = st();
    if (cur.phase !== 'pending') return;
    if (!ignoreRetryAfter && cur.retryAfter !== undefined && clock.now() < cur.retryAfter) return;
    const result = await signIn();
    if (result.type === 'ok') await becomeAnonymous(result.userId);
    else if (result.type === 'rate_limited') {
      await commit((c) => ({ ...c, retryAfter: clock.now() + RECREATE_AFTER_MS }), { phase: 'pending' });
    }
  };

  /** 消されていた（BR8.3）：記録を捨てる → gone を書く → 端末のログインを消す（状態を先に書く）。読めない起動は、メモリだけ（SD6） */
  const enterGone = async (): Promise<void> => {
    // TODO(Step 22)：決めてよいメモ（BR6.9）があれば、ここより先に、メモで決める
    const prev = st();
    if (prev.phase === 'gone' && !cleanupPending) return;
    const reason: GoneReason = prev.phase === 'linked' ? 'other_device' : 'inactive';
    if (!canWrite()) {
      // 状態を読めない起動：何も書かず、何も消さない。メモリだけ gone にして、片付けは次の機会に回す（`cleanupPending`）
      cleanupPending = true;
      await commit((cur) => ({ ...cur, phase: 'gone', goneReason: reason, userId: undefined, linkedProvider: undefined, retryAfter: undefined }));
      log.emitOnce('cleanup_pending', 'gone');
      return;
    }
    await records.discardExcept(prev.unverifiedNote?.fromUserId, 'account_gone');
    await commit((cur) => ({
      ...cur,
      phase: 'gone',
      goneReason: reason,
      userId: undefined,
      linkedProvider: undefined,
      retryAfter: undefined,
    }));
    email = undefined;
    await clearLogin('gone');
  };

  /** ログインの情報が使えない：anonymous は pending（新しい匿名を作る）・linked は not_started（session_lost）（BR9.2・BR9.3） */
  const enterLoginLost = async (): Promise<void> => {
    const prev = st();
    if (prev.phase !== 'anonymous' && prev.phase !== 'linked') return;
    if (!canWrite()) return; // 状態を読めない起動：何も決めない（記録・ログインを、そのまま）
    await records.clearOwner(prev.unverifiedNote ? { except: prev.unverifiedNote.fromUserId } : undefined);
    if (prev.phase === 'anonymous') {
      await commit((cur) => ({ ...cur, phase: 'pending', userId: undefined, linkedProvider: undefined, goneReason: undefined }));
      email = undefined;
      await clearLogin('login_lost');
      await recreate(true);
    } else {
      await commit((cur) => ({
        ...cur,
        phase: 'not_started',
        goneReason: 'session_lost',
        userId: undefined,
        linkedProvider: undefined,
      }));
      email = undefined;
      await clearLogin('login_lost');
    }
  };

  /** 使われないアカウントを消す期間（2 年。1 か所の定数）がたったか。`lastServerContactAt` がないときは、たっていないとみる（NFR5.14） */
  const inactivePeriodPassed = (): boolean => {
    const last = st().lastServerContactAt;
    return last !== undefined && clock.now() - last >= INACTIVE_PERIOD_MS;
  };

  /** セッションがない・使えないときの倒し方（BR1.5 の (1)・BR9.1 の「それでも決められない」） */
  const fallBackWithoutSession = async (): Promise<void> => {
    // TODO(Step 22)：決めてよいメモがあれば、メモで決める
    if (st().phase === 'anonymous' && inactivePeriodPassed()) await enterGone();
    else await enterLoginLost();
  };

  /** `ambiguous`（アカウントがないのか、ログインの情報が使えないのか分からない）：今のアクセスの鍵で、もう 1 つ確かめる（SD2・BR9.1） */
  const diagnoseAmbiguous = async (): Promise<'gone' | 'unusable' | 'transient'> => {
    const read = await sessionStorage.read();
    if (read.status === 'unavailable') return 'transient';
    if (read.status === 'session') {
      try {
        const stored = JSON.parse(read.value) as { access_token?: string; expires_at?: number };
        if (typeof stored.access_token === 'string' && typeof stored.expires_at === 'number' && stored.expires_at * 1000 > clock.now()) {
          const mapped = mapOps('report_activity', await safeOps('report_activity', undefined, stored.access_token));
          if (mapped.type === 'gone') return 'gone';
          if (mapped.type === 'ok') return 'unusable'; // アカウントはある。ログインの情報が使えない（BR9.2・BR9.3）
          if (mapped.type === 'kind' && mapped.kind !== 'not_authenticated') return 'transient';
          if (mapped.type === 'transient') return 'transient';
        }
      } catch {
        // 読めない：決められない側に倒す
      }
    }
    // 期限が切れていて送れない・それでも決められない：BR9.1 の倒し方
    if (st().phase === 'anonymous' && inactivePeriodPassed()) return 'gone';
    return 'unusable';
  };

  const handleAmbiguous = async (): Promise<void> => {
    const decided = await diagnoseAmbiguous();
    if (decided === 'gone') await enterGone();
    else if (decided === 'unusable') await enterLoginLost();
  };

  const reportActivity = async (): Promise<'ok' | 'gone' | 'skip'> => {
    const before = st();
    if (before.phase !== 'anonymous' && before.phase !== 'linked') return 'skip';
    const mapped = mapOps('report_activity', await safeOps('report_activity'));
    if (mapped.type === 'ok') {
      const now = clock.now();
      await commit((cur) => ({ ...cur, lastActivityReportedAt: now, lastServerContactAt: now }), { phase: before.phase, userId: before.userId });
      return 'ok';
    }
    if (mapped.type === 'gone') return 'gone';
    if (mapped.warn) log.emitOnce('unexpected_reply', `ops:${mapped.warn.status ?? ''}`, { kind: 'ops', status: mapped.warn.status });
    return 'skip'; // network・server_error など：次の機会にまた送る
  };

  /** Auth のつながりから、anonymous か linked と、つないだ相手・アドレスを読み直す（BR1.4）。`fresh` のときだけ呼ぶ */
  const readLinks = async (): Promise<boolean> => {
    const ran = await gate.runWithFresh(async () => {
      try {
        return await auth.readLinks();
      } catch {
        return { reply: { type: 'no_reply' as const } };
      }
    });
    if (ran.type !== 'used') return false;
    const links = ran.value;
    if (mapAuth('get_user', links.reply).type !== 'ok' || !links.userId) return false; // 読めなければ、保存の状態を使う（BR1.4）
    const provider: Provider | undefined = links.provider;
    email = provider ? links.email : undefined;
    const phase: AccountPhase = provider ? 'linked' : 'anonymous';
    const cur = st();
    if (cur.phase !== phase || cur.userId !== links.userId || cur.linkedProvider !== provider) {
      await commit((c) => ({ ...c, phase, userId: links.userId, linkedProvider: provider, goneReason: undefined, retryAfter: undefined }));
    } else {
      publish(); // アドレスが変わったかもしれない
    }
    return true;
  };

  /** 保存の状態が空（または壊れている・読めない）で、セッションがあるとき：状態を、セッションから作る（NFR5.10 の (2)） */
  const buildFromSession = async (): Promise<void> => {
    await readLinks(); // anonymous か linked を書く。読めなければ not_started のまま（セッションは残す）
  };

  /** 開いたとき・前面に戻ったときの確かめ（WF1 の 3 の 2〜7） */
  const reconcile = async (mode: 'open' | 'foreground'): Promise<void> => {
    if (cleanupPending) return; // 状態を読めない起動で gone：読めるまで、何も決めない
    const read = await sessionStorage.read();
    if (read.status === 'unavailable') {
      log.emitWhileFailing('session_unavailable', 'reconcile', { reason: 'reconcile' });
      return; // 何も決めない。保存の状態のまま（BR1.4）
    }
    const hasSession = read.status === 'session';
    const cur = st();

    if (cur.phase === 'not_started' || cur.phase === 'gone') {
      if (!hasSession) return;
      // 後片付けの途中の印（goneReason か、「消せた」の印のあるメモ）があるときだけ、セッションを消す。ないときは、状態をセッションから作る（SD6）
      const midCleanup = cur.goneReason !== undefined || cur.operationNote?.serverConfirmed === true;
      if (midCleanup) {
        if (canWrite()) await clearLogin('mid_cleanup');
      } else {
        await buildFromSession();
        // 状態をセッションから作れたら、ほかの anonymous・linked と同じに、使ったことを知らせる（消されていれば BR8.3。読めない起動でも）
        const built = st().phase;
        if (built === 'anonymous' || built === 'linked') {
          if ((await reportActivity()) === 'gone') await enterGone();
        }
      }
      return;
    }

    if (cur.phase === 'pending') {
      if (hasSession) {
        // 作り直しが済んだのに、状態を書く前に閉じた（BR1.5 の (3)）：anonymous にして、持ち主を入れて送る
        if (!(await readLinks())) return;
        await records.assignOwner(st().userId ?? '');
        void records.flushOwned();
      } else {
        await recreate(mode === 'open'); // 開いたときは、retryAfter にかかわらず 1 回（BR2.5）
        return;
      }
    } else if (!hasSession) {
      // anonymous・linked なのにセッションがない（BR1.5 の (1)）
      await fallBackWithoutSession();
      return;
    }

    // セッションがある（anonymous・linked）：新しくして、つながりを読み、使ったことを知らせる
    const ensured = await gate.ensureFresh();
    if (ensured.type === 'no_session') return fallBackWithoutSession();
    if (ensured.type === 'gone') return enterGone();
    if (ensured.type === 'ambiguous') return handleAmbiguous();
    if (ensured.type === 'transient') return; // 何も変えない（NFR5.18）
    await readLinks();
    if ((await reportActivity()) === 'gone') await enterGone();
  };

  /** 走っている確かめ（開いたとき・前面に戻ったとき・記録の知らせ）。終わるまで待てるように覚える */
  const track = (p: Promise<void>): Promise<void> => {
    const tracked: Promise<void> = p
      .catch((e) => {
        log.emit('operation_failed', { reason: 'check_threw', cause: e instanceof Error ? e.name : typeof e }); // 投げない
      })
      .finally(() => {
        inflight.delete(tracked);
      });
    inflight.add(tracked);
    return tracked;
  };

  /** 走っている操作があるあいだは、前面に戻ったときの確かめをしない。操作が終わってから 1 回だけ行う（BR10.2） */
  const afterOperation = (): void => {
    if (!foregroundAfter) return;
    foregroundAfter = false;
    void self.checkOnForeground();
  };

  // 記録を送って「アカウントがない」と言われた（BR3.8）：BR8.3 の道（RecordSync は、自分では捨てない）
  records.onAccountGone(() => {
    void track(enterGone());
  });

  const sessionProvider: SessionProvider = {
    async getUsable(force) {
      const ensured = await gate.ensureFresh(force ? Number.MAX_SAFE_INTEGER : undefined);
      if (ensured.type === 'fresh') return { type: 'fresh', accessToken: ensured.accessToken, userId: ensured.userId };
      return { type: ensured.type };
    },
    async diagnose() {
      const decided = await diagnoseAmbiguous();
      if (decided === 'unusable') await enterLoginLost();
      return decided; // `gone` は、RecordSync が `onAccountGone` で知らせる（BR3.8）
    },
  };

  const self: AccountCore = {
    state: view,

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    async reread() {
      // 読むだけで書かない（C-A2）。1 回の呼び出しで 1 回読む。結果は知らせで返る。ok のあとの確かめは、U6 が別に続ける
      const wasCleanup = cleanupPending;
      const goneBefore = st(); // 読み直すと、メモリの状態が、保存の中身に置きかわる。片付けの途中なら、gone を保つ
      const read = await slot.load();
      loadState = read.status === 'ok' ? 'ok' : read.status === 'corrupt' ? 'corrupt' : 'failed';
      if (wasCleanup && read.status === 'ok') {
        // 読めた：BR8.3 の順で全部行う（記録を捨てる → gone を書く → ログインを消す）。保存の中のメモは、残す
        const stored = st();
        await records.discardExcept(stored.unverifiedNote?.fromUserId, 'account_gone');
        cleanupPending = false;
        await commit(() => ({ ...stored, phase: 'gone', goneReason: goneBefore.goneReason, userId: undefined, linkedProvider: undefined, retryAfter: undefined }));
        email = undefined;
        await clearLogin('gone');
        return;
      }
      if (wasCleanup) await commit(() => goneBefore); // まだ読めない：片付けの途中のまま
      publish();
      if (read.status === 'ok') void track(reconcile('open'));
    },

    availableProviders: () => (deps.platform === 'ios' ? ['apple', 'google'] : ['google']),

    loginRestore: (): LoginRestore => sessionStorage.loginRestore(),

    async start() {
      if (running) {
        if (running.kind === 'start') return running.promise; // 2 度押しは 1 つにまとめる（BR1.3）
        return { kind: 'start', status: 'failed', error: { kind: 'busy' } };
      }
      const attemptStart = async (): Promise<AccountOperation> => {
        const cur = st();
        if (cur.phase !== 'not_started' && cur.phase !== 'gone') return { kind: 'start', status: 'failed', error: { kind: 'invalid_request' } };
        // 状態を読めない起動・片付けを待つ間は、新しいアカウントを作らない（記録の持ち主が決まらない。SD6）
        if (readStatus() === 'unreadable' || cleanupPending) return { kind: 'start', status: 'failed', error: { kind: 'network' } };
        const result = await signIn();
        if (result.type === 'ok') {
          await becomeAnonymous(result.userId);
          return { kind: 'start', status: 'succeeded' };
        }
        if (result.type === 'rate_limited') return { kind: 'start', status: 'failed', error: { kind: 'rate_limited' } }; // 状態は変えない（M2）
        if (result.type === 'network') {
          await commit((c) => ({ ...c, phase: 'pending', userId: undefined, goneReason: undefined, retryAfter: undefined }));
          return { kind: 'start', status: 'succeeded' }; // 通信がない：pending にして「できた」（BR2.2）
        }
        return { kind: 'start', status: 'failed', error: { kind: result.kind } };
      };
      const promise = attemptStart().finally(() => {
        running = undefined;
        afterOperation();
      });
      running = { kind: 'start', promise };
      return promise;
    },

    async checkOnOpen() {
      launchId = ids.uuid(); // この起動の印（メモには、書いた起動の印を入れる。BR10.2。メモは Step 22 で足す）
      const run = (async () => {
        const read = await slot.load();
        loadState = read.status === 'ok' ? 'ok' : read.status === 'corrupt' ? 'corrupt' : 'failed';
        publish(); // 通信の前に、1 回、状態を知らせる（WF1 の 3-1）
        await reconcile('open');
      })();
      await track(run);
    },

    async checkOnForeground() {
      if (running) {
        foregroundAfter = true; // 操作が終わってから 1 回だけ（BR10.2）
        return;
      }
      while (inflight.size > 0) await Promise.all([...inflight]); // 前の確かめが終わってから
      await track(reconcile('foreground'));
      if (canWrite()) await slot.flush(); // 書けていない状態があれば、全体を 1 回書き直す（SD5）
    },

    async onNetworkRestored() {
      if (running) return;
      await track(recreate(false));
    },

    sessionProvider,

    async settled() {
      for (;;) {
        if (running) await running.promise.catch(() => undefined);
        if (inflight.size > 0) await Promise.all([...inflight]);
        await slot.settled();
        if (!running && inflight.size === 0) return;
      }
    },
  };

  return self;
}
