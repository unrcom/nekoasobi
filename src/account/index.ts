/**
 * U6 組み立ての口（Step 26）：AccountService・RecordSync・LegacyUpgrade を、ポート（保存・鍵置き場・暗号・乱数・時計・タイマー・通信・サインインの部品・ログ）を受けて作る。
 * **呼ぶのは U7 の AppState**（U6 は、組み立てて持たない・自分では起動しない）。テストは、偽のポートを渡して呼ぶ（`assembly.test.ts`）。
 * 本物のポートは `adapters.ts`（時計・タイマー・乱数・暗号・鍵置き場・通信）と `providers.ts`（Apple・Google・nonce の乱数）にある。
 * **本物の窓口は、実機では未確認**。
 *
 * U7 の約束（`nfr-design-carryover.md` の「U6 からの引き継ぎ」に書く。Step 29）：
 * - **包み（`PaddedStore`）は 1 つだけ作り**、起動の初めに `await padded.ensureMarkKey()` を呼び、U3 の `createSettingsStore` と、ここに、同じ物を渡す
 * - `StorageKeysPort`（`AsyncStorage.getAllKeys` の窓口）と `currentAuthKey`（今のプロジェクトの `sb-<プロジェクト>-auth-token`）は、U7 が作って渡す（U6 は AsyncStorage を import しない）
 * - 起動の順：`legacyUpgrade.run()` → 設定（U3。`decideStartupSettings(outcome, read)` に、`run()` の `outcome` を渡す）→ `account.onDeviceDeleted(…)` の登録 → `account.checkOnOpen()`
 *   （**聞き手の登録は、`checkOnOpen` や操作より先**。SD7）。前面に戻ったら `checkOnForeground()`。通信が戻ったら `account.onNetworkRestored()` と `records.retry()`
 * - 読めない形：`readStatus`・`cleanupPending`・`storageHealth()`・`acknowledgeLoss(kind)`（C-A1〜C-A5）
 */
import type { SupabaseConfig } from '../data/supabase';
import type { PaddedStore } from '../settings/paddedStore';
import type { UpgradeOutcome } from '../settings/types';
import type { AccountCore } from './accountService';
import { createAccountService } from './accountService';
import type { LegacyUpgradeService } from './accountTypes';
import { createAuthClient, createAuthStorageAdapter, createDataClient } from './clients';
import { createLegacyUpgrade } from './legacyUpgrade';
import type { AccountLogPort } from './logPort';
import type { AppleWindow, GoogleWindow } from './providers';
import { createProviders } from './providers';
import type { ClockPort, CipherPort, CryptoPort, FetchLike, IdPort, KeyStorePort, NetPort, StorageKeysPort, TimerPort } from './ports';
import type { RecordSyncService } from './recordSync';
import { createRecordSync } from './recordSync';
import { createSessionGate } from './sessionGate';
import { createSessionStorage } from './sessionStorage';
import { createAuthPort, createOpsPort, createRecordTablePort } from './supabasePorts';
import { createTimeoutFetch } from './timeoutFetch';

export type AccountSystemDeps = {
  /** 接続先（`.env` の URL と公開の鍵。読むのは U7 の `readSupabaseConfig`。https だけ） */
  config: SupabaseConfig;
  platform: 'ios' | 'android';
  /** U7 が作る、1 つだけの包み（`ensureMarkKey()` 済み）。U3 の SettingsStore にも同じ物を渡す */
  padded: PaddedStore;
  /** U3 の SettingsStore の `upgradeFromV2`（AppState が作った 1 つ） */
  settings: { upgradeFromV2(): Promise<UpgradeOutcome> };
  keyStore: KeyStorePort;
  cipher: CipherPort;
  /** nonce 用の乱数と SHA-256 */
  crypto: CryptoPort;
  ids: IdPort;
  clock: ClockPort;
  timer: TimerPort;
  net: NetPort;
  /** Apple の画面（iOS だけ）・Google の画面 */
  apple?: AppleWindow;
  google?: GoogleWindow;
  /** v0.2 のログインのキーを探すための、保存のキーの一覧（`AsyncStorage.getAllKeys`） */
  keys: StorageKeysPort;
  /** 今のプロジェクトのログインのキー（消さない）。なければ、どの「sb-…-auth-token」も前のものとして消す */
  currentAuthKey?: string;
  log: AccountLogPort;
  /** 通信（既定は、実行環境の `fetch`）。テストは偽物を渡す。30 秒の打ち切りは、ここで包む */
  fetch?: FetchLike;
};

export type AccountSystem = {
  /** 状態・つなぐ・戻す・消す・確かめ・承認のある回復（`AccountService` の全部の口。`sessionProvider`・`settled` は組み立て・テスト用） */
  account: AccountCore;
  /** 記録の保存・送り直し・一覧（`saveRecord` は U8、`listRecords` などは U7・U9 が使う。`startAutoRetry()` で 30 秒ごとの送り直しを始める） */
  records: RecordSyncService;
  legacyUpgrade: LegacyUpgradeService;
};

export function createAccountSystem(deps: AccountSystemDeps): AccountSystem {
  const { config, padded, keyStore, cipher, clock, timer, log } = deps;
  const baseFetch: FetchLike = deps.fetch ?? ((input, init) => fetch(input, init));

  const sessionStorage = createSessionStorage({ padded, keyStore, cipher, log });
  const authStorage = createAuthStorageAdapter(sessionStorage, log);

  // 通信は、認証用とデータ用で別の包み（認証用だけ、更新の頼みを、同じ更新の値につき 1 つに絞る。SD2 の守り 2）
  const authFetch = createTimeoutFetch({ fetch: baseFetch, timer, clock, guardRefresh: true });
  const dataFetch = createTimeoutFetch({ fetch: baseFetch, timer, clock });
  const authClient = createAuthClient(config, { storage: authStorage.adapter, fetch: authFetch });
  const gate = createSessionGate({ sessionStorage, auth: authClient.auth, showSession: authStorage.showSession, clock, log });
  const dataClient = createDataClient(config, { accessToken: () => gate.accessToken(), fetch: dataFetch });

  // RecordSync は AccountService を import せず、「使えるセッションの窓口」を通して使う（部品の輪を作らない）
  let account!: AccountCore;
  const records = createRecordSync({
    padded,
    session: { getUsable: (force) => account.sessionProvider.getUsable(force), diagnose: () => account.sessionProvider.diagnose() },
    table: createRecordTablePort(dataClient),
    net: deps.net,
    clock,
    timer,
    log,
  });

  account = createAccountService({
    padded,
    sessionStorage,
    gate,
    auth: createAuthPort({ client: authClient, sessionStorage }),
    ops: createOpsPort({ config, fetch: dataFetch, gate }),
    providers: createProviders({ platform: deps.platform, crypto: deps.crypto, apple: deps.apple, google: deps.google }),
    records,
    clock,
    timer, // U5：ログアウト・切り替えの前の送りを待つ上限（10 秒）を作る
    ids: deps.ids,
    log,
    platform: deps.platform,
  });

  const legacyUpgrade = createLegacyUpgrade({
    padded,
    settings: deps.settings,
    records,
    account,
    keys: deps.keys,
    currentAuthKey: deps.currentAuthKey,
    clock,
    log,
  });

  return { account, records, legacyUpgrade };
}

// U7・U8・U9 が `import type` で使う、外への約束の型
export type { AccountService, AccountView, AcknowledgeResult, LegacyUpgradeResult, LegacyUpgradeService, ReadStatus, StorageHealth } from './accountTypes';
export type { PendingStatus, RecordSync, RecordSyncEvent } from './recordSyncTypes';
export type * from './types';
