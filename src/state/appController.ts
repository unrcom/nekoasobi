/**
 * AppState の中身（controller。React に依存しない。WF1・WF2・WF7・WF8。SD1・SD2・SD4・SD6・SD11。C-S3〜C-S5・Q-F・案 A）。
 * 画面に渡す状態を、変わる速さで 3 つの束（play・account・screen。PD1）に分けて持つ。束の中身が同じなら、`set` しない（同じ値の知らせでは描き直さない）。
 * 関数は、作ったとき 1 回だけ作る（最新の値は、中の変数から読む）。端末の部品・通信は、`services` と `env` で受ける（テストは偽物を渡す）。
 *
 * 守ること：
 *  - 起動の順（`boot`）：包みの `ensureMarkKey` を待つ → 引き継ぎ（`legacyUpgrade.run`）→ 設定（`decideStartupSettings`）→ 確かめ用の旗 →
 *    **`onDeviceDeleted` の聞き手を登録** → 状態の知らせを聞く → `checkOnOpen`（待たない）→ 30 秒ごとの送り直しを始める（案 A）。
 *    最初の状態の知らせが届いたら `ready`。時計で打ち切らない（PD5）。
 *  - U6 の呼び出しは、画面の操作と読み直しだけ。書く関数は、読めなかった画面の間・操作中は、U6 を呼ばず警告を 1 つ（UT-07・SD4）。
 *  - 前面・通信（C-S4・Q-F）：前面は `checkOnForeground`（遊び中・操作中・準備中でなく、読めているとき）か読み直し。通信が戻ったら
 *    `onNetworkRestored` と `records.retry`。**遊び中は 2 つとも呼ばず、30 秒ごとの送り直しも止める。遊びを出たとき（`leavePlay`）に 1 回呼んで、また始める**。
 *  - 消したあと（C-S3・SD6）：`gone` では設定を戻さない。「この端末で消した」のときだけ、`resetDeviceSettings`（1 回失敗したらもう 1 回。
 *    2 回とも失敗なら、画面は初めの値にしたうえで、聞き手が投げる＝U6 が次の起動でもう一度知らせる）。窓の間の保存の頼みは捨てる。
 *  - 設定の保存の失敗が `marks_unsaved` のときは M56（M22 とは別。値は戻さない。止めない。次の保存が通ると消える。C-S5）。
 *  - U7 のこのファイルに、時計（`setTimeout`・`setInterval`）・NetInfo・端末の保存の import を置かない（PD2・UT-17）。
 */
import { readAccount, readOperation, readPending, readProviders, readStorageKinds, type AccountRead, type OperationRead, type PendingRead } from '../shell/boundary';
import { decideRoute, isPlayOutsideHome, type Route } from '../shell/decideRoute';
import { messageFor, MESSAGES, type MessageDecision } from '../shell/operationMessages';
import { SCREEN_TEXT } from '../shell/screenTexts';
import type { AccountOperation, AccountOperationKind, LoginRestore, Provider, StorageKind } from '../account/types';
import type { AccountView } from '../account/accountTypes';
import { DEFAULT_DEBUG_FLAGS, type DebugFlags } from '../data/debugFlagsStore';
import { decideStartupSettings, defaults, NO_LEGACY_OUTCOME } from '../settings';
import type { DeviceSettings, UpgradeOutcome } from '../settings';
import type { Announcer } from '../ui/announcer';
import type { ScreenName } from '../ui/hooks';
import type { AppServices } from './assemble';

/* ---------- 束（slice）の形 ---------- */

export type PlayState = { settings: DeviceSettings; debugFlags: DebugFlags; playing: boolean };

/** 操作の結果（文・色・次の振る舞い）。`seq` は操作の番号。画面は、`MESSAGES[message]` を出すだけ */
export type OperationResult = MessageDecision & { seq: number; kind: AccountOperationKind };

export type AccountState = {
  account: AccountRead;
  operation: OperationRead;
  result: OperationResult | undefined;
  providers: Provider[];
  pendingStatus: PendingRead;
  showLegacyNotice: boolean;
  loginRestore: LoginRestore;
  /** 読めなかった画面に出す「手放して続ける」の一覧の種類（`readStatus` が ok でないときだけ） */
  storageKinds: StorageKind[];
  /**
   * いずれかの種類の「null の数」が 1 以上か（開き直しても読めなかった）。真なら M58、偽なら M57・M59（`unreadableGuide`）。
   * 注意：開き直しても毎回「失敗して投げる」形は、「null の数」が 0 のまま（偽）。
   */
  storageRepeated: boolean;
  /** 読み直しが走っているか（「もう一度」を「確かめ中」にする） */
  rereading: boolean;
  /**
   * 開いたときの確かめ（`checkOnOpen`）が走っているか。走っている間は、読み直しを始めない（画面は「もう一度」を「確かめ中」にする）。
   * 止めの前から走っていた確かめが、止めの間に先へ進む道（U6 の R-15・R-16 の残り）を、U7 の側でふさぐ（約束の章の 4）
   */
  checkingOpen: boolean;
  /** 押して読み直したのに、まだ読めなかった（M46）。次の読み直しまで */
  rereadFailed: boolean;
  /** 「失ったことを認める」の頼み（U6 の `acknowledgeLoss`）が走っているか */
  acknowledging: boolean;
  /** 「失ったことを認める」が失敗した（M52）。次の頼みまで */
  acknowledgeFailed: boolean;
};

export type ScreenState = {
  ready: boolean;
  route: Route;
  /** S7・S8・S9 の M32 の印 */
  notices: Record<ScreenName, boolean>;
  /** M22 を出す項目（画面ごと。`updateSettings` に渡された `field` を、そのまま） */
  saveError: Partial<Record<ScreenName, string>>;
  /** M56 を出すか（`marks_unsaved` で断られた。次の保存が通ると消える） */
  saveBlocked: boolean;
  cameraProbeOn: boolean;
};

export type SliceName = 'play' | 'account' | 'screen';

export type ControllerState = { play: PlayState; account: AccountState; screen: ScreenState };

export type ControllerEnv = {
  appState: {
    currentState: string;
    addEventListener(type: 'change', listener: (state: string) => void): { remove(): void } | undefined;
  };
};

export type AppController = {
  /** 起動の順（1 回だけ。あとの呼び出しは何もしない） */
  boot(): Promise<void>;
  dispose(): void;
  getState(): ControllerState;
  getSlice<K extends SliceName>(slice: K): ControllerState[K];
  subscribe(slice: SliceName, listener: () => void): () => void;
  // play
  updateSettings(next: DeviceSettings, screen: ScreenName, field: string): void;
  toggleCameraDebug(): void;
  enterPlay(): void;
  leavePlay(): Promise<void>;
  // account の操作（1 つずつ）
  start(): Promise<void>;
  restoreAtWelcome(provider: Provider): Promise<void>;
  link(provider: Provider): Promise<void>;
  restoreIntoLinked(provider: Provider): Promise<void>;
  deleteAccount(appleReauth?: boolean): Promise<void>;
  retryPending(): Promise<{ ok: boolean }>;
  leaveWelcome(): Promise<void>;
  rereadAccountState(): Promise<void>;
  /**
   * 読めなかった画面の「失ったことを認めて続ける」（C-A4）。**読めなかった画面からだけ**・1 回の押しで U6 の `acknowledgeLoss(kind)` を 1 回。
   * `kind` は U6 から受けた値（`storageKinds` の 1 つ）をそのまま渡す。書く関数が U6 を呼ばない決め（UT-07）の、ただ 1 つの例外。
   */
  acknowledgeLoss(kind: StorageKind): Promise<{ ok: boolean }>;
  /** S7・S8・S9 が出ている・離れた（`useScreenPresence`）。離れると、その画面の M22 を消す */
  setScreenPresence(screen: ScreenName, present: boolean): void;
};

/* ---------- 小さな道具 ---------- */

function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => Object.is(x, b[i]));
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const ka = Object.keys(a as object);
    const kb = Object.keys(b as object);
    return ka.length === kb.length && ka.every((k) => Object.is((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
  }
  return false;
}

const noNotices = (): Record<ScreenName, boolean> => ({ S7: false, S8: false, S9: false });
const allNotices = (): Record<ScreenName, boolean> => ({ S7: true, S8: true, S9: true });
const IDLE_OPERATION: OperationRead = { kind: 'unknown', status: 'idle', notice: 'none' };
const UNREAD_ACCOUNT: AccountRead = { readStatus: 'unreadable', phase: 'unknown', cleanupPending: false };

export function createAppController(services: AppServices, announcer: Announcer, env: ControllerEnv): AppController {
  const { log, account, records, settings: settingsStore, legacyUpgrade, debugFlags: flagsStore, net, platform } = services;

  const initialSettings = defaults(services.catalog);
  let state: ControllerState = {
    play: { settings: initialSettings, debugFlags: { ...DEFAULT_DEBUG_FLAGS }, playing: false },
    account: {
      account: UNREAD_ACCOUNT,
      operation: IDLE_OPERATION,
      result: undefined,
      providers: [],
      pendingStatus: { count: 0, hasFailed: false, blocked: false },
      showLegacyNotice: false,
      loginRestore: 'none',
      storageKinds: [],
      storageRepeated: false,
      rereading: false,
      checkingOpen: false,
      rereadFailed: false,
      acknowledging: false,
      acknowledgeFailed: false,
    },
    screen: { ready: false, route: 'loading', notices: noNotices(), saveError: {}, saveBlocked: false, cameraProbeOn: false },
  };
  const listeners: Record<SliceName, Set<() => void>> = { play: new Set(), account: new Set(), screen: new Set() };

  /** 束の一部を変える。1 つでも違えば新しい束にして知らせる。同じなら、何もしない */
  function patch<K extends SliceName>(slice: K, next: Partial<ControllerState[K]>): void {
    const cur = state[slice] as unknown as Record<string, unknown>;
    let changed = false;
    for (const key of Object.keys(next)) {
      if (!sameValue(cur[key], (next as Record<string, unknown>)[key])) {
        changed = true;
        break;
      }
    }
    if (!changed) return;
    state = { ...state, [slice]: { ...state[slice], ...next } };
    for (const l of [...listeners[slice]]) l();
  }

  /* ---------- 内部の覚え（画面に見せない） ---------- */
  let booted = false;
  let disposed = false;
  let announceSeq = 0;
  let saveSeq = 0;
  let epoch = 0;
  let latest: { seq: number; screen: ScreenName; field: string } | undefined;
  let startupSettings: DeviceSettings = initialSettings;
  let lastSavedLocal: DeviceSettings = initialSettings;
  let resetWindowOpen = false;
  let savedSinceReset = false;
  let deletedThisRun = false;
  const present: Record<ScreenName, boolean> = noNotices();
  let operationRunning = false;
  let appStateSub: { remove(): void } | undefined;
  let netUnsub: (() => void) | undefined;
  let deletedUnsub: (() => void) | undefined;
  let accountUnsub: (() => void) | undefined;
  let recordsUnsub: (() => void) | undefined;
  let stopAutoRetry: (() => void) | undefined;

  const warnDrop = (kind: string, place: string) => log.report('request_dropped', { kind, place });

  /* ---------- route ---------- */
  function recomputeRoute(): void {
    const a = state.account.account;
    const route = decideRoute({
      ready: state.screen.ready,
      readStatus: a.readStatus,
      phase: a.phase,
      playing: state.play.playing,
      previous: state.screen.route,
    });
    if (isPlayOutsideHome({ ready: state.screen.ready, playing: state.play.playing, previous: state.screen.route })) {
      log.report('play_outside_home', { place: String(state.screen.route) });
    }
    patch('screen', { route });
  }

  /* ---------- U6 の知らせを受ける ---------- */
  function onAccountView(view: AccountView): void {
    const read = readAccount(view);
    for (const w of read.warnings) log.report('unknown_value', w);
    const a = read.value;
    const unreadable = a.readStatus !== 'ok';
    if (unreadable) log.report('state_unreadable', { place: 'account' });
    else log.clear('state_unreadable');
    let kinds: StorageKind[] = [];
    let repeated = false;
    if (unreadable) {
      const k = readStorageKinds(safe(() => account.storageHealth(), { kinds: [] }));
      for (const w of k.warnings) log.report('unknown_value', w);
      kinds = k.value.map((x) => x.kind);
      repeated = k.value.some((x) => x.nulls >= 1);
    }
    const providers = readProviders(safe(() => account.availableProviders(), []), platform);
    for (const w of providers.warnings) log.report('unknown_value', w);
    patch('account', {
      account: a,
      providers: providers.value,
      loginRestore: readLoginRestore(),
      storageKinds: kinds,
      storageRepeated: repeated,
    });
    // 最初の知らせ：ready（通信は待たない。時計で打ち切らない）
    if (!state.screen.ready) patch('screen', { ready: true });
    recomputeRoute();
  }

  function readLoginRestore(): LoginRestore {
    const v = safe(() => account.loginRestore(), 'none' as LoginRestore);
    if (v === 'none' || v === 'decrypted' || v === 'discarded') return v;
    log.report('unknown_value', { place: 'loginRestore', field: 'loginRestore' });
    return 'none';
  }

  function onPending(status: unknown): void {
    const read = readPending(status);
    for (const w of read.warnings) log.report('unknown_value', w);
    patch('account', { pendingStatus: read.value });
  }

  function safe<T>(fn: () => T, fallback: T): T {
    try {
      return fn();
    } catch {
      return fallback;
    }
  }

  /* ---------- 操作（1 つずつ。SD4） ---------- */
  const busy = () => operationRunning || state.account.rereading || state.account.acknowledging;

  async function runOperation(
    kind: AccountOperationKind,
    call: () => Promise<AccountOperation>,
    context: { afterAppleReauth?: boolean } = {},
  ): Promise<void> {
    // 読めなかった画面の間は、書く関数を呼ばない（UT-07）。操作中・読み直し中の 2 つ目も呼ばない（SD4）
    if (state.account.account.readStatus !== 'ok') return void warnDrop(kind, 'unreadable');
    if (busy()) return void warnDrop(kind, 'busy');
    operationRunning = true;
    const seq = ++announceSeq;
    patch('account', { operation: { kind, status: 'running', notice: 'none' }, result: undefined });
    let raw: unknown;
    try {
      raw = await call();
    } catch {
      raw = { kind, status: 'failed', error: { kind: 'server_error' } };
    }
    const read = readOperation(raw);
    for (const w of read.warnings) log.report('unknown_value', w);
    const decision = messageFor(read.value, context);
    if (decision.warn === 'busy') log.report('busy_returned', { kind });
    else if (decision.warn === 'unknown_error') log.report('unknown_value', { place: 'operation', field: 'errorKind' });
    operationRunning = false;
    patch('account', { operation: read.value, result: { ...decision, seq, kind } });
    if (decision.message) announcer.say(seq, decision.message, MESSAGES[decision.message]);
  }

  /* ---------- 読み直し（SD2） ---------- */
  async function reread(fromPress: boolean): Promise<void> {
    if (state.account.rereading) return; // 走っている間の 2 回目は、新しい読みを始めない（1 回の押しにつき、読むのは 1 回）
    if (state.account.checkingOpen) return void warnDrop('reread', 'checking_open'); // 開いたときの確かめが終わるまで、始めない
    if (state.account.acknowledging) return void warnDrop('reread', 'acknowledging'); // 失ったことを認める間も、始めない
    patch('account', { rereading: true, ...(fromPress ? { rereadFailed: false } : {}) });
    try {
      await account.reread();
    } catch {
      // 読めたかは、U6 の知らせで決まる
    }
    patch('account', { rereading: false });
    if (fromPress && state.account.account.readStatus !== 'ok') patch('account', { rereadFailed: true });
    else if (state.account.account.readStatus === 'ok') patch('account', { rereadFailed: false });
  }

  /* ---------- 失ったことを認める（C-A4。読めなかった画面だけ） ---------- */
  async function acknowledgeLoss(kind: StorageKind): Promise<{ ok: boolean }> {
    // 読めなかった画面からだけ（読めているときは、U6 を呼ばない）。操作中・読み直し中・開いたときの確かめの間も呼ばない
    if (state.account.account.readStatus === 'ok') {
      warnDrop('acknowledge_loss', 'readable');
      return { ok: false };
    }
    if (busy() || state.account.checkingOpen) {
      warnDrop('acknowledge_loss', 'busy');
      return { ok: false };
    }
    patch('account', { acknowledging: true, acknowledgeFailed: false });
    let ok = false;
    let notMarked = false;
    try {
      if (kind === 'records') {
        // 手放す前に、読み直しの機会（`retry`＝reconcile）を 1 回挟む。保存が直っていれば、無事な記録がメモリに戻り、手放しても消えない
        // （挟まずに手放すと、直っていても、ディスクにあった記録を失う）。読み直しても読めなかったときは、今までどおり手放しに進む。
        // 待つ間は `acknowledging`（画面は「手放しています…」・二度押しできない）。`retry` が投げても、手放しに進む
        try {
          await records.retry();
        } catch {
          // 読み直しの失敗は、手放しの前の「機会」が使えなかっただけ
        }
      }
      const result = await account.acknowledgeLoss(kind);
      ok = result?.ok === true;
      // `not_marked`：もう印がない（手放す前の読み直しで、無事に読めて、印が自動で外れた）。手放すものがない＝ねらいどおりなので、失敗にしない
      if (!ok && result && !result.ok && result.reason === 'not_marked') notMarked = true;
    } catch {
      ok = false;
    }
    patch('account', { acknowledging: false, acknowledgeFailed: !(ok || notMarked) });
    if (notMarked) void reread(false); // 印は外れている。読み直して、画面を最新にする（U6 は、この道では知らせを出さない）
    return { ok: ok || notMarked };
  }

  /* ---------- 前面・通信（C-S4・Q-F・案 A） ---------- */
  /** U6 の関数を、その場で 1 回呼ぶ（待たない）。投げても約束が失敗しても、画面の結果は変えない */
  function fire(call: () => unknown): void {
    try {
      void Promise.resolve(call()).catch(() => undefined);
    } catch {
      // U6 は投げない約束。投げても、ここで止める
    }
  }

  /**
   * 片付けを止めている間（`cleanupPending` が真）は、U6 の `checkOnForeground`・`onNetworkRestored` は何もしない。止めを外すのは「次の `reread`」だけ
   * （U6 の約束。`accountService.ts` の `enterGone`）。S0 の M54 から抜ける道は、ここだけなので、前面に戻ったときと通信が戻ったときは、`reread` を呼ぶ。
   * 操作中・読み直し中・開いたときの確かめの間は、呼ばない（今までの決めのまま。警告も出さない）。
   */
  function rereadForCleanup(): void {
    if (busy() || state.account.checkingOpen) return;
    void reread(false);
  }
  const cleanupHeld = (): boolean => state.account.account.readStatus === 'ok' && state.account.account.cleanupPending === true;

  function onForeground(): void {
    if (!state.screen.ready || state.play.playing || busy()) return;
    if (state.screen.route === 'unreadable') {
      void reread(false); // 前面に戻ったときの読み直し：M46 は出さない
      return;
    }
    if (cleanupHeld()) return rereadForCleanup();
    fire(() => account.checkOnForeground());
  }

  function callNetworkRestored(): void {
    if (cleanupHeld()) return rereadForCleanup(); // 止めの間は、`onNetworkRestored`・`retry` の代わりに `reread`（止めを外せるのは、これだけ）
    fire(() => account.onNetworkRestored());
    fire(() => records.retry());
  }

  function onNetworkRestored(): void {
    if (state.play.playing) return; // 遊び中は呼ばない（Q-F）。遊びを出たとき（leavePlay）に 1 回呼ぶ
    callNetworkRestored();
  }

  /**
   * 30 秒ごとの送り直しの拍（U6 の `startAutoRetry` が、送り直しのあとに 1 回ずつ知らせる）。**U7 に時計は置かない**。
   * 片付けを止めている間（`cleanupPending` が真）は、通信があってもサーバーが失敗している形（止まったプロジェクト・一時の失敗）では、
   * 通信が戻る変わり目も前面に戻る動きもなく、止めを外す `reread` が来ない。そこで、この拍にも `reread` を呼ぶ（本人の決め：メッセージ 4ccce587）。
   * 送り直しの流れは、遊び中は止まっている（案 A）ので、遊び中は来ない。念のため、ここでも見る。操作中・読み直し中・開いたときの確かめの間は呼ばない（`rereadForCleanup`）。
   */
  function onRetryTick(): void {
    if (disposed || state.play.playing || !state.screen.ready) return;
    if (cleanupHeld()) rereadForCleanup();
  }

  function startRetryLoop(): void {
    if (disposed || stopAutoRetry) return; // 二重に始めない
    stopAutoRetry = records.startAutoRetry(onRetryTick);
  }
  function stopRetryLoop(): void {
    stopAutoRetry?.();
    stopAutoRetry = undefined;
  }

  /* ---------- 設定（WF2・SD6） ---------- */
  function clearSaveError(screen: ScreenName): void {
    if (state.screen.saveError[screen] === undefined) return;
    const next = { ...state.screen.saveError };
    delete next[screen];
    patch('screen', { saveError: next });
  }

  async function handleSaveResult(mySeq: number, myEpoch: number, screen: ScreenName, field: string, next: DeviceSettings, outcome: { ok: boolean; lastSaved?: DeviceSettings; error?: string }): Promise<void> {
    if (myEpoch !== epoch) return; // 消したあとに届いた、消す前の頼みの結果は、画面にも M22 にも触れない
    const isLatest = latest?.seq === mySeq;
    if (outcome.ok) {
      savedSinceReset = true;
      lastSavedLocal = outcome.lastSaved ?? next;
      patch('screen', { notices: { ...state.screen.notices, [screen]: false }, saveBlocked: isLatest ? false : state.screen.saveBlocked });
      log.clear('save_failed_after_leave');
      return;
    }
    if (outcome.error === 'superseded_by_reset') {
      patch('play', { settings: defaults(services.catalog) }); // 画面を初めの値にするだけ。文も警告も出さない
      return;
    }
    if (!isLatest) return; // もっと新しい頼みの結果を待つ
    if (outcome.error === 'marks_unsaved') {
      // M56：値は戻さない（メモリの設定が正）。止めない。M22 とは別の文
      // 読み上げの関数では読まない（C-S5。見出しのあとの帯として読まれるだけ。読み上げと帯の 2 回にしない）
      patch('screen', { saveBlocked: true });
      return;
    }
    const target =
      deletedThisRun && !savedSinceReset ? defaults(services.catalog) : outcome.lastSaved ?? lastSavedLocal ?? startupSettings;
    patch('play', { settings: target });
    if (present[screen]) {
      patch('screen', { saveError: { ...state.screen.saveError, [screen]: field } });
      announcer.say(++announceSeq, 'M22', SCREEN_TEXT.M22);
    } else {
      log.report('save_failed_after_leave', { place: screen });
    }
  }

  function updateSettings(next: DeviceSettings, screen: ScreenName, field: string): void {
    if (resetWindowOpen) return void log.report('update_dropped_during_reset', { place: screen });
    clearSaveError(screen);
    patch('play', { settings: next });
    const mySeq = ++saveSeq;
    const myEpoch = epoch;
    latest = { seq: mySeq, screen, field };
    void (async () => {
      let outcome: { ok: boolean; lastSaved?: DeviceSettings; error?: string };
      try {
        outcome = await settingsStore.saveSettings(next);
      } catch {
        outcome = { ok: false, error: 'threw' };
      }
      await handleSaveResult(mySeq, myEpoch, screen, field, next, outcome);
    })();
  }

  /* ---------- 「この端末で消した」（C-S3・SD6） ---------- */
  async function handleDeviceDeleted(): Promise<void> {
    resetWindowOpen = true;
    epoch += 1;
    let ok = false;
    let lastSaved: DeviceSettings | undefined;
    for (let attempt = 0; attempt < 2 && !ok; attempt += 1) {
      try {
        const r = await settingsStore.resetDeviceSettings();
        ok = r.ok;
        lastSaved = r.lastSaved;
      } catch {
        ok = false;
      }
    }
    if (!ok) log.report('reset_failed');
    const fresh = lastSaved ?? defaults(services.catalog);
    latest = undefined;
    lastSavedLocal = fresh;
    savedSinceReset = false;
    deletedThisRun = true;
    patch('play', { settings: fresh });
    patch('screen', { notices: noNotices(), saveError: {}, saveBlocked: false });
    log.clear('update_dropped_during_reset');
    resetWindowOpen = false;
    // 2 回とも失敗したら、聞き手が投げる。U6 は「消せた」のメモを残し、次の起動でもう一度知らせる
    if (!ok) throw new Error('reset_failed');
  }

  /* ---------- 起動の順（WF1・C-S3・PD5） ---------- */
  async function boot(): Promise<void> {
    if (booted) return;
    booted = true;
    // 聞き耳は、アプリに 1 つ（前面・後ろ）。前面に戻ったときは、`ready` になるまで何も呼ばない（onForeground の初め）。
    // 通信が戻ったときの聞き耳も 1 つだが、**起動の順（印のキー → 引き継ぎ → 設定 → 聞き手 → checkOnOpen）が終わってから**登録する（下の 7 のあと。レビューの R-03）
    appStateSub = env.appState.addEventListener('change', (next) => {
      announcer.setActive(next === 'active');
      if (next === 'active') onForeground();
    });

    // 1 包みの印のキー（C-S1）。終わるまで、設定も U6 の読みも始めない。失敗しても、起動は続ける
    try {
      await services.padded.ensureMarkKey();
    } catch {
      // 失敗の知らせは、包みの中で出す。印が保存できていないと、断られる道が M56 へ続く（C-S5）
    }
    if (disposed) return;

    // 2 引き継ぎ
    let outcome: UpgradeOutcome = NO_LEGACY_OUTCOME;
    try {
      const upgrade = await legacyUpgrade.run();
      outcome = upgrade.outcome;
      patch('account', { showLegacyNotice: upgrade.showLegacyNotice === true });
    } catch {
      log.report('legacy_upgrade_threw');
    }

    // 3 設定
    try {
      const read = await settingsStore.loadSettings();
      const decision = decideStartupSettings(outcome, read);
      startupSettings = lastSavedLocal = decision.settings;
      patch('play', { settings: decision.settings });
      if (decision.notice) patch('screen', { notices: allNotices() });
    } catch {
      log.report('load_settings_threw');
      patch('screen', { notices: allNotices() });
    }

    // 4 確かめ用の表示
    try {
      const flags = await flagsStore.load();
      patch('play', { debugFlags: flags });
      patch('screen', { cameraProbeOn: flags.cameraDebugOn === true });
    } catch {
      log.report('debug_flags_failed', { place: 'load' });
    }
    if (disposed) return;

    // 5 「この端末で消した」の聞き手を、checkOnOpen や操作より先に登録する（C-S3）
    deletedUnsub = account.onDeviceDeleted(handleDeviceDeleted);

    // 6 状態・送れていない記録の知らせを聞き、7 開いたときの確かめを始める（通信は待たない）
    accountUnsub = account.subscribe(onAccountView);
    recordsUnsub = records.subscribe((event) => onPending(event.status));
    onPending(safe(() => records.status(), undefined));
    // 開いたときの確かめは待たない（通信が遅くても、読み込み中が続かない）。走っている間は `checkingOpen`（読み直しを始めない）
    patch('account', { checkingOpen: true });
    let opening: Promise<unknown>;
    try {
      opening = Promise.resolve(account.checkOnOpen());
    } catch {
      opening = Promise.resolve();
    }
    void opening.catch(() => undefined).then(() => patch('account', { checkingOpen: false }));

    // 通信が戻ったときの聞き耳：起動の順が終わってから登録する（起動の途中の「切れていた → つながった」で、`retry`・`onNetworkRestored` が順より先に走らない。
    // 起動の途中の知らせは受けない。開いたときの確かめと 30 秒ごとの送り直しが、それを受け持つ）
    if (disposed) return;
    netUnsub = net.subscribe(onNetworkRestored);

    // 8 30 秒ごとの送り直し（案 A。遊びの間は止め、出たら 1 回呼んで、また始める）
    startRetryLoop();
  }

  /* ---------- 遊び（WF8） ---------- */
  function enterPlay(): void {
    if (state.play.playing) return;
    patch('play', { playing: true });
    stopRetryLoop(); // 遊びの間は止める（案 A）
    recomputeRoute(); // playing の間は previous のまま。home でなければ警告 play_outside_home
  }

  async function leavePlay(): Promise<void> {
    if (!state.play.playing) return;
    patch('play', { playing: false });
    recomputeRoute(); // 遊び中に gone になっていれば、ここで S0
    callNetworkRestored(); // 遊びを出たとき、1 回だけ（Q-F）
    startRetryLoop(); // また始める（案 A）
  }

  /* ---------- 公開 ---------- */
  return {
    boot,
    dispose() {
      if (disposed) return;
      disposed = true;
      appStateSub?.remove();
      netUnsub?.();
      deletedUnsub?.();
      accountUnsub?.();
      recordsUnsub?.();
      stopRetryLoop();
    },
    getState: () => state,
    getSlice: (slice) => state[slice],
    subscribe(slice, listener) {
      listeners[slice].add(listener);
      return () => void listeners[slice].delete(listener);
    },
    updateSettings,
    toggleCameraDebug() {
      const next: DebugFlags = { cameraDebugOn: !state.play.debugFlags.cameraDebugOn };
      patch('play', { debugFlags: next });
      patch('screen', { cameraProbeOn: next.cameraDebugOn });
      void Promise.resolve()
        .then(() => flagsStore.save(next))
        .catch(() => log.report('debug_flags_failed', { place: 'save' }));
    },
    enterPlay,
    leavePlay,
    start: () => runOperation('start', () => account.start()),
    restoreAtWelcome: (p) => runOperation('restore_welcome', () => account.restoreFromWelcome(p)),
    link: (p) => runOperation('link', () => account.link(p)),
    restoreIntoLinked: (p) => runOperation('restore_merge', () => account.restoreIntoLinked(p)),
    deleteAccount: (appleReauth) => runOperation('delete', () => account.deleteAccount(appleReauth), { afterAppleReauth: appleReauth === true }),
    async retryPending() {
      if (state.account.account.readStatus !== 'ok') {
        warnDrop('retry', 'unreadable');
        return { ok: false };
      }
      try {
        await records.retry();
      } catch {
        return { ok: false };
      }
      return { ok: !safe(() => records.status().hasFailed, true) };
    },
    async leaveWelcome() {
      if (state.account.account.readStatus !== 'ok') return void warnDrop('leave_welcome', 'unreadable');
      if (!state.account.showLegacyNotice) return;
      patch('account', { showLegacyNotice: false });
      try {
        await legacyUpgrade.dismissLegacyNotice();
      } catch {
        // 次の起動で、また出る（U6 の BR-11）
      }
    },
    rereadAccountState: () => reread(true),
    acknowledgeLoss,
    setScreenPresence(screen, isPresent) {
      present[screen] = isPresent;
      if (!isPresent) clearSaveError(screen);
    },
  };
}
