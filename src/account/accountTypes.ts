/**
 * U6 AccountService の外への約束の型（GA の C-A1〜C-A7）。U7 は `import type` して使う（`nekoui.` の文字を U7 に書かない）。
 * 型だけを置く（実行時のコードはない）。
 */
import type { UpgradeOutcome } from '../settings/types';
import type { AccountOperation, DeviceAccount, LoginRestore, Provider, StorageKind, UpgradeMarker } from './types';

/**
 * すべての知らせにある `readStatus`（C-A1）。
 * unreadable：状態のキーを読めない起動、または状態のキーに読めなかった印が付いているとき（そのとき `phase` は使わない）。
 */
export type ReadStatus = 'ok' | 'unreadable';

/** `subscribe` と `state()` で返す、画面が読む状態（メモリの状態が正。SD5） */
export type AccountView = DeviceAccount & {
  readStatus: ReadStatus;
  /**
   * 状態を読めない起動で `account_gone` を受け、ディスクの記録とログインの片付けを次の機会に回している間（C-A5）。
   * phase は gone で、その間 `start()`・つなぐ・戻す・消すは `network`。
   */
  cleanupPending: boolean;
  /** S9 に出すアドレス。保存しない（ログインの値から開いたときに読む。SD6） */
  linkedEmail?: string;
};

/** 承認のある回復の結果（C-A4）。失敗のとき、印は残る */
export type AcknowledgeResult =
  | { ok: true; kind: StorageKind }
  | { ok: false; reason: 'unknown_kind' | 'not_marked' | 'failed' };

/** 読めなかった印の付いた種類（C-A3。印の付いた種類だけを返す） */
export type StorageHealth = { kinds: { kind: StorageKind; nulls: number }[] };

export type AccountService = {
  state(): AccountView;
  subscribe(listener: (view: AccountView) => void): () => void;
  /** C-A2：読むだけで書かない。1 回の呼び出しで 1 回読む。結果は知らせで返る */
  reread(): Promise<void>;
  availableProviders(): Provider[];
  start(): Promise<AccountOperation>;
  link(provider: Provider): Promise<AccountOperation>;
  restoreFromWelcome(provider: Provider): Promise<AccountOperation>;
  restoreIntoLinked(provider: Provider): Promise<AccountOperation>;
  deleteAccount(appleReauth?: boolean): Promise<AccountOperation>;
  /**
   * U5（0.4.0）：つないだ人（linked）のログアウト（BR1.1〜BR1.7）。送れるだけ送る（待ちは `FLUSH_WAIT_LIMIT_MS` まで）→ 状態を `not_started`・`logged_out` で書く →
   * 端末のログインを消す。記録の持ち主は変えない（BR1.3）。サーバーは呼ばない（BR1.7）
   */
  logout(): Promise<AccountOperation>;
  /**
   * U5（0.4.0）：つないだ人の、アカウントの切り替え（BR2.1〜BR2.9）。送れるだけ送る → サインイン → つながっているかの確かめ → 認証にサインイン。
   * 替わるのは、確かめられたときだけ。やめた・失敗は何も変えない。同じアカウントなら替えず、知らせ `same_account`。記録の持ち主は書き換えない（BR2.7）
   */
  switchAccount(provider: Provider): Promise<AccountOperation>;
  checkOnOpen(): Promise<void>;
  checkOnForeground(): Promise<void>;
  /** 通信が戻ったとき（pending の作り直し。BR2.4）。計画の約束の表にない追加（Step 18） */
  onNetworkRestored(): Promise<void>;
  /** 「この端末で消した」の知らせ。少なくとも 1 回届く（SD7）。AppState は何度呼ばれても同じ結果にする */
  onDeviceDeleted(listener: () => void | Promise<void>): () => void;
  /** C-A3 */
  storageHealth(): StorageHealth;
  /** C-A4：種類ごとの表のとおり。存在しない `kind` は、投げずに拒む */
  acknowledgeLoss(kind: StorageKind): Promise<AcknowledgeResult>;
  /** C-A7：確かめ用の表示（7 回タップ）に 1 行出す */
  loginRestore(): LoginRestore;
  /**
   * v0.2 からの引き継ぎの終わりに、LegacyUpgrade が頼む（BR11.6。状態を書くのは AccountService だけ。BR1.1）。
   * 保存に状態がなければ、not_started で書く（S0 を出す。FR8.1）。すでにあれば、何もしない。読めない起動では、何も書かない。計画の約束の表にない追加（Step 24）
   */
  initForUpgrade(): Promise<void>;
};

/** LegacyUpgrade の外への約束（BR11） */
export type LegacyUpgradeService = {
  /** AppState が初めに 1 回呼ぶ。結果は、U3 の結果と同じ形（印の付き方は SD15） */
  run(): Promise<LegacyUpgradeResult>;
  dismissLegacyNotice(): Promise<void>;
  marker(): UpgradeMarker | undefined;
};

export type LegacyUpgradeResult = {
  /** 引き継ぎを終えた（印が completed）か。印を書かなかった（新しい端末・印のキーを読めない）ときは false */
  completed: boolean;
  /** S0 に M12 を出すか */
  showLegacyNotice: boolean;
  /** 設定の分の結果（U3。`legacy_unreadable` 相当は、印のキーを読めなかったとき） */
  settingsResult: UpgradeMarker['settingsResult'];
  /**
   * U3 の結果そのまま（`readResult` を含む）。AppState は、これと `loadSettings` の結果を、U3 の `decideStartupSettings` にそのまま渡す（R-09）。
   * 印が completed の起動は `NO_LEGACY_OUTCOME`。**計画の型にない追加（Step 24）：U7 が `settingsResult` の文字だけでは、設定の知らせを決められないため**
   */
  outcome: UpgradeOutcome;
};
