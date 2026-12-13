/**
 * U6 RecordSync の外への約束の型（GA の C-A6・C-B1〜C-B6）。U8 は `import type` して使う。
 * U8 が使う口は `RecordSyncForPlay`（`saveRecord`・`saveDraft`・`recordState`・`subscribe`）だけ（XT-10。`saveDraft` は 0.3.1 の B-10 で足した）。
 * 型だけを置く（実行時のコードはない）。
 */
import type { NewRecord, PlayRecord } from '../domain/records';
import type { PendingRecord, SaveResult } from './types';

/**
 * 記録ひとつの今の様子（C-B1。メモリから返す）。
 * - sent・discarded：変わらない（C2）。kept：端末に置いた。failed：送り直しが続けて失敗している
 * - unsaved：読めなかった間の記録（メモリにしかない。アプリを閉じると消える。C-B5）
 * - unknown：覚えていない（最後の新しい 20 件より前。C5）
 */
export type RecordState = 'sent' | 'kept' | 'failed' | 'discarded' | 'unsaved' | 'unknown';

/**
 * 送れていない記録の様子（S2 の帯・S9a の件数・S6）。
 * `blocked`（C-A6）：記録のキーに全体の写しを書けない（読めなかった印が付いている）。
 */
export type PendingStatus = { count: number; hasFailed: boolean; blocked: boolean };

/** `subscribe` に届く知らせ（C-B2。記録の状態が変わるたびに呼ぶ） */
export type RecordSyncEvent = { clientId?: string; state?: RecordState; status: PendingStatus };

/** 画面（U7）が一覧に足す（BR3.6）。端末の記録に M14 の印を付ける */
export type ListedRecord = { record: PlayRecord; pendingOnDevice: boolean };

export type ListRecordsResult =
  | { ok: true; records: ListedRecord[] }
  | { ok: false; reason: 'network' | 'server_error'; pendingOnly: ListedRecord[] };

/** U8 が使う口（`Pick<RecordSync, 'saveRecord' | 'recordState' | 'subscribe'>`。C-B6） */
export type RecordSyncForPlay = {
  /** 投げない。消す・捨てる列が待っていても `discarded`（C-B3）。書き込みは、送り直しの通信の待ちの後ろに並ばない（C-B4） */
  saveRecord(record: NewRecord): Promise<SaveResult>;
  /**
   * 仮の記録を端末に置く（B-10・0.3.1）。**送らない**。同じ clientId の `saveRecord` が置き換えて本物にする。
   * 置き換えが来ないまま次の起動になったら、仮の印が外れて、本物として送られる。投げない。通信しない。一覧・件数に出さない
   */
  saveDraft(record: NewRecord): Promise<void>;
  /** 端末の保存・通信を待たず、メモリから返す（C-B1） */
  recordState(clientId: string): RecordState;
  subscribe(listener: (event: RecordSyncEvent) => void): () => void;
};

/** 捨てる理由（4 つだけ。UT-18）と、一部を捨てる頼みの理由 */
export type DiscardReason =
  | 'account_gone'
  | 'device_deleted'
  | 'legacy_v1'
  | 'expired_hold'
  | 'owner_closed';

/**
 * 今の持ち主（AccountService が、状態が変わるたびに教える。SD11）。
 * `accepting: false`：記録を受けない（`gone`（other_device・inactive）・`goneReason` のない not_started）→ saveRecord は `discarded`（書かない）。
 * `accepting: true` で `userId` がない：持ち主なしで置く（pending・merged・session_lost。S0 で戻せば送れる）
 */
export type OwnerState = { userId?: string; accepting: boolean };

/** AccountService が RecordSync に頼むこと（単位の中の約束。`functional-spec.md` の 2 章） */
export type RecordSyncOwnerPort = {
  currentOwner(owner: OwnerState): void;
  assignOwner(userId: string): Promise<void>;
  /**
   * 持ち主を空にする（捨てない）。**指したアカウントの記録だけ**を空にする（U5・BR3.6。「ただし、この持ち主は除く」の形と、全員分を空にする形は、なくした）
   */
  clearOwner(userId: string): Promise<void>;
  /**
   * 対象のアカウント（`userId`）の記録と、持ち主なしの記録だけを捨てる。**ほかのアカウントの記録は残す**（U5・BR3.4・BR3.5・NFR4.6）。
   * 理由は 2 つだけ：`device_deleted`（記録とアカウントを消す。キーを `reset` で書く）・`account_gone`（アカウントがない。列から外す）。ほかの理由は断る（NFR5.3）。
   * 範囲は、今の持ち主の知らせでなく、渡された `userId` で決める（片付けを止めている間は、今の持ち主が空になるため。NFR4.6）。`userId` がなければ、持ち主なしの記録だけ
   */
  discardAll(reason: DiscardReason, userId: string | undefined): Promise<void>;
  /** 持ち主を指して捨てる（SD8 の (c)） */
  discardOwner(userId: string, reason: DiscardReason): Promise<void>;
  /** 今のアカウントの分を全部送り、全部送れたかを返す（BR6.1） */
  flushOwned(): Promise<boolean>;
  /**
   * 記録を送って `account_gone` が返ったと知らせる先（BR3.8・BR8.4）。
   * `userId` は、**送った記録の持ち主**（知らせを出した時点の今の持ち主ではない。U5・承認の場の点 2・NFR6.3）。
   * 受け手は、今のアカウントと違えば、何もしない（10 秒の上限に着いたあとも続く送りが、ログアウトのあと入り直した先を「消えていた」にしないため）
   */
  onAccountGone(listener: (userId: string | undefined) => void): () => void;
  /** v0.2 の `nekoui.pending.v1` を捨てる（BR11.5） */
  discardLegacy(): Promise<{ ok: boolean }>;
  /**
   * 飼い主の承認のある回復（`acknowledgeLoss('records')`）：読めなかった前のディスクの記録を失い、記録のキーを空から始めて、メモリにある分を書く。
   * 書けなければ `ok: false`（印は残る。`blocked` のまま）
   */
  acknowledgeLoss(): Promise<{ ok: boolean }>;
};

export type RecordSync = RecordSyncForPlay &
  RecordSyncOwnerPort & {
    retry(): Promise<void>;
    status(): PendingStatus;
    listRecords(): Promise<ListRecordsResult>;
    updateMemo(id: string, memo: string | null): Promise<{ ok: boolean }>;
    /** テスト・U7 の確かめ用：端末に置いた記録（読むだけ） */
    pendingRecords(): readonly PendingRecord[];
  };
