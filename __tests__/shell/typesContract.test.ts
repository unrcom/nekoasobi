/**
 * CT-08: U6 の型の約束（GA の C-A1〜C-A7・C-B1〜C-B6）を、U7 が `import type` で受ける。
 * U6 の名前・形が変わると、この文書の `Expect<…>` が型の誤りになり、`npm run typecheck` が落ちる。
 * 実行時には、型の確かめが通ったことと、U6 の外への口に決めた名前があることだけを見る。
 * U6 の型は変えない（U7 の計画の Step 1。型・名前・形は変えない）。
 */
import type {
  AccountOperation,
  AccountService,
  AccountSystem,
  AccountView,
  AcknowledgeResult,
  LoginRestore,
  PendingStatus,
  ReadStatus,
  RecordSyncEvent,
  StorageHealth,
  StorageKind,
} from '../../src/account';
import type { RecordState, RecordSyncForPlay } from '../../src/account/recordSyncTypes';

type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
type Expect<T extends true> = T;
type Has<T, K extends string> = K extends keyof T ? true : false;

// C-A1：すべての知らせに readStatus（ok と unreadable の 2 つ）
export type CA1 = Expect<Equal<ReadStatus, 'ok' | 'unreadable'>>;
export type CA1b = Expect<Equal<AccountView['readStatus'], ReadStatus>>;
// C-A2：読み直しは、引数なしで約束を返す
export type CA2 = Expect<Equal<AccountService['reread'], () => Promise<void>>>;
// C-A3・C-A4：読めなかった印の付いた種類は 4 つ。storageHealth は種類と数を返し、acknowledgeLoss は種類を 1 つ受ける
export type CA3 = Expect<Equal<StorageKind, 'state' | 'session' | 'records' | 'upgrade'>>;
export type CA3b = Expect<Equal<StorageHealth, { kinds: { kind: StorageKind; nulls: number }[] }>>;
export type CA4 = Expect<Equal<Parameters<AccountService['acknowledgeLoss']>, [kind: StorageKind]>>;
export type CA4b = Expect<
  Equal<AcknowledgeResult, { ok: true; kind: StorageKind } | { ok: false; reason: 'unknown_kind' | 'not_marked' | 'failed' }>
>;
// C-A5：cleanupPending は phase でなく、別の真偽の項目
export type CA5 = Expect<Equal<AccountView['cleanupPending'], boolean>>;
// C-A6：PendingStatus に blocked がある
export type CA6 = Expect<Equal<PendingStatus, { count: number; hasFailed: boolean; blocked: boolean }>>;
// C-A7：loginRestore は 3 つの値の 1 つ
export type CA7 = Expect<Equal<LoginRestore, 'none' | 'decrypted' | 'discarded'>>;
export type CA7b = Expect<Equal<ReturnType<AccountService['loginRestore']>, LoginRestore>>;
// C-B1・C-B5：記録の様子は 6 つ（unsaved を含む）
export type CB1 = Expect<Equal<RecordState, 'sent' | 'kept' | 'failed' | 'discarded' | 'unsaved' | 'unknown'>>;
// C-B6：U8 が使う口は 4 つだけ（0.3.1 の B-10 で、仮の記録の `saveDraft` を足した）
export type CB6 = Expect<Equal<keyof RecordSyncForPlay, 'saveRecord' | 'saveDraft' | 'recordState' | 'subscribe'>>;
export type CB2 = Expect<Equal<RecordSyncEvent['status'], PendingStatus>>;
// 組み立ての約束（C-S3・C-S4）：聞き手の登録・前面・通信が戻ったとき
export type CS3 = Expect<Has<AccountService, 'onDeviceDeleted' | 'checkOnOpen' | 'checkOnForeground' | 'onNetworkRestored'>>;
export type CS3b = Expect<Equal<Parameters<AccountService['onDeviceDeleted']>[0], () => void | Promise<void>>>;
// 組み立ての口：U7 が呼ぶ 3 つの部品
export type CS = Expect<Has<AccountSystem, 'account' | 'records' | 'legacyUpgrade'>>;
// 操作の結果は、種類・状態・誤り・知らせ
export type Op = Expect<Equal<AccountOperation['status'], 'running' | 'succeeded' | 'failed'>>;

describe('CT-08: U6 の型の約束', () => {
  it('CT-08: 型の確かめ（上の Expect）は、`npm run typecheck` で見る。U6 の名前・形が変わると、型の誤りになる', () => {
    // 実行時に見られるのは、この文書が U6 の型を読み込めたことだけ
    const keys: (keyof AccountService)[] = [
      'reread',
      'storageHealth',
      'acknowledgeLoss',
      'loginRestore',
      'onNetworkRestored',
      'onDeviceDeleted',
      'checkOnOpen',
      'checkOnForeground',
    ];
    expect(keys).toHaveLength(8);
  });
});
