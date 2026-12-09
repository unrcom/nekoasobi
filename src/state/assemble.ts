/**
 * 組み立て（C-S1・C-S2。`createAppServices`）。本物の部品を作って渡すのは、ここだけ（本物は `defaultServices.ts` が作って渡す）。
 *   C-S1  包み（`paddedStore`）は 1 つだけ作る。U3 の `createSettingsStore` と U6 の `createAccountSystem` に、同じ物を渡す。
 *         入口は `padded` を必須にし、渡し忘れを型で止める（U3 は渡さないと黙って自分の包みを作るため）。実行時にも、`padded` がなければ投げる。
 *         `ensureMarkKey()` を呼んで、終わるのを待つのは、起動の順（`appController.boot`）。ここでは作るだけ（何も読まない）。
 *   C-S2  `keys`（保存のキーの一覧）と `currentAuthKey`（今のプロジェクトのログインのキー）を作って U6 に渡す（U6 は AsyncStorage を import しない）。
 * 作った部品を、決まった形（`AppServices`）にまとめて返す。端末の部品・通信は、`deps` で受ける（テストは偽物を渡す）。
 */
import type { AccountSystem, AccountSystemDeps } from '../account';
import type { AccountCore } from '../account/accountService';
import type { LegacyUpgradeService } from '../account/accountTypes';
import type { StorageKeysPort } from '../account/ports';
import type { RecordSyncService } from '../account/recordSync';
import type { DebugFlagsStore } from '../data/debugFlagsStore';
import type { CameraPermissionReader } from '../play/cameraPermission';
import type { Catalog, KeyValueStorage, PaddedStore, SettingsStore } from '../settings';
import type { LogSink } from '../shell/logSink';
import type { PagePorts } from '../ui/InAppPageLink';
import { buildCurrentAuthKey } from './currentAuthKey';

/** アプリの組み立ての結果。controller・provider は、これだけを受ける */
export type AppServices = {
  platform: 'ios' | 'android';
  catalog: Catalog;
  /** 1 つだけの包み（C-S1）。起動の順で `ensureMarkKey()` を待つ */
  padded: PaddedStore;
  settings: SettingsStore;
  account: AccountCore;
  records: RecordSyncService;
  legacyUpgrade: LegacyUpgradeService;
  debugFlags: DebugFlagsStore;
  /** 通信の有無と、つながったときの知らせ（U6 の `createNetInfoPort()`。U7 のファイルは NetInfo を直接聞かない） */
  net: { isOnline(): Promise<boolean>; subscribe(onRestored: () => void): () => void };
  /** 端末（OS）のカメラの許可の状態を、聞かずに読む口（U4。読むだけ。許可を頼むのは `LookDetection.tsx` の 1 か所） */
  cameraPermission: CameraPermissionReader;
  page: PagePorts;
  log: LogSink;
  versionLabel: string;
};

/** 作る関数の差しかえ（テストは、作った数・渡された物を数える偽物を渡す。初めは本物） */
export type AssembleFactories = {
  createPaddedStore: (storage: KeyValueStorage) => PaddedStore;
  createSettingsStore: (storage: KeyValueStorage, catalog: Catalog, options: { padded: PaddedStore }) => SettingsStore;
  createAccountSystem: (deps: AccountSystemDeps) => AccountSystem;
};

export type AssembleDeps = {
  platform: 'ios' | 'android';
  catalog: Catalog;
  storage: KeyValueStorage;
  keys: StorageKeysPort;
  /** 接続先の住所（`EXPO_PUBLIC_SUPABASE_URL` の値）。`currentAuthKey` を作るためだけに使う。値は画面にも記録にも出さない */
  supabaseUrl: unknown;
  /** U6 の組み立てに渡す、そのほかの入力（`padded`・`settings`・`keys`・`currentAuthKey` は、ここで作って足す） */
  account: Omit<AccountSystemDeps, 'padded' | 'settings' | 'keys' | 'currentAuthKey'>;
  debugFlags: DebugFlagsStore;
  net: AppServices['net'];
  cameraPermission: CameraPermissionReader;
  page: PagePorts;
  log: LogSink;
  versionLabel: string;
  factories: AssembleFactories;
};

/**
 * 包みを 1 回だけ作り、U3 の設定の保存と U6 のアカウントの組み立てに、同じ物を渡す。`ensureMarkKey()` は呼ばない（起動の順が呼ぶ）。
 * `currentAuthKey` が作れないとき（住所がない・読めない）は、渡さずに続ける（U6 は、どの「sb-…-auth-token」も前のものとして消す。起動は倒れない）。
 */
export function createAppServices(deps: AssembleDeps): AppServices {
  const padded = deps.factories.createPaddedStore(deps.storage);
  return buildFromPadded(padded, deps);
}

/** 包みを必須の引数にした入口（渡し忘れは、型でも実行でも断る）。`createAppServices` が呼ぶ */
export function buildFromPadded(padded: PaddedStore, deps: AssembleDeps): AppServices {
  if (!padded) throw new Error('padded is required (assemble)'); // 型を越えて渡し忘れたとき
  const settings = deps.factories.createSettingsStore(deps.storage, deps.catalog, { padded });
  const currentAuthKey = buildCurrentAuthKey(deps.supabaseUrl);
  const system = deps.factories.createAccountSystem({
    ...deps.account,
    padded,
    settings,
    keys: deps.keys,
    ...(currentAuthKey !== undefined ? { currentAuthKey } : {}),
  });
  return {
    platform: deps.platform,
    catalog: deps.catalog,
    padded,
    settings,
    account: system.account,
    records: system.records,
    legacyUpgrade: system.legacyUpgrade,
    debugFlags: deps.debugFlags,
    net: deps.net,
    cameraPermission: deps.cameraPermission,
    page: deps.page,
    log: deps.log,
    versionLabel: deps.versionLabel,
  };
}
