/**
 * U6 AccountService の状態の部分（LC1 の前半。Step 18。SD1・SD2・SD5・SD6・BR1.1〜BR1.6・BR2.x・BR8.x・BR9.x・BR10.x）。
 * 状態（DeviceAccount）を書くのは、ここの `writeState`（`commit` はその上の薄い包み）の 1 か所だけ（BR1.1）。phase の移り方は、そこで 4.1 の表と照らす（BR1.2）。
 * メモリの状態が正で、書けなくても戻さない（SD5）。
 *
 * この版にあるもの：`state`・`subscribe`（すべての知らせに `readStatus`・`cleanupPending`。C-A1・C-A5）・`reread`（C-A2）・`availableProviders`・
 * `start`（はじめる）・`checkOnOpen`・`checkOnForeground`・`onNetworkRestored`・`loginRestore`（C-A7）と、RecordSync に渡す `sessionProvider`。
 * 開いたときの確かめ（WF1 の 3）：状態を読む（読めない・壊れている）→ セッションを読む → 保存の状態とセッションの食い違いを BR1.5 で決める →
 * セッションを新しくする（SessionGate。1 本）→ つながりを読む → `report_activity`（BR8.2）→ pending の作り直し（BR2.4）。
 * 「消されていた」（BR8.3）は、`report_activity`・セッションの更新・**RecordSync の `onAccountGone` の知らせ**（BR3.8）のどれから来ても、
 * 同じ道で行う：送れていない記録を捨てる（RecordSync の `discardExcept`）→ gone を書く → 端末のログインを消す（状態を先に書く）。
 * 状態を読めない起動（SD6）：メモリだけで gone にし、ディスクの片付けは次の機会に回す（`cleanupPending`）。
 * 操作（Step 20。SD7・SD13・BR4.x〜BR7.x）：つなぐ（`link`）・S0 で戻す（`restoreFromWelcome`）・S9 で戻す（`restoreIntoLinked`）・消す（`deleteAccount`）と、
 * 「この端末で消した」の知らせ（`onDeviceDeleted`）。操作は 1 つずつ（走っている間の 2 つ目は `busy`）。まとめる・消すの頼みの前に、メモ（`operationNote`）を書く。
 * しるし・印・nonce（`ProviderCredential`）は、1 つの操作の中の変数だけに持つ（結果・状態・メモ・ログ・保存に入れない。SD13）。
 * 決めてよいメモ（BR6.9）は、BR8.3・BR9.1 より先に、BR6.8（merge）・BR7.5（delete）で決める（`decideNote`）。
 * 確かめられない「消している」メモ（SD8）は、ここでは「作る」だけ（`convertToUnverified`）。決める 3 つの道・`acknowledgeLoss`・`storageHealth` は Step 22。
 * 時計・乱数・通信・保存・ログは、渡されたものだけを使う。投げない（操作は結果で返す）。
 */
import type { PaddedStore } from '../settings/paddedStore';
import type { AccountService, AccountView, AcknowledgeResult, StorageHealth } from './accountTypes';
import { createKeyedSlot } from './keyedStore';
import type { AccountLogPort } from './logPort';
import type { AuthPort, ClockPort, IdPort, OpsPort, ProviderCredential, ProvidersPort, SessionProvider, TimerPort } from './ports';
import { createOpsClient, isLinked } from './opsClient';
import {
  ACCOUNT_KEY,
  FLUSH_WAIT_LIMIT_MS,
  INACTIVE_PERIOD_MS,
  PENDING_KEY_V2,
  RECREATE_AFTER_MS,
  SESSION_KEY,
  UPGRADE_KEY,
  isAllowedPhaseChange,
} from './policy';
import type { SlotWriteResult } from './keyedStore';
import { asConfirmedDeleteNote, holdExpired, isSubject } from './unverifiedNote';
import { mapAuth, mapOps } from './replyMapper';
import type { Mapped, OpsName, OpsReply } from './replyMapper';
import type { RecordSyncOwnerPort, OwnerState } from './recordSyncTypes';
import type { SessionGate } from './sessionGate';
import type { SessionStorage } from './sessionStorage';
import type {
  AccountErrorKind,
  AccountNotice,
  AccountOperation,
  AccountOperationKind,
  AccountPhase,
  DeviceAccount,
  GoneReason,
  LoginRestore,
  OperationNote,
  Provider,
  StorageKind,
} from './types';

export type AccountServiceDeps = {
  padded: PaddedStore;
  sessionStorage: SessionStorage;
  gate: SessionGate;
  auth: AuthPort;
  ops: OpsPort;
  /** Apple・Google のサインインの窓口（`providers.ts`）。しるし・印・nonce は、これが返す `ProviderCredential` の中だけ */
  providers: ProvidersPort;
  records: RecordSyncOwnerPort;
  clock: ClockPort;
  /** ログアウト・切り替えの前の送りを待つ上限（`FLUSH_WAIT_LIMIT_MS`）を作る。テストは、偽のタイマーで進める（U5。TD3） */
  timer: TimerPort;
  ids: IdPort;
  log: AccountLogPort;
  platform: 'ios' | 'android';
};

/** `AccountService`（`accountTypes.ts`）の全部の口 ＋ 組み立て・テスト用の 2 つ */
export type AccountCore = Pick<
  AccountService,
  | 'state'
  | 'subscribe'
  | 'reread'
  | 'availableProviders'
  | 'storageHealth'
  | 'acknowledgeLoss'
  | 'start'
  | 'link'
  | 'restoreFromWelcome'
  | 'restoreIntoLinked'
  | 'deleteAccount'
  | 'logout'
  | 'switchAccount'
  | 'onDeviceDeleted'
  | 'checkOnOpen'
  | 'checkOnForeground'
  | 'onNetworkRestored'
  | 'loginRestore'
  | 'initForUpgrade'
> & {
  /** RecordSync に渡す、使えるセッションの窓口（SD2・SD11）。組み立てが、RecordSync に渡す */
  sessionProvider: SessionProvider;
  /** 走っている操作・確かめ・状態の書き込みが、すべて終わるまで待つ（テスト・組み立て用） */
  settled(): Promise<void>;
};

/** 保存の種類（`StorageKind`）と、印の付く保存のキー（GR14-a。U7 には、種類の名前だけを見せる） */
const KIND_KEYS: Readonly<Record<StorageKind, string>> = {
  state: ACCOUNT_KEY,
  session: SESSION_KEY,
  records: PENDING_KEY_V2,
  upgrade: UPGRADE_KEY,
};
const isStorageKind = (kind: unknown): kind is StorageKind => typeof kind === 'string' && Object.prototype.hasOwnProperty.call(KIND_KEYS, kind);

const PHASES: readonly AccountPhase[] = ['not_started', 'pending', 'anonymous', 'linked', 'gone'];
/** 保存の状態の「わけ」の読み。`logged_out`（U5）を足さないと、ログアウトのあとの状態が「読めない」扱いで退けられる（NFR4.2） */
const GONE_REASONS: readonly GoneReason[] = ['other_device', 'inactive', 'merged', 'session_lost', 'logged_out'];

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
    // `logged_out`（U5。BR1.4）は受けない：ログアウトは設定の画面から押すので、保存の頼みが走っていることがほぼなく、持ち主なしの記録を作ると、次に入ったアカウントに渡ってしまう
    return { accepting: account.goneReason === 'merged' || account.goneReason === 'session_lost' };
  }
  return { accepting: false }; // gone（other_device・inactive）
}

type SignIn = { type: 'ok'; userId: string } | { type: 'rate_limited' } | { type: 'network' } | { type: 'error'; kind: 'server_error' | 'invalid_request' };

/** 決めてよいメモの答え：`none`（メモなし・または決めずに続けてよい）・`decided`（メモで状態を決めた）・`unknown`（確かめられない。メモを残して次の機会に） */
type NoteDecision = 'none' | 'decided' | 'unknown';
/** 書く前に確かめる期待（受けたときに、メモリの写しに対して確かめる） */
type StateExpect = { phase: AccountPhase; userId?: string; guard?: (current: DeviceAccount) => boolean };

const fail = (kind: AccountOperationKind, error: AccountErrorKind): AccountOperation => ({ kind, status: 'failed', error: { kind: error } });
const succeed = (kind: AccountOperationKind, notice?: AccountNotice): AccountOperation => ({
  kind,
  status: 'succeeded',
  ...(notice !== undefined ? { notice } : {}),
});

export function createAccountService(deps: AccountServiceDeps): AccountCore {
  const { padded, sessionStorage, gate, auth, ops, records, clock, timer, ids, log } = deps;
  const opsClient = createOpsClient(ops);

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
  /**
   * 片付けの途中（BR8.3 の続き）の状態。**旗を 2 つに分けず、1 つの値にする**（`cleanupPending` と止めの旗が食い違う形を、作りで防ぐ。R-10）。
   * - `undefined`：途中でない
   * - `unreadable`：状態を読めない起動で「アカウントがない」を受けた。メモリの状態も gone（SD6）
   * - `held`：保存は読めたが、保存の中のメモを決められず（通信がない）、止めている。メモリの状態は保存の中身（anonymous など。メモを決めるため）。
   *   画面と、記録の持ち主の知らせだけ gone（`effective()`。R-06）
   * 出る所は `endCleanup()` だけ。
   */
  let cleanup: { kind: 'unreadable' | 'held'; goneReason: GoneReason | undefined } | undefined; // gone の理由は、どちらの値にも持たせる（メモリが保存の中身に置きかわっても残る。R-16）
  let email: string | undefined;
  /** この起動の印。メモに入れる（書いた起動と今の起動が違えば、前の起動で閉じたメモ。BR6.9・BR10.2） */
  let launchId = ids.uuid();
  const listeners = new Set<(view: AccountView) => void>();
  const deviceDeletedListeners = new Set<() => void | Promise<void>>();
  /** 走っている操作（BR1.3）。同じ「はじめる」は、結果を共有する */
  let running: { kind: AccountOperation['kind']; promise: Promise<AccountOperation> } | undefined;
  let foregroundAfter = false;
  /** 消す頼みの返事を待つ間に「アカウントがない」を受けた（R-01）：操作が終わってから、1 回だけ扱う */
  let goneAfterDelete = false;
  const inflight = new Set<Promise<void>>();

  const canWrite = () => loadState === 'ok' || loadState === 'corrupt';
  const st = (): DeviceAccount => slot.get();

  const readStatus = (): 'ok' | 'unreadable' => (loadState === 'failed' || slot.isBlocked() ? 'unreadable' : 'ok');

  /** 片付けを止めている（`held`）：メモリは保存の中身。外へは gone を見せる（`effective()`）。止めている間に動く道は、ここで止める（R-06・R-10・R-11） */
  const isHeld = (): boolean => cleanup?.kind === 'held';
  /** 片付けの途中から出る**唯一の場所**（`cleanup` を下ろす）。出口：メモの道で片付いた・BR8.3 で片付いた・承認のある回復（`acknowledgeLoss('state')`） */
  const endCleanup = (): void => {
    cleanup = undefined;
  };
  /**
   * **外へ見せる状態**（画面の知らせ・記録の持ち主の知らせ）。止めている間は gone（メモリの anonymous などは見せない）。
   * 外へ出す所は、ここだけを通す（`view()`・`publish()`）。中の処理（メモを決める道）は、メモリの `st()` を使う
   */
  const effective = (): DeviceAccount =>
    cleanup !== undefined
      ? { ...st(), phase: 'gone', goneReason: cleanup.goneReason ?? st().goneReason ?? 'inactive', userId: undefined, linkedProvider: undefined }
      : st(); // 片付けの途中のあいだは、`held` も `unreadable` も gone（`unreadable` は読みを待つ間に保存の中身へ置きかわることがある。R-19）

  const view = (): AccountView => ({
    ...effective(),
    readStatus: readStatus(),
    cleanupPending: cleanup !== undefined,
    ...(email !== undefined && effective().phase === 'linked' ? { linkedEmail: email } : {}),
  });

  const publish = () => {
    records.currentOwner(ownerStateOf(effective()));
    const v = view();
    for (const l of [...listeners]) {
      try {
        l(v);
      } catch {
        // 聞き手が失敗しても、結果は変えない
      }
    }
  };

  /**
   * 状態を書く**唯一の場所**（BR1.1・BR1.2）。ここ以外で `slot.mutate`・`slot.reset` を呼ばない（UT-45 が見張る）。
   * - `change`：phase が変わるとき、4.1 の表（`isAllowedPhaseChange`）と照らす。ない移り方は、**状態を書かず**、警告を 1 つ記録する（`invalid_transition`。NFR11.3）
   * - `recover`：承認のある回復（`acknowledgeLoss('state')`）。読めなかった状態を捨てて、空（not_started）から始める。書く前の状態は読めていないので、
   *   表の「今の状態」が決まらない。表の外に置く名前つきの例外はこれだけ（このあと `reconcile` が、Auth から本当の状態を作る）
   */
  const writeState = async (
    write: { kind: 'change'; change: (current: DeviceAccount) => DeviceAccount; expect?: StateExpect } | { kind: 'recover' },
  ): Promise<{ result: SlotWriteResult; invalid: boolean }> => {
    if (write.kind === 'recover') return { result: await slot.reset({ phase: 'not_started' }), invalid: false };
    const { change, expect } = write;
    let invalid: { from: AccountPhase; to: AccountPhase } | undefined;
    const pending = slot.mutate((cur) => {
      if (expect && (cur.phase !== expect.phase || cur.userId !== expect.userId || (expect.guard && !expect.guard(cur)))) {
        return { rejected: 'stale' };
      }
      const next = change(cur);
      if (!isAllowedPhaseChange(cur.phase, next.phase)) {
        invalid = { from: cur.phase, to: next.phase };
        return { rejected: 'stale' }; // 書かない
      }
      return { next };
    });
    publish();
    const result = await pending;
    if (invalid) log.emit('invalid_transition', { phase: `${invalid.from}>${invalid.to}` });
    return { result, invalid: invalid !== undefined };
  };

  /**
   * 消す手順（記録を捨てる・ログインを消す）の**前に**、4.1 の表で「その phase へ移ってよいか」を見る（BR1.2）。
   * だめなら、何も消さず、警告を 1 つ出して false を返す（呼び元は、そこで止める）。BR8.3 の順（記録を捨てる → gone を書く）は変えない。
   * `writeState` が書く前に表と照らすのは、そのまま（二重の守り。ここで止めれば、`writeState` までは進まないので、警告は 1 つ）
   */
  const mayMoveTo = (to: AccountPhase): boolean => {
    const from = st().phase;
    if (isAllowedPhaseChange(from, to)) return true;
    log.emit('invalid_transition', { phase: `${from}>${to}` });
    return false;
  };

  /** 状態の書き込み（BR1.1。1 本の列）。メモリの状態が正：書けなくても戻さない。期待は、受けたときに確かめる。表にない移り方は `stale`（何も書かない） */
  const commit = async (change: (current: DeviceAccount) => DeviceAccount, expect?: StateExpect): Promise<'ok' | 'stale' | 'unsaved'> => {
    const { result } = await writeState({ kind: 'change', change, expect });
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
    if (isHeld()) return; // 片付けを止めている間は、新しい匿名のアカウントを作らない（通信が戻った知らせでも。R-11）
    const cur = st();
    if (cur.phase !== 'pending') return;
    if (decidableNote()) return; // 決めてよいメモ（まだ決まっていない消す・まとめ）がある間は、作り直さない：メモが決まって S0 に戻る前に、新しい匿名のアカウントを作らない（R-23 と同じ困りごと）。メモは、次の確かめ（通信が戻ったとき・前面・開いたとき）が決める
    if (!ignoreRetryAfter && cur.retryAfter !== undefined && clock.now() < cur.retryAfter) return;
    // ログインの値の置き場が読めない間は、新しい匿名のアカウントを作らない（作っても、端末が持てるか分からない。SD1・NFR5.10）
    const stored = await sessionStorage.read();
    if (stored.status === 'unavailable') {
      log.emitWhileFailing('session_unavailable', 'recreate', { reason: 'recreate' });
      return;
    }
    const result = await signIn();
    if (result.type === 'ok') await becomeAnonymous(result.userId);
    else if (result.type === 'rate_limited') {
      await commit((c) => ({ ...c, retryAfter: clock.now() + RECREATE_AFTER_MS }), { phase: 'pending' });
    }
  };

  // ---- メモ（operationNote）の決め（BR6.8・BR6.9・BR7.5。SD7） ----

  /** 決めてよいメモ（BR6.9）：前の起動で閉じた（launchId が違う）か、終わったが決まっていない（unsettled）もの。今の起動の running は、走っている自分の操作のもの */
  const decidableNote = (): OperationNote | undefined => {
    const note = st().operationNote;
    if (!note) return undefined;
    if (note.state === 'running' && note.launchId === launchId) return undefined;
    return note;
  };

  const clearNote = (): Promise<'ok' | 'stale' | 'unsaved'> => commit((cur) => (cur.operationNote ? { ...cur, operationNote: undefined } : cur));

  const settleNote = (extra: Partial<OperationNote> = {}): Promise<'ok' | 'stale' | 'unsaved'> =>
    commit((cur) => (cur.operationNote ? { ...cur, operationNote: { ...cur.operationNote, ...extra, state: 'unsettled' } } : cur));

  /** 「この端末で消した」を、聞き手すべてに知らせる。1 つでも失敗したら（または聞き手がなければ）false（メモを残して、次の起動でもう一度知らせる。少なくとも 1 回。SD7） */
  const notifyDeviceDeleted = async (): Promise<boolean> => {
    if (deviceDeletedListeners.size === 0) return false;
    let allOk = true;
    for (const listener of [...deviceDeletedListeners]) {
      try {
        await listener();
      } catch (e) {
        allOk = false;
        log.emit('operation_failed', { reason: 'device_deleted_listener', cause: e instanceof Error ? e.name : typeof e });
      }
    }
    return allOk;
  };

  /** 保存の phase が gone（アカウントのない形で、gone → not_started は表にない）。メモが「アカウントはもうない」と言うとき、phase を動かさずにメモの片付けだけ終える（M54 の形 (b)。pending は、表に pending → not_started を足して、ふつうに not_started へ移す。本人の決め） */
  const isAccountless = (): boolean => st().phase === 'gone';

  /**
   * 消せたあとの後片付け（SD7 の手順 1〜6。BR7.2）。途中で止まっても、「消せた」の印で、あとの手順から続けられる。
   * 状態を読めない・書けない起動でも、メモリの写しが正なので続ける（書けなかった分は、状態の書き直し（`flush`）が書く）。
   */
  const finishDeleteCleanup = async (note: OperationNote): Promise<boolean> => {
    const accountless = isAccountless();
    if (!accountless && !mayMoveTo('not_started')) return false; // 表にない移り方：何も消さずに止める（BR1.2）。止まったことを、呼び手に返す（R-01）
    if (note.serverConfirmed !== true) {
      await commit((cur) => (cur.operationNote ? { ...cur, operationNote: { ...cur.operationNote, serverConfirmed: true } } : cur)); // 1
    }
    // 2：消すアカウント（メモの `fromUserId`）の記録と、持ち主なしの記録だけ。ほかのアカウントの記録は残す（BR3.4・NFR4.6。今の持ち主の知らせでなく、対象の userId で決める）
    await records.discardAll('device_deleted', note.fromUserId === '' ? undefined : note.fromUserId);
    if (!accountless) {
      await commit((cur) => ({
        ...cur,
        phase: 'not_started',
        goneReason: undefined,
        userId: undefined,
        linkedProvider: undefined,
        retryAfter: undefined,
      })); // 3：メモ（「消せた」の印を含む）と unverifiedNote は残す
    } // すでに gone なら、phase は変えない（表にない gone→not_started を足さない。M54 の形 (b)）
    email = undefined;
    await clearLogin('deleted'); // 4
    const notified = await notifyDeviceDeleted(); // 5
    if (notified) await commit((cur) => ({ ...cur, operationNote: undefined, unverifiedNote: undefined })); // 6
    else log.emitWhileFailing('operation_failed', 'device_deleted_not_notified', { reason: 'device_deleted_not_notified' });
    return true;
  };

  /**
   * 持ち主を空にする（捨てない）：**指したアカウントの記録だけ**（BR3.6）。ほかのアカウント（ログアウトで残った元のアカウントなど）の記録は、持ち主を変えない。
   * ただし、確かめられない「消している」メモのアカウント（`unverifiedNote.fromUserId`）の記録は、空にしない（置いて、2 年待つ。SD8）
   */
  const releaseOwner = async (userId: string | undefined): Promise<void> => {
    if (userId === undefined || userId === '' || userId === st().unverifiedNote?.fromUserId) return;
    await records.clearOwner(userId);
  };

  /**
   * 「消えていた」で、記録を捨てる対象のアカウント（BR3.5・NFR4.6）：その状態のアカウント（`userId`）。今の持ち主の知らせでなく、これで決める
   * （片付けを止めている間は、知らせの userId が空になる）。確かめられないメモのアカウントの記録は、捨てない（SD8 の (3)）：そのときは、持ち主なしの記録だけ
   */
  const discardTargetOf = (account: DeviceAccount): string | undefined =>
    account.userId !== undefined && account.userId === account.unverifiedNote?.fromUserId ? undefined : account.userId;

  /**
   * まとめは済んだとみる（BR6.8）：not_started・merged。記録は捨てず、**まとめる元（`fromUserId`）の記録だけ**持ち主を空にする（S0 で戻したら送る。BR3.6）。
   * ほかのアカウント（ログアウトで残った元のアカウントなど）の記録は、持ち主を変えない。ログインを消す
   */
  const enterMerged = async (fromUserId: string): Promise<boolean> => {
    const accountless = isAccountless();
    if (!accountless && !mayMoveTo('not_started')) return false; // 表にない移り方：何も消さずに止める（BR1.2）。止まったことを呼び手に返す（R-08）
    await releaseOwner(fromUserId);
    await commit((cur) =>
      accountless
        ? { ...cur, operationNote: undefined } // すでに gone：phase も gone の理由も変えず、メモだけ終える（M54 の形 (b)）
        : {
            ...cur,
            phase: 'not_started',
            goneReason: 'merged',
            userId: undefined,
            linkedProvider: undefined,
            retryAfter: undefined,
            operationNote: undefined,
          },
    );
    email = undefined;
    await clearLogin('merged');
    return true;
  };

  /** 決めてよいメモで、「アカウントがもうない」と分かったときの答え：merge は merged（BR6.8）、delete は後片付け（BR7.5。M26・M27 は出さない） */
  const applyNoteGone = async (note: OperationNote): Promise<boolean> => {
    const done = note.kind === 'merge' ? await enterMerged(note.fromUserId) : await finishDeleteCleanup(note);
    if (done) {
      // メモの道で片付けが済んだ：片付けの途中の印を下ろす（R-06）
      endCleanup();
    }
    return done; // 止まったとき（表にない移り方）は false：呼び手は「決めた」と言わない（R-08）
  };

  /** 確かめられない「消している」メモに移す（SD8。メモを `unverifiedNote` に。決める 3 つの道は Step 22） */
  const convertToUnverified = async (note: OperationNote): Promise<void> => {
    await commit((cur) => ({
      ...cur,
      operationNote: undefined,
      unverifiedNote: { fromUserId: note.fromUserId, startedAt: note.startedAt, accountKind: cur.phase === 'linked' ? 'linked' : 'anonymous' },
    }));
  };

  /** メモのアカウントがあるかを、1 回確かめる（SD2・SD8）。「消せた」の印があれば、確かめずに gone */
  const probeNoteAccount = async (note: OperationNote): Promise<'gone' | 'exists' | 'unknown' | 'unverified'> => {
    if (note.serverConfirmed === true) return 'gone';
    const ensured = await gate.ensureFresh();
    if (ensured.type === 'gone') return 'gone';
    if (ensured.type === 'transient') return 'unknown';
    if (ensured.type === 'no_session') return 'unverified';
    if (ensured.type === 'ambiguous') {
      const decided = await diagnoseAmbiguous();
      return decided === 'gone' ? 'gone' : decided === 'transient' ? 'unknown' : 'unverified';
    }
    if (ensured.userId !== note.fromUserId) return 'unverified'; // 新しいアカウントの返事では決めない（SD8）
    const mapped = await opsClient.reportActivity();
    if (mapped.type === 'gone') return 'gone';
    if (mapped.type === 'ok') return 'exists';
    return 'unknown';
  };

  /** 決めてよいメモがあれば、ほかの決まり（BR8.3・BR9.1・操作）より先に、メモで決める（BR6.9） */
  const decideNote = async (): Promise<NoteDecision> => {
    const note = decidableNote();
    if (!note) return 'none';
    if (!canWrite()) return 'unknown';
    if (note.kind === 'delete' && note.serverConfirmed === true) {
      return (await applyNoteGone(note)) ? 'decided' : 'unknown'; // 印があるので、返事を待たずに続ける（SD7）。表で止まったら、決めたと言わない（R-08）
    }
    const probe = await probeNoteAccount(note);
    if (probe === 'gone') {
      return (await applyNoteGone(note)) ? 'decided' : 'unknown';
    }
    if (probe === 'exists') {
      if (note.kind === 'merge' && note.needsContinue === true) return 'none'; // 元のアカウントが残っていて、続きが要る：メモを残す（NFR5.6）
      await clearNote(); // まとめ・消すは済んでいない
      return 'none';
    }
    if (probe === 'unverified') {
      if (note.kind === 'merge') {
        return (await enterMerged(note.fromUserId)) ? 'decided' : 'unknown'; // 確かめられないまとめは merged（SD8・NFR5.19 の終わり）。表で止まったら、決めたと言わない（R-08）
      }
      await convertToUnverified(note);
      return 'none';
    }
    return 'unknown';
  };

  /** 消されていた（BR8.3）：記録を捨てる → gone を書く → 端末のログインを消す（状態を先に書く）。読めない起動は、メモリだけ（SD6） */
  const enterGone = async (): Promise<void> => {
    if (isHeld()) return; // 片付けを止めている間は、何も決めない。次の reread が、メモで決める（R-06・R-10）
    const note = decidableNote();
    if (note && canWrite()) {
      await applyNoteGone(note); // 決めてよいメモがあれば、先にメモで（BR6.9）。M26・M27 は出さない
      return;
    }
    const prev = st();
    if (prev.phase === 'gone' && cleanup === undefined) return;
    const held = prev.unverifiedNote;
    if (held && canWrite() && isSubject(held, prev.userId)) {
      // 確かめられないメモのアカウント自身が「ない」と分かった（SD8 の (a)）：「消せた」の印を書いて、後片付けを続ける。メモは手順 6 で消える
      const confirmed = asConfirmedDeleteNote(held, launchId);
      await commit((cur) => ({ ...cur, operationNote: confirmed }));
      await finishDeleteCleanup(confirmed);
      return;
    }
    const reason: GoneReason = prev.phase === 'linked' ? 'other_device' : 'inactive';
    if (!canWrite()) {
      // 状態を読めない起動：何も書かず、何も消さない。メモリだけ gone にして、片付けは次の機会に回す（`cleanupPending`）
      cleanup = { kind: 'unreadable', goneReason: reason };
      await commit((cur) => ({ ...cur, phase: 'gone', goneReason: reason, userId: undefined, linkedProvider: undefined, retryAfter: undefined }));
      log.emitOnce('cleanup_pending', 'gone');
      return;
    }
    if (!mayMoveTo('gone')) return; // 表にない移り方：記録もログインも消さずに止める（BR1.2）。このあと BR8.3 の順は、そのまま
    // 捨てるのは、消えたアカウント（`prev.userId`）の記録と、持ち主なしの記録だけ。ほかのアカウントの記録（確かめられないメモの持ち主・ログアウトで残った元のアカウント）は残る（BR3.5・NFR4.6）
    await records.discardAll('account_gone', discardTargetOf(prev));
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
    if (isHeld()) return; // 片付けを止めている間は、何も決めず、新しい匿名のアカウントも作らない（R-06・R-11）
    const prev = st();
    if (prev.phase !== 'anonymous' && prev.phase !== 'linked') return;
    if (!canWrite()) return; // 状態を読めない起動：何も決めない（記録・ログインを、そのまま）
    if (prev.phase === 'anonymous') {
      // 元には戻れないので、その匿名のアカウントの記録だけ、持ち主を空にする（新しい匿名のアカウントが引き継ぐ。BR3.6）
      await releaseOwner(prev.userId);
      await commit((cur) => ({ ...cur, phase: 'pending', userId: undefined, linkedProvider: undefined, goneReason: undefined }));
      email = undefined;
      await clearLogin('login_lost');
      await recreate(true);
    } else {
      // つないだ人：持ち主は空にしない。元のアカウントの持ち物のまま残す（BR3.7。ログアウトと同じ）。同じアカウントで入り直せば見え、別のアカウントには渡らない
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
    // 決めてよいメモは、確かめの初め（`reconcile` の `decideNote`）で、先に決めている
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

  /** 保存の phase がアカウントのない形（`pending`・`not_started`）なのにログインが残るとき、そのログインが生きているかを 1 回確かめる（M54 の形 (a)）。`dead`：アカウントがない・使えない／`alive`：生きている・ログインがない／`unknown`：確かめられない */
  const probeLogin = async (): Promise<'dead' | 'alive' | 'unknown'> => {
    const ensured = await gate.ensureFresh();
    if (ensured.type === 'gone') return 'dead';
    if (ensured.type === 'transient') return 'unknown';
    if (ensured.type === 'ambiguous') return (await diagnoseAmbiguous()) === 'transient' ? 'unknown' : 'dead';
    if (ensured.type === 'no_session') return 'alive';
    // fresh：鍵の残りが長いと、窓口は通信せずに fresh を返す（`sessionGate`）。止めを始めた「アカウントがない」は、使えた鍵での確かめから来ているので、サーバーへ 1 回確かめる
    const mapped = await opsClient.reportActivity();
    if (mapped.type === 'gone') return 'dead';
    if (mapped.type === 'ok') return 'alive';
    return 'unknown';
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
    // SD8 の (b)：確かめられないメモのアカウント自身の、使えるセッションをもう一度得た。アカウントはあるとみて、メモを消し、置いていた記録を送る
    const held = st().unverifiedNote;
    if (held && isSubject(held, links.userId)) {
      await commit((c) => ({ ...c, unverifiedNote: undefined }));
      void records.flushOwned();
    }
    return true;
  };

  /** SD8 の (c)：置いていた記録を手放す期間（2 年）が過ぎたら、`fromUserId` の記録だけを捨てて、メモを消す。新しいアカウントの記録は残る */
  const expireHeldRecords = async (): Promise<void> => {
    const held = st().unverifiedNote;
    if (!held || !canWrite() || !holdExpired(held, clock.now())) return;
    await records.discardOwner(held.fromUserId, 'expired_hold');
    await commit((cur) => ({ ...cur, unverifiedNote: undefined }));
  };

  /** 保存の状態が空（または壊れている・読めない）で、セッションがあるとき：状態を、セッションから作る（NFR5.10 の (2)） */
  const buildFromSession = async (): Promise<void> => {
    await readLinks(); // anonymous か linked を書く。読めなければ not_started のまま（セッションは残す）
  };

  /** 開いたとき・前面に戻ったときの確かめ（WF1 の 3 の 2〜7） */
  const reconcile = async (mode: 'open' | 'foreground'): Promise<void> => {
    if (cleanup) return; // 片付けの途中（読めない起動で gone・止めている）：読み直し（reread）が決めるまで、何も決めない
    const decided = await decideNote(); // 決めてよいメモは、BR8.3・BR9.1 より先に（BR6.9）
    if (decided !== 'none') return; // メモで決めた、または確かめられない（メモを残して、次の機会に）
    await expireHeldRecords(); // 確かめられないメモの 2 年（SD8 の (c)）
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
    if (goneAfterDelete) {
      // 消す頼みの間に来た「アカウントがない」（R-01）：消せていれば、もう not_started か gone。そのときは何もしない（余計な警告を出さない）
      goneAfterDelete = false;
      const phase = st().phase;
      if (phase !== 'not_started' && phase !== 'gone') void track(enterGone());
    }
    if (!foregroundAfter) return;
    foregroundAfter = false;
    void self.checkOnForeground();
  };

  // 記録を送って「アカウントがない」と言われた（BR3.8）：BR8.3 の道（RecordSync は、自分では捨てない）
  records.onAccountGone((ownerUserId) => {
    // 知らせの持ち主（送った記録の持ち主）が、今のアカウントと違えば、何もしない（U5。承認の場の点 2・NFR6.3）：
    // 10 秒の上限に着いたあとも続く元のアカウントの送りが、切り替えた先（や、ログアウトのあと入り直した先）を「消えていた」にしない
    if (ownerUserId !== undefined && ownerUserId !== st().userId) return;
    if (isHeld()) return; // 片付けを止めている間は、何もしない。次の reread が、メモで決める（R-06）
    if (running?.kind === 'delete') {
      goneAfterDelete = true; // 消す頼みの返事を待つ間は、先に gone にしない。返事が来て後片付けが済んでから扱う（R-01）
      return;
    }
    void track(enterGone());
  });

  // ---- 操作（つなぐ・戻す・消す。Step 20） ----

  /** 操作は 1 つずつ（BR1.3）。走っている間の 2 つ目は `busy`。投げない */
  const beginOp = (kind: AccountOperationKind, work: () => Promise<AccountOperation>): Promise<AccountOperation> => {
    if (running) return Promise.resolve(fail(kind, 'busy'));
    const promise = (async (): Promise<AccountOperation> => {
      try {
        return await work();
      } catch (e) {
        log.emit('operation_failed', { kind, cause: e instanceof Error ? e.name : typeof e });
        return fail(kind, 'server_error');
      }
    })().finally(() => {
      running = undefined;
      afterOperation();
    });
    running = { kind, promise };
    return promise;
  };

  /**
   * 操作の前の確かめ：状態を読めない起動・片付けを待つ間は `network`（UT-07）。決めてよいメモがあれば、先にメモで決める（NFR5.5。確かめられなければ `network`）。
   * 状態の種類が合わなければ `invalid_request`（メモで決めて変わったときは `account_gone`。画面は、状態を見て S0 へ）。
   * まとめの「続きが要る」メモがあるときは、S9 の「記録を守る」（`restore_merge`）だけが進める。ほかの操作は `incomplete`（NFR5.5・NFR5.6）
   */
  const prelude = async (kind: AccountOperationKind, allowed: readonly AccountPhase[]): Promise<AccountOperation | undefined> => {
    if (readStatus() === 'unreadable' || cleanup !== undefined) return fail(kind, 'network');
    const decided = await decideNote();
    if (decided === 'unknown') return fail(kind, 'network');
    const cur = st();
    if (!allowed.includes(cur.phase)) return fail(kind, decided === 'decided' ? 'account_gone' : 'invalid_request');
    if (cur.operationNote && !(kind === 'restore_merge' && cur.operationNote.kind === 'merge')) return fail(kind, 'incomplete');
    return undefined;
  };

  /** 頼む前に、使えるセッションを 1 本の道で用意する（SessionGate）。使えなければ、理由の種類を返す */
  const requireFresh = async (): Promise<{ ok: true } | { ok: false; error: AccountErrorKind }> => {
    const ensured = await gate.ensureFresh();
    switch (ensured.type) {
      case 'fresh':
        return { ok: true };
      case 'transient':
        return { ok: false, error: 'network' };
      case 'gone':
        await enterGone();
        return { ok: false, error: 'account_gone' };
      case 'no_session':
        void track(fallBackWithoutSession());
        return { ok: false, error: 'not_authenticated' };
      default:
        void track(handleAmbiguous());
        return { ok: false, error: 'not_authenticated' };
    }
  };

  /**
   * ログアウト・切り替えの前の「送れるだけ送る」（U5。BR1.2・BR2.2）。待つのは `FLUSH_WAIT_LIMIT_MS`（10 秒）まで（NFR6.2。渡されたタイマーで作る）。
   * 着いたら、送れなかった分は元のアカウントの持ち物のまま端末に残して先に進む。送りは取り消さない（TD3）。その結果では、状態を書き換えない・ログアウト・切り替えを取り消さない
   * （NFR6.3。続いた送りが「アカウントがない」を受けても、知らせの持ち主が今のアカウントと違えば、何もしない。`onAccountGone`）。ログに残すのは、上限に着いたことだけ（失敗ではない。NFR8.7）。
   * 戻り値：続けてよいとき true。送る間に「アカウントがない」と分かった・状態が変わった（頼んだ時のアカウントでなくなった）ときは false（呼び手は `account_gone`。NFR6.11）
   */
  const sendBeforeLeaving = async (kind: 'logout' | 'switch', base: DeviceAccount): Promise<boolean> => {
    let cancel: () => void = () => undefined;
    const limit = new Promise<'limit'>((resolve) => {
      cancel = timer.after(FLUSH_WAIT_LIMIT_MS, () => resolve('limit'));
    });
    const sending = records.flushOwned().then(
      () => 'done' as const,
      () => 'done' as const, // 投げない約束。投げても、送れなかった分として進む
    );
    const first = await Promise.race([sending, limit]);
    cancel();
    if (first === 'limit') log.emit('flush_limit_reached', { kind });
    while (inflight.size > 0) await Promise.all([...inflight]); // 送って「アカウントがない」と分かった知らせ（BR3.8）の処理が終わるのを待つ
    const now = st();
    return cleanup === undefined && now.phase === 'linked' && now.userId === base.userId;
  };

  /** 返事の種類を、操作のまちがいの種類にする（`ok` でないとき）。`gone` は、アカウントがない（BR8.3 の道へ） */
  const errorOf = async (mapped: Mapped): Promise<AccountErrorKind> => {
    if (mapped.warn) log.emitOnce('unexpected_reply', `ops:${mapped.warn.status ?? ''}`, { kind: mapped.warn.source, status: mapped.warn.status });
    if (mapped.type === 'kind') return mapped.kind;
    if (mapped.type === 'gone') {
      await enterGone();
      return 'account_gone';
    }
    return 'network'; // transient・ambiguous：結果が分からない
  };

  /**
   * Apple・Google でサインインして、しるし・印・nonce を受け取る。**`fn` の中だけで使い、終わったら手放す**（SD13）。
   * 操作をまたいで持たない。やめたら `cancelled`（何も変えない。BR4.5）。Android の Apple は `invalid_request`（BR4.1）
   */
  const withCredential = async (
    kind: AccountOperationKind,
    provider: Provider,
    fn: (credential: ProviderCredential) => Promise<AccountOperation>,
  ): Promise<AccountOperation> => {
    if (provider === 'apple' && deps.platform !== 'ios') return fail(kind, 'invalid_request');
    let signed: Awaited<ReturnType<ProvidersPort['signIn']>> | undefined;
    try {
      signed = await deps.providers.signIn(provider);
    } catch {
      return fail(kind, 'server_error');
    }
    if (signed.type === 'cancelled') return fail(kind, 'cancelled');
    if (signed.type === 'failed') return fail(kind, signed.kind);
    // Apple は、いつも nonce を付ける（本人の決め 2026-12-01。Google だけ付けない）。窓口が nonce なしの Apple のしるしを返したら、何も送らずに止める
    if (signed.credential.provider === 'apple' && !signed.credential.nonce) {
      log.emit('operation_failed', { kind, reason: 'apple_without_nonce' });
      return fail(kind, 'server_error');
    }
    let credential: ProviderCredential | undefined = signed.credential;
    signed = undefined;
    try {
      return await fn(credential);
    } finally {
      credential = undefined;
    }
  };

  /** Apple で戻したあと、使わなかった印で、Apple の情報をサーバーに 1 回渡す。失敗しても止めない（BR5.3） */
  const registerAppleBestEffort = async (credential: ProviderCredential): Promise<void> => {
    if (credential.provider !== 'apple' || !credential.authorizationCode) return;
    try {
      const fresh = await gate.ensureFresh();
      if (fresh.type !== 'fresh') return;
      const mapped = await opsClient.registerAppleCredential(credential.authorizationCode, credential.idToken, credential.nonce);
      if (mapped.type !== 'ok') log.emit('operation_failed', { reason: 'register_apple_best_effort', kind: mapped.type === 'kind' ? mapped.kind : mapped.type });
    } catch {
      log.emit('operation_failed', { reason: 'register_apple_best_effort' });
    }
  };

  /** 今のアカウントに、受け取ったしるしでつなぐ（BR4.2・BR4.3）。Apple は、サーバーへの受け渡しが先。つなげたら linked */
  const performLink = async (kind: AccountOperationKind, credential: ProviderCredential): Promise<AccountOperation> => {
    const base = st();
    const fresh = await requireFresh();
    if (!fresh.ok) return fail(kind, fresh.error);
    if (credential.provider === 'apple') {
      const registered = await opsClient.registerAppleCredential(credential.authorizationCode ?? '', credential.idToken, credential.nonce);
      if (registered.type !== 'ok') return fail(kind, await errorOf(registered)); // already_linked・network など。つながずに止める
    }
    const ran = await gate.runWithFresh(async () => {
      try {
        return await auth.linkWithIdToken(credential.provider, credential.idToken, credential.nonce);
      } catch {
        return { reply: { type: 'no_reply' as const } };
      }
    });
    if (ran.type !== 'used') return fail(kind, ran.type === 'transient' ? 'network' : 'not_authenticated');
    const linked = mapAuth('link_identity', ran.value.reply);
    if (linked.type !== 'ok') return fail(kind, await errorOf(linked));
    const committed = await commit(
      (cur) => ({ ...cur, phase: 'linked', linkedProvider: credential.provider, goneReason: undefined, lastServerContactAt: clock.now() }),
      { phase: 'anonymous', userId: base.userId },
    );
    if (committed === 'stale') return fail(kind, st().phase === 'gone' ? 'account_gone' : 'server_error');
    await readLinks(); // つないだ相手・アドレスを Auth から読む（読めなければ、保存の状態のまま）
    return succeed(kind);
  };

  const sessionProvider: SessionProvider = {
    async getUsable(force) {
      const ensured = await gate.ensureFresh(force ? Number.MAX_SAFE_INTEGER : undefined);
      if (ensured.type === 'fresh') return { type: 'fresh', accessToken: ensured.accessToken, userId: ensured.userId };
      return { type: ensured.type };
    },
    async diagnose() {
      if (isHeld()) return 'transient'; // 片付けを止めている間は、何も決めず、新しいアカウントも作らない。次の reread に回す（R-06）
      const decided = await diagnoseAmbiguous();
      if (decided === 'unusable') await enterLoginLost();
      return decided; // `gone` は、RecordSync が `onAccountGone` で知らせる（BR3.8）
    },
  };

  /** `reread` の 1 回分（`self.reread` が 1 本にまとめて呼ぶ。R-15）。読むだけで書かない（C-A2）。結果は知らせで返る。ok のあとの確かめは、U6 が別に続ける */
  const rereadOnce = async (): Promise<void> => {
    const before = cleanup; // 読む前の片付けの状態（止めている間は、読み直しでも、止めを消さない。出口は `endCleanup()` だけ。R-10）
    const goneBefore = st(); // 読み直すと、メモリの状態が、保存の中身に置きかわる。片付けの途中なら、gone を保つ
    let placed: typeof cleanup;
    if (before) {
      // 片付けの途中から始める形：**読む前に止めを置く**（読んでメモリが保存の中身に置きかわってから、止めを置くまでの数 tick も、画面と持ち主は gone。R-16）。
      // gone の理由は、前の値（なければ、読む前のメモリ）を保つ。読めなかったら、下で元に戻す（戻すのは、置いた止めがそのままのときだけ。R-20）
      placed = { kind: 'held', goneReason: before.goneReason ?? goneBefore.goneReason };
      cleanup = placed;
    }
    const read = await slot.load();
    loadState = read.status === 'ok' ? 'ok' : read.status === 'corrupt' ? 'corrupt' : 'failed';
    // 読んだあとの片付けの状態（`before` ではなく、今を見る）：読みを待つ間に「アカウントがない」を受けて片付けが始まる形（`enterGone` が `unreadable` を置く）は、ここで初めて見える（R-16）
    const cur = cleanup;
    if (cur && read.status === 'ok') {
      // 読めた：メモリは保存の中身（anonymous など）になった。**すぐ止めを置く**（メモを決める通信を待つ間も、画面と持ち主は gone のまま。R-13）。
      // gone の理由は、`cleanup` の値が持っている（`unreadable` も `held` も持つ。メモリが保存の中身に置きかわっても残る）
      const goneReason = cur.goneReason ?? goneBefore.goneReason;
      cleanup = { kind: 'held', goneReason };
      // 決めてよいメモ（まとめ・消す）があれば、BR8.3 より先に、メモで決める（BR6.9。C-A5。R-02）
      const decided = await decideNote();
      if (decided === 'decided') {
        endCleanup(); // メモの道が、記録・ログイン・状態まで片付けた
        publish();
        return;
      }
      if (decided === 'unknown') {
        publish(); // 確かめられない（通信がない）：書かずに止める。止めのまま（画面と持ち主の知らせは gone）。次の reread で、また照らす
        return;
      }
      // メモがない（または、メモのアカウントがまだある）：BR8.3 の順で全部行う（記録を捨てる → gone を書く → ログインを消す）
      const stored = st();
      if ((stored.phase === 'not_started' || stored.phase === 'pending') && stored.operationNote === undefined) {
        // M54 の形 (a)：保存の phase が、まだアカウントのない形（not_started・pending）で、メモもない。捨てる記録の持ち主も、消すアカウントもない：
        // 表にない `→ gone` を書こうとせず、止めを下ろして、ふつうの確かめ（`reconcile('open')`）に任せる（止まり続けない・警告も出さない）。
        // ただし、止めを始めた「アカウントがない」を落とさない（任せた先は、ログインが残る形で「ない」を見つけ直さないことがある）：先に、ログインが生きているかを確かめる
        const login = await probeLogin();
        if (login === 'unknown') {
          publish(); // 確かめられない（通信がない）：止めのまま。次の reread でまた確かめる
          return;
        }
        if (login === 'dead' && canWrite()) await clearLogin('gone'); // 死んだログインは消す（gone は書かない。pending なら、このあと reconcile が作り直す）
        endCleanup();
        publish();
        void track(reconcile('open'));
        return;
      }
      if (!mayMoveTo('gone')) {
        publish(); // 表にない移り方：何も消さずに止める（BR1.2）。止めのまま（次の reread で、また照らす）
        return;
      }
      // 読み直しで見つけた保存の中身のアカウント（`stored.userId`）の記録と、持ち主なしの記録だけ捨てる。ほかのアカウントの記録は残る（BR3.5・NFR4.6。
      // 止めている間は、今の持ち主の知らせが空になっているので、対象は userId で決める）
      await records.discardAll('account_gone', discardTargetOf(stored));
      endCleanup();
      await commit(() => ({ ...stored, phase: 'gone', goneReason, userId: undefined, linkedProvider: undefined, retryAfter: undefined }));
      email = undefined;
      await clearLogin('gone');
      return;
    }
    // まだ読めない（または、片付けの途中でない）：片付けの途中のまま。読む前に置いた止めは、元に戻す（`unreadable` は `unreadable` に。`held` はそのまま）。
    // 止めている間は、メモリが保存の中身のまま（読めなかったので書きかわっていない）。書かない
    // 読みを待つ間に片付けが終わった（`acknowledgeLoss('state')` などが `endCleanup()` した）・別の片付けが始まったときは、置いた止めは今の `cleanup` でない：終わった片付けを、また開かない（R-20）
    if (before && placed !== undefined && cleanup === placed) {
      cleanup = before;
      if (before.kind === 'unreadable') await commit(() => goneBefore);
    }
    publish();
    if (read.status === 'ok') void track(reconcile('open'));
  };
  let rereadRunning: Promise<void> | undefined;

  const self: AccountCore = {
    state: view,

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    reread() {
      // 1 本にまとめる（R-15）：走っている間の 2 回目は、同じ約束（promise）を返す（2 つの読みが、たがいの `goneBefore` を取りちがえない）
      if (rereadRunning) return rereadRunning;
      const run = rereadOnce().finally(() => {
        rereadRunning = undefined;
      });
      rereadRunning = run;
      return run;
    },

    availableProviders: () => (deps.platform === 'ios' ? ['apple', 'google'] : ['google']),

    loginRestore: (): LoginRestore => sessionStorage.loginRestore(),

    /** BR11.6：引き継ぎの終わりに、保存に状態がなければ not_started で書く（S0 を出す）。すでにあれば何もしない。読めなければ何も書かない */
    async initForUpgrade() {
      try {
        if (loadState !== 'unloaded') return; // 起動の初め（`checkOnOpen` の前）に、1 回だけ呼ぶ約束。読んだあとは何もしない
        const read = await slot.load();
        loadState = read.status === 'ok' ? 'ok' : read.status === 'corrupt' ? 'corrupt' : 'failed';
        if (read.status !== 'ok' || read.value !== null) return; // 読めない・壊れている・すでにある：書かない
        await commit((cur) => cur); // 初めの値（not_started）を書く
      } catch (e) {
        log.emit('operation_failed', { reason: 'init_for_upgrade', cause: e instanceof Error ? e.name : typeof e });
      }
    },

    /** C-A3：読めなかった印の付いた種類だけ（種類の名前で。保存のキーの文字ではない）。`nulls` は、保存した印の null の数 */
    storageHealth(): StorageHealth {
      const marks = padded.health();
      const kinds: StorageHealth['kinds'] = [];
      for (const kind of Object.keys(KIND_KEYS) as StorageKind[]) {
        const mark = marks.find((m) => m.key === KIND_KEYS[kind]);
        if (mark) kinds.push({ kind, nulls: mark.nulls });
      }
      return { kinds };
    },

    /**
     * C-A4：飼い主の承認のある回復。種類ごとの表のとおり（計画の「`acknowledgeLoss(kind)` の種類ごとの表」）。
     * 存在しない種類は、投げずに `unknown_kind`。印のない種類は `not_marked`。**承認なしに、回数・日数で印が消えることはない**（これだけが出口）。
     * 書けなければ `failed`（印が残る）
     */
    async acknowledgeLoss(kind): Promise<AcknowledgeResult> {
      if (!isStorageKind(kind)) return { ok: false, reason: 'unknown_kind' };
      if (isHeld()) return { ok: false, reason: 'failed' }; // 片付けを止めている間は、承認のある回復も断る（メモリが保存の中身のまま。先に reread で決める。R-11）
      await padded.whenMarksSettled(); // 印の書き込みが、裏で続いていることがある。終わってから見る（「保存できていない」を、書き込み中と取りちがえない）
      if (!padded.health().some((m) => m.key === KIND_KEYS[kind])) return { ok: false, reason: 'not_marked' };
      if (running) return { ok: false, reason: 'failed' }; // 操作が走っている間は、保存の印に触れない
      if (isHeld()) return { ok: false, reason: 'failed' }; // 待っている間に、止めが置かれた（読めない起動で、reread が読めた）：もう一度、止めを見る（R-17）
      try {
        if (kind === 'records') {
          const result = await records.acknowledgeLoss();
          return result.ok ? { ok: true, kind } : { ok: false, reason: 'failed' };
        }
        if (kind === 'upgrade') {
          // 引き継ぎの印を失う：印がないものとして、次の起動で LegacyUpgrade が走る。消す → 印を外す の順（`session` と同じ。取り除きが成功すると、包みが印も外す。
          // 印が保存できていない間は、取り除きが断られるので、先に印を外す）
          if (padded.hasUnsavedMarks()) {
            const ack = await padded.acknowledge(UPGRADE_KEY);
            if (ack.status !== 'ok') return { ok: false, reason: 'failed' };
          }
          const removed = await padded.remove(UPGRADE_KEY);
          if (removed.status !== 'ok') return { ok: false, reason: 'failed' }; // 保存した印は、外れていない
          await padded.acknowledge(UPGRADE_KEY);
          return { ok: true, kind };
        }
        if (kind === 'state') {
          // 途中の操作のメモと、確かめられないメモを失う：状態を空から始め、セッションがあれば Auth から作る。`cleanupPending` も終わる
          if (isHeld()) return { ok: false, reason: 'failed' }; // 状態を捨てる直前にも、止めを見る（R-17）
          const { result: reset } = await writeState({ kind: 'recover' });
          if (reset.status !== 'ok') return { ok: false, reason: 'failed' }; // 印が残る。`readStatus` は `unreadable` のまま
          loadState = 'ok';
          endCleanup();
          email = undefined;
          publish();
          await track(reconcile('open'));
          return { ok: true, kind };
        }
        // session：匿名のアカウントに戻る道（ログインの値と鍵）を失う。BR1.5：匿名は pending（新しい匿名へ）・つないだは session_lost（S0 で入り直し）。
        // 表のとおり、**ログインを消す → 印を外す**の順（失敗したら印が残る）。取り除きが成功すると、包みが印も外す。
        // ただし、印が保存できていない間（印のキーが読めない・書けない。`hasUnsavedMarks()`）は、包みが取り除きを断る（GR13-d (2)）ので、
        // 先に印を外す（印のキーが読めなければ、ここで `failed`＝印が残る）。この形では、消すのが失敗すると、印は外れたまま（次に読めなければ、また付く）
        if (padded.hasUnsavedMarks()) {
          const ack = await padded.acknowledge(SESSION_KEY);
          if (ack.status !== 'ok') return { ok: false, reason: 'failed' };
        }
        if (isHeld()) return { ok: false, reason: 'failed' }; // ログインを消す**直前**に、もう一度、止めを見る（印を外す間に、止めが置かれた形。R-17）
        const cleared = await sessionStorage.allowClear(() => sessionStorage.clear('acknowledged'));
        if (!cleared.ok) return { ok: false, reason: 'failed' }; // 保存した印は、外れていない
        await padded.acknowledge(SESSION_KEY); // 取り除きが外している。残っていれば外す（外せなくても、ログインは消えている）
        if (canWrite()) {
          if (st().phase === 'pending') await track(recreate(true));
          else await track(enterLoginLost());
        }
        return { ok: true, kind };
      } catch (e) {
        log.emit('operation_failed', { reason: 'acknowledge_failed', kind, cause: e instanceof Error ? e.name : typeof e });
        return { ok: false, reason: 'failed' };
      }
    },

    async start() {
      if (running) {
        if (running.kind === 'start') return running.promise; // 2 度押しは 1 つにまとめる（BR1.3）
        return { kind: 'start', status: 'failed', error: { kind: 'busy' } };
      }
      const attemptStart = async (): Promise<AccountOperation> => {
        // 状態を読めない起動・片付けを待つ間は、新しいアカウントを作らない（記録の持ち主が決まらない。SD6）。phase の確かめより先（R-07。ほかの操作の `prelude` と同じ順）
        if (readStatus() === 'unreadable' || cleanup !== undefined) return { kind: 'start', status: 'failed', error: { kind: 'network' } };
        const cur = st();
        if (cur.phase !== 'not_started' && cur.phase !== 'gone') return { kind: 'start', status: 'failed', error: { kind: 'invalid_request' } };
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

    onDeviceDeleted(listener) {
      deviceDeletedListeners.add(listener);
      return () => {
        deviceDeletedListeners.delete(listener);
      };
    },

    /** S9 の「つなぐ」（WF4。BR4.2〜BR4.6）。anonymous のときだけ */
    link(provider) {
      return beginOp('link', async () => {
        const early = await prelude('link', ['anonymous']);
        if (early) return early;
        const ready = await requireFresh(); // 使えるセッションがなければ、Apple・Google の画面を開く前に止める
        if (!ready.ok) return fail('link', ready.error);
        return withCredential('link', provider, (credential) => performLink('link', credential));
      });
    },

    /** S0 の「前に使っていたアカウントで入る」（WF5。BR5.1〜BR5.4）。つながっているかを確かめてから、Auth にサインインする */
    restoreFromWelcome(provider) {
      return beginOp('restore_welcome', async () => {
        const early = await prelude('restore_welcome', ['not_started', 'gone']);
        if (early) return early;
        const base = st();
        return withCredential('restore_welcome', provider, async (credential) => {
          const checked = await opsClient.checkLinked(provider, credential.idToken, credential.nonce);
          if (checked.type !== 'ok') return fail('restore_welcome', await errorOf(checked)); // rate_limited・network など。Auth には進まない（NFR4.2）
          if (!isLinked(checked)) return fail('restore_welcome', 'not_linked'); // 状態は前のまま（BR5.2）
          let signed: Awaited<ReturnType<AuthPort['signInWithIdToken']>>;
          try {
            signed = await auth.signInWithIdToken(provider, credential.idToken, credential.nonce);
          } catch {
            return fail('restore_welcome', 'network');
          }
          const mapped = mapAuth('id_token_sign_in', signed.reply);
          if (mapped.type !== 'ok') return fail('restore_welcome', await errorOf(mapped)); // not_linked（確かめたあとに消された、など）も同じ
          if (!signed.userId || signed.sessionSaved === false) return fail('restore_welcome', 'server_error'); // 端末が持てない形：linked にしない
          const userId = signed.userId;
          // SD8 の (b)：確かめられない「消している」メモのアカウントと同じアカウントに入り直した。メモを消し、置いていた記録を送り、「消すのが済んでいなかった」を返す
          const resumed = base.unverifiedNote !== undefined && isSubject(base.unverifiedNote, userId);
          const committed = await commit(
            (cur) => ({
              ...cur,
              phase: 'linked',
              userId,
              linkedProvider: provider,
              goneReason: undefined,
              retryAfter: undefined,
              lastServerContactAt: clock.now(),
              ...(resumed ? { unverifiedNote: undefined } : {}),
            }),
            { phase: base.phase, userId: base.userId },
          );
          if (committed === 'stale') return fail('restore_welcome', 'server_error');
          await records.assignOwner(userId); // 持ち主のない記録に持ち主を入れて送る（BR5.4）。置いていた記録は、持ち主が userId なので、そのまま送られる
          void records.flushOwned();
          await readLinks();
          await registerAppleBestEffort(credential); // BR5.3
          return succeed('restore_welcome', resumed ? 'unfinished_delete' : undefined);
        });
      });
    },

    /**
     * S9 の「記録を守る」（まとめる。WF6。0.3.1 から、S9 のサインインは、これだけを通る。BR6.1〜BR6.9）。anonymous のときだけ：
     * 送れていない記録を全部送る → サインインする → 「まとめている」メモ → まとめる頼み → 同じしるしでまとめた先にサインイン → メモを消す
     */
    restoreIntoLinked(provider) {
      return beginOp('restore_merge', async () => {
        const early = await prelude('restore_merge', ['anonymous']);
        if (early) return early;
        const base = st();
        const allSent = await records.flushOwned(); // BR6.1：1 件でも送れなければ止める
        while (inflight.size > 0) await Promise.all([...inflight]); // 送って「アカウントがない」と分かった知らせ（BR3.8）の処理が終わるのを待つ
        const afterFlush = st();
        if (afterFlush.phase !== 'anonymous' || afterFlush.userId !== base.userId) return fail('restore_merge', 'account_gone'); // 送って「アカウントがない」と分かった
        if (!allSent) return fail('restore_merge', 'network');
        const ready = await requireFresh(); // 使えるセッションがなければ、Apple・Google の画面を開く前に止める
        if (!ready.ok) return fail('restore_merge', ready.error);
        return withCredential('restore_merge', provider, async (credential) => {
          const fresh = await requireFresh();
          if (!fresh.ok) return fail('restore_merge', fresh.error);
          const fromUserId = base.userId ?? '';
          // BR6.2：頼む前にメモを書く。書けなければ、まとめずに止める
          const note: OperationNote = { kind: 'merge', state: 'running', startedAt: clock.now(), provider, fromUserId, launchId };
          const wrote = await commit((cur) => ({ ...cur, operationNote: note }), {
            phase: 'anonymous',
            userId: base.userId,
            guard: (cur) => cur.operationNote === undefined || cur.operationNote.kind === 'merge',
          });
          if (wrote !== 'ok') {
            await clearNote();
            return fail('restore_merge', 'server_error');
          }
          let merged = await opsClient.mergeIntoLinked(provider, credential.idToken, credential.nonce);
          if (merged.type === 'kind' && merged.kind === 'incomplete') {
            merged = await opsClient.mergeIntoLinked(provider, credential.idToken, credential.nonce); // BR6.7：もう 1 回だけ
            if (merged.type === 'kind' && merged.kind === 'incomplete') {
              await settleNote({ needsContinue: true }); // 続きが要る（NFR5.6）
              return fail('restore_merge', 'incomplete');
            }
          }
          if (merged.type === 'kind' && merged.kind === 'not_linked') {
            await clearNote(); // BR6.5：どこにもつながっていない：「つなぐ」と同じに進む
            const linkedOnly = await performLink('restore_merge', credential);
            return linkedOnly.status === 'succeeded' ? succeed('restore_merge', 'linked_no_records') : linkedOnly;
          }
          if (merged.type !== 'ok' && merged.type !== 'gone') {
            // まとめずに終わったと分かるまちがいは、メモを消す。サーバーで済んだかもしれない（server_error・返事なし・知らない返事）は、決まらないまま残す
            const definitelyNotDone =
              merged.type === 'kind' &&
              (merged.kind === 'invalid_request' || merged.kind === 'not_authenticated' || merged.kind === 'rate_limited' || merged.kind === 'already_linked');
            if (definitelyNotDone) await clearNote();
            else await settleNote();
            return fail('restore_merge', await errorOf(merged));
          }
          // ok か、送り直して account_gone（前の頼みで済んだとみる。BR6.6）：同じしるしで、まとめた先にサインインする
          let signed: Awaited<ReturnType<AuthPort['signInWithIdToken']>> | undefined;
          try {
            signed = await auth.signInWithIdToken(provider, credential.idToken, credential.nonce);
          } catch {
            signed = undefined;
          }
          const signedIn = signed ? mapAuth('id_token_sign_in', signed.reply) : undefined;
          if (!signed || signedIn?.type !== 'ok' || !signed.userId || signed.sessionSaved === false) {
            // 状態は anonymous のまま、メモを unsettled で残す（BR6.4）。次の確かめで merged になる（BR6.8・BR6.9）
            await settleNote();
            return fail('restore_merge', 'incomplete');
          }
          const toUserId = signed.userId;
          const committed = await commit(
            (cur) => ({
              ...cur,
              phase: 'linked',
              userId: toUserId,
              linkedProvider: provider,
              goneReason: undefined,
              lastServerContactAt: clock.now(),
              operationNote: undefined,
            }),
            { phase: 'anonymous', userId: base.userId },
          );
          if (committed === 'stale') return fail('restore_merge', 'account_gone');
          // 操作の間に保存した記録（元のアカウントの持ち主のもの）を、まとめた先の持ち主にして送る（元の分は、頼みの前に送り終えている）。
          // 空にするのは、まとめる元のアカウントの記録だけ（BR3.8）。ほかのアカウント（ログアウトで残った元のアカウント）の記録には触れない
          await releaseOwner(fromUserId);
          await records.assignOwner(toUserId);
          void records.flushOwned();
          await readLinks();
          await registerAppleBestEffort(credential); // BR5.3
          return succeed('restore_merge', 'restored');
        });
      });
    },

    /**
     * S9a の「消す」（WF7。BR7.1〜BR7.5）。`appleReauth` が true のときは、Apple でサインインし（Auth にはサインインしない）、その印を付けて頼み直す（BR7.3）。
     * 頼む前に「消している」メモを書き、消せたら「消せた」の印を書いて、SD7 の順で後片付けをする
     */
    deleteAccount(appleReauth) {
      return beginOp('delete', async () => {
        const early = await prelude('delete', ['anonymous', 'linked']);
        if (early) return early;
        const base = st();
        const run = async (authorizationCode: string | undefined): Promise<AccountOperation> => {
          const fresh = await requireFresh();
          if (!fresh.ok) return fail('delete', fresh.error);
          const note: OperationNote = { kind: 'delete', state: 'running', startedAt: clock.now(), fromUserId: base.userId ?? '', launchId };
          const wrote = await commit((cur) => ({ ...cur, operationNote: note }), {
            phase: base.phase,
            userId: base.userId,
            guard: (cur) => cur.operationNote === undefined,
          });
          if (wrote !== 'ok') {
            await clearNote();
            return fail('delete', 'server_error'); // BR7.1：メモを書けなければ、消さずに止める
          }
          const reply = await opsClient.deleteAccount(authorizationCode);
          if (reply.type === 'ok' || reply.type === 'gone') {
            // 消せた（already_deleted も。決まった「ない」の返事も）：「消せた」の印を書いて、後片付けへ（SD7）
            const cleaned = await finishDeleteCleanup(note);
            if (!cleaned) {
              // 後片付けが表で止まった：消せたとは返さない（R-01）。メモは残り、次の起動で決めてよいメモになる
              log.emit('operation_failed', { reason: 'delete_cleanup_stopped' });
              return fail('delete', 'server_error');
            }
            return succeed('delete');
          }
          if (reply.type === 'kind') {
            await clearNote(); // サーバーで消さずに終わった（apple_reauth_required・apple_revoke_failed・incomplete など）：端末は何も捨てない（BR7.4）
            return fail('delete', reply.kind);
          }
          await settleNote(); // 返事なし・一時のまちがい・見分けられない：結果が分からない。メモを残す（NFR5.18）
          return fail('delete', await errorOf(reply));
        };
        if (appleReauth !== true) return run(undefined);
        const ready = await requireFresh(); // 使えるセッションがなければ、Apple の画面を開く前に止める
        if (!ready.ok) return fail('delete', ready.error);
        // BR7.3：Apple でサインインして（nonce 付き。Auth にはサインインしない）、その印を付けて頼み直す
        return withCredential('delete', 'apple', (credential) => run(credential.authorizationCode));
      });
    },

    /**
     * S9b の「ログアウト」（U5。BR1.1〜BR1.7）。linked のときだけ。前の確かめ → 送れるだけ送る（10 秒まで）→ 状態を `not_started`・`logged_out` で書く → 端末のログインを消す。
     * 記録の持ち主は変えない・空にしない・捨てない（BR1.3）。サーバーは呼ばない（BR1.7）。設定・回数・印に触れない（BR5.1）。
     * 状態を書けなければ、ログインを消さずに止める（`server_error`。状態も元に戻す）。書いたあと、ログインを消す前に閉じても、次の起動の確かめが、ログインを消す（BR1.4。`reconcile` の片付け）
     */
    logout() {
      return beginOp('logout', async () => {
        const early = await prelude('logout', ['linked']); // linked でなければ `invalid_request`（BR1.1）
        if (early) return early;
        const base = st();
        if (!(await sendBeforeLeaving('logout', base))) return fail('logout', 'account_gone'); // BR1.2・NFR6.11
        // BR1.4：状態を先に書く。書く直前に、今の状態が頼んだ時のまま（linked・同じ userId）かを、受けたときに確かめる（NFR6.13）。食い違ったら書かない
        const committed = await commit(
          (cur) => ({ ...cur, phase: 'not_started', goneReason: 'logged_out', userId: undefined, linkedProvider: undefined, retryAfter: undefined }),
          { phase: 'linked', userId: base.userId },
        );
        if (committed === 'stale') return fail('logout', 'account_gone');
        if (committed === 'unsaved') {
          // 書けなかった：ログインを消さずに止める（BR1.4・NFR6.7）。メモリの写しが正なので、戻さないと、画面だけ S0 になる：状態を元に戻す
          await commit(
            (cur) => ({ ...cur, phase: base.phase, userId: base.userId, linkedProvider: base.linkedProvider, goneReason: base.goneReason, retryAfter: base.retryAfter }),
            { phase: 'not_started', userId: undefined },
          );
          log.emit('operation_failed', { kind: 'logout', reason: 'state_write_failed' });
          return fail('logout', 'server_error');
        }
        email = undefined;
        await clearLogin('logout'); // BR1.4 の (2)。ほかの 4 つの道（merged・login_lost・gone・deleted）と同じ、端末の値を消すだけ（BR1.7）
        return succeed('logout');
      });
    },

    /**
     * S9 の「アカウントを切り替える」（U5。BR2.1〜BR2.9）。linked のときだけ。確認の画面は挟まない。前の確かめ → 送れるだけ送る → 使えるセッション → Apple・Google のサインイン →
     * つながっているアカウントかの確かめ（`check_linked`。S0 の「前に使っていたアカウントで入る」と同じ）→ 認証にサインイン → 同じアカウントなら何も替えず `same_account`、違えば状態を書き換える。
     * やめた・失敗は、状態・記録の持ち主・今のログインを変えない（BR2.4・BR2.6）。記録の持ち主は書き換えない・空にしない（BR2.7。持ち主なしの記録にも触れない）。
     * サインインは成功したが端末に保存できなかった形は、失敗（`server_error`。状態は書かない）：次の確かめ（`readLinks`）が、状態をログインのアカウントに合わせる（NFR6.9・BR2.9）
     */
    switchAccount(provider) {
      return beginOp('switch', async () => {
        const early = await prelude('switch', ['linked']); // linked でなければ `invalid_request`（BR2.1）
        if (early) return early;
        const base = st();
        if (!(await sendBeforeLeaving('switch', base))) return fail('switch', 'account_gone'); // BR2.2・NFR6.11
        const ready = await requireFresh(); // 使えるセッションがなければ、サインインの画面を開く前に止める
        if (!ready.ok) return fail('switch', ready.error);
        return withCredential('switch', provider, async (credential) => {
          const checked = await opsClient.checkLinked(provider, credential.idToken, credential.nonce);
          if (checked.type !== 'ok') return fail('switch', await errorOf(checked)); // rate_limited・network など。Auth には進まない
          if (!isLinked(checked)) return fail('switch', 'not_linked'); // 新しいアカウントは作らない。状態は前のまま（BR2.6）
          let signed: Awaited<ReturnType<AuthPort['signInWithIdToken']>>;
          try {
            signed = await auth.signInWithIdToken(provider, credential.idToken, credential.nonce);
          } catch {
            return fail('switch', 'network');
          }
          const mapped = mapAuth('id_token_sign_in', signed.reply);
          if (mapped.type !== 'ok') return fail('switch', await errorOf(mapped)); // not_linked（確かめたあとに消された、など）も同じ
          if (!signed.userId || signed.sessionSaved === false) {
            log.emit('operation_failed', { kind: 'switch', reason: 'session_not_saved' });
            return fail('switch', 'server_error'); // 端末が持てない形：替えない（NFR6.9）。次の確かめが合わせる
          }
          const userId = signed.userId;
          const now = st();
          if (cleanup !== undefined || now.phase !== 'linked' || now.userId !== base.userId) return fail('switch', 'account_gone'); // 頼んだ時のアカウントでなくなった（NFR6.13）
          if (userId === base.userId) return succeed('switch', 'same_account'); // 何も替えない・持ち主も変えない（BR2.5）。得たセッションは、いまのアカウントの新しいセッション
          // 画面に出すアドレスは、状態を書く前に空にする（R-03・NFR6.17）：`writeState` は、書き込みを頼んだ直後に必ず知らせる（`publish`）ので、書いたあとで空にすると、
          // 新しい userId と元のアカウントのアドレスの組が 1 回出る。読み直し（`readLinks`）が通信で失敗しても、元のアカウントのアドレスは出ない
          email = undefined;
          const committed = await commit(
            (cur) => ({ ...cur, phase: 'linked', userId, linkedProvider: provider, goneReason: undefined, retryAfter: undefined, lastServerContactAt: clock.now() }),
            { phase: 'linked', userId: base.userId },
          );
          if (committed === 'stale') return fail('switch', 'account_gone');
          // 記録の持ち主は書き換えない（BR2.7）。入った先のアカウントの記録を送る（BR2.8）。アドレスを読み直し、Apple のときは Apple の情報を 1 回渡す（失敗しても止めない）
          void records.flushOwned();
          await readLinks();
          await registerAppleBestEffort(credential);
          return succeed('switch');
        });
      });
    },

    async checkOnOpen() {
      launchId = ids.uuid(); // この起動の印（メモには、書いた起動の印を入れる。BR10.2）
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
      if (running) {
        foregroundAfter = true; // 操作が終わってから 1 回だけ確かめる（`checkOnForeground` と同じ。通信が戻った知らせを取りこぼさない。BR10.2）
        return;
      }
      // 走っている確かめ（前面に戻ったとき・開いたとき・ほかの作り直し）が終わってから始める（`checkOnForeground` と同じ。重なると、メモの決めが 2 回走って「この端末で消した」の知らせが 2 回出たり、新しい匿名のアカウントが 2 つできたりする）
      while (inflight.size > 0) await Promise.all([...inflight]);
      if (running) {
        foregroundAfter = true; // 待つ間に操作が始まった：操作が終わってから 1 回だけ確かめる
        return;
      }
      // 決めてよいメモが残っているときは、先にメモを決める（通信がなくて決められなかったメモは、通信が戻ったここで決める。決まれば S0 に戻る）
      if (decidableNote() && canWrite() && !isHeld()) await track(reconcile('foreground'));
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
